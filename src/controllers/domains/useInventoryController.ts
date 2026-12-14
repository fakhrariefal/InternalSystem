import { useCallback } from 'react';
import { toast } from 'sonner';
import {
  consumeInventoryCostLayers,
  convertToIdr,
  recalculateProductMovingAvgCostIdr,
  sanitizeString,
} from '../../models/erpLogic';
import { evaluateStockAlertNotifications } from '../../models/notificationModel';
import { hasPermission } from '../../models/rbac';
import type {
  AppNotification,
  InventoryBatch,
  InventoryBatchStatus,
  InventoryValuationMethod,
  StockMovement,
} from '../../models/types';
import {
  createImmutableRecord,
  deleteSupabaseRecord,
  recordStockMovementAtomicRpc,
  saveSupabaseRecord,
  updateProductValuationMethodInSupabase,
  upsertInventoryCostLayerInSupabase,
} from '../../services/supabaseService';
import { logger } from '../../utils/logger';
import type { DomainControllerDeps } from './controllerTypes';

export function useInventoryController(deps: DomainControllerDeps) {
  const {
    activeCompanyId,
    authMode,
    bulkDeleteFlatCollection,
    currentUser,
    makeId,
    recordAudit,
    setState,
    state,
  } = deps;

  const updateProductValuationMethod = useCallback(
    async (
      productId: string,
      valuationMethod: InventoryValuationMethod,
      unitWeightKg?: number
    ): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'inventory:write')) {
        toast.error('Role Anda tidak memiliki izin mengubah metode valuasi persediaan.');
        return false;
      }
      const prod = state.products.find((p) => p.id === productId);
      if (!prod) return false;
      const now = new Date().toISOString();
      const nextWeight =
        unitWeightKg !== undefined
          ? Math.max(0.0001, Number(unitWeightKg) || 1)
          : prod.unitWeightKg ?? 1;

      const prevSnap = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          p.id === productId
            ? { ...p, valuationMethod, unitWeightKg: nextWeight, updatedAt: now }
            : p
        ),
        inventoryCostLayers: (prev.inventoryCostLayers || []).map((l) =>
          l.productId === productId ? { ...l, valuationMethod, updatedAt: now } : l
        ),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await updateProductValuationMethodInSupabase({
            companyId: activeCompanyId,
            productId,
            valuationMethod,
            unitWeightKg: nextWeight,
          });
        } catch (err) {
          setState(prevSnap);
          toast.error(
            `Gagal memperbarui metode valuasi ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }

      await recordAudit(
        'Inventory',
        `Update Valuasi HPP ${prod.sku}`,
        prod.id,
        prod.sku,
        `Metode: ${valuationMethod}; Berat: ${nextWeight} Kg`
      );
      toast.success(
        `Valuasi ${prod.sku} diperbarui ke ${valuationMethod === 'FIFO' ? 'FIFO' : 'Moving Average'} (${nextWeight} Kg).`
      );
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state]
  );

  const issueGoods = useCallback(
    async (input: {
      productId: string;
      warehouseId: string;
      qty: number;
      notes: string;
      soId?: string;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'inventory:write')) {
        toast.error('Role Anda tidak memiliki izin Goods Issue.');
        return false;
      }
      const prod = state.products.find((p) => p.id === input.productId);
      const wh = state.warehouses.find((w) => w.id === input.warehouseId);
      if (!prod || !wh) return false;
      if (prod.isService) {
        toast.error('Item bertipe Service / Non-Stok tidak memiliki mutasi stok gudang.');
        return false;
      }
      const beforeQty = prod.warehouseStocks[wh.id] ?? 0;
      const qty = Math.max(1, Number(input.qty));
      if (qty > beforeQty) {
        toast.error(`Stok tidak mencukupi di ${wh.name} (tersedia: ${beforeQty}).`);
        return false;
      }
      const afterQty = beforeQty - qty;
      const now = new Date().toISOString();
      const updatedStocks = { ...prod.warehouseStocks, [wh.id]: afterQty };
      const fallbackUnitIdr =
        (Number(prod.movingAvgCostIdr) || 0) > 0
          ? Number(prod.movingAvgCostIdr)
          : convertToIdr(prod.buyPrice, prod.currency, state.settings.defaultExchangeRateUsdIdr);

      const consumed = consumeInventoryCostLayers({
        layers: state.inventoryCostLayers || [],
        productId: prod.id,
        warehouseId: wh.id,
        qty,
        valuationMethod: prod.valuationMethod || 'MOVING_AVERAGE',
        fallbackUnitCostIdr: fallbackUnitIdr,
        updatedAt: now,
      });
      const nextAvg = recalculateProductMovingAvgCostIdr({
        product: prod,
        costLayers: consumed.updatedLayers,
        usdToIdrRate: state.settings.defaultExchangeRateUsdIdr,
      });

      const mov: StockMovement = {
        id: makeId('mov'),
        movementNumber: `GI-${Date.now().toString().slice(-6)}`,
        type: 'GOODS_ISSUE',
        referenceType: input.soId ? 'SO' : 'MANUAL',
        referenceId: input.soId,
        productId: prod.id,
        productSku: prod.sku,
        productName: prod.name,
        warehouseId: wh.id,
        warehouseName: wh.name,
        quantityDelta: -qty,
        beforeQty,
        afterQty,
        unitCost: prod.buyPrice,
        unitCostIdr: consumed.unitCogsIdr,
        totalCostIdr: consumed.totalCogsIdr,
        ...(consumed.resolvedBatchNumber ? { batchNumber: consumed.resolvedBatchNumber } : {}),
        ...(consumed.resolvedSerialNumber ? { serialNumber: consumed.resolvedSerialNumber } : {}),
        notes: sanitizeString(input.notes, 400) || 'Goods Issue Manual',
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
      };
      const updatedProd = {
        ...prod,
        warehouseStocks: updatedStocks,
        movingAvgCostIdr: nextAvg,
        updatedAt: now,
      };
      const stockAlerts: AppNotification[] = evaluateStockAlertNotifications({
        subjects: [
          {
            beforeProduct: prod,
            afterProduct: updatedProd,
            warehouseId: wh.id,
            warehouseName: wh.name,
          },
        ],
        existingNotifications: state.notifications,
        makeId,
        nowIso: now,
      });

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === prod.id ? updatedProd : p)),
        inventoryCostLayers: consumed.updatedLayers,
        stockMovements: [mov, ...prev.stockMovements],
        notifications:
          stockAlerts.length > 0 ? [...stockAlerts, ...prev.notifications] : prev.notifications,
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await recordStockMovementAtomicRpc({
            productId: prod.id,
            warehouseStocks: updatedStocks,
            movement: mov,
            companyId: activeCompanyId,
          });
          for (const layer of consumed.updatedLayers) {
            if (layer.productId === prod.id && layer.warehouseId === wh.id && layer.updatedAt === now) {
              await upsertInventoryCostLayerInSupabase(layer, activeCompanyId);
            }
          }
          for (const alert of stockAlerts) {
            try {
              await createImmutableRecord('notifications', alert.id, { ...alert }, activeCompanyId);
            } catch (notifErr) {
              logger.warn('[issueGoods] stock alert sync warning:', notifErr);
            }
          }
        } catch (err) {
          setState(prevSnapshot);
          toast.error(
            `Gagal menyimpan Goods Issue: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }
      await recordAudit(
        'Inventory',
        `Goods Issue ${prod.sku}`,
        prod.id,
        prod.sku,
        `-${qty} ${prod.uomCode} dari ${wh.code} (HPP @ ${consumed.unitCogsIdr.toLocaleString('id-ID')})`
      );
      toast.success(`Goods Issue ${qty} ${prod.uomCode} ${prod.sku} berhasil.`);
      return true;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      recordAudit,
      setState,
      state,
      state.inventoryCostLayers,
      state.notifications,
      state.products,
      state.settings.defaultExchangeRateUsdIdr,
      state.warehouses,
    ]
  );

  const transferStock = useCallback(
    async (input: {
      productId: string;
      fromWarehouseId: string;
      toWarehouseId: string;
      qty: number;
      notes: string;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'inventory:write')) {
        toast.error('Role Anda tidak memiliki izin mutasi stok.');
        return false;
      }
      if (input.fromWarehouseId === input.toWarehouseId) {
        toast.error('Gudang asal dan tujuan harus berbeda.');
        return false;
      }
      const prod = state.products.find((p) => p.id === input.productId);
      const fromWh = state.warehouses.find((w) => w.id === input.fromWarehouseId);
      const toWh = state.warehouses.find((w) => w.id === input.toWarehouseId);
      if (!prod || !fromWh || !toWh) return false;
      if (prod.isService) {
        toast.error('Item bertipe Service / Non-Stok tidak memiliki stok gudang untuk ditransfer.');
        return false;
      }

      const beforeFrom = prod.warehouseStocks[fromWh.id] ?? 0;
      const beforeTo = prod.warehouseStocks[toWh.id] ?? 0;
      const qty = Math.max(1, Number(input.qty));
      if (qty > beforeFrom) {
        toast.error(`Stok di ${fromWh.name} hanya ${beforeFrom} ${prod.uomCode}.`);
        return false;
      }

      const now = new Date().toISOString();
      const updatedStocks = {
        ...prod.warehouseStocks,
        [fromWh.id]: beforeFrom - qty,
        [toWh.id]: beforeTo + qty,
      };
      const mov: StockMovement = {
        id: makeId('mov'),
        movementNumber: `TRF-${Date.now().toString().slice(-6)}`,
        type: 'TRANSFER',
        referenceType: 'MANUAL',
        productId: prod.id,
        productSku: prod.sku,
        productName: prod.name,
        warehouseId: fromWh.id,
        warehouseName: fromWh.name,
        targetWarehouseId: toWh.id,
        targetWarehouseName: toWh.name,
        quantityDelta: -qty,
        beforeQty: beforeFrom,
        afterQty: beforeFrom - qty,
        notes: sanitizeString(input.notes, 400) || `Transfer ${fromWh.code} -> ${toWh.code}`,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
      };

      const updatedProd = { ...prod, warehouseStocks: updatedStocks, updatedAt: now };
      const stockAlerts: AppNotification[] = evaluateStockAlertNotifications({
        subjects: [
          {
            beforeProduct: prod,
            afterProduct: updatedProd,
            warehouseId: fromWh.id,
            warehouseName: fromWh.name,
          },
        ],
        existingNotifications: state.notifications,
        makeId,
        nowIso: now,
      });

      const prevTransferSnap = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === prod.id ? updatedProd : p)),
        stockMovements: [mov, ...prev.stockMovements],
        notifications:
          stockAlerts.length > 0 ? [...stockAlerts, ...prev.notifications] : prev.notifications,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await recordStockMovementAtomicRpc({
            productId: prod.id,
            warehouseStocks: updatedStocks,
            movement: mov,
            companyId: activeCompanyId,
          });
          for (const alert of stockAlerts) {
            try {
              await createImmutableRecord('notifications', alert.id, { ...alert }, activeCompanyId);
            } catch (notifErr) {
              logger.warn('[transferStock] stock alert sync warning:', notifErr);
            }
          }
        } catch (err) {
          setState(prevTransferSnap);
          toast.error(`Gagal transfer stok: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
          return false;
        }
      }
      await recordAudit(
        'Inventory',
        `Transfer ${prod.sku}`,
        prod.id,
        prod.sku,
        `${qty} ${prod.uomCode}: ${fromWh.code} -> ${toWh.code}`
      );
      toast.success(`Transfer ${qty} ${prod.uomCode} dari ${fromWh.code} ke ${toWh.code} berhasil.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state, state.notifications, state.products, state.warehouses]
  );

  const recordStockOpname = useCallback(
    async (input: {
      productId: string;
      warehouseId: string;
      countedQty: number;
      notes: string;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'inventory:write')) {
        toast.error('Role Anda tidak memiliki izin Stock Opname.');
        return false;
      }
      const prod = state.products.find((p) => p.id === input.productId);
      const wh = state.warehouses.find((w) => w.id === input.warehouseId);
      if (!prod || !wh) return false;
      if (prod.isService) {
        toast.error('Item bertipe Service / Non-Stok tidak memiliki stok untuk Stock Opname.');
        return false;
      }

      const beforeQty = prod.warehouseStocks[wh.id] ?? 0;
      const afterQty = Math.max(0, Number(input.countedQty) || 0);
      const delta = afterQty - beforeQty;
      const now = new Date().toISOString();
      const updatedStocks = { ...prod.warehouseStocks, [wh.id]: afterQty };

      const mov: StockMovement = {
        id: makeId('mov'),
        movementNumber: `OPN-${Date.now().toString().slice(-6)}`,
        type: 'STOCK_OPNAME',
        referenceType: 'OPNAME',
        productId: prod.id,
        productSku: prod.sku,
        productName: prod.name,
        warehouseId: wh.id,
        warehouseName: wh.name,
        quantityDelta: delta,
        beforeQty,
        afterQty,
        notes:
          sanitizeString(input.notes, 400) ||
          `Penyesuaian Stock Opname (${delta >= 0 ? '+' : ''}${delta})`,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
      };

      const updatedProd = { ...prod, warehouseStocks: updatedStocks, updatedAt: now };
      const stockAlerts: AppNotification[] = evaluateStockAlertNotifications({
        subjects: [
          {
            beforeProduct: prod,
            afterProduct: updatedProd,
            warehouseId: wh.id,
            warehouseName: wh.name,
          },
        ],
        existingNotifications: state.notifications,
        makeId,
        nowIso: now,
      });

      const prevOpnameSnap = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === prod.id ? updatedProd : p)),
        stockMovements: [mov, ...prev.stockMovements],
        notifications:
          stockAlerts.length > 0 ? [...stockAlerts, ...prev.notifications] : prev.notifications,
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await recordStockMovementAtomicRpc({
            productId: prod.id,
            warehouseStocks: updatedStocks,
            movement: mov,
            companyId: activeCompanyId,
          });
          for (const alert of stockAlerts) {
            try {
              await createImmutableRecord('notifications', alert.id, { ...alert }, activeCompanyId);
            } catch (notifErr) {
              logger.warn('[recordStockOpname] stock alert sync warning:', notifErr);
            }
          }
        } catch (err) {
          setState(prevOpnameSnap);
          toast.error(
            `Gagal menyimpan Stock Opname: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }
      await recordAudit(
        'Inventory',
        `Stock Opname ${prod.sku}`,
        prod.id,
        prod.sku,
        `${wh.code}: ${beforeQty} -> ${afterQty}`
      );
      toast.success(`Stock Opname ${prod.sku} di ${wh.code} diperbarui.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state, state.notifications, state.products, state.warehouses]
  );

  const saveInventoryBatch = useCallback(
    async (input: {
      id?: string;
      isNew: boolean;
      productId: string;
      warehouseId: string;
      batchNumber: string;
      serialNumber?: string;
      qty: number;
      warrantyUntil?: string;
      expiryDate?: string;
      status: InventoryBatchStatus;
      notes?: string;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'inventory:write')) {
        toast.error('Role Anda tidak memiliki izin mengelola Batch / Serial.');
        return false;
      }
      const prod = state.products.find((p) => p.id === input.productId);
      const wh = state.warehouses.find((w) => w.id === input.warehouseId);
      const cleanBatch = sanitizeString(input.batchNumber, 64);
      if (!prod || !wh || cleanBatch.length < 2) {
        toast.error('Produk, Gudang, dan Nomor Batch (min 2 karakter) wajib diisi.');
        return false;
      }
      const now = new Date().toISOString();
      const batId = input.isNew ? makeId('bat') : input.id || makeId('bat');
      const existing = state.inventoryBatches.find((b) => b.id === batId);
      const batch: InventoryBatch = {
        id: batId,
        productId: prod.id,
        productSku: prod.sku,
        productName: prod.name,
        warehouseId: wh.id,
        warehouseName: wh.name,
        batchNumber: cleanBatch,
        ...(input.serialNumber ? { serialNumber: sanitizeString(input.serialNumber, 80) } : {}),
        qty: Math.max(0, Number(input.qty) || 0),
        ...(input.warrantyUntil ? { warrantyUntil: sanitizeString(input.warrantyUntil, 32) } : {}),
        ...(input.expiryDate ? { expiryDate: sanitizeString(input.expiryDate, 32) } : {}),
        status: input.status,
        ...(input.notes ? { notes: sanitizeString(input.notes, 400) } : {}),
        createdBy: existing?.createdBy || currentUser.uid,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      const prevBatches = state.inventoryBatches;
      setState((prev) => ({
        ...prev,
        inventoryBatches: input.isNew
          ? [batch, ...prev.inventoryBatches]
          : prev.inventoryBatches.map((b) => (b.id === batId ? { ...b, ...batch } : b)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('inventoryBatches', batId, { ...batch }, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, inventoryBatches: prevBatches }));
          toast.error(
            `Gagal menyimpan batch ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      await recordAudit('Inventory', `Simpan Batch ${cleanBatch}`, batId, prod.sku);
      toast.success(`Batch ${cleanBatch} (${prod.sku}) tersimpan.`);
      return true;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      recordAudit,
      setState,
      state.inventoryBatches,
      state.products,
      state.warehouses,
    ]
  );

  const deleteInventoryBatch = useCallback(
    async (batchId: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus catatan batch.');
        return;
      }
      const target = state.inventoryBatches.find((b) => b.id === batchId);
      if (!target) return;
      const prevBatches = state.inventoryBatches;
      setState((prev) => ({
        ...prev,
        inventoryBatches: prev.inventoryBatches.filter((b) => b.id !== batchId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('inventoryBatches', batchId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, inventoryBatches: prevBatches }));
          toast.error(
            `Gagal menghapus batch di database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return;
        }
      }
      await recordAudit('Inventory', `Hapus Batch ${target.batchNumber}`, batchId, target.batchNumber);
      toast.success(`Batch ${target.batchNumber} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.inventoryBatches]
  );

  const deleteStockMovement = useCallback(
    async (movementId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus riwayat mutasi stok.');
        return false;
      }
      const target = state.stockMovements.find((m) => m.id === movementId);
      if (!target) return false;
      const prevMovements = state.stockMovements;
      setState((prev) => ({
        ...prev,
        stockMovements: prev.stockMovements.filter((m) => m.id !== movementId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('stockMovements', movementId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, stockMovements: prevMovements }));
          toast.error(
            `Gagal menghapus mutasi stok dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      await recordAudit(
        'Inventory',
        `Hapus Riwayat Stok ${target.referenceNumber || target.productName}`,
        movementId,
        target.productName
      );
      toast.success(`Riwayat mutasi stok (${target.productName}) dihapus permanen.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.stockMovements]
  );

  const bulkDeleteStockMovements = useCallback(
    (ids: string[]) =>
      bulkDeleteFlatCollection('stockMovements', 'stockMovements', ids, 'Inventory', 'Riwayat Mutasi Stok'),
    [bulkDeleteFlatCollection]
  );

  const bulkDeleteInventoryBatches = useCallback(
    (ids: string[]) =>
      bulkDeleteFlatCollection('inventoryBatches', 'inventoryBatches', ids, 'Inventory', 'Batch / Serial'),
    [bulkDeleteFlatCollection]
  );

  return {
    issueGoods,
    transferStock,
    recordStockOpname,
    saveInventoryBatch,
    deleteInventoryBatch,
    deleteStockMovement,
    updateProductValuationMethod,
    bulkDeleteStockMovements,
    bulkDeleteInventoryBatches,
  };
}
