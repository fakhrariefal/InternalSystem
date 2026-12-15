import { useCallback } from 'react';
import { toast } from 'sonner';
import {
  allocateLandedCostProportionally,
  applyLandedCostToLayers,
  buildAutoJournalPreviewForLandedCost,
  calculateMrpRecommendations,
  calculateOrderTotals,
  canDeleteDocumentSafely,
  canTransitionPoStatus,
  computeBalancedIdrSplit,
  computeChangedFieldsDiff,
  convertToIdr,
  createCostLayerFromGrpoItem,
  DEFAULT_MANAGER_APPROVAL_LIMIT_IDR,
  evaluatePurchaseOrderApprovalNeeds,
  findSeededDummyOrderTargets,
  getEffectiveTaxRatePercent,
  isDateInClosedPeriod,
  isServiceOrderItem,
  recalculateProductMovingAvgCostIdr,
  requiresDirectorApproval,
  sanitizeString,
  splitOrderSubtotalByService,
  validateBalancedJournalLines,
  validateSupplierForPurchaseOrder,
} from '../../models/erpLogic';
import {
  buildPoCreatedNotification,
  buildPoTransitionNotification,
  PO_INFO_ROLES,
} from '../../models/notificationModel';
import {
  buildNextSequentialDocNumber,
  ensureMandatoryPoTermsNote,
  getDefaultPoDeliveryLocation,
  getDefaultPoIncoterm,
  getDefaultRfqOpeningText,
  mapSupplierToPaymentTerm,
} from '../../models/orderTerms';
import { hasPermission } from '../../models/rbac';
import { createInitialSeedState } from '../../models/seedData';
import { remapSeedStateForCompany } from '../../models/seedRemapper';
import {
  BLUEPRINT_CONSTRAINTS,
  type AccountingInvoice,
  type AppNotification,
  type ApprovalRequest,
  type CurrencyCode,
  type DocumentApprovalStatus,
  type GoodsReceipt,
  type GoodsReceiptItem,
  type InventoryCostLayer,
  type JournalEntry,
  type LandedCost,
  type LandedCostAllocationMethod,
  type LandedCostChargeLine,
  type LandedCostCreditAccountType,
  type MrpRecommendationItem,
  type MrpSupplierPoGroup,
  type OrderItem,
  type PoStatus,
  type PurchaseOrder,
  type StockMovement,
  type VendorRfq,
  type VendorRfqQuote,
} from '../../models/types';
import {
  appendPoLog,
  createImmutableRecord,
  createMrpDraftPurchaseOrdersRpc,
  deletePurchaseOrdersWithLogs,
  deleteSupabaseRecord,
  fetchMrpRecommendationsRpc,
  recordStockMovementAtomicRpc,
  saveAndPostLandedCostRpc,
  saveSupabaseRecord,
  uploadPartnerDocument,
  upsertApprovalRequestInSupabase,
  upsertInventoryCostLayerInSupabase,
} from '../../services/supabaseService';
import type { DomainControllerDeps } from './controllerTypes';

export function useProcurementController(deps: DomainControllerDeps) {
  const {
    activeCompanyId,
    authMode,
    buildResolvedJournalEntry,
    bulkDeleteFlatCollection,
    currentUser,
    ensureSeedLocked,
    makeId,
    recordAudit,
    setState,
    state,
  } = deps;

  const createPurchaseOrder = useCallback(
    async (input: {
      supplierId: string;
      warehouseId: string;
      currency: CurrencyCode;
      expectedDate: string;
      notes: string;
      paymentTerm?: string;
      paymentTermCustom?: string;
      incoterm?: string;
      deliveryLocation?: string;
      termsAndConditions?: string;
      items: Array<{
        productId: string;
        qty: number;
        unitPrice: number;
        isService?: boolean;
        productName?: string;
        sku?: string;
        uomCode?: string;
      }>;
      submitImmediately?: boolean;
      attachmentFile?: File | null;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'po:create')) {
        toast.error('Role Anda tidak memiliki izin membuat Purchase Order.');
        return false;
      }
      if (input.items.length === 0 || input.items.length > BLUEPRINT_CONSTRAINTS.MAX_ORDER_ITEMS) {
        toast.error('PO harus memiliki 1-50 item.');
        return false;
      }
      const supplier =
        state.suppliers.find((s) => s.id === input.supplierId) || state.suppliers[0];
      const warehouse =
        state.warehouses.find((w) => w.id === input.warehouseId) || state.warehouses[0];
      if (!supplier || !warehouse) {
        toast.error('Supplier atau gudang tujuan belum tersedia di sistem.');
        return false;
      }

      const orderItems: OrderItem[] = [];
      const incomingItems =
        input.items.length > 0
          ? input.items
          : state.products[0]
          ? [
              {
                productId: state.products[0].id,
                qty: 10,
                unitPrice: state.products[0].buyPrice || 100000,
              },
            ]
          : [];

      for (const it of incomingItems) {
        const prod =
          state.products.find((p) => p.id === it.productId) ||
          (!it.isService && state.products.length > 0 ? state.products[0] : undefined);
        if (!prod && !it.isService) continue;
        const isService = Boolean(it.isService || prod?.isService);
        const manualName = sanitizeString(it.productName, 180).trim();
        if (!prod && isService && !manualName) {
          toast.error('Tuliskan nama / keterangan jasa pada baris Service.');
          return false;
        }
        const rawQty = Number(it.qty);
        if (!Number.isFinite(rawQty) || rawQty < 1) {
          toast.error('Qty setiap item/jasa harus minimal 1.');
          return false;
        }
        const qty = Math.round(rawQty);
        const price = Math.max(0, Number(it.unitPrice) || 0);
        orderItems.push({
          productId: prod?.id || sanitizeString(it.productId, 128) || makeId('svc'),
          sku: prod?.sku || sanitizeString(it.sku, 40) || 'SRV-MANUAL',
          productName: prod?.name || manualName || 'Item Pembelian',
          uomCode: prod?.uomCode || sanitizeString(it.uomCode, 16) || 'PCS',
          qty,
          fulfilledQty: 0,
          unitPrice: price,
          lineTotal: Math.round(qty * price * 100) / 100,
          ...(isService ? { isService: true } : {}),
        });
      }
      if (orderItems.length === 0) {
        toast.error('Minimal 1 item valid harus dipilih.');
        return false;
      }

      const vendorDefaultTerm = mapSupplierToPaymentTerm(supplier);
      const paymentTerm =
        sanitizeString(input.paymentTerm || vendorDefaultTerm.paymentTerm, 80) || 'TOP 30 Hari Kalender';
      const paymentTermCustom =
        paymentTerm === 'Custom'
          ? sanitizeString(input.paymentTermCustom || vendorDefaultTerm.paymentTermCustom, 120) ||
            'TOP 30 Hari Kalender'
          : '';
      const incoterm =
        sanitizeString(input.incoterm || getDefaultPoIncoterm(supplier), 80) ||
        'DDP - Franco Lokasi Pembeli';
      const deliveryLocation = sanitizeString(
        input.deliveryLocation ||
          getDefaultPoDeliveryLocation(incoterm, supplier, warehouse, state.settings) ||
          warehouse.name ||
          'Gudang Penerima',
        300
      );
      const termsAndConditions = sanitizeString(
        ensureMandatoryPoTermsNote(input.termsAndConditions),
        2000
      );

      const totals = calculateOrderTotals(orderItems, getEffectiveTaxRatePercent(state.settings));
      const totalAmountIdr = convertToIdr(
        totals.totalAmount,
        input.currency,
        state.settings.defaultExchangeRateUsdIdr
      );
      const supCheck = validateSupplierForPurchaseOrder({
        supplier,
        totalAmountIdr,
      });
      if (!supCheck.allowed) {
        toast.error(supCheck.reason || 'Supplier belum terverifikasi untuk transaksi ini.');
        return false;
      }

      const attachmentUrls: string[] = [];
      if (input.attachmentFile) {
        try {
          const uploaded = await uploadPartnerDocument(
            input.attachmentFile,
            authMode === 'supabase' ? 'supabase' : 'preview',
            'po-documents',
            activeCompanyId
          );
          attachmentUrls.push(uploaded.url);
        } catch (uploadErr) {
          toast.error(
            uploadErr instanceof Error
              ? uploadErr.message
              : 'Gagal mengunggah dokumen pendukung PO.'
          );
          return false;
        }
      }

      const now = new Date().toISOString();
      const poId = makeId('po');
      const poNumber = buildNextSequentialDocNumber(
        'PO-2026-',
        state.purchaseOrders.map((p) => p.poNumber),
        92
      );
      const status: PoStatus = input.submitImmediately ? 'Submitted' : 'Draft';
      const poApprovalEval = evaluatePurchaseOrderApprovalNeeds({
        poTotalIdr: totalAmountIdr,
        managerLimitIdr:
          state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR,
        rules: state.approvalRules,
      });
      const approvalTierRequired: 'Manager' | 'Direktur' = poApprovalEval.requiredApproverRole;
      const approvalRequestId = input.submitImmediately ? makeId('apr') : undefined;
      const approvalStatus: DocumentApprovalStatus = input.submitImmediately
        ? 'Pending Approval'
        : 'Not Required';

      const newApprovalReq: ApprovalRequest | null = input.submitImmediately
        ? {
            id: approvalRequestId!,
            requestNumber: buildNextSequentialDocNumber(
              'APR-2026-',
              state.approvalRequests.map((r) => r.requestNumber),
              4
            ),
            documentType: 'PURCHASE_ORDER',
            documentId: poId,
            documentNumber: poNumber,
            counterpartyId: supplier.id,
            counterpartyName: supplier.name,
            currency: input.currency,
            documentAmount: totals.totalAmount,
            documentAmountIdr: totalAmountIdr,
            triggerReasons:
              poApprovalEval.triggerReasons.length > 0
                ? poApprovalEval.triggerReasons
                : ['PO_AMOUNT_THRESHOLD'],
            triggerSummary: poApprovalEval.triggerSummary,
            maxDiscountPercent: 0,
            customerCreditLimitIdr: 0,
            customerOpenArIdr: 0,
            customerOverdueArIdr: 0,
            status: 'Pending',
            requiredApproverRole: approvalTierRequired,
            requestedBy: currentUser.uid,
            requestedByName: currentUser.displayName,
            requestedByRole: currentUser.role,
            requestedAt: now,
            createdAt: now,
            updatedAt: now,
          }
        : null;

      const poNotif: AppNotification = buildPoCreatedNotification({
        id: makeId('ntf'),
        poNumber,
        supplierName: supplier.name,
        totalAmountIdr,
        status,
        requiredApproverRole: approvalTierRequired,
        actorName: currentUser.displayName,
        createdAt: now,
      });

      const initialLog = {
        id: makeId('log'),
        action: input.submitImmediately ? 'PO Dibuat & Diajukan Approval' : 'PO Dibuat (Draft)',
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        timestamp: now,
      };

      const newPo: PurchaseOrder = {
        id: poId,
        poNumber,
        supplierId: supplier.id,
        supplierName: supplier.name,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        currency: input.currency,
        exchangeRate: state.settings.defaultExchangeRateUsdIdr,
        status,
        items: orderItems,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        expectedDate:
          input.expectedDate || new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
        notes: sanitizeString(input.notes, BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH),
        paymentTerm,
        ...(paymentTermCustom ? { paymentTermCustom } : {}),
        incoterm,
        deliveryLocation,
        termsAndConditions,
        attachmentUrls,
        approvalTierRequired,
        approvalStatus,
        ...(approvalRequestId ? { approvalRequestId } : {}),
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
        logs: [initialLog],
      };

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          const poDoc = { ...newPo };
          delete (poDoc as Record<string, unknown>).logs;
          await saveSupabaseRecord('purchaseOrders', poId, poDoc, true, activeCompanyId);
          try {
            await appendPoLog(poId, initialLog, activeCompanyId);
          } catch (logErr) {
            console.warn('[PO log insert warning]', logErr);
          }
          if (newApprovalReq) {
            await upsertApprovalRequestInSupabase(newApprovalReq, activeCompanyId);
          }
          await createImmutableRecord(
            'notifications',
            poNotif.id,
            { ...poNotif },
            activeCompanyId
          );
        } catch (dbErr) {
          console.error('[PO save error]', dbErr);
          toast.error(
            `Gagal menyimpan PO ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      setState((prev) => ({
        ...prev,
        purchaseOrders: prev.purchaseOrders.some((p) => p.id === poId)
          ? prev.purchaseOrders
          : [newPo, ...prev.purchaseOrders],
        approvalRequests: newApprovalReq
          ? [newApprovalReq, ...prev.approvalRequests]
          : prev.approvalRequests,
        notifications: [poNotif, ...prev.notifications],
      }));
      try {
        await recordAudit('Procurement', `Buat ${poNumber}`, poId, poNumber, `Status: ${status}`, {
          tableName: 'purchase_orders',
          recordId: poId,
          changedFields: computeChangedFieldsDiff(
            null,
            {
              poNumber,
              status,
              approvalStatus,
              totalAmount: totals.totalAmount,
              currency: input.currency,
            },
            ['poNumber', 'status', 'approvalStatus', 'totalAmount', 'currency']
          ),
        });
      } catch (audErr) {
        console.warn('[Audit log warning]', audErr);
      }
      toast.success(`${poNumber} berhasil dibuat (${status}).`);
      return true;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      recordAudit,
      setState,
      state.approvalRequests,
      state.approvalRules,
      state.products,
      state.purchaseOrders,
      state.settings,
      state.suppliers,
      state.warehouses,
    ]
  );

  const transitionPurchaseOrder = useCallback(
    async (poId: string, nextStatus: PoStatus, note?: string) => {
      if (!currentUser) return;
      const po = state.purchaseOrders.find((p) => p.id === poId);
      if (!po) return;

      const poTotalIdr = convertToIdr(
        po.totalAmount,
        po.currency,
        po.exchangeRate || state.settings.defaultExchangeRateUsdIdr
      );
      const needsDirector =
        po.approvalTierRequired === 'Direktur' ||
        requiresDirectorApproval(
          poTotalIdr,
          state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR
        );

      if (nextStatus === 'Approved by Manager') {
        if (!hasPermission(currentUser.role, 'po:approve')) {
          toast.error('Hanya Manager atau Direktur yang dapat menyetujui PO.');
          return;
        }
        if (needsDirector && !hasPermission(currentUser.role, 'director:approve')) {
          toast.error(
            `PO senilai ${poTotalIdr.toLocaleString('id-ID')} IDR melebihi batas otoritas Manager. Memerlukan persetujuan Direktur.`
          );
          return;
        }
      }
      if (nextStatus === 'Closed' && !hasPermission(currentUser.role, 'po:close')) {
        toast.error('Role Anda tidak memiliki izin menutup PO.');
        return;
      }
      if (
        ['Submitted', 'Ordered', 'Cancelled'].includes(nextStatus) &&
        !hasPermission(currentUser.role, 'po:create') &&
        !hasPermission(currentUser.role, 'po:approve')
      ) {
        toast.error('Akses ditolak untuk mengubah status PO.');
        return;
      }
      if (!canTransitionPoStatus(po.status, nextStatus)) {
        toast.error(`Transisi status dari ${po.status} ke ${nextStatus} tidak valid.`);
        return;
      }
      if (['Submitted', 'Approved by Manager', 'Ordered'].includes(nextStatus)) {
        const supplier = state.suppliers.find((s) => s.id === po.supplierId);
        if (supplier) {
          const supCheck = validateSupplierForPurchaseOrder({
            supplier,
            totalAmountIdr: poTotalIdr,
          });
          if (!supCheck.allowed) {
            toast.error(supCheck.reason || 'Supplier belum memenuhi syarat verifikasi Admin.');
            return;
          }
        }
      }

      const now = new Date().toISOString();
      const isDirectCompletion = nextStatus === 'Closed' || nextStatus === 'Fully Received';
      if (isDirectCompletion) {
        const lockCheck = isDateInClosedPeriod(now.slice(0, 10), state.periodClosings, state.accountingPeriods);
        if (lockCheck.locked) {
          toast.error(
            `Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Tidak dapat memposting GR/AP otomatis.`
          );
          return;
        }
      }

      const approvedBy = nextStatus === 'Approved by Manager' ? currentUser.uid : po.approvedBy;
      const directorApprovedBy =
        nextStatus === 'Approved by Manager' && needsDirector
          ? currentUser.uid
          : po.directorApprovedBy;

      const updatedProductsMap: Record<string, Record<string, number>> = {};
      const newMovements: StockMovement[] = [];
      let updatedItems = po.items;
      let autoFulfilledCount = 0;

      if (isDirectCompletion) {
        const workingStocks: Record<string, Record<string, number>> = {};
        updatedItems = po.items.map((item, idx) => {
          const remaining = Math.max(0, Number(item.qty || 0) - Number(item.fulfilledQty || 0));
          if (remaining <= 0) return item;
          autoFulfilledCount += 1;
          const prod = state.products.find((p) => p.id === item.productId);
          const isService = Boolean(item.isService || prod?.isService);
          if (!isService && prod) {
            const baseStocks = workingStocks[prod.id] || { ...prod.warehouseStocks };
            const beforeQty = baseStocks[po.warehouseId] ?? 0;
            const afterQty = beforeQty + remaining;
            workingStocks[prod.id] = {
              ...baseStocks,
              [po.warehouseId]: afterQty,
            };
            updatedProductsMap[prod.id] = workingStocks[prod.id];
            newMovements.push({
              id: makeId('mov'),
              movementNumber: `GR-${Date.now().toString().slice(-6)}-${idx + 1}`,
              type: 'GOODS_RECEIPT',
              referenceType: 'PO',
              referenceId: po.id,
              referenceNumber: po.poNumber,
              productId: prod.id,
              productSku: prod.sku,
              productName: prod.name,
              warehouseId: po.warehouseId,
              warehouseName: po.warehouseName,
              quantityDelta: remaining,
              beforeQty,
              afterQty,
              unitCost: item.unitPrice,
              notes: `Auto Goods Receipt (${nextStatus}) dari ${po.poNumber}`,
              createdBy: currentUser.uid,
              createdByName: currentUser.displayName,
              createdAt: now,
            });
          }
          return {
            ...item,
            fulfilledQty: item.qty,
          };
        });
      }

      const logEntry = {
        id: makeId('log'),
        action:
          nextStatus === 'Approved by Manager' && needsDirector
            ? 'Disetujui Direktur (Tier High-Value)'
            : autoFulfilledCount > 0
            ? `Status diubah ke ${nextStatus} (Auto-Fulfill ${autoFulfilledCount} item)`
            : `Status diubah ke ${nextStatus}`,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        note: note ? sanitizeString(note, 400) : undefined,
        timestamp: now,
      };

      const existingAp = state.invoices.find(
        (inv) => inv.referenceOrderId === po.id && inv.ledgerType === 'AP'
      );
      let newApInvoice: AccountingInvoice | null = null;
      let autoJournal: JournalEntry | null = null;

      if (!existingAp && isDirectCompletion) {
        const supplier = state.suppliers.find((s) => s.id === po.supplierId);
        const subtotal = po.subtotal ?? 0;
        const totalAmount = po.totalAmount ?? 0;
        const dueDate = new Date(Date.now() + (supplier?.paymentTermDays ?? 30) * 86400000)
          .toISOString()
          .slice(0, 10);

        newApInvoice = {
          id: makeId('inv_ap'),
          invoiceNumber: `INV-AP-${Date.now().toString().slice(-6)}`,
          ledgerType: 'AP',
          counterpartyId: po.supplierId,
          counterpartyName: po.supplierName,
          referenceOrderId: po.id,
          referenceOrderNumber: po.poNumber,
          currency: po.currency,
          exchangeRate: po.exchangeRate || state.settings.defaultExchangeRateUsdIdr,
          totalAmount,
          paidAmount: 0,
          balanceDue: totalAmount,
          status: 'UNPAID',
          issueDate: now.slice(0, 10),
          dueDate,
          createdBy: currentUser.uid,
          createdAt: now,
          updatedAt: now,
          payments: [],
        };

        const fxRate = po.exchangeRate || state.settings.defaultExchangeRateUsdIdr;
        const { stockSubtotal, serviceSubtotal } = splitOrderSubtotalByService(
          updatedItems,
          state.products
        );
        const {
          taxIdr,
          totalIdr: totalApIdr,
          stockSubtotalIdr,
          serviceSubtotalIdr,
        } = computeBalancedIdrSplit(
          subtotal,
          totalAmount,
          po.currency,
          fxRate,
          stockSubtotal,
          serviceSubtotal
        );
        const serviceNames = updatedItems
          .filter((it) => isServiceOrderItem(it, state.products))
          .map((it) => it.productName)
          .filter(Boolean);

        autoJournal = buildResolvedJournalEntry({
          entryDate: now.slice(0, 10),
          journalType: 'Pembelian (AP)',
          referenceType: 'INVOICE_AP',
          referenceId: newApInvoice.id,
          referenceNumber: newApInvoice.invoiceNumber,
          description: `Closing / PO Received ${po.poNumber} — ${po.supplierName || 'Supplier'}`,
          rawLines: [
            {
              preferredAccountId: 'coa_1301',
              fallbackCode: '1301',
              fallbackName: 'Persediaan Barang Dagang',
              debitIdr: stockSubtotalIdr,
              creditIdr: 0,
              memo: `Persediaan PO ${po.poNumber}`,
            },
            {
              preferredAccountId: 'coa_6103',
              fallbackCode: '6103',
              fallbackName: 'Beban Ekspedisi & Pengiriman',
              debitIdr: serviceSubtotalIdr,
              creditIdr: 0,
              memo:
                serviceNames.length > 0
                  ? `${serviceNames.join(', ')} (${po.poNumber})`
                  : `Beban Jasa / Non-Stok (${po.poNumber})`,
            },
            ...(taxIdr > 0
              ? [
                  {
                    preferredAccountId: 'coa_1401',
                    fallbackCode: '1401',
                    fallbackName: 'PPN Masukan',
                    debitIdr: taxIdr,
                    creditIdr: 0,
                    memo: `PPN Masukan ${newApInvoice.invoiceNumber}`,
                  },
                ]
              : []),
            {
              preferredAccountId: 'coa_2101',
              fallbackCode: '2101',
              fallbackName: 'Hutang Usaha (AP)',
              debitIdr: 0,
              creditIdr: totalApIdr,
              memo: `Hutang ${po.supplierName || ''}`,
            },
          ],
        });
      }

      const linkedReq = po.approvalRequestId
        ? state.approvalRequests.find((r) => r.id === po.approvalRequestId && r.status === 'Pending')
        : state.approvalRequests.find(
            (r) =>
              r.documentType === 'PURCHASE_ORDER' &&
              r.documentId === po.id &&
              r.status === 'Pending'
          );

      const poApprovalEval =
        nextStatus === 'Submitted' && !linkedReq
          ? evaluatePurchaseOrderApprovalNeeds({
              poTotalIdr,
              managerLimitIdr:
                state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR,
              rules: state.approvalRules,
            })
          : null;
      const resolvedTierRequired: 'Manager' | 'Direktur' =
        po.approvalTierRequired || (needsDirector ? 'Direktur' : 'Manager');

      const submittedApprovalReq: ApprovalRequest | null =
        nextStatus === 'Submitted' && !linkedReq
          ? {
              id: makeId('apr'),
              requestNumber: buildNextSequentialDocNumber(
                'APR-2026-',
                state.approvalRequests.map((r) => r.requestNumber),
                4
              ),
              documentType: 'PURCHASE_ORDER',
              documentId: po.id,
              documentNumber: po.poNumber,
              counterpartyId: po.supplierId,
              counterpartyName: po.supplierName,
              currency: po.currency,
              documentAmount: po.totalAmount,
              documentAmountIdr: poTotalIdr,
              triggerReasons:
                poApprovalEval && poApprovalEval.triggerReasons.length > 0
                  ? poApprovalEval.triggerReasons
                  : ['PO_AMOUNT_THRESHOLD'],
              triggerSummary:
                poApprovalEval?.triggerSummary ||
                (resolvedTierRequired === 'Direktur'
                  ? `Pengajuan PO ${po.poNumber} memerlukan approval Direktur`
                  : `Pengajuan PO ${po.poNumber} memerlukan approval Manager`),
              maxDiscountPercent: 0,
              customerCreditLimitIdr: 0,
              customerOpenArIdr: 0,
              customerOverdueArIdr: 0,
              status: 'Pending',
              requiredApproverRole: resolvedTierRequired,
              requestedBy: currentUser.uid,
              requestedByName: currentUser.displayName,
              requestedByRole: currentUser.role,
              requestedAt: now,
              createdAt: now,
              updatedAt: now,
            }
          : null;

      const nextApprovalStatus: DocumentApprovalStatus | undefined =
        nextStatus === 'Submitted'
          ? 'Pending Approval'
          : nextStatus === 'Approved by Manager'
            ? 'Approved'
            : nextStatus === 'Cancelled' && linkedReq
              ? 'Rejected'
              : po.approvalStatus;

      const transitionNotif = buildPoTransitionNotification({
        id: makeId('ntf'),
        poNumber: po.poNumber,
        supplierName: po.supplierName,
        warehouseName: po.warehouseName,
        totalAmountIdr: poTotalIdr,
        nextStatus,
        requiredApproverRole: resolvedTierRequired,
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        note,
        apInvoiceNumber: newApInvoice?.invoiceNumber,
        createdAt: now,
      });

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          updatedProductsMap[p.id] ? { ...p, warehouseStocks: updatedProductsMap[p.id], updatedAt: now } : p
        ),
        purchaseOrders: prev.purchaseOrders.map((p) =>
          p.id === poId
            ? {
                ...p,
                items: updatedItems,
                status: nextStatus,
                approvedBy,
                ...(submittedApprovalReq ? { approvalRequestId: submittedApprovalReq.id } : {}),
                ...(nextApprovalStatus ? { approvalStatus: nextApprovalStatus } : {}),
                ...(directorApprovedBy ? { directorApprovedBy } : {}),
                updatedAt: now,
                logs: [...(p.logs || []), logEntry],
              }
            : p
        ),
        approvalRequests: submittedApprovalReq
          ? [submittedApprovalReq, ...prev.approvalRequests]
          : linkedReq && (nextStatus === 'Approved by Manager' || nextStatus === 'Cancelled')
            ? prev.approvalRequests.map((r) =>
                r.id === linkedReq.id
                  ? {
                      ...r,
                      status: nextStatus === 'Approved by Manager' ? 'Approved' : 'Rejected',
                      decidedBy: currentUser.uid,
                      decidedByName: currentUser.displayName,
                      decidedByRole: currentUser.role,
                      decidedAt: now,
                      decisionNotes: note || `Diproses melalui status PO -> ${nextStatus}`,
                      updatedAt: now,
                    }
                  : r
              )
            : prev.approvalRequests,
        stockMovements:
          newMovements.length > 0 ? [...newMovements, ...prev.stockMovements] : prev.stockMovements,
        invoices: newApInvoice ? [newApInvoice, ...prev.invoices] : prev.invoices,
        journalEntries: autoJournal ? [autoJournal, ...prev.journalEntries] : prev.journalEntries,
        notifications: transitionNotif
          ? [transitionNotif, ...prev.notifications]
          : prev.notifications,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          for (const mov of newMovements) {
            const prodStocks = updatedProductsMap[mov.productId];
            try {
              await recordStockMovementAtomicRpc({
                productId: mov.productId,
                warehouseStocks: prodStocks || {},
                movement: mov,
                companyId: activeCompanyId,
              });
            } catch (movErr) {
              console.warn('[updatePoStatus: stock movement fallback]:', movErr);
              if (prodStocks) {
                await saveSupabaseRecord('products', mov.productId, { warehouseStocks: prodStocks }, false, activeCompanyId);
              }
            }
          }
          for (const [pid, stocks] of Object.entries(updatedProductsMap)) {
            try {
              await saveSupabaseRecord('products', pid, { warehouseStocks: stocks }, false, activeCompanyId);
            } catch (pErr) {
              console.warn('[updatePoStatus: product stocks sync warning]:', pErr);
            }
          }
          await saveSupabaseRecord(
            'purchaseOrders',
            poId,
            {
              items: updatedItems,
              status: nextStatus,
              approvedBy,
              ...(directorApprovedBy ? { directorApprovedBy } : {}),
            },
            false,
            activeCompanyId
          );
          await appendPoLog(poId, logEntry, activeCompanyId);
          if (submittedApprovalReq) {
            await upsertApprovalRequestInSupabase(submittedApprovalReq, activeCompanyId);
          } else if (linkedReq && (nextStatus === 'Approved by Manager' || nextStatus === 'Cancelled')) {
            await upsertApprovalRequestInSupabase(
              {
                ...linkedReq,
                status: nextStatus === 'Approved by Manager' ? 'Approved' : 'Rejected',
                decidedBy: currentUser.uid,
                decidedByName: currentUser.displayName,
                decidedByRole: currentUser.role,
                decidedAt: now,
                decisionNotes: note || `Diproses melalui status PO -> ${nextStatus}`,
                updatedAt: now,
              },
              activeCompanyId
            );
          }
          if (newApInvoice) {
            const invPayload = { ...newApInvoice };
            delete (invPayload as Record<string, unknown>).payments;
            await saveSupabaseRecord('invoices', newApInvoice.id, invPayload, true, activeCompanyId);
          }
          if (autoJournal) {
            await saveSupabaseRecord('journalEntries', autoJournal.id, { ...autoJournal }, true, activeCompanyId);
          }
          if (transitionNotif) {
            await createImmutableRecord(
              'notifications',
              transitionNotif.id,
              { ...transitionNotif },
              activeCompanyId
            );
          }
        } catch (dbErr) {
          console.error('[PO transition error]', dbErr);
          setState(prevSnapshot);
          toast.error(
            `Gagal menyinkronkan perubahan PO ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return;
        }
      }
      await recordAudit(
        'Procurement',
        `${po.poNumber} -> ${nextStatus}`,
        poId,
        po.poNumber,
        autoFulfilledCount > 0 ? `Auto-fulfill ${autoFulfilledCount} item & sinkron GR/AP/GL` : undefined,
        {
          tableName: 'purchase_orders',
          recordId: poId,
          changedFields: computeChangedFieldsDiff(
            { status: po.status, approvedBy: po.approvedBy, approvalStatus: po.approvalStatus },
            { status: nextStatus, approvedBy, approvalStatus: nextApprovalStatus },
            ['status', 'approvedBy', 'approvalStatus']
          ),
        }
      );
      toast.success(
        newApInvoice
          ? `${po.poNumber} diperbarui ke ${nextStatus}. ${newMovements.length > 0 ? 'Stok, GR, ' : ''}AP (${newApInvoice.invoiceNumber}) & Jurnal GL tercatat otomatis.`
          : `${po.poNumber} diperbarui ke ${nextStatus}.`
      );
    },
    [
      activeCompanyId,
      authMode,
      buildResolvedJournalEntry,
      currentUser,
      makeId,
      recordAudit,
      setState,
      state,
      state.accountingPeriods,
      state.approvalRequests,
      state.approvalRules,
      state.invoices,
      state.periodClosings,
      state.products,
      state.purchaseOrders,
      state.settings.defaultExchangeRateUsdIdr,
      state.settings.managerApprovalLimitIdr,
      state.suppliers,
    ]
  );

  const deletePurchaseOrder = useCallback(
    async (poId: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus Purchase Order.');
        return;
      }
      const target = state.purchaseOrders.find((p) => p.id === poId);
      if (!target) return;
      const deleteCheck = canDeleteDocumentSafely({
        docLabel: target.poNumber,
        status: target.status,
        fulfilledQtyTotal: target.items.reduce((s, it) => s + (Number(it.fulfilledQty) || 0), 0),
      });
      if (!deleteCheck.allowed) {
        toast.error(`${target.poNumber}: ${deleteCheck.reason}`);
        return;
      }
      const prevSnap = state.purchaseOrders;
      setState((prev) => ({
        ...prev,
        purchaseOrders: prev.purchaseOrders.filter((p) => p.id !== poId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deletePurchaseOrdersWithLogs([poId], activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, purchaseOrders: prevSnap }));
          toast.error(
            `Gagal menghapus Purchase Order: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return;
        }
      }
      await ensureSeedLocked();
      await recordAudit(
        'Procurement',
        `Hapus ${target.poNumber}`,
        poId,
        target.poNumber,
        target.supplierName,
        {
          tableName: 'purchase_orders',
          recordId: poId,
        }
      );
      toast.success(`Purchase Order ${target.poNumber} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state.purchaseOrders]
  );

  const clearDummyPurchaseOrders = useCallback(async () => {
    if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
      toast.error('Hanya Direktur yang dapat menghapus PO dummy.');
      return;
    }
    const expectedSeed =
      authMode === 'supabase' && activeCompanyId
        ? remapSeedStateForCompany(createInitialSeedState(), activeCompanyId, currentUser.uid)
        : createInitialSeedState();
    const targets = findSeededDummyOrderTargets(state, expectedSeed);
    if (targets.poIds.length === 0) {
      toast.info('Tidak ada PO dummy yang tersisa.');
      return;
    }
    const poSet = new Set(targets.poIds);
    const prevSnap = state.purchaseOrders;
    setState((prev) => ({
      ...prev,
      purchaseOrders: prev.purchaseOrders.filter((p) => !poSet.has(p.id)),
    }));
    if (authMode === 'supabase' && activeCompanyId) {
      try {
        await deletePurchaseOrdersWithLogs(targets.poIds, activeCompanyId);
      } catch (err) {
        setState((prev) => ({ ...prev, purchaseOrders: prevSnap }));
        toast.error(
          `Gagal menghapus PO dummy: ${err instanceof Error ? err.message : 'Kesalahan database'}`
        );
        return;
      }
    }
    await ensureSeedLocked();
    await recordAudit(
      'Procurement',
      'Hapus Semua PO Dummy',
      'seed_cleanup_po',
      `${targets.poIds.length} PO dummy`
    );
    toast.success(`${targets.poIds.length} Purchase Order dummy berhasil dihapus.`);
  }, [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state]);

  const receiveGoodsFromPo = useCallback(
    async (poId: string, receivedQuantities: Record<string, number>, notes: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'po:receive')) {
        toast.error('Hanya Warehouse atau Direktur yang dapat melakukan Goods Receipt.');
        return;
      }
      const po = state.purchaseOrders.find((p) => p.id === poId);
      if (!po) return;
      if (!['Approved by Manager', 'Ordered', 'Partially Received'].includes(po.status)) {
        toast.error('PO harus disetujui Manager / Ordered sebelum Goods Receipt.');
        return;
      }

      const now = new Date().toISOString();
      const lockCheck = isDateInClosedPeriod(now.slice(0, 10), state.periodClosings, state.accountingPeriods);
      if (lockCheck.locked) {
        toast.error(
          `Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Tidak dapat memposting Goods Receipt & AP.`
        );
        return;
      }
      let receivedValueSubtotal = 0;
      let receivedStockSubtotal = 0;
      let receivedServiceSubtotal = 0;
      let receivedCount = 0;
      const receivedServiceNames: string[] = [];
      const newMovements: StockMovement[] = [];
      const updatedProductsMap: Record<string, Record<string, number>> = {};

      const fxRate = po.exchangeRate || state.settings.defaultExchangeRateUsdIdr;
      const grpoId = makeId('grpo');
      const grpoNumber = buildNextSequentialDocNumber(
        'GRPO-2026-',
        (state.goodsReceipts || []).map((g) => g.grpoNumber),
        59
      );
      const grpoItems: GoodsReceiptItem[] = [];
      const newLayers: InventoryCostLayer[] = [];

      const updatedItems = po.items.map((item, idx) => {
        const lineKey = `line_${idx}`;
        const rawQty =
          receivedQuantities[lineKey] !== undefined
            ? receivedQuantities[lineKey]
            : receivedQuantities[item.productId];
        const qtyToReceive = Math.max(0, Number(rawQty || 0));
        const remaining = Math.max(0, item.qty - item.fulfilledQty);
        const actualReceive = Math.min(remaining, qtyToReceive);

        if (actualReceive > 0) {
          receivedCount += 1;
          const lineAmt = actualReceive * item.unitPrice;
          receivedValueSubtotal += lineAmt;
          const prod = state.products.find((p) => p.id === item.productId);
          const isService = Boolean(item.isService || prod?.isService);
          const grItemId = makeId('gri');
          grpoItems.push({
            id: grItemId,
            goodsReceiptId: grpoId,
            purchaseOrderId: po.id,
            poItemIndex: idx,
            productId: prod?.id || item.productId || null,
            sku: item.sku,
            productName: item.productName,
            uomCode: item.uomCode,
            isService,
            orderedQty: item.qty,
            receivedQty: actualReceive,
            invoicedQty: actualReceive,
            returnedQty: 0,
            unitPrice: item.unitPrice,
            lineTotal: Math.round(lineAmt * 100) / 100,
            landedCostIdr: 0,
            unitWeightKg: prod?.unitWeightKg ?? 1,
          });
          if (isService) {
            receivedServiceSubtotal += lineAmt;
            if (item.productName) receivedServiceNames.push(item.productName);
          } else {
            receivedStockSubtotal += lineAmt;
            if (prod) {
              const baseStocks = updatedProductsMap[prod.id] || { ...prod.warehouseStocks };
              const beforeQty = baseStocks[po.warehouseId] ?? 0;
              const afterQty = beforeQty + actualReceive;
              updatedProductsMap[prod.id] = {
                ...baseStocks,
                [po.warehouseId]: afterQty,
              };
              const unitCostIdr = convertToIdr(item.unitPrice, po.currency, fxRate);
              const totalCostIdr = Math.round(actualReceive * unitCostIdr * 100) / 100;
              newMovements.push({
                id: makeId('mov'),
                movementNumber: `GR-${Date.now().toString().slice(-6)}-${idx + 1}`,
                type: 'GOODS_RECEIPT',
                referenceType: 'PO',
                referenceId: po.id,
                referenceNumber: po.poNumber,
                productId: prod.id,
                productSku: prod.sku,
                productName: prod.name,
                warehouseId: po.warehouseId,
                warehouseName: po.warehouseName,
                quantityDelta: actualReceive,
                beforeQty,
                afterQty,
                unitCost: item.unitPrice,
                unitCostIdr,
                totalCostIdr,
                notes: sanitizeString(notes, 400) || `Goods Receipt (${grpoNumber}) dari ${po.poNumber}`,
                createdBy: currentUser.uid,
                createdByName: currentUser.displayName,
                createdAt: now,
              });
              newLayers.push(
                createCostLayerFromGrpoItem({
                  id: makeId('icl'),
                  product: prod,
                  warehouseId: po.warehouseId,
                  warehouseName: po.warehouseName,
                  goodsReceiptId: grpoId,
                  goodsReceiptItemId: grItemId,
                  sourceDocumentNumber: grpoNumber,
                  layerDate: now.slice(0, 10),
                  qty: actualReceive,
                  baseUnitCostIdr: unitCostIdr,
                  notes: `GRPO ${grpoNumber} (${po.poNumber})`,
                  createdBy: currentUser.uid,
                  createdAt: now,
                })
              );
            }
          }
        }
        return {
          ...item,
          fulfilledQty: item.fulfilledQty + actualReceive,
        };
      });

      if (receivedCount === 0) {
        toast.error('Masukkan minimal 1 kuantitas barang/jasa yang diterima.');
        return;
      }

      const allFulfilled = updatedItems.every((it) => it.fulfilledQty >= it.qty);
      const nextStatus: PoStatus = allFulfilled ? 'Fully Received' : 'Partially Received';
      const logEntry = {
        id: makeId('log'),
        action: `Goods Receipt (${nextStatus})`,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        note: `${receivedCount} item diterima${newMovements.length > 0 ? ` ke ${po.warehouseName}` : ' (Service / Non-Stok)'}`,
        timestamp: now,
      };

      const supplier = state.suppliers.find((s) => s.id === po.supplierId);
      const effectiveTaxRate = getEffectiveTaxRatePercent(state.settings);
      const taxFactor = 1 + effectiveTaxRate / 100;
      const invoiceTax = Math.round(receivedValueSubtotal * (effectiveTaxRate / 100) * 100) / 100;
      const invoiceTotal = Math.round(receivedValueSubtotal * taxFactor * 100) / 100;
      const dueDate = new Date(Date.now() + (supplier?.paymentTermDays ?? 30) * 86400000)
        .toISOString()
        .slice(0, 10);

      const newGrpo: GoodsReceipt = {
        id: grpoId,
        grpoNumber,
        purchaseOrderId: po.id,
        purchaseOrderNumber: po.poNumber,
        supplierId: po.supplierId,
        supplierName: po.supplierName,
        warehouseId: po.warehouseId,
        warehouseName: po.warehouseName,
        currency: po.currency,
        exchangeRate: fxRate,
        receiptDate: now.slice(0, 10),
        status: 'Open',
        isPosted: true,
        items: grpoItems,
        subtotal: Math.round(receivedValueSubtotal * 100) / 100,
        taxAmount: invoiceTax,
        totalAmount: invoiceTotal,
        notes: sanitizeString(notes, 400) || `Goods Receipt ${po.poNumber}`,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        postedAt: now,
        createdAt: now,
        updatedAt: now,
      };

      const newApInvoice: AccountingInvoice = {
        id: makeId('inv_ap'),
        invoiceNumber: `INV-AP-${Date.now().toString().slice(-6)}`,
        ledgerType: 'AP',
        counterpartyId: po.supplierId,
        counterpartyName: po.supplierName,
        referenceOrderId: po.id,
        referenceOrderNumber: po.poNumber,
        currency: po.currency,
        exchangeRate: po.exchangeRate,
        totalAmount: invoiceTotal,
        paidAmount: 0,
        balanceDue: invoiceTotal,
        status: 'UNPAID',
        issueDate: now.slice(0, 10),
        dueDate,
        createdBy: currentUser.uid,
        createdAt: now,
        updatedAt: now,
        payments: [],
      };

      const subtotalIdr = convertToIdr(receivedValueSubtotal, po.currency, fxRate);
      const totalApIdr = convertToIdr(invoiceTotal, po.currency, fxRate);
      const taxIdr = Math.max(0, totalApIdr - subtotalIdr);
      let stockSubtotalIdr = convertToIdr(receivedStockSubtotal, po.currency, fxRate);
      let serviceSubtotalIdr = convertToIdr(receivedServiceSubtotal, po.currency, fxRate);
      if (stockSubtotalIdr + serviceSubtotalIdr !== subtotalIdr) {
        if (serviceSubtotalIdr > 0 && stockSubtotalIdr === 0) {
          serviceSubtotalIdr = subtotalIdr;
        } else {
          stockSubtotalIdr = Math.max(0, subtotalIdr - serviceSubtotalIdr);
        }
      }
      const serviceMemoSummary =
        receivedServiceNames.length > 0
          ? `${receivedServiceNames.join(', ')} (${po.poNumber})`
          : `Beban Operasional / Pengiriman (${po.poNumber})`;

      const autoJournal = buildResolvedJournalEntry({
        entryDate: now.slice(0, 10),
        journalType: 'Pembelian (AP)',
        referenceType: 'INVOICE_AP',
        referenceId: newApInvoice.id,
        referenceNumber: newApInvoice.invoiceNumber,
        description: `Goods Receipt ${po.poNumber} — ${po.supplierName || 'Supplier'}`,
        rawLines: [
          {
            preferredAccountId: 'coa_1301',
            fallbackCode: '1301',
            fallbackName: 'Persediaan Barang Dagang',
            debitIdr: stockSubtotalIdr,
            creditIdr: 0,
            memo: `Masuk stok ${po.warehouseName || ''}`,
          },
          {
            preferredAccountId: 'coa_6103',
            fallbackCode: '6103',
            fallbackName: 'Beban Ekspedisi & Pengiriman',
            debitIdr: serviceSubtotalIdr,
            creditIdr: 0,
            memo: serviceMemoSummary,
          },
          {
            preferredAccountId: 'coa_1401',
            fallbackCode: '1401',
            fallbackName: 'PPN Masukan',
            debitIdr: taxIdr,
            creditIdr: 0,
            memo: `PPN Masukan ${newApInvoice.invoiceNumber}`,
          },
          {
            preferredAccountId: 'coa_2101',
            fallbackCode: '2101',
            fallbackName: 'Hutang Usaha (AP)',
            debitIdr: 0,
            creditIdr: totalApIdr,
            memo: `Hutang ${po.supplierName || ''}`,
          },
        ],
      });

      const mergedLayers = [...(state.inventoryCostLayers || []), ...newLayers];
      const poTotalIdr = convertToIdr(po.totalAmount, po.currency, fxRate);
      const grNotif = buildPoTransitionNotification({
        id: makeId('ntf'),
        poNumber: po.poNumber,
        supplierName: po.supplierName,
        warehouseName: po.warehouseName,
        totalAmountIdr: poTotalIdr,
        nextStatus,
        requiredApproverRole: po.approvalTierRequired || 'Manager',
        actorName: currentUser.displayName,
        actorRole: currentUser.role,
        apInvoiceNumber: newApInvoice.invoiceNumber,
        createdAt: now,
      });
      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => {
          if (!updatedProductsMap[p.id]) return p;
          const nextAvg = recalculateProductMovingAvgCostIdr({
            product: p,
            costLayers: mergedLayers,
            usdToIdrRate: state.settings.defaultExchangeRateUsdIdr,
          });
          return {
            ...p,
            warehouseStocks: updatedProductsMap[p.id],
            movingAvgCostIdr: nextAvg,
            updatedAt: now,
          };
        }),
        purchaseOrders: prev.purchaseOrders.map((p) =>
          p.id === po.id
            ? {
                ...p,
                items: updatedItems,
                status: nextStatus,
                updatedAt: now,
                logs: [...(p.logs || []), logEntry],
              }
            : p
        ),
        goodsReceipts: [newGrpo, ...(prev.goodsReceipts || [])],
        inventoryCostLayers: mergedLayers,
        stockMovements: [...newMovements, ...prev.stockMovements],
        invoices: [newApInvoice, ...prev.invoices],
        journalEntries: autoJournal ? [autoJournal, ...prev.journalEntries] : prev.journalEntries,
        notifications: grNotif ? [grNotif, ...prev.notifications] : prev.notifications,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          for (const mov of newMovements) {
            const prodStocks = updatedProductsMap[mov.productId];
            try {
              await recordStockMovementAtomicRpc({
                productId: mov.productId,
                warehouseStocks: prodStocks || {},
                movement: mov,
                companyId: activeCompanyId,
              });
            } catch (movErr) {
              console.warn('[receiveGoodsFromPo: stock movement fallback]:', movErr);
              if (prodStocks) {
                await saveSupabaseRecord('products', mov.productId, { warehouseStocks: prodStocks }, false, activeCompanyId);
              }
            }
          }
          for (const [pid, stocks] of Object.entries(updatedProductsMap)) {
            try {
              await saveSupabaseRecord('products', pid, { warehouseStocks: stocks }, false, activeCompanyId);
            } catch (pErr) {
              console.warn('[receiveGoodsFromPo: product stocks sync warning]:', pErr);
            }
          }
          for (const layer of newLayers) {
            try {
              await upsertInventoryCostLayerInSupabase(layer, activeCompanyId);
            } catch (layerErr) {
              console.warn('[receiveGoodsFromPo: cost layer sync warning]:', layerErr);
            }
          }
          await saveSupabaseRecord(
            'purchaseOrders',
            po.id,
            { items: updatedItems, status: nextStatus },
            false,
            activeCompanyId
          );
          try {
            await appendPoLog(po.id, logEntry, activeCompanyId);
          } catch (logErr) {
            console.warn('[receiveGoodsFromPo: po log sync warning]:', logErr);
          }
          const invPayload = { ...newApInvoice };
          delete invPayload.payments;
          try {
            await saveSupabaseRecord('invoices', newApInvoice.id, invPayload, true, activeCompanyId);
          } catch (invErr) {
            console.warn('[receiveGoodsFromPo: invoice sync warning]:', invErr);
          }
          if (autoJournal) {
            try {
              await saveSupabaseRecord('journalEntries', autoJournal.id, { ...autoJournal }, true, activeCompanyId);
            } catch (jrnErr) {
              console.warn('[receiveGoodsFromPo: journal sync warning]:', jrnErr);
            }
          }
          if (grNotif) {
            try {
              await createImmutableRecord('notifications', grNotif.id, { ...grNotif }, activeCompanyId);
            } catch (notifErr) {
              console.warn('[receiveGoodsFromPo: notification sync warning]:', notifErr);
            }
          }
        } catch (dbErr) {
          console.error('[Goods Receipt error]', dbErr);
          setState(prevSnapshot);
          toast.error(
            `Gagal menyimpan Goods Receipt ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return;
        }
      }

      await recordAudit(
        'Inventory',
        `Goods Receipt ${po.poNumber}`,
        po.id,
        po.poNumber,
        `GRPO ${grpoNumber} (${nextStatus}); ${newLayers.length} cost layer & AP ${newApInvoice.invoiceNumber} dibuat otomatis.`
      );
      toast.success(
        newMovements.length > 0
          ? `Goods Receipt ${grpoNumber} berhasil! Stok, Layer HPP, AP (${newApInvoice.invoiceNumber}) & Jurnal tercatat.`
          : `Penerimaan Service/Non-Stok berhasil! AP (${newApInvoice.invoiceNumber}) & Beban Operasional tercatat.`
      );
    },
    [
      activeCompanyId,
      authMode,
      buildResolvedJournalEntry,
      currentUser,
      makeId,
      recordAudit,
      setState,
      state,
      state.accountingPeriods,
      state.goodsReceipts,
      state.inventoryCostLayers,
      state.periodClosings,
      state.products,
      state.purchaseOrders,
      state.settings,
      state.suppliers,
    ]
  );

  const saveVendorRfq = useCallback(
    async (input: {
      id?: string;
      isNew: boolean;
      title: string;
      warehouseId: string;
      deadlineDate: string;
      openingText?: string;
      notes: string;
      invitedSupplierIds: string[];
      items: Array<{ productId: string; qty: number; unitPrice: number }>;
      openImmediately?: boolean;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'rfq:write')) {
        toast.error('Role Anda tidak memiliki izin mengelola Vendor RFQ.');
        return false;
      }
      const cleanTitle = sanitizeString(input.title, 160);
      const warehouse = state.warehouses.find((w) => w.id === input.warehouseId);
      if (cleanTitle.length < 2 || !warehouse || input.items.length === 0) {
        toast.error('Judul RFQ, Gudang, dan minimal 1 produk wajib diisi.');
        return false;
      }
      const orderItems: OrderItem[] = [];
      for (const it of input.items) {
        const prod = state.products.find((p) => p.id === it.productId);
        if (!prod) continue;
        const qty = Math.max(1, Number(it.qty));
        const price = Math.max(0, Number(it.unitPrice));
        orderItems.push({
          productId: prod.id,
          sku: prod.sku,
          productName: prod.name,
          uomCode: prod.uomCode,
          qty,
          fulfilledQty: 0,
          unitPrice: price,
          lineTotal: Math.round(qty * price * 100) / 100,
          ...(prod.isService ? { isService: true } : {}),
        });
      }
      if (orderItems.length === 0) {
        toast.error('Minimal 1 item valid wajib dipilih.');
        return false;
      }
      const now = new Date().toISOString();
      const rfqId = input.isNew ? makeId('rfq') : input.id || makeId('rfq');
      const existing = state.vendorRfqs.find((r) => r.id === rfqId);
      const rfqNumber =
        existing?.rfqNumber ||
        buildNextSequentialDocNumber(
          'RFQ-2026-',
          state.vendorRfqs.map((r) => r.rfqNumber),
          19
        );
      const openingText = sanitizeString(
        input.openingText || getDefaultRfqOpeningText(state.settings.companyName),
        1000
      );
      const rfq: VendorRfq = {
        id: rfqId,
        rfqNumber,
        title: cleanTitle,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        deadlineDate: sanitizeString(input.deadlineDate, 32) || now.slice(0, 10),
        status: input.openImmediately ? 'Open' : existing?.status || 'Draft',
        items: orderItems,
        invitedSupplierIds: input.invitedSupplierIds.slice(0, 20),
        quotes: existing?.quotes || [],
        ...(openingText ? { openingText } : {}),
        notes: sanitizeString(input.notes, BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH),
        createdBy: existing?.createdBy || currentUser.uid,
        createdByName: existing?.createdByName || currentUser.displayName,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      const prevRfqs = state.vendorRfqs;
      setState((prev) => ({
        ...prev,
        vendorRfqs: input.isNew
          ? [rfq, ...prev.vendorRfqs]
          : prev.vendorRfqs.map((r) => (r.id === rfqId ? { ...r, ...rfq } : r)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('vendorRfqs', rfqId, { ...rfq }, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, vendorRfqs: prevRfqs }));
          toast.error(
            `Gagal menyimpan RFQ ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      await recordAudit('Procurement', `Simpan ${rfqNumber}`, rfqId, rfqNumber, cleanTitle);
      toast.success(`${rfqNumber} tersimpan (${rfq.status}).`);
      return true;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      recordAudit,
      setState,
      state.products,
      state.settings.companyName,
      state.vendorRfqs,
      state.warehouses,
    ]
  );

  const submitVendorRfqQuote = useCallback(
    async (
      rfqId: string,
      quote: Omit<VendorRfqQuote, 'supplierName' | 'submittedAt'>
    ): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'rfq:write')) {
        toast.error('Role Anda tidak memiliki izin mencatat penawaran vendor.');
        return false;
      }
      const rfq = state.vendorRfqs.find((r) => r.id === rfqId);
      const supplier = state.suppliers.find((s) => s.id === quote.supplierId);
      if (!rfq || !supplier) return false;
      const now = new Date().toISOString();
      const newQuote: VendorRfqQuote = {
        supplierId: supplier.id,
        supplierName: supplier.name,
        currency: quote.currency,
        unitPrices: quote.unitPrices,
        leadTimeDays: Math.max(0, Math.round(Number(quote.leadTimeDays) || 0)),
        notes: sanitizeString(quote.notes, 300),
        submittedAt: now,
      };
      const updatedQuotes = [
        ...rfq.quotes.filter((q) => q.supplierId !== supplier.id),
        newQuote,
      ];
      const invited = rfq.invitedSupplierIds.includes(supplier.id)
        ? rfq.invitedSupplierIds
        : [...rfq.invitedSupplierIds, supplier.id];
      const nextStatus = rfq.status === 'Draft' ? 'Open' : rfq.status;

      const prevRfqs = state.vendorRfqs;
      setState((prev) => ({
        ...prev,
        vendorRfqs: prev.vendorRfqs.map((r) =>
          r.id === rfqId
            ? { ...r, invitedSupplierIds: invited, quotes: updatedQuotes, status: nextStatus, updatedAt: now }
            : r
        ),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord(
            'vendorRfqs',
            rfqId,
            { invitedSupplierIds: invited, quotes: updatedQuotes, status: nextStatus },
            false,
            activeCompanyId
          );
        } catch (err) {
          setState((prev) => ({ ...prev, vendorRfqs: prevRfqs }));
          toast.error(
            `Gagal mencatat penawaran vendor ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      await recordAudit('Procurement', `Input Penawaran Vendor ${rfq.rfqNumber}`, rfqId, supplier.name);
      toast.success(`Penawaran dari ${supplier.name} tercatat di ${rfq.rfqNumber}.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.suppliers, state.vendorRfqs]
  );

  const awardRfqToPo = useCallback(
    async (rfqId: string, supplierId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'po:create')) {
        toast.error('Role Anda tidak memiliki izin menerbitkan PO dari RFQ.');
        return false;
      }
      const rfq = state.vendorRfqs.find((r) => r.id === rfqId);
      const supplier = state.suppliers.find((s) => s.id === supplierId);
      if (!rfq || !supplier) return false;
      const quote = rfq.quotes.find((q) => q.supplierId === supplierId);
      if (!quote) {
        toast.error('Supplier belum memiliki penawaran pada RFQ ini.');
        return false;
      }

      const orderItems: OrderItem[] = rfq.items.map((it) => {
        const price = Math.max(0, Number(quote.unitPrices[it.productId] ?? it.unitPrice));
        return {
          ...it,
          fulfilledQty: 0,
          unitPrice: price,
          lineTotal: Math.round(it.qty * price * 100) / 100,
        };
      });
      const totals = calculateOrderTotals(orderItems, getEffectiveTaxRatePercent(state.settings));
      const totalAmountIdr = convertToIdr(
        totals.totalAmount,
        quote.currency,
        state.settings.defaultExchangeRateUsdIdr
      );
      const supCheck = validateSupplierForPurchaseOrder({
        supplier,
        totalAmountIdr,
      });
      if (!supCheck.allowed) {
        toast.error(supCheck.reason || 'Supplier belum terverifikasi Admin.');
        return false;
      }

      const now = new Date().toISOString();
      const poId = makeId('po');
      const poNumber = buildNextSequentialDocNumber(
        'PO-2026-',
        state.purchaseOrders.map((p) => p.poNumber),
        92
      );
      const warehouse = state.warehouses.find((w) => w.id === rfq.warehouseId);
      const vendorTerm = mapSupplierToPaymentTerm(supplier);
      const incoterm = getDefaultPoIncoterm(supplier);
      const deliveryLocation = getDefaultPoDeliveryLocation(
        incoterm,
        supplier,
        warehouse,
        state.settings
      );
      const expectedDate = new Date(Date.now() + Math.max(1, quote.leadTimeDays) * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const approvalTierRequired: 'Manager' | 'Direktur' = requiresDirectorApproval(
        totalAmountIdr,
        state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR
      )
        ? 'Direktur'
        : 'Manager';
      const initialLog = {
        id: makeId('log'),
        action: `PO Dibuat dari Award ${rfq.rfqNumber}`,
        actorId: currentUser.uid,
        actorName: currentUser.displayName,
        timestamp: now,
      };
      const newPo: PurchaseOrder = {
        id: poId,
        poNumber,
        supplierId: supplier.id,
        supplierName: supplier.name,
        warehouseId: rfq.warehouseId,
        warehouseName: rfq.warehouseName,
        currency: quote.currency,
        exchangeRate: state.settings.defaultExchangeRateUsdIdr,
        status: 'Draft',
        items: orderItems,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        expectedDate,
        notes: sanitizeString(
          `Award dari ${rfq.rfqNumber} (Lead time ${quote.leadTimeDays} hari)`,
          BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH
        ),
        paymentTerm: vendorTerm.paymentTerm,
        ...(vendorTerm.paymentTermCustom ? { paymentTermCustom: vendorTerm.paymentTermCustom } : {}),
        incoterm,
        deliveryLocation: sanitizeString(deliveryLocation, 300),
        termsAndConditions: sanitizeString(ensureMandatoryPoTermsNote(), 2000),
        attachmentUrls: [],
        approvalTierRequired,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
        logs: [initialLog],
      };

      const awardNotif = buildPoCreatedNotification({
        id: makeId('ntf'),
        poNumber,
        supplierName: supplier.name,
        totalAmountIdr,
        status: 'Draft',
        requiredApproverRole: approvalTierRequired,
        actorName: currentUser.displayName,
        sourceLabel: rfq.rfqNumber,
        createdAt: now,
      });

      const prevPos = state.purchaseOrders;
      const prevRfqs = state.vendorRfqs;
      const prevNotifs = state.notifications;
      setState((prev) => ({
        ...prev,
        purchaseOrders: [newPo, ...prev.purchaseOrders],
        vendorRfqs: prev.vendorRfqs.map((r) =>
          r.id === rfqId
            ? {
                ...r,
                status: 'Awarded',
                awardedSupplierId: supplier.id,
                awardedPoId: poId,
                awardedPoNumber: poNumber,
                updatedAt: now,
              }
            : r
        ),
        notifications: [awardNotif, ...prev.notifications],
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          const poDoc = { ...newPo };
          delete poDoc.logs;
          await saveSupabaseRecord('purchaseOrders', poId, poDoc, true, activeCompanyId);
          try {
            await appendPoLog(poId, initialLog, activeCompanyId);
          } catch (logErr) {
            console.warn('[awardRfqToPo] appendPoLog non-fatal:', logErr);
          }
          await saveSupabaseRecord(
            'vendorRfqs',
            rfqId,
            {
              status: 'Awarded',
              awardedSupplierId: supplier.id,
              awardedPoId: poId,
              awardedPoNumber: poNumber,
            },
            false,
            activeCompanyId
          );
          await createImmutableRecord('notifications', awardNotif.id, { ...awardNotif }, activeCompanyId);
        } catch (err) {
          setState((prev) => ({
            ...prev,
            purchaseOrders: prevPos,
            vendorRfqs: prevRfqs,
            notifications: prevNotifs,
          }));
          toast.error(
            `Gagal award RFQ ke PO di database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      await recordAudit(
        'Procurement',
        `Award ${rfq.rfqNumber} -> ${poNumber}`,
        poId,
        poNumber,
        `Pemenang: ${supplier.name}`
      );
      toast.success(
        `${rfq.rfqNumber} dimenangkan oleh ${supplier.name}. ${poNumber} (Draft) telah dibuat.`
      );
      return true;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      recordAudit,
      setState,
      state.purchaseOrders,
      state.settings,
      state.suppliers,
      state.vendorRfqs,
      state.warehouses,
    ]
  );

  const deleteVendorRfq = useCallback(
    async (rfqId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus data Vendor RFQ.');
        return false;
      }
      const target = state.vendorRfqs.find((r) => r.id === rfqId);
      if (!target) return false;
      const prevRfqs = state.vendorRfqs;
      setState((prev) => ({
        ...prev,
        vendorRfqs: prev.vendorRfqs.filter((r) => r.id !== rfqId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('vendorRfqs', rfqId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, vendorRfqs: prevRfqs }));
          toast.error(
            `Gagal menghapus RFQ dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      await recordAudit('Purchase Order', `Hapus RFQ ${target.rfqNumber}`, rfqId, target.rfqNumber);
      toast.success(`RFQ ${target.rfqNumber} dihapus permanen.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.vendorRfqs]
  );

  const createAndPostLandedCost = useCallback(
    async (input: {
      goodsReceiptId: string;
      postingDate: string;
      allocationMethod: LandedCostAllocationMethod;
      creditAccountType: LandedCostCreditAccountType;
      vendorName: string;
      referenceNumber: string;
      customsDutyIdr: number;
      freightIdr: number;
      insuranceIdr: number;
      otherChargesIdr: number;
      notes?: string;
    }): Promise<boolean> => {
      if (
        !currentUser ||
        (!hasPermission(currentUser.role, 'inventory:write') &&
          !hasPermission(currentUser.role, 'po:receive') &&
          !hasPermission(currentUser.role, 'accounting:write'))
      ) {
        toast.error('Role Anda tidak memiliki izin memposting Landed Cost.');
        return false;
      }

      const postingDate = sanitizeString(input.postingDate, 24) || new Date().toISOString().slice(0, 10);
      const lockCheck = isDateInClosedPeriod(
        postingDate,
        state.periodClosings,
        state.accountingPeriods
      );
      if (lockCheck.locked) {
        toast.error(
          `Periode akuntansi ${lockCheck.periodKey} berstatus ${lockCheck.status || 'Closed'}. Tidak dapat memposting Landed Cost.`
        );
        return false;
      }

      const customsDutyIdr = Math.round(Math.max(0, Number(input.customsDutyIdr) || 0) * 100) / 100;
      const freightIdr = Math.round(Math.max(0, Number(input.freightIdr) || 0) * 100) / 100;
      const insuranceIdr = Math.round(Math.max(0, Number(input.insuranceIdr) || 0) * 100) / 100;
      const otherChargesIdr = Math.round(Math.max(0, Number(input.otherChargesIdr) || 0) * 100) / 100;
      const totalLandedCostIdr =
        Math.round((customsDutyIdr + freightIdr + insuranceIdr + otherChargesIdr) * 100) / 100;

      if (totalLandedCostIdr <= 0) {
        toast.error('Total biaya Landed Cost (Bea Masuk / Ongkir / Asuransi / Lainnya) harus > Rp 0.');
        return false;
      }

      let grpo = (state.goodsReceipts || []).find((g) => g.id === input.goodsReceiptId);
      if (!grpo && input.goodsReceiptId.startsWith('po_')) {
        const po = state.purchaseOrders.find((p) => p.id === input.goodsReceiptId);
        if (po) {
          const receivedItems = po.items.filter((it) => !it.isService && it.fulfilledQty > 0);
          grpo = {
            id: po.id,
            grpoNumber: `GR-${po.poNumber}`,
            purchaseOrderId: po.id,
            purchaseOrderNumber: po.poNumber,
            supplierId: po.supplierId,
            supplierName: po.supplierName,
            warehouseId: po.warehouseId,
            warehouseName: po.warehouseName,
            currency: po.currency,
            exchangeRate: po.exchangeRate,
            receiptDate: postingDate,
            status: 'Open',
            isPosted: true,
            items: receivedItems.map((it, idx) => {
              const prod = state.products.find((p) => p.id === it.productId);
              return {
                id: `${po.id}_gri_${idx}`,
                goodsReceiptId: po.id,
                purchaseOrderId: po.id,
                poItemIndex: idx,
                productId: it.productId,
                sku: it.sku,
                productName: it.productName,
                uomCode: it.uomCode,
                isService: false,
                orderedQty: it.qty,
                receivedQty: it.fulfilledQty,
                invoicedQty: it.fulfilledQty,
                returnedQty: 0,
                unitPrice: it.unitPrice,
                lineTotal: Math.round(it.fulfilledQty * it.unitPrice * 100) / 100,
                landedCostIdr: 0,
                unitWeightKg: prod?.unitWeightKg ?? 1,
              };
            }),
            subtotal: po.subtotal,
            taxAmount: po.taxAmount,
            totalAmount: po.totalAmount,
            createdBy: currentUser.uid,
            createdByName: currentUser.displayName,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
        }
      }

      if (!grpo) {
        toast.error('Dokumen GRPO referensi tidak ditemukan.');
        return false;
      }

      const grpoFx =
        grpo.currency === 'IDR'
          ? 1
          : Math.max(1, Number(grpo.exchangeRate) || state.settings.defaultExchangeRateUsdIdr);

      const physicalItems = grpo.items.filter((it) => !it.isService && it.receivedQty > 0);
      if (physicalItems.length === 0) {
        toast.error('GRPO tidak memiliki item fisik yang dapat dibebankan Landed Cost.');
        return false;
      }

      const lcId = makeId('lc');
      const landedCostNumber = buildNextSequentialDocNumber(
        'LC-2026-',
        (state.landedCosts || []).map((l) => l.landedCostNumber),
        1
      );

      const { allocations } = allocateLandedCostProportionally({
        landedCostId: lcId,
        method: input.allocationMethod,
        totalLandedCostIdr,
        items: physicalItems.map((it) => {
          const prod = state.products.find((p) => p.id === it.productId);
          return {
            goodsReceiptItemId: it.id,
            productId: it.productId,
            sku: it.sku,
            productName: it.productName,
            warehouseId: grpo!.warehouseId,
            qty: it.receivedQty,
            baseUnitCostIdr: convertToIdr(it.unitPrice, grpo!.currency, grpoFx),
            unitWeightKg: it.unitWeightKg ?? prod?.unitWeightKg ?? 1,
            existingLandedCostIdr: it.landedCostIdr ?? 0,
            isService: it.isService,
          };
        }),
      });

      const charges: LandedCostChargeLine[] = [];
      if (customsDutyIdr > 0) {
        charges.push({
          id: makeId('lcc'),
          costType: 'CUSTOMS_DUTY',
          label: 'Bea Masuk & Pajak Impor (PDRI)',
          amountIdr: customsDutyIdr,
        });
      }
      if (freightIdr > 0) {
        charges.push({
          id: makeId('lcc'),
          costType: 'OCEAN_FREIGHT',
          label: 'Ongkir Kapal / Kontainer / Trucking',
          amountIdr: freightIdr,
        });
      }
      if (insuranceIdr > 0) {
        charges.push({
          id: makeId('lcc'),
          costType: 'INSURANCE',
          label: 'Asuransi Pengiriman & Kargo',
          amountIdr: insuranceIdr,
        });
      }
      if (otherChargesIdr > 0) {
        charges.push({
          id: makeId('lcc'),
          costType: 'OTHER',
          label: 'Biaya Pelabuhan / THC / Handling',
          amountIdr: otherChargesIdr,
        });
      }

      const now = new Date().toISOString();
      const { updatedLayers, inventoryCapitalizedIdr, cogsAdjustedIdr } = applyLandedCostToLayers({
        layers: state.inventoryCostLayers || [],
        allocations,
        goodsReceiptId: grpo.id,
        landedCostNumber,
        updatedAt: now,
      });

      const draftLc: LandedCost = {
        id: lcId,
        landedCostNumber,
        goodsReceiptId: grpo.id,
        goodsReceiptNumber: grpo.grpoNumber,
        purchaseOrderId: grpo.purchaseOrderId || null,
        purchaseOrderNumber: grpo.purchaseOrderNumber,
        vendorName: sanitizeString(input.vendorName, 160) || 'Forwarder / EMKL',
        referenceBillNo: sanitizeString(input.referenceNumber, 80) || '-',
        postingDate,
        allocationMethod: input.allocationMethod,
        creditAccountType: input.creditAccountType,
        currency: 'IDR',
        exchangeRate: state.settings.defaultExchangeRateUsdIdr,
        customsDutyIdr,
        oceanFreightIdr: freightIdr,
        insuranceIdr,
        otherChargesIdr,
        totalLandedCostIdr,
        charges,
        allocations,
        status: 'Posted',
        isPosted: true,
        notes: sanitizeString(input.notes || '', 400),
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        postedAt: now,
        createdAt: now,
        updatedAt: now,
      };

      const journalLines = buildAutoJournalPreviewForLandedCost({
        landedCost: draftLc,
        inventoryCapitalizedIdr,
        cogsAdjustedIdr,
        chartOfAccounts: state.chartOfAccounts,
        determination: state.glAccountDeterminations,
      });
      const jCheck = validateBalancedJournalLines(journalLines);
      let lcJournal: JournalEntry | null = null;
      if (jCheck.valid) {
        const yearPrefix = `JRN-${postingDate.slice(0, 4) || '2026'}-`;
        const entryNumber = buildNextSequentialDocNumber(
          yearPrefix,
          state.journalEntries.map((j) => j.entryNumber),
          1
        );
        lcJournal = {
          id: makeId('jrn'),
          entryNumber,
          entryDate: postingDate,
          postingDate,
          journalType: 'Pembelian (AP)',
          referenceType: 'LANDED_COST',
          referenceId: lcId,
          referenceNumber: landedCostNumber,
          description: `Kapitalisasi Landed Cost ${landedCostNumber} (${grpo.grpoNumber}) — ${draftLc.vendorName}`,
          lines: journalLines,
          totalDebitIdr: jCheck.totalDebitIdr,
          totalCreditIdr: jCheck.totalCreditIdr,
          status: 'Posted',
          isAutoGenerated: true,
          sourceModule: 'INVENTORY',
          createdBy: currentUser.uid,
          createdByName: currentUser.displayName,
          createdAt: now,
          updatedAt: now,
        };
      }

      const affectedProductIds = new Set(
        allocations.map((a) => a.productId).filter((id): id is string => Boolean(id))
      );
      const allocByGri = new Map(
        allocations
          .filter((a) => Boolean(a.goodsReceiptItemId))
          .map((a) => [a.goodsReceiptItemId!, a])
      );

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        inventoryCostLayers: updatedLayers,
        landedCosts: [draftLc, ...(prev.landedCosts || [])],
        goodsReceipts: (prev.goodsReceipts || []).map((g) =>
          g.id === grpo!.id
            ? {
                ...g,
                items: g.items.map((it) => {
                  const al = allocByGri.get(it.id);
                  return al
                    ? {
                        ...it,
                        landedCostIdr:
                          Math.round(((it.landedCostIdr || 0) + al.allocatedCostIdr) * 100) / 100,
                      }
                    : it;
                }),
                updatedAt: now,
              }
            : g
        ),
        products: prev.products.map((p) => {
          if (!affectedProductIds.has(p.id)) return p;
          const nextAvg = recalculateProductMovingAvgCostIdr({
            product: p,
            costLayers: updatedLayers,
            usdToIdrRate: state.settings.defaultExchangeRateUsdIdr,
          });
          return { ...p, movingAvgCostIdr: nextAvg, updatedAt: now };
        }),
        journalEntries: lcJournal ? [lcJournal, ...prev.journalEntries] : prev.journalEntries,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveAndPostLandedCostRpc({
            companyId: activeCompanyId,
            landedCost: draftLc,
          });
        } catch (err) {
          setState(prevSnapshot);
          toast.error(
            `Gagal memposting Landed Cost ke database: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }

      await recordAudit(
        'Inventory',
        `Posting Landed Cost ${landedCostNumber}`,
        lcId,
        landedCostNumber,
        `GRPO: ${grpo.grpoNumber}; Metode: ${input.allocationMethod}; Total: Rp ${totalLandedCostIdr.toLocaleString('id-ID')}`
      );
      toast.success(
        `Landed Cost ${landedCostNumber} berhasil diposting! HPP ${allocations.length} item & Jurnal Buku Besar diperbarui.`
      );
      return true;
    },
    [activeCompanyId, authMode, currentUser, makeId, recordAudit, setState, state]
  );

  const bulkDeletePurchaseOrders = useCallback(
    async (poIds: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus massal Purchase Order.');
        return 0;
      }
      const deletableIds = Array.from(new Set(poIds)).filter((id) => {
        const po = state.purchaseOrders.find((p) => p.id === id);
        return Boolean(
          po &&
            canDeleteDocumentSafely({
              docLabel: po.poNumber,
              status: po.status,
              fulfilledQtyTotal: po.items.reduce((s, it) => s + (Number(it.fulfilledQty) || 0), 0),
            }).allowed
        );
      });
      if (deletableIds.length === 0) {
        toast.error(
          'PO berstatus Posted/Approved/Closed tidak dapat dihapus permanen. Gunakan pembatalan atau reversal.'
        );
        return 0;
      }
      const uniqueIds = deletableIds;
      const idSet = new Set(uniqueIds);
      const prevPos = state.purchaseOrders;
      setState((prev) => ({
        ...prev,
        purchaseOrders: prev.purchaseOrders.filter((p) => !idSet.has(p.id)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deletePurchaseOrdersWithLogs(uniqueIds, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, purchaseOrders: prevPos }));
          toast.error(
            `Gagal menghapus massal PO dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return 0;
        }
      }
      await ensureSeedLocked();
      await recordAudit(
        'Procurement',
        'Hapus Massal Purchase Order',
        'bulk_po',
        `${uniqueIds.length} PO`
      );
      toast.success(`${uniqueIds.length} Purchase Order dihapus permanen.`);
      return uniqueIds.length;
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state.purchaseOrders]
  );

  const bulkApprovePurchaseOrders = useCallback(
    async (poIds: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'po:approve')) {
        toast.error('Hanya Manager atau Direktur yang dapat menyetujui PO secara massal.');
        return 0;
      }
      const uniqueIds = Array.from(new Set(poIds));
      let approvedCount = 0;
      let skippedCount = 0;
      const now = new Date().toISOString();
      const updatedMap = new Map<string, PurchaseOrder>();

      for (const poId of uniqueIds) {
        const po = state.purchaseOrders.find((p) => p.id === poId);
        if (!po || !canTransitionPoStatus(po.status, 'Approved by Manager')) {
          skippedCount += 1;
          continue;
        }
        const poTotalIdr = convertToIdr(
          po.totalAmount,
          po.currency,
          po.exchangeRate || state.settings.defaultExchangeRateUsdIdr
        );
        const needsDirector =
          po.approvalTierRequired === 'Direktur' ||
          requiresDirectorApproval(
            poTotalIdr,
            state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR
          );
        if (needsDirector && !hasPermission(currentUser.role, 'director:approve')) {
          skippedCount += 1;
          continue;
        }
        const supplier = state.suppliers.find((s) => s.id === po.supplierId);
        if (supplier) {
          const supCheck = validateSupplierForPurchaseOrder({ supplier, totalAmountIdr: poTotalIdr });
          if (!supCheck.allowed) {
            skippedCount += 1;
            continue;
          }
        }
        const logEntry = {
          id: makeId('log'),
          action: needsDirector
            ? 'Disetujui Massal Direktur (Tier High-Value)'
            : 'Disetujui Massal ke Approved by Manager',
          actorId: currentUser.uid,
          actorName: currentUser.displayName,
          timestamp: now,
        };
        const approvedBy = currentUser.uid;
        const directorApprovedBy = needsDirector ? currentUser.uid : po.directorApprovedBy;
        if (authMode === 'supabase' && activeCompanyId) {
          try {
            await saveSupabaseRecord(
              'purchaseOrders',
              poId,
              {
                status: 'Approved by Manager',
                approvedBy,
                ...(directorApprovedBy ? { directorApprovedBy } : {}),
              },
              false,
              activeCompanyId
            );
            try {
              await appendPoLog(poId, logEntry, activeCompanyId);
            } catch (logErr) {
              console.warn('[bulkApprovePurchaseOrders] appendPoLog non-fatal:', logErr);
            }
          } catch (err) {
            toast.error(
              `Gagal approve ${po.poNumber}: ${err instanceof Error ? err.message : 'Kesalahan database'}`
            );
            skippedCount += 1;
            continue;
          }
        }
        updatedMap.set(poId, {
          ...po,
          status: 'Approved by Manager',
          approvedBy,
          ...(directorApprovedBy ? { directorApprovedBy } : {}),
          updatedAt: now,
          logs: [...(po.logs || []), logEntry],
        });
        approvedCount += 1;
      }

      if (updatedMap.size > 0) {
        const approvedPoIds = new Set(updatedMap.keys());
        const approvedNumbers = Array.from(updatedMap.values()).map((p) => p.poNumber);
        const bulkNotif: AppNotification = {
          id: makeId('ntf'),
          title: `${updatedMap.size} PO Disetujui Massal`,
          message: `${currentUser.displayName} (${currentUser.role}) menyetujui ${approvedNumbers.join(', ')}. Siap dipesan ke supplier.`,
          severity: 'info',
          targetRoles: [...PO_INFO_ROLES],
          readBy: [],
          linkModule: 'purchasing',
          createdAt: now,
        };
        if (authMode === 'supabase' && activeCompanyId) {
          try {
            for (const req of state.approvalRequests) {
              if (
                req.documentType === 'PURCHASE_ORDER' &&
                approvedPoIds.has(req.documentId) &&
                req.status === 'Pending'
              ) {
                await upsertApprovalRequestInSupabase(
                  {
                    ...req,
                    status: 'Approved',
                    decidedBy: currentUser.uid,
                    decidedByName: currentUser.displayName,
                    decidedByRole: currentUser.role,
                    decidedAt: now,
                    decisionNotes: 'Disetujui massal via daftar PO',
                    updatedAt: now,
                  },
                  activeCompanyId
                );
              }
            }
            await createImmutableRecord('notifications', bulkNotif.id, { ...bulkNotif }, activeCompanyId);
          } catch (notifErr) {
            console.warn('[bulkApprovePurchaseOrders] notification/approval sync warning:', notifErr);
          }
        }
        setState((prev) => ({
          ...prev,
          purchaseOrders: prev.purchaseOrders.map((p) => updatedMap.get(p.id) || p),
          approvalRequests: prev.approvalRequests.map((r) =>
            r.documentType === 'PURCHASE_ORDER' &&
            approvedPoIds.has(r.documentId) &&
            r.status === 'Pending'
              ? {
                  ...r,
                  status: 'Approved',
                  decidedBy: currentUser.uid,
                  decidedByName: currentUser.displayName,
                  decidedByRole: currentUser.role,
                  decidedAt: now,
                  decisionNotes: 'Disetujui massal via daftar PO',
                  updatedAt: now,
                }
              : r
          ),
          notifications: [bulkNotif, ...prev.notifications],
        }));
        await recordAudit('Procurement', 'Approve Massal PO', 'bulk_approve_po', `${approvedCount} PO`);
      }

      if (approvedCount > 0) {
        toast.success(
          skippedCount > 0
            ? `${approvedCount} PO disetujui. ${skippedCount} PO dilewati karena status/otoritas tidak memenuhi syarat.`
            : `${approvedCount} Purchase Order berhasil disetujui.`
        );
      } else {
        toast.info('Tidak ada PO terpilih yang memenuhi syarat persetujuan.');
      }
      return approvedCount;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      recordAudit,
      setState,
      state.approvalRequests,
      state.purchaseOrders,
      state.settings.defaultExchangeRateUsdIdr,
      state.settings.managerApprovalLimitIdr,
      state.suppliers,
    ]
  );

  const bulkDeleteVendorRfqs = useCallback(
    (ids: string[]) =>
      bulkDeleteFlatCollection('vendorRfqs', 'vendorRfqs', ids, 'Purchase Order', 'Vendor RFQ'),
    [bulkDeleteFlatCollection]
  );

  const runMrpSimulation = useCallback(
    async (input: {
      horizonEndDate: string;
      warehouseId: string;
      includeDraftOrders: boolean;
      onlyShortage: boolean;
    }): Promise<{
      items: MrpRecommendationItem[];
      source: 'supabase_rpc' | 'client_engine';
    }> => {
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          const rpcItems = await fetchMrpRecommendationsRpc({
            companyId: activeCompanyId,
            horizonEndDate: input.horizonEndDate,
            warehouseId: input.warehouseId,
            includeDraftOrders: input.includeDraftOrders,
            onlyShortage: input.onlyShortage,
          });
          if (rpcItems !== null) {
            return { items: rpcItems, source: 'supabase_rpc' };
          }
        } catch (err) {
          console.warn('[MRP RPC fallback to client engine]', err);
        }
      }

      const items = calculateMrpRecommendations({
        products: state.products,
        suppliers: state.suppliers,
        warehouses: state.warehouses,
        purchaseOrders: state.purchaseOrders,
        salesOrders: state.salesOrders,
        settings: state.settings,
        horizonEndDate: input.horizonEndDate,
        warehouseId: input.warehouseId,
        includeDraftOrders: input.includeDraftOrders,
        onlyShortage: input.onlyShortage,
      });

      return { items, source: 'client_engine' };
    },
    [
      activeCompanyId,
      authMode,
      state.products,
      state.purchaseOrders,
      state.salesOrders,
      state.settings,
      state.suppliers,
      state.warehouses,
    ]
  );

  const createDraftPurchaseOrdersFromMrp = useCallback(
    async (input: {
      groups: MrpSupplierPoGroup[];
      horizonEndDate: string;
      warehouseId: string;
      includeDraftOrders: boolean;
      analyzedSkuCount: number;
      recommendedSkuCount: number;
    }): Promise<PurchaseOrder[]> => {
      if (!currentUser || !hasPermission(currentUser.role, 'po:create')) {
        toast.error('Role Anda tidak memiliki izin membuat Draft Purchase Order dari MRP.');
        return [];
      }
      if (!input.groups || input.groups.length === 0) {
        toast.error('Pilih minimal 1 item rekomendasi MRP untuk dibuat menjadi Draft PO.');
        return [];
      }

      const now = new Date().toISOString();
      const targetWh =
        input.warehouseId && input.warehouseId !== 'ALL'
          ? state.warehouses.find((w) => w.id === input.warehouseId)
          : undefined;
      const whName =
        input.warehouseId === 'ALL'
          ? 'Semua Gudang (Konsolidasi)'
          : targetWh?.name || input.groups[0]?.warehouseName || 'Gudang Pusat';

      const enrichedGroups = input.groups.map((g) => {
        const supplier = state.suppliers.find((s) => s.id === g.supplierId);
        const warehouse = state.warehouses.find((w) => w.id === g.warehouseId) || targetWh || state.warehouses[0];
        const vendorTerm = supplier
          ? mapSupplierToPaymentTerm(supplier)
          : { paymentTerm: 'TOP 30 Hari Kalender' as const, paymentTermCustom: '' };
        const incoterm = supplier ? getDefaultPoIncoterm(supplier) : 'DDP - Franco Lokasi Pembeli';
        const deliveryLocation = getDefaultPoDeliveryLocation(
          incoterm,
          supplier,
          warehouse,
          state.settings
        );
        const approvalTierRequired: 'Manager' | 'Direktur' = requiresDirectorApproval(
          g.totalAmountIdr,
          state.settings.managerApprovalLimitIdr ?? DEFAULT_MANAGER_APPROVAL_LIMIT_IDR
        )
          ? 'Direktur'
          : 'Manager';
        return {
          ...g,
          paymentTerm: vendorTerm.paymentTerm,
          paymentTermCustom: vendorTerm.paymentTermCustom,
          incoterm,
          deliveryLocation: sanitizeString(deliveryLocation, 300),
          termsAndConditions: sanitizeString(ensureMandatoryPoTermsNote(), 2000),
          approvalTierRequired,
          notes: sanitizeString(
            `Draft PO otomatis dari MRP Wizard (Horizon s/d ${input.horizonEndDate}, ${g.items.length} SKU)`,
            BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH
          ),
        };
      });

      const existingNumbers = state.purchaseOrders.map((p) => p.poNumber);
      const createdPos: PurchaseOrder[] = [];

      let rpcResult: {
        usedRpc: boolean;
        createdPoIds: string[];
        createdPoNumbers: string[];
        mrpRunNumber?: string;
      } = {
        usedRpc: false,
        createdPoIds: [],
        createdPoNumbers: [],
      };

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          rpcResult = await createMrpDraftPurchaseOrdersRpc({
            companyId: activeCompanyId,
            horizonEndDate: input.horizonEndDate,
            warehouseId: input.warehouseId,
            warehouseName: whName,
            includeDraftOrders: input.includeDraftOrders,
            analyzedSkuCount: input.analyzedSkuCount,
            recommendedSkuCount: input.recommendedSkuCount,
            poGroups: enrichedGroups,
            actorId: currentUser.uid,
            actorName: currentUser.displayName,
          });
        } catch (err) {
          toast.error(
            `Gagal mengeksekusi RPC MRP PO: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return [];
        }
      }

      enrichedGroups.forEach((g, idx) => {
        const poId = rpcResult.createdPoIds[idx] || makeId('po');
        const poNumber =
          rpcResult.createdPoNumbers[idx] ||
          buildNextSequentialDocNumber(
            'PO-2026-',
            [...existingNumbers, ...createdPos.map((c) => c.poNumber)],
            92
          );
        const orderItems: OrderItem[] = g.items.map((it) => ({
          productId: it.productId,
          sku: it.sku,
          productName: it.productName,
          uomCode: it.uomCode,
          qty: it.qty,
          fulfilledQty: 0,
          unitPrice: it.unitPrice,
          lineTotal: it.lineTotal,
        }));
        const initialLog = {
          id: makeId('log'),
          action: 'Draft PO Dibuat Otomatis via MRP Wizard',
          actorId: currentUser.uid,
          actorName: currentUser.displayName,
          note: `Horizon s/d ${input.horizonEndDate} · ${g.supplierName}`,
          timestamp: now,
        };

        createdPos.push({
          id: poId,
          poNumber,
          supplierId: g.supplierId,
          supplierName: g.supplierName,
          warehouseId: g.warehouseId,
          warehouseName: g.warehouseName,
          currency: g.currency,
          exchangeRate: g.exchangeRate,
          status: 'Draft',
          items: orderItems,
          subtotal: g.subtotal,
          taxAmount: g.taxAmount,
          totalAmount: g.totalAmount,
          expectedDate: g.expectedDate,
          notes: g.notes,
          paymentTerm: g.paymentTerm,
          ...(g.paymentTermCustom ? { paymentTermCustom: g.paymentTermCustom } : {}),
          incoterm: g.incoterm,
          deliveryLocation: g.deliveryLocation,
          termsAndConditions: g.termsAndConditions,
          attachmentUrls: [],
          approvalTierRequired: g.approvalTierRequired,
          createdBy: currentUser.uid,
          createdByName: currentUser.displayName,
          createdAt: now,
          updatedAt: now,
          logs: [initialLog],
        });
      });

      const mrpNotif: AppNotification = {
        id: makeId('ntf'),
        title: `${createdPos.length} Draft PO Baru dari MRP Wizard`,
        message: `${currentUser.displayName} membuat ${createdPos.map((p) => p.poNumber).join(', ')} (${input.recommendedSkuCount} SKU, horizon ${input.horizonEndDate}). Ajukan approval bila siap diproses.`,
        severity: 'info',
        targetRoles: ['Purchasing', 'Manager', 'Direktur'],
        readBy: [],
        linkModule: 'purchasing',
        createdAt: now,
      };

      const prevPos = state.purchaseOrders;
      setState((prev) => ({
        ...prev,
        purchaseOrders: [...createdPos, ...prev.purchaseOrders],
        notifications: [mrpNotif, ...prev.notifications],
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        if (!rpcResult.usedRpc) {
          try {
            for (const po of createdPos) {
              const poDoc = { ...po };
              delete poDoc.logs;
              await saveSupabaseRecord('purchaseOrders', po.id, poDoc, true, activeCompanyId);
              if (po.logs?.[0]) {
                try {
                  await appendPoLog(po.id, po.logs[0], activeCompanyId);
                } catch (logErr) {
                  console.warn('[createDraftPurchaseOrdersFromMrp] appendPoLog non-fatal:', logErr);
                }
              }
            }
          } catch (err) {
            setState((prev) => ({ ...prev, purchaseOrders: prevPos }));
            toast.error(
              `Gagal menyimpan Draft PO MRP ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
            );
            return [];
          }
        }
        try {
          await createImmutableRecord('notifications', mrpNotif.id, { ...mrpNotif }, activeCompanyId);
        } catch (notifErr) {
          console.warn('[createDraftPurchaseOrdersFromMrp] notification sync non-fatal:', notifErr);
        }
      }

      await ensureSeedLocked();
      await recordAudit(
        'Procurement',
        'Konversi MRP ke Draft PO',
        createdPos.map((p) => p.id).join(','),
        createdPos.map((p) => p.poNumber).join(', '),
        `${createdPos.length} Draft PO (${input.recommendedSkuCount} SKU, Horizon ${input.horizonEndDate})`
      );
      toast.success(
        `${createdPos.length} Draft Purchase Order berhasil dibuat dari MRP Wizard (${createdPos.map((p) => p.poNumber).join(', ')}).`
      );
      return createdPos;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      ensureSeedLocked,
      makeId,
      recordAudit,
      setState,
      state.purchaseOrders,
      state.settings,
      state.suppliers,
      state.warehouses,
    ]
  );

  return {
    createPurchaseOrder,
    transitionPurchaseOrder,
    deletePurchaseOrder,
    clearDummyPurchaseOrders,
    receiveGoodsFromPo,
    saveVendorRfq,
    submitVendorRfqQuote,
    awardRfqToPo,
    deleteVendorRfq,
    createAndPostLandedCost,
    bulkDeletePurchaseOrders,
    bulkApprovePurchaseOrders,
    bulkDeleteVendorRfqs,
    runMrpSimulation,
    createDraftPurchaseOrdersFromMrp,
  };
}

