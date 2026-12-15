import { useCallback } from 'react';
import { toast } from 'sonner';
import {
  calculateOrderTotals,
  canDeleteDocumentSafely,
  canTransitionSoStatus,
  checkSoStockAvailability,
  computeBalancedIdrSplit,
  computeChangedFieldsDiff,
  computeCustomerOverdueArIdr,
  computeInvoiceStatus,
  computeOpenArForCustomerIdr,
  computeWarehouseReservedByProduct,
  consumeInventoryCostLayers,
  convertToIdr,
  evaluateSalesOrderApprovalNeeds,
  findSeededDummyOrderTargets,
  formatApprovalTriggerReasonLabel,
  getEffectiveTaxRatePercent,
  isDateInClosedPeriod,
  isServiceOrderItem,
  recalculateProductMovingAvgCostIdr,
  sanitizeString,
  splitOrderSubtotalByService,
  validateBuyerForSalesOrder,
} from '../../models/erpLogic';
import {
  buildSoTransitionNotification,
  evaluateStockAlertNotifications,
  type StockAlertSubject,
} from '../../models/notificationModel';
import {
  buildNextSequentialDocNumber,
  computeDueDateFromPaymentTerm,
  computeValidityPeriodLabel,
  getDefaultQuotationOpeningText,
  getDefaultQuotationTerms,
  getDefaultSalesDeliveryLocation,
  getDefaultSalesIncoterm,
  getDefaultSalesOrderTerms,
  inheritTermsFromQuotation,
  mapCustomerToPaymentTerm,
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
  type GoodsReturn,
  type GoodsReturnItem,
  type GoodsReturnType,
  type JournalEntry,
  type OrderItem,
  type QuotationStatus,
  type SalesOrder,
  type SalesQuotation,
  type SoStatus,
  type StockMovement,
} from '../../models/types';
import {
  createImmutableRecord,
  deleteSupabaseMixedEntries,
  deleteSupabaseRecord,
  recordStockMovementAtomicRpc,
  saveSupabaseRecord,
  uploadPodDocument,
  upsertApprovalRequestInSupabase,
  upsertInventoryCostLayerInSupabase,
} from '../../services/supabaseService';
import type { DomainControllerDeps } from './controllerTypes';

export function useSalesController(deps: DomainControllerDeps) {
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

  const createSalesOrder = useCallback(
    async (input: {
      customerId: string;
      warehouseId: string;
      currency: CurrencyCode;
      dueDate: string;
      notes: string;
      quotationId?: string;
      quotationNumber?: string;
      paymentTerm?: string;
      paymentTermCustom?: string;
      incoterm?: string;
      deliveryLocation?: string;
      termsAndConditions?: string;
      items: Array<{
        productId: string;
        qty: number;
        unitPrice: number;
        listPrice?: number;
        discountPercent?: number;
        isService?: boolean;
        productName?: string;
        sku?: string;
        uomCode?: string;
      }>;
      confirmImmediately?: boolean;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'so:create')) {
        toast.error('Role Anda tidak memiliki izin membuat Sales Order.');
        return false;
      }
      const customer = state.customers.find((c) => c.id === input.customerId);
      const warehouse = state.warehouses.find((w) => w.id === input.warehouseId);
      if (!customer || !warehouse) return false;

      const orderItems: OrderItem[] = [];
      let maxDiscountPercent = 0;
      for (const it of input.items) {
        const prod = state.products.find((p) => p.id === it.productId);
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
        const baseListPrice = Math.max(0, Number(it.listPrice ?? prod?.sellPrice ?? price) || 0);
        const computedDiscount =
          it.discountPercent !== undefined
            ? Math.max(0, Math.min(100, Math.round(Number(it.discountPercent) * 100) / 100))
            : baseListPrice > 0 && price < baseListPrice
              ? Math.round(((baseListPrice - price) / baseListPrice) * 10000) / 100
              : 0;
        if (computedDiscount > maxDiscountPercent) {
          maxDiscountPercent = computedDiscount;
        }
        orderItems.push({
          productId: prod?.id || sanitizeString(it.productId, 128) || makeId('svc'),
          sku: prod?.sku || sanitizeString(it.sku, 40) || 'SRV-MANUAL',
          productName: prod?.name || manualName,
          uomCode: prod?.uomCode || sanitizeString(it.uomCode, 16) || 'JASA',
          qty,
          fulfilledQty: 0,
          unitPrice: price,
          ...(baseListPrice > 0 ? { listPrice: baseListPrice } : {}),
          ...(computedDiscount > 0 ? { discountPercent: computedDiscount } : {}),
          lineTotal: Math.round(qty * price * 100) / 100,
          ...(isService ? { isService: true } : {}),
        });
      }
      if (orderItems.length === 0) {
        toast.error('Minimal 1 item valid harus dipilih.');
        return false;
      }

      const defaultBuyerTerm = mapCustomerToPaymentTerm(customer);
      const paymentTerm = sanitizeString(input.paymentTerm || defaultBuyerTerm.paymentTerm, 80);
      const paymentTermCustom =
        paymentTerm === 'Custom'
          ? sanitizeString(input.paymentTermCustom || defaultBuyerTerm.paymentTermCustom, 120)
          : '';
      if (paymentTerm === 'Custom' && !paymentTermCustom) {
        toast.error('Isi keterangan Payment Term Custom.');
        return false;
      }
      const incoterm = sanitizeString(input.incoterm || getDefaultSalesIncoterm(), 80);
      const deliveryLocation = sanitizeString(
        input.deliveryLocation || getDefaultSalesDeliveryLocation(incoterm, customer, warehouse),
        300
      );
      if (!deliveryLocation) {
        toast.error('Lokasi pengiriman pada Terms & Conditions wajib diisi.');
        return false;
      }
      const termsAndConditions = sanitizeString(
        input.termsAndConditions || getDefaultSalesOrderTerms(),
        2000
      );

      const totals = calculateOrderTotals(orderItems, getEffectiveTaxRatePercent(state.settings));
      const newOrderAmountIdr = convertToIdr(
        totals.totalAmount,
        input.currency,
        state.settings.defaultExchangeRateUsdIdr
      );
      const openArIdr = computeOpenArForCustomerIdr(
        state.invoices,
        customer.id,
        state.settings.defaultExchangeRateUsdIdr
      );
      const overdueArIdr = computeCustomerOverdueArIdr({
        invoices: state.invoices,
        customerId: customer.id,
        defaultExchangeRateUsdIdr: state.settings.defaultExchangeRateUsdIdr,
      });
      const approvalEval = evaluateSalesOrderApprovalNeeds({
        customer,
        newOrderAmountIdr,
        openArIdr,
        overdueArIdr,
        maxDiscountPercent,
        actorRole: currentUser.role,
        rules: state.approvalRules,
      });

      if (approvalEval.blocked) {
        toast.error(approvalEval.blockReason || 'Buyer berstatus Blacklisted — transaksi diblokir.');
        return false;
      }

      const reservedInWh = computeWarehouseReservedByProduct(
        state.salesOrders,
        warehouse.id,
        state.products
      );
      const stockCheck = checkSoStockAvailability(
        orderItems,
        warehouse.id,
        state.products,
        reservedInWh
      );
      if (!approvalEval.needsApproval && input.confirmImmediately && !stockCheck.sufficient) {
        toast.error(
          'Stok tersedia (ATP) di gudang belum mencukupi setelah memperhitungkan reservasi SO aktif. Simpan sebagai Draft atau kurangi qty.'
        );
        return false;
      }

      const now = new Date().toISOString();
      const soId = makeId('so');
      const soNumber = buildNextSequentialDocNumber(
        'SO-2026-',
        state.salesOrders.map((s) => s.soNumber),
        160
      );
      const status: SoStatus = approvalEval.needsApproval
        ? 'Draft'
        : input.confirmImmediately
          ? 'Confirmed'
          : 'Draft';
      const approvalStatus: DocumentApprovalStatus = approvalEval.needsApproval
        ? 'Pending Approval'
        : 'Not Required';
      const approvalRequestId = approvalEval.needsApproval ? makeId('apr') : undefined;

      const newApprovalReq: ApprovalRequest | null = approvalEval.needsApproval
        ? {
            id: approvalRequestId!,
            requestNumber: buildNextSequentialDocNumber(
              'APR-2026-',
              state.approvalRequests.map((r) => r.requestNumber),
              4
            ),
            documentType: 'SALES_ORDER',
            documentId: soId,
            documentNumber: soNumber,
            counterpartyId: customer.id,
            counterpartyName: customer.name,
            currency: input.currency,
            documentAmount: totals.totalAmount,
            documentAmountIdr: newOrderAmountIdr,
            triggerReasons: approvalEval.triggerReasons,
            triggerSummary:
              approvalEval.triggerSummary ||
              approvalEval.triggerReasons.map((r) => formatApprovalTriggerReasonLabel(r)).join(' · '),
            maxDiscountPercent,
            customerCreditLimitIdr: Number(customer.creditLimit || 0),
            customerOpenArIdr: openArIdr,
            customerOverdueArIdr: overdueArIdr,
            status: 'Pending',
            requiredApproverRole: approvalEval.requiredApproverRole,
            requestedBy: currentUser.uid,
            requestedByName: currentUser.displayName,
            requestedByRole: currentUser.role,
            requestedAt: now,
            createdAt: now,
            updatedAt: now,
          }
        : null;

      const approvalNotif: AppNotification | null = newApprovalReq
        ? {
            id: makeId('ntf'),
            title: `Approval SO ${soNumber} (${approvalEval.requiredApproverRole})`,
            message: `${soNumber} — ${customer.name} membutuhkan persetujuan ${approvalEval.requiredApproverRole}: ${
              approvalEval.triggerSummary ||
              approvalEval.triggerReasons.map((r) => formatApprovalTriggerReasonLabel(r)).join('; ')
            }.`,
            severity: 'warning',
            targetRoles:
              approvalEval.requiredApproverRole === 'Direktur'
                ? ['Direktur']
                : ['Manager', 'Direktur'],
            readBy: [],
            linkModule: 'system',
            createdAt: now,
          }
        : null;

      const newSo: SalesOrder = {
        id: soId,
        soNumber,
        customerId: customer.id,
        customerName: customer.name,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        currency: input.currency,
        status,
        items: orderItems,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        dueDate: input.dueDate,
        ...(input.quotationId ? { quotationId: sanitizeString(input.quotationId, 128) } : {}),
        ...(input.quotationNumber ? { quotationNumber: sanitizeString(input.quotationNumber, 48) } : {}),
        notes: sanitizeString(input.notes, BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH),
        paymentTerm,
        ...(paymentTermCustom ? { paymentTermCustom } : {}),
        incoterm,
        deliveryLocation,
        termsAndConditions,
        approvalStatus,
        ...(approvalRequestId ? { approvalRequestId } : {}),
        maxDiscountPercent,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      };

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('salesOrders', soId, { ...newSo }, true, activeCompanyId);
          if (newApprovalReq) {
            await upsertApprovalRequestInSupabase(newApprovalReq, activeCompanyId);
          }
          if (approvalNotif) {
            await createImmutableRecord('notifications', approvalNotif.id, { ...approvalNotif }, activeCompanyId);
          }
        } catch (dbErr) {
          console.error('[SO save error]', dbErr);
          toast.error(
            `Gagal menyimpan Sales Order ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      setState((prev) => ({
        ...prev,
        salesOrders: prev.salesOrders.some((s) => s.id === soId)
          ? prev.salesOrders
          : [newSo, ...prev.salesOrders],
        approvalRequests: newApprovalReq
          ? [newApprovalReq, ...prev.approvalRequests]
          : prev.approvalRequests,
        notifications: approvalNotif
          ? [approvalNotif, ...prev.notifications]
          : prev.notifications,
      }));
      try {
        await recordAudit(
          'Sales',
          `Buat ${soNumber}`,
          soId,
          soNumber,
          approvalEval.needsApproval
            ? `Customer: ${customer.name} · Dialihkan ke Approval Center (${approvalEval.requiredApproverRole})`
            : `Customer: ${customer.name}`,
          {
            tableName: 'sales_orders',
            recordId: soId,
            changedFields: computeChangedFieldsDiff(
              null,
              {
                soNumber,
                status,
                approvalStatus,
                maxDiscountPercent,
                totalAmount: totals.totalAmount,
              },
              ['soNumber', 'status', 'approvalStatus', 'maxDiscountPercent', 'totalAmount']
            ),
          }
        );
      } catch (audErr) {
        console.warn('[SO audit warning]', audErr);
      }
      if (approvalEval.needsApproval) {
        toast.warning(
          `${soNumber} disimpan sebagai Draft & dialihkan ke Approval Center (${approvalEval.requiredApproverRole}): ${
            approvalEval.triggerSummary ||
            approvalEval.triggerReasons.map((r) => formatApprovalTriggerReasonLabel(r)).join(' · ')
          }.`
        );
      } else {
        toast.success(`${soNumber} berhasil dibuat (${status}).`);
      }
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
      state.customers,
      state.invoices,
      state.products,
      state.salesOrders,
      state.settings,
      state.warehouses,
    ]
  );

  const transitionSalesOrder = useCallback(
    async (soId: string, nextStatus: SoStatus) => {
      if (!currentUser) return;
      const so = state.salesOrders.find((s) => s.id === soId);
      if (!so) return;
      if (!canTransitionSoStatus(so.status, nextStatus)) {
        toast.error(`Transisi ${so.status} -> ${nextStatus} tidak valid.`);
        return;
      }
      if (nextStatus === 'Confirmed' && !hasPermission(currentUser.role, 'so:create')) {
        toast.error('Akses ditolak.');
        return;
      }
      if (
        ['Invoiced', 'Closed'].includes(nextStatus) &&
        !hasPermission(currentUser.role, 'accounting:write') &&
        !hasPermission(currentUser.role, 'so:create')
      ) {
        toast.error('Akses ditolak.');
        return;
      }
      if (nextStatus === 'Confirmed') {
        const reservedForOthers = computeWarehouseReservedByProduct(
          state.salesOrders,
          so.warehouseId,
          state.products,
          so.id
        );
        const stockCheck = checkSoStockAvailability(
          so.items,
          so.warehouseId,
          state.products,
          reservedForOthers
        );
        if (!stockCheck.sufficient) {
          toast.error(
            'Stok tersedia (ATP) di gudang tidak cukup untuk mengonfirmasi SO ini (mempertimbangkan reservasi SO aktif lain).'
          );
          return;
        }
      }
      if (nextStatus === 'Confirmed' || nextStatus === 'Invoiced') {
        const customer = state.customers.find((c) => c.id === so.customerId);
        if (customer) {
          const newOrderAmountIdr = convertToIdr(
            so.totalAmount,
            so.currency,
            state.settings.defaultExchangeRateUsdIdr
          );
          const openArIdr = computeOpenArForCustomerIdr(
            state.invoices,
            customer.id,
            state.settings.defaultExchangeRateUsdIdr
          );
          const buyerCheck = validateBuyerForSalesOrder({
            customer,
            newOrderAmountIdr,
            openArIdr,
          });
          if (!buyerCheck.allowed) {
            toast.error(buyerCheck.reason || 'Buyer belum memenuhi syarat verifikasi / Credit Limit.');
            return;
          }
        }
      }

      const now = new Date().toISOString();
      if (nextStatus === 'Invoiced') {
        const lockCheck = isDateInClosedPeriod(now.slice(0, 10), state.periodClosings, state.accountingPeriods);
        if (lockCheck.locked) {
          toast.error(
            `Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Tidak dapat menerbitkan Invoice AR & Jurnal.`
          );
          return;
        }
      }
      const existingAr = state.invoices.find(
        (inv) =>
          inv.ledgerType === 'AR' &&
          (inv.referenceOrderId === so.id ||
            (so.invoiceNumber && inv.invoiceNumber === so.invoiceNumber))
      );
      let invoiceNumber = so.invoiceNumber || existingAr?.invoiceNumber;
      let createdInvoice: AccountingInvoice | null = null;

      if (nextStatus === 'Invoiced' && !existingAr && !so.invoiceNumber) {
        invoiceNumber = `INV-AR-${Date.now().toString().slice(-6)}`;
        createdInvoice = {
          id: makeId('inv_ar'),
          invoiceNumber,
          ledgerType: 'AR',
          counterpartyId: so.customerId,
          counterpartyName: so.customerName,
          referenceOrderId: so.id,
          referenceOrderNumber: so.soNumber,
          currency: so.currency,
          exchangeRate: state.settings.defaultExchangeRateUsdIdr,
          totalAmount: so.totalAmount,
          paidAmount: 0,
          balanceDue: so.totalAmount,
          status: 'UNPAID',
          issueDate: now.slice(0, 10),
          dueDate: so.dueDate || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
          createdBy: currentUser.uid,
          createdAt: now,
          updatedAt: now,
          payments: [],
        };
      }

      const autoJournals: JournalEntry[] = [];
      if (createdInvoice) {
        const fxRate = state.settings.defaultExchangeRateUsdIdr;
        const totalArIdr = convertToIdr(so.totalAmount, so.currency, fxRate);
        const subtotalIdr = convertToIdr(so.subtotal ?? so.totalAmount, so.currency, fxRate);
        const ppnOutIdr = Math.max(0, totalArIdr - subtotalIdr);
        const { stockSubtotal: stockOrigin, serviceSubtotal: serviceOrigin } = splitOrderSubtotalByService(
          so.items,
          state.products
        );
        let stockSubtotalIdr = convertToIdr(stockOrigin, so.currency, fxRate);
        let serviceSubtotalIdr = convertToIdr(serviceOrigin, so.currency, fxRate);
        if (stockSubtotalIdr + serviceSubtotalIdr !== subtotalIdr) {
          if (serviceSubtotalIdr > 0 && stockSubtotalIdr === 0) {
            serviceSubtotalIdr = subtotalIdr;
          } else {
            stockSubtotalIdr = Math.max(0, subtotalIdr - serviceSubtotalIdr);
          }
        }

        const soServiceNames = so.items
          .filter((it) => isServiceOrderItem(it, state.products))
          .map((it) => it.productName)
          .filter(Boolean);
        const soServiceMemo =
          soServiceNames.length > 0
            ? `Jasa / Non-Stok: ${soServiceNames.join(', ')} (${so.soNumber})`
            : `Tagihan Jasa / Non-Stok (${so.soNumber})`;

        const arJournal = buildResolvedJournalEntry({
          entryDate: now.slice(0, 10),
          journalType: 'Penjualan (AR)',
          referenceType: 'INVOICE_AR',
          referenceId: createdInvoice.id,
          referenceNumber: createdInvoice.invoiceNumber,
          description: `Penagihan Penjualan ${so.soNumber} — ${so.customerName || 'Customer'}`,
          rawLines: [
            {
              preferredAccountId: 'coa_1201',
              fallbackCode: '1201',
              fallbackName: 'Piutang Usaha (AR)',
              debitIdr: totalArIdr,
              creditIdr: 0,
              memo: `Piutang ${so.customerName || ''}`,
            },
            {
              preferredAccountId: 'coa_4101',
              fallbackCode: '4101',
              fallbackName: 'Penjualan Barang Dagang',
              debitIdr: 0,
              creditIdr: stockSubtotalIdr,
              memo: `Pendapatan Penjualan ${so.soNumber}`,
            },
            {
              preferredAccountId: 'coa_4101',
              fallbackCode: '4101',
              fallbackName: 'Penjualan Barang Dagang',
              debitIdr: 0,
              creditIdr: serviceSubtotalIdr,
              memo: soServiceMemo,
            },
            {
              preferredAccountId: 'coa_2201',
              fallbackCode: '2201',
              fallbackName: 'PPN Keluaran',
              debitIdr: 0,
              creditIdr: ppnOutIdr,
              memo: `PPN Keluaran ${createdInvoice.invoiceNumber}`,
            },
          ],
        });
        if (arJournal) autoJournals.push(arJournal);

        const cogsIdr = so.items.reduce((sum, it) => {
          if (isServiceOrderItem(it, state.products)) return sum;
          const prod = state.products.find((p) => p.id === it.productId);
          if (!prod) return sum;
          const effectiveQty = it.fulfilledQty > 0 ? it.fulfilledQty : it.qty;
          return sum + effectiveQty * convertToIdr(prod.buyPrice, prod.currency, fxRate);
        }, 0);
        if (cogsIdr > 0) {
          const cogsJournal = buildResolvedJournalEntry({
            entryDate: now.slice(0, 10),
            journalType: 'Penjualan (AR)',
            referenceType: 'SO',
            referenceId: so.id,
            referenceNumber: so.soNumber,
            description: `Pengakuan Harga Pokok Penjualan ${so.soNumber}`,
            sequenceOffset: 1,
            rawLines: [
              {
                preferredAccountId: 'coa_5101',
                fallbackCode: '5101',
                fallbackName: 'Harga Pokok Penjualan (HPP)',
                debitIdr: cogsIdr,
                creditIdr: 0,
                memo: `HPP ${so.soNumber}`,
              },
              {
                preferredAccountId: 'coa_1301',
                fallbackCode: '1301',
                fallbackName: 'Persediaan Barang Dagang',
                debitIdr: 0,
                creditIdr: cogsIdr,
                memo: `Keluar persediaan ${so.soNumber}`,
              },
            ],
          });
          if (cogsJournal) autoJournals.push(cogsJournal);
        }
      }

      const soTransitionNotif = buildSoTransitionNotification({
        id: makeId('ntf'),
        soNumber: so.soNumber,
        customerName: so.customerName,
        warehouseName: so.warehouseName,
        nextStatus,
        actorName: currentUser.displayName,
        invoiceNumber,
        createdAt: now,
      });

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        salesOrders: prev.salesOrders.map((s) =>
          s.id === soId ? { ...s, status: nextStatus, invoiceNumber, updatedAt: now } : s
        ),
        invoices: createdInvoice ? [createdInvoice, ...prev.invoices] : prev.invoices,
        journalEntries:
          autoJournals.length > 0 ? [...autoJournals, ...prev.journalEntries] : prev.journalEntries,
        notifications: soTransitionNotif
          ? [soTransitionNotif, ...prev.notifications]
          : prev.notifications,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord(
            'salesOrders',
            soId,
            { status: nextStatus, invoiceNumber },
            false,
            activeCompanyId
          );
          if (createdInvoice) {
            const invPayload = { ...createdInvoice };
            delete invPayload.payments;
            await saveSupabaseRecord('invoices', createdInvoice.id, invPayload, true, activeCompanyId);
          }
          for (const jrn of autoJournals) {
            await saveSupabaseRecord('journalEntries', jrn.id, { ...jrn }, true, activeCompanyId);
          }
          if (soTransitionNotif) {
            try {
              await createImmutableRecord(
                'notifications',
                soTransitionNotif.id,
                { ...soTransitionNotif },
                activeCompanyId
              );
            } catch (notifErr) {
              console.warn('[SO transition] notification insert warning:', notifErr);
            }
          }
        } catch (dbErr) {
          console.error('[SO transition error]', dbErr);
          setState(prevSnapshot);
          toast.error(
            `Gagal menyimpan perubahan SO ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return;
        }
      }
      await recordAudit('Sales', `${so.soNumber} -> ${nextStatus}`, so.id, so.soNumber);
      toast.success(`${so.soNumber} diperbarui ke ${nextStatus}.`);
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
      state.customers,
      state.invoices,
      state.periodClosings,
      state.products,
      state.salesOrders,
      state.settings.defaultExchangeRateUsdIdr,
    ]
  );

  const deliverSalesOrder = useCallback(
    async (
      soId: string,
      deliverQuantities: Record<string, number>,
      notes: string,
      pod?: { receiverName?: string; file?: File | null }
    ) => {
      if (
        !currentUser ||
        (!hasPermission(currentUser.role, 'so:deliver') && !hasPermission(currentUser.role, 'so:create'))
      ) {
        toast.error('Role Anda tidak memiliki izin pengiriman Sales Order.');
        return;
      }
      const so = state.salesOrders.find((s) => s.id === soId);
      if (!so || !['Confirmed', 'Partially Delivered'].includes(so.status)) {
        toast.error('SO harus Confirmed sebelum pengiriman.');
        return;
      }

      const now = new Date().toISOString();
      let podImageUrl = so.podImageUrl;
      let podFileName = so.podFileName;
      const podReceiverName = sanitizeString(pod?.receiverName, 120) || so.podReceiverName;

      if (pod?.file) {
        try {
          const uploaded = await uploadPodDocument(
            pod.file,
            authMode === 'supabase' ? 'supabase' : 'preview',
            activeCompanyId
          );
          podImageUrl = uploaded.url;
          podFileName = uploaded.fileName;
        } catch (err) {
          toast.error(err instanceof Error ? err.message : 'Gagal mengunggah dokumen e-POD.');
          return;
        }
      }
      const podTimestamp =
        pod?.receiverName || pod?.file ? now.slice(0, 16).replace('T', ' ') : so.podTimestamp;

      const newMovements: StockMovement[] = [];
      const updatedStocksMap: Record<string, Record<string, number>> = {};
      let workingLayers = [...(state.inventoryCostLayers || [])];
      let deliveredLineCount = 0;
      let shortageError: string | null = null;

      const updatedItems = so.items.map((item, idx) => {
        if (shortageError) return item;
        const lineKey = `line_${idx}`;
        const rawQty =
          deliverQuantities[lineKey] !== undefined
            ? deliverQuantities[lineKey]
            : deliverQuantities[item.productId];
        const reqQty = Math.max(0, Number(rawQty || 0));
        const remaining = Math.max(0, item.qty - item.fulfilledQty);
        const actual = Math.min(remaining, reqQty);
        if (actual <= 0) return item;

        const prod = state.products.find((p) => p.id === item.productId);
        const isService = Boolean(item.isService || prod?.isService);
        if (!prod && !isService) return item;
        deliveredLineCount += 1;
        if (!isService && prod) {
          const baseStocks = updatedStocksMap[prod.id] || { ...prod.warehouseStocks };
          const available = baseStocks[so.warehouseId] ?? 0;
          if (actual > available) {
            shortageError = `Stok ${prod.sku} di ${so.warehouseName} tidak mencukupi (tersedia: ${available}).`;
            return item;
          }
          const afterQty = available - actual;
          updatedStocksMap[prod.id] = {
            ...baseStocks,
            [so.warehouseId]: afterQty,
          };
          const fallbackUnitIdr =
            (Number(prod.movingAvgCostIdr) || 0) > 0
              ? Number(prod.movingAvgCostIdr)
              : convertToIdr(prod.buyPrice, prod.currency, state.settings.defaultExchangeRateUsdIdr);
          const consumed = consumeInventoryCostLayers({
            layers: workingLayers,
            productId: prod.id,
            warehouseId: so.warehouseId,
            qty: actual,
            valuationMethod: prod.valuationMethod || 'MOVING_AVERAGE',
            fallbackUnitCostIdr: fallbackUnitIdr,
            updatedAt: now,
          });
          workingLayers = consumed.updatedLayers;

          newMovements.push({
            id: makeId('mov'),
            movementNumber: `GI-${Date.now().toString().slice(-6)}-${idx + 1}`,
            type: 'GOODS_ISSUE',
            referenceType: 'SO',
            referenceId: so.id,
            referenceNumber: so.soNumber,
            productId: prod.id,
            productSku: prod.sku,
            productName: prod.name,
            warehouseId: so.warehouseId,
            warehouseName: so.warehouseName,
            quantityDelta: -actual,
            beforeQty: available,
            afterQty,
            unitCost: prod.buyPrice,
            unitCostIdr: consumed.unitCogsIdr,
            totalCostIdr: consumed.totalCogsIdr,
            ...(consumed.resolvedBatchNumber ? { batchNumber: consumed.resolvedBatchNumber } : {}),
            ...(consumed.resolvedSerialNumber ? { serialNumber: consumed.resolvedSerialNumber } : {}),
            notes: sanitizeString(notes, 400) || `Pengiriman ${so.soNumber}`,
            createdBy: currentUser.uid,
            createdByName: currentUser.displayName,
            createdAt: now,
          });
        }

        return {
          ...item,
          fulfilledQty: item.fulfilledQty + actual,
        };
      });

      if (shortageError) {
        toast.error(shortageError);
        return;
      }

      if (deliveredLineCount === 0) {
        toast.error('Masukkan minimal 1 kuantitas pengiriman.');
        return;
      }

      const allDelivered = updatedItems.every((i) => i.fulfilledQty >= i.qty);
      const nextStatus: SoStatus = allDelivered ? 'Fully Delivered' : 'Partially Delivered';
      const podPatch = {
        ...(podImageUrl ? { podImageUrl, podFileName } : {}),
        ...(podReceiverName ? { podReceiverName } : {}),
        ...(podTimestamp ? { podTimestamp } : {}),
      };

      const stockAlertSubjects: StockAlertSubject[] = Object.entries(updatedStocksMap)
        .map(([pid, nextStocks]) => {
          const beforeProd = state.products.find((p) => p.id === pid);
          if (!beforeProd) return null;
          return {
            beforeProduct: beforeProd,
            afterProduct: { ...beforeProd, warehouseStocks: nextStocks, updatedAt: now },
            warehouseId: so.warehouseId,
            warehouseName: so.warehouseName,
          };
        })
        .filter((s): s is NonNullable<typeof s> => Boolean(s));

      const stockAlerts = evaluateStockAlertNotifications({
        subjects: stockAlertSubjects,
        existingNotifications: state.notifications,
        makeId,
        nowIso: now,
      });

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => {
          if (!updatedStocksMap[p.id]) return p;
          const nextAvg = recalculateProductMovingAvgCostIdr({
            product: p,
            costLayers: workingLayers,
            usdToIdrRate: state.settings.defaultExchangeRateUsdIdr,
          });
          return {
            ...p,
            warehouseStocks: updatedStocksMap[p.id],
            movingAvgCostIdr: nextAvg,
            updatedAt: now,
          };
        }),
        inventoryCostLayers: workingLayers,
        salesOrders: prev.salesOrders.map((s) =>
          s.id === so.id ? { ...s, items: updatedItems, status: nextStatus, ...podPatch, updatedAt: now } : s
        ),
        stockMovements: [...newMovements, ...prev.stockMovements],
        notifications:
          stockAlerts.length > 0 ? [...stockAlerts, ...prev.notifications] : prev.notifications,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          for (const mov of newMovements) {
            const prodStocks = updatedStocksMap[mov.productId];
            try {
              await recordStockMovementAtomicRpc({
                productId: mov.productId,
                warehouseStocks: prodStocks || {},
                movement: mov,
                companyId: activeCompanyId,
              });
            } catch (movErr) {
              console.warn('[deliverSalesOrder: stock movement fallback]:', movErr);
              if (prodStocks) {
                await saveSupabaseRecord('products', mov.productId, { warehouseStocks: prodStocks }, false, activeCompanyId);
              }
            }
          }
          for (const [pid, stocks] of Object.entries(updatedStocksMap)) {
            try {
              await saveSupabaseRecord('products', pid, { warehouseStocks: stocks }, false, activeCompanyId);
            } catch (pErr) {
              console.warn('[deliverSalesOrder: product stock sync warning]:', pErr);
            }
          }
          for (const layer of workingLayers) {
            if (layer.updatedAt === now) {
              await upsertInventoryCostLayerInSupabase(layer, activeCompanyId);
            }
          }
          await saveSupabaseRecord(
            'salesOrders',
            so.id,
            { items: updatedItems, status: nextStatus, ...podPatch },
            false,
            activeCompanyId
          );
          for (const alert of stockAlerts) {
            try {
              await createImmutableRecord('notifications', alert.id, { ...alert }, activeCompanyId);
            } catch (notifErr) {
              console.warn('[SO deliver] stock alert sync warning:', notifErr);
            }
          }
        } catch (dbErr) {
          console.error('[SO deliver error]', dbErr);
          setState(prevSnapshot);
          toast.error(
            `Gagal menyimpan pengiriman SO ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return;
        }
      }
      await recordAudit(
        'Sales',
        `Pengiriman ${so.soNumber}`,
        so.id,
        so.soNumber,
        `Status: ${nextStatus}${podReceiverName ? `; Penerima e-POD: ${podReceiverName}` : ''}`
      );
      toast.success(`Pengiriman ${so.soNumber} tercatat (${nextStatus}).`);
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
      state.salesOrders,
      state.settings.defaultExchangeRateUsdIdr,
    ]
  );

  const deleteSalesOrder = useCallback(
    async (soId: string) => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus Sales Order.');
        return;
      }
      const target = state.salesOrders.find((s) => s.id === soId);
      if (!target) return;
      const deleteCheck = canDeleteDocumentSafely({
        docLabel: target.soNumber,
        status: target.status,
        fulfilledQtyTotal: target.items.reduce((s, it) => s + (Number(it.fulfilledQty) || 0), 0),
      });
      if (!deleteCheck.allowed) {
        toast.error(`${target.soNumber}: ${deleteCheck.reason}`);
        return;
      }
      const prevSnap = state.salesOrders;
      setState((prev) => ({
        ...prev,
        salesOrders: prev.salesOrders.filter((s) => s.id !== soId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('salesOrders', soId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, salesOrders: prevSnap }));
          toast.error(
            `Gagal menghapus Sales Order: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return;
        }
      }
      await ensureSeedLocked();
      await recordAudit('Sales', `Hapus ${target.soNumber}`, soId, target.soNumber, target.customerName, {
        tableName: 'sales_orders',
        recordId: soId,
      });
      toast.success(`Sales Order ${target.soNumber} dihapus.`);
    },
    [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state.salesOrders]
  );

  const clearDummySalesOrders = useCallback(async () => {
    if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
      toast.error('Hanya Direktur yang dapat menghapus SO dummy.');
      return;
    }
    const expectedSeed =
      authMode === 'supabase' && activeCompanyId
        ? remapSeedStateForCompany(createInitialSeedState(), activeCompanyId, currentUser.uid)
        : createInitialSeedState();
    const targets = findSeededDummyOrderTargets(state, expectedSeed);
    if (targets.soIds.length === 0) {
      toast.info('Tidak ada SO dummy yang tersisa.');
      return;
    }
    const soSet = new Set(targets.soIds);
    const prevSnap = state.salesOrders;
    setState((prev) => ({
      ...prev,
      salesOrders: prev.salesOrders.filter((s) => !soSet.has(s.id)),
    }));
    if (authMode === 'supabase' && activeCompanyId) {
      try {
        await deleteSupabaseMixedEntries(
          targets.soIds.map((id) => ({ col: 'salesOrders' as const, id })),
          activeCompanyId
        );
      } catch (err) {
        setState((prev) => ({ ...prev, salesOrders: prevSnap }));
        toast.error(
          `Gagal menghapus SO dummy: ${err instanceof Error ? err.message : 'Kesalahan database'}`
        );
        return;
      }
    }
    await ensureSeedLocked();
    await recordAudit(
      'Sales',
      'Hapus Semua SO Dummy',
      'seed_cleanup_so',
      `${targets.soIds.length} SO dummy`
    );
    toast.success(`${targets.soIds.length} Sales Order dummy berhasil dihapus.`);
  }, [activeCompanyId, authMode, currentUser, ensureSeedLocked, recordAudit, setState, state]);

  const saveSalesQuotation = useCallback(
    async (input: {
      id?: string;
      isNew: boolean;
      customerId: string;
      warehouseId: string;
      currency: CurrencyCode;
      validUntil: string;
      validityPeriod?: string;
      leadTime?: string;
      paymentTerm?: string;
      paymentTermCustom?: string;
      incoterm?: string;
      deliveryLocation?: string;
      termsAndConditions?: string;
      openingText?: string;
      notes: string;
      items: Array<{
        productId: string;
        qty: number;
        unitPrice: number;
        isService?: boolean;
        productName?: string;
        sku?: string;
        uomCode?: string;
      }>;
      sendImmediately?: boolean;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'quotation:write')) {
        toast.error('Role Anda tidak memiliki izin membuat/mengubah Quotation.');
        return false;
      }
      const customer = state.customers.find((c) => c.id === input.customerId);
      const warehouse = state.warehouses.find((w) => w.id === input.warehouseId);
      if (!customer || !warehouse || input.items.length === 0) {
        toast.error('Lengkapi Buyer, Gudang, dan minimal 1 produk.');
        return false;
      }
      const orderItems: OrderItem[] = [];
      for (const it of input.items) {
        const prod = state.products.find((p) => p.id === it.productId);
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
          productName: prod?.name || manualName,
          uomCode: prod?.uomCode || sanitizeString(it.uomCode, 16) || 'JASA',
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

      const defaultBuyerTerm = mapCustomerToPaymentTerm(customer);
      const paymentTerm = sanitizeString(input.paymentTerm || defaultBuyerTerm.paymentTerm, 80);
      const paymentTermCustom =
        paymentTerm === 'Custom'
          ? sanitizeString(input.paymentTermCustom || defaultBuyerTerm.paymentTermCustom, 120)
          : '';
      if (paymentTerm === 'Custom' && !paymentTermCustom) {
        toast.error('Isi keterangan Payment Term Custom.');
        return false;
      }
      const incoterm = sanitizeString(input.incoterm || getDefaultSalesIncoterm(), 80);
      const deliveryLocation = sanitizeString(
        input.deliveryLocation || getDefaultSalesDeliveryLocation(incoterm, customer, warehouse),
        300
      );
      if (!deliveryLocation) {
        toast.error('Lokasi pengiriman pada Terms & Conditions wajib diisi.');
        return false;
      }

      const now = new Date().toISOString();
      const validUntil = sanitizeString(input.validUntil, 32) || now.slice(0, 10);
      const validityPeriod = sanitizeString(
        input.validityPeriod || computeValidityPeriodLabel(now.slice(0, 10), validUntil),
        80
      );
      const leadTime = sanitizeString(input.leadTime || '3-5 Hari Kerja setelah PO diterima', 80);
      const termsAndConditions = sanitizeString(
        input.termsAndConditions || getDefaultQuotationTerms(),
        2000
      );
      const openingText = sanitizeString(
        input.openingText || getDefaultQuotationOpeningText(state.settings.companyName),
        1000
      );

      const totals = calculateOrderTotals(orderItems, getEffectiveTaxRatePercent(state.settings));
      const qtId = input.isNew ? makeId('qt') : input.id || makeId('qt');
      const existing = state.salesQuotations.find((q) => q.id === qtId);
      const quotationNumber =
        existing?.quotationNumber ||
        buildNextSequentialDocNumber(
          'QTN-2026-',
          state.salesQuotations.map((q) => q.quotationNumber),
          1
        );
      const status: QuotationStatus = input.sendImmediately
        ? 'Sent'
        : existing?.status || 'Draft';

      const quotation: SalesQuotation = {
        id: qtId,
        quotationNumber,
        customerId: customer.id,
        customerName: customer.name,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        currency: input.currency,
        status,
        items: orderItems,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        validUntil,
        validityPeriod,
        leadTime,
        paymentTerm,
        ...(paymentTermCustom ? { paymentTermCustom } : {}),
        incoterm,
        deliveryLocation,
        termsAndConditions,
        ...(openingText ? { openingText } : {}),
        notes: sanitizeString(input.notes, BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH),
        createdBy: existing?.createdBy || currentUser.uid,
        createdByName: existing?.createdByName || currentUser.displayName,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      const prevQtSnap = state.salesQuotations;
      setState((prev) => ({
        ...prev,
        salesQuotations: input.isNew
          ? [quotation, ...prev.salesQuotations]
          : prev.salesQuotations.map((q) => (q.id === qtId ? { ...q, ...quotation } : q)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('salesQuotations', qtId, { ...quotation }, input.isNew, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, salesQuotations: prevQtSnap }));
          toast.error(
            `Gagal menyimpan quotation: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }
      await recordAudit(
        'Sales',
        input.isNew ? `Buat Quotation ${quotationNumber}` : `Update Quotation ${quotationNumber}`,
        qtId,
        quotationNumber,
        customer.name
      );
      toast.success(`${quotationNumber} berhasil disimpan (${status}).`);
      return true;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      recordAudit,
      setState,
      state.customers,
      state.products,
      state.salesQuotations,
      state.settings,
      state.warehouses,
    ]
  );

  const updateQuotationStatus = useCallback(
    async (qtId: string, status: QuotationStatus): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'quotation:write')) {
        toast.error('Role Anda tidak memiliki izin mengubah status Quotation.');
        return false;
      }
      const qt = state.salesQuotations.find((q) => q.id === qtId);
      if (!qt) return false;
      const now = new Date().toISOString();
      const prevQtSnap = state.salesQuotations;
      setState((prev) => ({
        ...prev,
        salesQuotations: prev.salesQuotations.map((q) =>
          q.id === qtId ? { ...q, status, updatedAt: now } : q
        ),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('salesQuotations', qtId, { status }, false, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, salesQuotations: prevQtSnap }));
          toast.error(
            `Gagal memperbarui status quotation: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }
      await recordAudit('Sales', `${qt.quotationNumber} -> ${status}`, qtId, qt.quotationNumber);
      toast.success(`${qt.quotationNumber} diperbarui ke ${status}.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.salesQuotations]
  );

  const convertQuotationToSo = useCallback(
    async (qtId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'so:create')) {
        toast.error('Role Anda tidak memiliki izin membuat Sales Order.');
        return false;
      }
      const qt = state.salesQuotations.find((q) => q.id === qtId);
      if (!qt) return false;
      if (qt.status === 'Converted' || qt.convertedSoId) {
        toast.info(
          `Quotation ${qt.quotationNumber} sudah dikonversi ke ${qt.convertedSoNumber || 'SO'}.`
        );
        return false;
      }
      const customer = state.customers.find((c) => c.id === qt.customerId);
      const warehouse = state.warehouses.find((w) => w.id === qt.warehouseId);
      if (!customer || !warehouse) return false;

      const newOrderAmountIdr = convertToIdr(
        qt.totalAmount,
        qt.currency,
        state.settings.defaultExchangeRateUsdIdr
      );
      const openArIdr = computeOpenArForCustomerIdr(
        state.invoices,
        customer.id,
        state.settings.defaultExchangeRateUsdIdr
      );
      const buyerCheck = validateBuyerForSalesOrder({
        customer,
        newOrderAmountIdr,
        openArIdr,
      });
      if (!buyerCheck.allowed) {
        toast.error(buyerCheck.reason || 'Buyer belum memenuhi syarat Credit Limit.');
        return false;
      }

      const now = new Date().toISOString();
      const soId = makeId('so');
      const soNumber = buildNextSequentialDocNumber(
        'SO-2026-',
        state.salesOrders.map((s) => s.soNumber),
        160
      );
      const inheritedTerms = inheritTermsFromQuotation(qt, customer, warehouse);
      const dueDate = computeDueDateFromPaymentTerm(
        inheritedTerms.paymentTerm,
        inheritedTerms.paymentTermCustom
      );

      const newSo: SalesOrder = {
        id: soId,
        soNumber,
        customerId: customer.id,
        customerName: customer.name,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        currency: qt.currency,
        status: 'Draft',
        items: qt.items.map((it) => ({ ...it, fulfilledQty: 0 })),
        subtotal: qt.subtotal,
        taxAmount: qt.taxAmount,
        totalAmount: qt.totalAmount,
        dueDate,
        quotationId: qt.id,
        quotationNumber: qt.quotationNumber,
        notes: sanitizeString(
          `Konversi dari ${qt.quotationNumber}${qt.notes ? ` — ${qt.notes}` : ''}`,
          BLUEPRINT_CONSTRAINTS.NOTES_MAX_LENGTH
        ),
        paymentTerm: inheritedTerms.paymentTerm,
        ...(inheritedTerms.paymentTermCustom
          ? { paymentTermCustom: inheritedTerms.paymentTermCustom }
          : {}),
        incoterm: inheritedTerms.incoterm,
        deliveryLocation: sanitizeString(inheritedTerms.deliveryLocation, 300),
        termsAndConditions: sanitizeString(inheritedTerms.termsAndConditions, 2000),
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      };

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        salesOrders: [newSo, ...prev.salesOrders],
        salesQuotations: prev.salesQuotations.map((q) =>
          q.id === qt.id
            ? {
                ...q,
                status: 'Converted',
                convertedSoId: soId,
                convertedSoNumber: soNumber,
                updatedAt: now,
              }
            : q
        ),
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('salesOrders', soId, { ...newSo }, true, activeCompanyId);
          await saveSupabaseRecord(
            'salesQuotations',
            qt.id,
            { status: 'Converted', convertedSoId: soId, convertedSoNumber: soNumber },
            false,
            activeCompanyId
          );
        } catch (err) {
          setState(prevSnapshot);
          toast.error(
            `Gagal konversi quotation ke SO: ${err instanceof Error ? err.message : 'Kesalahan database'}`
          );
          return false;
        }
      }
      await recordAudit(
        'Sales',
        `Konversi ${qt.quotationNumber} -> ${soNumber}`,
        soId,
        soNumber,
        customer.name
      );
      toast.success(`${qt.quotationNumber} berhasil dikonversi menjadi ${soNumber} (Draft).`);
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
      state.customers,
      state.invoices,
      state.salesOrders,
      state.salesQuotations,
      state.settings.defaultExchangeRateUsdIdr,
      state.warehouses,
    ]
  );

  const deleteSalesQuotation = useCallback(
    async (quotationId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus data Sales Quotation.');
        return false;
      }
      const target = state.salesQuotations.find((q) => q.id === quotationId);
      if (!target) return false;
      const prevQuotes = state.salesQuotations;
      setState((prev) => ({
        ...prev,
        salesQuotations: prev.salesQuotations.filter((q) => q.id !== quotationId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('salesQuotations', quotationId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, salesQuotations: prevQuotes }));
          toast.error(
            `Gagal menghapus quotation dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      await recordAudit(
        'Sales Order',
        `Hapus Quotation ${target.quotationNumber}`,
        quotationId,
        target.quotationNumber
      );
      toast.success(`Quotation ${target.quotationNumber} dihapus permanen.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.salesQuotations]
  );

  const saveGoodsReturn = useCallback(
    async (input: {
      returnType: GoodsReturnType;
      referenceOrderId: string;
      returnDate: string;
      reason: string;
      items: Array<{ productId: string; qty: number; reason?: string }>;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'return:write')) {
        toast.error('Role Anda tidak memiliki izin mencatat Retur Barang.');
        return false;
      }
      const cleanReason = sanitizeString(input.reason, 400);
      if (cleanReason.length < 2 || input.items.length === 0) {
        toast.error('Alasan retur dan minimal 1 item retur wajib diisi.');
        return false;
      }

      let refNumber = '';
      let counterpartyId = '';
      let counterpartyName = '';
      let warehouseId = '';
      let warehouseName = '';
      let currency: CurrencyCode = 'IDR';
      let sourceItems: OrderItem[] = [];

      if (input.returnType === 'PURCHASE_RETURN') {
        const po = state.purchaseOrders.find((p) => p.id === input.referenceOrderId);
        if (!po) return false;
        refNumber = po.poNumber;
        counterpartyId = po.supplierId;
        counterpartyName = po.supplierName || '-';
        warehouseId = po.warehouseId;
        warehouseName = po.warehouseName || '';
        currency = po.currency;
        sourceItems = po.items;
      } else {
        const so = state.salesOrders.find((s) => s.id === input.referenceOrderId);
        if (!so) return false;
        refNumber = so.soNumber;
        counterpartyId = so.customerId;
        counterpartyName = so.customerName || '-';
        warehouseId = so.warehouseId;
        warehouseName = so.warehouseName || '';
        currency = so.currency;
        sourceItems = so.items;
      }

      const retItems: GoodsReturnItem[] = input.items
        .filter((it) => Number(it.qty) > 0)
        .map((it) => {
          const src = sourceItems.find((s) => s.productId === it.productId);
          const prod = state.products.find((p) => p.id === it.productId);
          const qty = Math.max(1, Number(it.qty));
          const unitPrice = src?.unitPrice ?? prod?.sellPrice ?? 0;
          return {
            productId: it.productId,
            sku: src?.sku || prod?.sku || '-',
            productName: src?.productName || prod?.name || '-',
            uomCode: src?.uomCode || prod?.uomCode || 'Unit',
            qty,
            unitPrice,
            lineTotal: Math.round(qty * unitPrice * 100) / 100,
            ...(it.reason ? { reason: sanitizeString(it.reason, 160) } : {}),
          };
        });

      if (retItems.length === 0) {
        toast.error('Masukkan minimal 1 kuantitas retur > 0.');
        return false;
      }

      const subtotal = retItems.reduce((s, i) => s + i.lineTotal, 0);
      const effectiveTaxRate = getEffectiveTaxRatePercent(state.settings);
      const taxAmount = Math.round(subtotal * (effectiveTaxRate / 100) * 100) / 100;
      const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;
      const now = new Date().toISOString();
      const retId = makeId('ret');
      const returnNumber = `RET-${input.returnType === 'PURCHASE_RETURN' ? 'PB' : 'PJ'}-${String(
        state.goodsReturns.length + 1
      ).padStart(4, '0')}`;

      const goodsReturn: GoodsReturn = {
        id: retId,
        returnNumber,
        returnType: input.returnType,
        status: 'Pending',
        referenceOrderId: input.referenceOrderId,
        referenceOrderNumber: refNumber,
        counterpartyId,
        counterpartyName,
        warehouseId,
        warehouseName,
        currency,
        returnDate: sanitizeString(input.returnDate, 32) || now.slice(0, 10),
        items: retItems,
        subtotal,
        taxAmount,
        totalAmount,
        reason: cleanReason,
        createdBy: currentUser.uid,
        createdByName: currentUser.displayName,
        createdAt: now,
        updatedAt: now,
      };

      const prevReturns = state.goodsReturns;
      setState((prev) => ({
        ...prev,
        goodsReturns: [goodsReturn, ...prev.goodsReturns],
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('goodsReturns', retId, { ...goodsReturn }, true, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, goodsReturns: prevReturns }));
          toast.error(
            `Gagal menyimpan retur ke database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      await recordAudit(
        input.returnType === 'PURCHASE_RETURN' ? 'Procurement' : 'Sales',
        `Ajukan Retur ${returnNumber}`,
        retId,
        returnNumber,
        `Ref ${refNumber} — ${cleanReason}`
      );
      toast.success(`Dokumen Retur ${returnNumber} tersimpan (Pending Approval Finance/Manager).`);
      return true;
    },
    [
      activeCompanyId,
      authMode,
      currentUser,
      makeId,
      recordAudit,
      setState,
      state.goodsReturns.length,
      state.products,
      state.purchaseOrders,
      state.salesOrders,
      state.settings,
    ]
  );

  const completeGoodsReturn = useCallback(
    async (returnId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'accounting:write')) {
        toast.error('Penyelesaian & posting akuntansi Retur hanya oleh Finance, Manager, atau Direktur.');
        return false;
      }
      const ret = state.goodsReturns.find((r) => r.id === returnId);
      if (!ret || ret.status !== 'Pending') return false;

      const lockCheck = isDateInClosedPeriod(ret.returnDate, state.periodClosings, state.accountingPeriods);
      if (lockCheck.locked) {
        toast.error(
          `Periode akuntansi ${lockCheck.periodKey} sudah ditutup (Closed). Tidak dapat memproses retur.`
        );
        return false;
      }

      const now = new Date().toISOString();
      const updatedStocksMap: Record<string, Record<string, number>> = {};
      const newMovements: StockMovement[] = [];
      let returnedCogsIdr = 0;
      const fxRate = state.settings.defaultExchangeRateUsdIdr;

      for (const item of ret.items) {
        if (isServiceOrderItem(item, state.products)) continue;
        const prod = state.products.find((p) => p.id === item.productId);
        if (!prod) continue;
        const baseStocks = updatedStocksMap[prod.id] || prod.warehouseStocks;
        const beforeQty = baseStocks[ret.warehouseId] ?? 0;

        if (ret.returnType === 'PURCHASE_RETURN' && item.qty > beforeQty) {
          toast.error(
            `Stok ${prod.sku} di ${ret.warehouseName || ret.warehouseId} tidak cukup untuk retur (${beforeQty} tersedia).`
          );
          return false;
        }
        const delta = ret.returnType === 'PURCHASE_RETURN' ? -item.qty : item.qty;
        const afterQty = Math.max(0, beforeQty + delta);
        updatedStocksMap[prod.id] = {
          ...baseStocks,
          [ret.warehouseId]: afterQty,
        };
        returnedCogsIdr += item.qty * convertToIdr(prod.buyPrice, prod.currency, fxRate);

        newMovements.push({
          id: makeId('mov'),
          movementNumber: `${ret.returnType === 'PURCHASE_RETURN' ? 'RPO' : 'RSO'}-${Date.now().toString().slice(-6)}`,
          type: ret.returnType === 'PURCHASE_RETURN' ? 'GOODS_ISSUE' : 'GOODS_RECEIPT',
          referenceType: ret.returnType,
          referenceId: ret.id,
          referenceNumber: ret.returnNumber,
          productId: prod.id,
          productSku: prod.sku,
          productName: prod.name,
          warehouseId: ret.warehouseId,
          warehouseName: ret.warehouseName,
          quantityDelta: delta,
          beforeQty,
          afterQty,
          unitCost: prod.buyPrice,
          notes: `${ret.returnNumber} (${ret.referenceOrderNumber}): ${ret.reason}`,
          createdBy: currentUser.uid,
          createdByName: currentUser.displayName,
          createdAt: now,
        });
      }

      const ledgerTarget = ret.returnType === 'PURCHASE_RETURN' ? 'AP' : 'AR';
      const linkedInv = state.invoices.find(
        (inv) =>
          inv.ledgerType === ledgerTarget &&
          (inv.referenceOrderId === ret.referenceOrderId ||
            inv.referenceOrderNumber === ret.referenceOrderNumber) &&
          inv.balanceDue > 0
      );
      let updatedInv: AccountingInvoice | null = null;
      if (linkedInv) {
        const deduct = Math.min(linkedInv.balanceDue, ret.totalAmount);
        const newTotal = Math.max(
          linkedInv.paidAmount,
          Math.round((linkedInv.totalAmount - deduct) * 100) / 100
        );
        const computed = computeInvoiceStatus(newTotal, linkedInv.paidAmount, linkedInv.dueDate);
        updatedInv = {
          ...linkedInv,
          totalAmount: newTotal,
          balanceDue: computed.balanceDue,
          status: computed.status,
          updatedAt: now,
        };
      }

      const { stockSubtotal: retStockOrigin, serviceSubtotal: retServiceOrigin } = splitOrderSubtotalByService(
        ret.items,
        state.products
      );
      const {
        subtotalIdr,
        taxIdr,
        totalIdr,
        stockSubtotalIdr: retStockSubtotalIdr,
        serviceSubtotalIdr: retServiceSubtotalIdr,
      } = computeBalancedIdrSplit(
        ret.subtotal,
        ret.totalAmount,
        ret.currency,
        fxRate,
        retStockOrigin,
        retServiceOrigin
      );

      const reversalJournals: JournalEntry[] = [];
      if (ret.returnType === 'PURCHASE_RETURN') {
        const jrn = buildResolvedJournalEntry({
          entryDate: ret.returnDate,
          journalType: 'Pembelian (AP)',
          referenceType: 'PURCHASE_RETURN',
          referenceId: ret.id,
          referenceNumber: ret.returnNumber,
          description: `Debit Note Retur Pembelian ${ret.returnNumber} (${ret.referenceOrderNumber}) — ${ret.counterpartyName}`,
          rawLines: [
            {
              preferredAccountId: 'coa_2101',
              fallbackCode: '2101',
              fallbackName: 'Hutang Usaha (AP)',
              debitIdr: totalIdr,
              creditIdr: 0,
              memo: `Koreksi Hutang ${ret.returnNumber}`,
            },
            {
              preferredAccountId: 'coa_1301',
              fallbackCode: '1301',
              fallbackName: 'Persediaan Barang Dagang',
              debitIdr: 0,
              creditIdr: retStockSubtotalIdr,
              memo: `Retur stok ${ret.referenceOrderNumber}`,
            },
            {
              preferredAccountId: 'coa_6103',
              fallbackCode: '6103',
              fallbackName: 'Beban Ekspedisi & Pengiriman',
              debitIdr: 0,
              creditIdr: retServiceSubtotalIdr,
              memo: `Koreksi Beban Operasional / Pengiriman ${ret.returnNumber}`,
            },
            {
              preferredAccountId: 'coa_1401',
              fallbackCode: '1401',
              fallbackName: 'PPN Masukan',
              debitIdr: 0,
              creditIdr: taxIdr,
              memo: `Koreksi PPN Masukan ${ret.returnNumber}`,
            },
          ],
        });
        if (jrn) reversalJournals.push(jrn);
      } else {
        const jrn = buildResolvedJournalEntry({
          entryDate: ret.returnDate,
          journalType: 'Penjualan (AR)',
          referenceType: 'SALES_RETURN',
          referenceId: ret.id,
          referenceNumber: ret.returnNumber,
          description: `Credit Note Retur Penjualan ${ret.returnNumber} (${ret.referenceOrderNumber}) — ${ret.counterpartyName}`,
          rawLines: [
            {
              preferredAccountId: 'coa_4101',
              fallbackCode: '4101',
              fallbackName: 'Penjualan Barang Dagang',
              debitIdr: subtotalIdr,
              creditIdr: 0,
              memo: `Retur Penjualan ${ret.returnNumber}`,
            },
            {
              preferredAccountId: 'coa_2201',
              fallbackCode: '2201',
              fallbackName: 'PPN Keluaran',
              debitIdr: taxIdr,
              creditIdr: 0,
              memo: `Koreksi PPN Keluaran ${ret.returnNumber}`,
            },
            {
              preferredAccountId: 'coa_1201',
              fallbackCode: '1201',
              fallbackName: 'Piutang Usaha (AR)',
              debitIdr: 0,
              creditIdr: totalIdr,
              memo: `Koreksi Piutang ${ret.counterpartyName}`,
            },
          ],
        });
        if (jrn) reversalJournals.push(jrn);

        if (returnedCogsIdr > 0) {
          const cogsRev = buildResolvedJournalEntry({
            entryDate: ret.returnDate,
            journalType: 'Penjualan (AR)',
            referenceType: 'SALES_RETURN_COGS',
            referenceId: ret.id,
            referenceNumber: ret.returnNumber,
            description: `Pembalikan HPP Retur Penjualan ${ret.returnNumber}`,
            sequenceOffset: 1,
            rawLines: [
              {
                preferredAccountId: 'coa_1301',
                fallbackCode: '1301',
                fallbackName: 'Persediaan Barang Dagang',
                debitIdr: returnedCogsIdr,
                creditIdr: 0,
                memo: `Masuk kembali persediaan ${ret.returnNumber}`,
              },
              {
                preferredAccountId: 'coa_5101',
                fallbackCode: '5101',
                fallbackName: 'Harga Pokok Penjualan (HPP)',
                debitIdr: 0,
                creditIdr: returnedCogsIdr,
                memo: `Reversal HPP ${ret.returnNumber}`,
              },
            ],
          });
          if (cogsRev) reversalJournals.push(cogsRev);
        }
      }

      const returnAlertSubjects: StockAlertSubject[] =
        ret.returnType === 'PURCHASE_RETURN'
          ? Object.entries(updatedStocksMap)
              .map(([pid, nextStocks]) => {
                const beforeProd = state.products.find((p) => p.id === pid);
                if (!beforeProd) return null;
                return {
                  beforeProduct: beforeProd,
                  afterProduct: { ...beforeProd, warehouseStocks: nextStocks, updatedAt: now },
                  warehouseId: ret.warehouseId,
                  warehouseName: ret.warehouseName,
                };
              })
              .filter((s): s is NonNullable<typeof s> => Boolean(s))
          : [];
      const returnStockAlerts =
        returnAlertSubjects.length > 0
          ? evaluateStockAlertNotifications({
              subjects: returnAlertSubjects,
              existingNotifications: state.notifications,
              makeId,
              nowIso: now,
            })
          : [];

      const prevSnapshot = state;
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          updatedStocksMap[p.id] ? { ...p, warehouseStocks: updatedStocksMap[p.id], updatedAt: now } : p
        ),
        stockMovements: [...newMovements, ...prev.stockMovements],
        invoices: updatedInv
          ? prev.invoices.map((i) => (i.id === updatedInv!.id ? updatedInv! : i))
          : prev.invoices,
        journalEntries:
          reversalJournals.length > 0
            ? [...reversalJournals, ...prev.journalEntries]
            : prev.journalEntries,
        goodsReturns: prev.goodsReturns.map((r) =>
          r.id === returnId
            ? { ...r, status: 'Completed', completedBy: currentUser.uid, updatedAt: now }
            : r
        ),
        notifications:
          returnStockAlerts.length > 0
            ? [...returnStockAlerts, ...prev.notifications]
            : prev.notifications,
      }));

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          for (const mov of newMovements) {
            const prodStocks = updatedStocksMap[mov.productId];
            try {
              await recordStockMovementAtomicRpc({
                productId: mov.productId,
                warehouseStocks: prodStocks || {},
                movement: mov,
                companyId: activeCompanyId,
              });
            } catch (movErr) {
              console.warn('[cancelSalesOrderDelivery: stock movement fallback]:', movErr);
              if (prodStocks) {
                await saveSupabaseRecord('products', mov.productId, { warehouseStocks: prodStocks }, false, activeCompanyId);
              }
            }
          }
          for (const [pid, stocks] of Object.entries(updatedStocksMap)) {
            try {
              await saveSupabaseRecord('products', pid, { warehouseStocks: stocks }, false, activeCompanyId);
            } catch (pErr) {
              console.warn('[cancelSalesOrderDelivery: product stock sync warning]:', pErr);
            }
          }
          if (updatedInv) {
            await saveSupabaseRecord(
              'invoices',
              updatedInv.id,
              {
                totalAmount: updatedInv.totalAmount,
                balanceDue: updatedInv.balanceDue,
                status: updatedInv.status,
              },
              false,
              activeCompanyId
            );
          }
          for (const jrn of reversalJournals) {
            await saveSupabaseRecord('journalEntries', jrn.id, { ...jrn }, true, activeCompanyId);
          }
          await saveSupabaseRecord(
            'goodsReturns',
            returnId,
            { status: 'Completed', completedBy: currentUser.uid },
            false,
            activeCompanyId
          );
          for (const alert of returnStockAlerts) {
            try {
              await createImmutableRecord('notifications', alert.id, { ...alert }, activeCompanyId);
            } catch (notifErr) {
              console.warn('[completeGoodsReturn] stock alert sync warning:', notifErr);
            }
          }
        } catch (dbErr) {
          console.error('[Goods return error]', dbErr);
          setState(prevSnapshot);
          toast.error(
            `Gagal menyimpan penyelesaian retur ke database: ${dbErr instanceof Error ? dbErr.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }

      await recordAudit(
        'Accounting',
        `Selesaikan Retur ${ret.returnNumber}`,
        returnId,
        ret.returnNumber,
        `Stok & Jurnal Pembalik diposting${updatedInv ? `; Invoice ${updatedInv.invoiceNumber} disesuaikan` : ''}`
      );
      toast.success(`Retur ${ret.returnNumber} selesai! Stok, Invoice & Jurnal Buku Besar telah disesuaikan.`);
      return true;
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
      state.goodsReturns,
      state.invoices,
      state.notifications,
      state.periodClosings,
      state.products,
      state.settings.defaultExchangeRateUsdIdr,
    ]
  );

  const cancelGoodsReturn = useCallback(
    async (returnId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'return:write')) {
        toast.error('Akses ditolak.');
        return false;
      }
      const ret = state.goodsReturns.find((r) => r.id === returnId);
      if (!ret || ret.status !== 'Pending') return false;
      const now = new Date().toISOString();
      const prevReturns = state.goodsReturns;
      setState((prev) => ({
        ...prev,
        goodsReturns: prev.goodsReturns.map((r) =>
          r.id === returnId ? { ...r, status: 'Cancelled', updatedAt: now } : r
        ),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await saveSupabaseRecord('goodsReturns', returnId, { status: 'Cancelled' }, false, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, goodsReturns: prevReturns }));
          toast.error(
            `Gagal membatalkan retur di database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      await recordAudit('Inventory', `Batalkan Retur ${ret.returnNumber}`, returnId, ret.returnNumber);
      toast.info(`Retur ${ret.returnNumber} dibatalkan.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.goodsReturns]
  );

  const deleteGoodsReturn = useCallback(
    async (returnId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus riwayat retur.');
        return false;
      }
      const target = state.goodsReturns.find((r) => r.id === returnId);
      if (!target) return false;
      const deleteCheck = canDeleteDocumentSafely({
        docLabel: target.returnNumber,
        status: target.status,
      });
      if (!deleteCheck.allowed) {
        toast.error(`${target.returnNumber}: ${deleteCheck.reason}`);
        return false;
      }
      const prevReturns = state.goodsReturns;
      setState((prev) => ({
        ...prev,
        goodsReturns: prev.goodsReturns.filter((r) => r.id !== returnId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('goodsReturns', returnId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, goodsReturns: prevReturns }));
          toast.error(
            `Gagal menghapus retur dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      await recordAudit(
        target.returnType === 'PURCHASE_RETURN' ? 'Purchase Order' : 'Sales Order',
        `Hapus Riwayat Retur ${target.returnNumber}`,
        returnId,
        target.returnNumber
      );
      toast.success(`Riwayat retur ${target.returnNumber} dihapus permanen.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.goodsReturns]
  );

  const bulkDeleteSalesOrders = useCallback(
    async (ids: string[]) => {
      const deletable = ids.filter((id) => {
        const so = state.salesOrders.find((s) => s.id === id);
        return Boolean(
          so &&
            canDeleteDocumentSafely({
              docLabel: so.soNumber,
              status: so.status,
              fulfilledQtyTotal: so.items.reduce((s, it) => s + (Number(it.fulfilledQty) || 0), 0),
            }).allowed
        );
      });
      if (deletable.length === 0) {
        toast.error(
          'Sales Order berstatus Confirmed/Delivered/Invoiced/Closed tidak dapat dihapus langsung. Gunakan Credit Memo atau Return.'
        );
        return 0;
      }
      return bulkDeleteFlatCollection('salesOrders', 'salesOrders', deletable, 'Sales', 'Sales Order');
    },
    [bulkDeleteFlatCollection, state.salesOrders]
  );

  const bulkConfirmSalesOrders = useCallback(
    async (soIds: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'so:create')) {
        toast.error('Role Anda tidak memiliki izin mengonfirmasi Sales Order.');
        return 0;
      }
      let confirmedCount = 0;
      let skippedCount = 0;
      for (const soId of Array.from(new Set(soIds))) {
        const so = state.salesOrders.find((s) => s.id === soId);
        if (!so || so.status !== 'Draft') {
          skippedCount += 1;
          continue;
        }
        await transitionSalesOrder(soId, 'Confirmed');
        confirmedCount += 1;
      }
      if (confirmedCount === 0 && skippedCount > 0) {
        toast.info('Hanya Sales Order berstatus Draft yang dapat dikonfirmasi massal.');
      }
      return confirmedCount;
    },
    [currentUser, state.salesOrders, transitionSalesOrder]
  );

  const bulkDeleteQuotations = useCallback(
    (ids: string[]) =>
      bulkDeleteFlatCollection('salesQuotations', 'salesQuotations', ids, 'Sales Order', 'Sales Quotation'),
    [bulkDeleteFlatCollection]
  );

  const bulkUpdateQuotationStatuses = useCallback(
    async (ids: string[], status: QuotationStatus): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'so:create')) {
        toast.error('Akses ditolak untuk memperbarui status Quotation.');
        return 0;
      }
      const uniqueIds = Array.from(new Set(ids));
      const now = new Date().toISOString();
      const updatedIds = new Set<string>();
      for (const qId of uniqueIds) {
        const q = state.salesQuotations.find((x) => x.id === qId);
        if (!q || q.status === 'Converted' || q.status === status) continue;
        if (authMode === 'supabase' && activeCompanyId) {
          try {
            await saveSupabaseRecord('salesQuotations', qId, { status }, false, activeCompanyId);
          } catch (err) {
            toast.error(
              `Gagal memperbarui ${q.quotationNumber}: ${err instanceof Error ? err.message : 'Kesalahan database'}`
            );
            continue;
          }
        }
        updatedIds.add(qId);
      }
      if (updatedIds.size === 0) {
        toast.info('Tidak ada Quotation non-Converted yang diperbarui.');
        return 0;
      }
      setState((prev) => ({
        ...prev,
        salesQuotations: prev.salesQuotations.map((q) =>
          updatedIds.has(q.id) ? { ...q, status, updatedAt: now } : q
        ),
      }));
      await recordAudit(
        'Sales Order',
        `Update Massal Quotation -> ${status}`,
        'bulk_qt',
        `${updatedIds.size} quotation`
      );
      toast.success(`${updatedIds.size} Quotation diperbarui ke ${status}.`);
      return updatedIds.size;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.salesQuotations]
  );

  const bulkDeleteGoodsReturns = useCallback(
    async (ids: string[]) => {
      const deletable = ids.filter((id) => {
        const r = state.goodsReturns.find((x) => x.id === id);
        return Boolean(r && canDeleteDocumentSafely({ docLabel: r.returnNumber, status: r.status }).allowed);
      });
      if (deletable.length === 0) {
        toast.error('Dokumen retur berstatus Completed/Posted tidak dapat dihapus permanen.');
        return 0;
      }
      return bulkDeleteFlatCollection('goodsReturns', 'goodsReturns', deletable, 'Inventory', 'Riwayat Retur');
    },
    [bulkDeleteFlatCollection, state.goodsReturns]
  );

  const bulkCompleteGoodsReturns = useCallback(
    async (ids: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'return:write')) {
        toast.error('Role Anda tidak memiliki izin memproses retur.');
        return 0;
      }
      let done = 0;
      for (const retId of Array.from(new Set(ids))) {
        const ret = state.goodsReturns.find((r) => r.id === retId);
        if (!ret || ret.status !== 'Pending') continue;
        const ok = await completeGoodsReturn(retId);
        if (ok) done += 1;
      }
      if (done === 0) {
        toast.info('Tidak ada retur berstatus Pending yang dapat diselesaikan.');
      }
      return done;
    },
    [completeGoodsReturn, currentUser, state.goodsReturns]
  );

  const bulkCancelGoodsReturns = useCallback(
    async (ids: string[]): Promise<number> => {
      if (!currentUser || !hasPermission(currentUser.role, 'return:write')) {
        toast.error('Akses ditolak.');
        return 0;
      }
      const uniqueIds = Array.from(new Set(ids));
      const now = new Date().toISOString();
      const updated = new Set<string>();
      for (const retId of uniqueIds) {
        const ret = state.goodsReturns.find((r) => r.id === retId);
        if (!ret || ret.status !== 'Pending') continue;
        if (authMode === 'supabase' && activeCompanyId) {
          try {
            await saveSupabaseRecord('goodsReturns', retId, { status: 'Cancelled' }, false, activeCompanyId);
          } catch (err) {
            toast.error(
              `Gagal membatalkan ${ret.returnNumber}: ${err instanceof Error ? err.message : 'Kesalahan database'}`
            );
            continue;
          }
        }
        updated.add(retId);
      }
      if (updated.size === 0) {
        toast.info('Hanya retur berstatus Pending yang dapat dibatalkan.');
        return 0;
      }
      setState((prev) => ({
        ...prev,
        goodsReturns: prev.goodsReturns.map((r) =>
          updated.has(r.id) ? { ...r, status: 'Cancelled', updatedAt: now } : r
        ),
      }));
      await recordAudit('Inventory', 'Batalkan Massal Retur', 'bulk_cancel_ret', `${updated.size} retur`);
      toast.info(`${updated.size} retur dibatalkan.`);
      return updated.size;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.goodsReturns]
  );

  return {
    createSalesOrder,
    transitionSalesOrder,
    deliverSalesOrder,
    deleteSalesOrder,
    clearDummySalesOrders,
    saveSalesQuotation,
    updateQuotationStatus,
    convertQuotationToSo,
    deleteSalesQuotation,
    saveGoodsReturn,
    completeGoodsReturn,
    cancelGoodsReturn,
    deleteGoodsReturn,
    bulkDeleteSalesOrders,
    bulkConfirmSalesOrders,
    bulkDeleteQuotations,
    bulkUpdateQuotationStatuses,
    bulkDeleteGoodsReturns,
    bulkCompleteGoodsReturns,
    bulkCancelGoodsReturns,
  };
}
