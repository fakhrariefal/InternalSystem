import { useCallback } from 'react';
import { toast } from 'sonner';
import {
  computeChangedFieldsDiff,
  DEFAULT_MANAGER_APPROVAL_LIMIT_IDR,
  sanitizeString,
} from '../../models/erpLogic';
import { canDecideApproval, hasPermission, normalizeUserRole } from '../../models/rbac';
import { createEmptyErpState } from '../../models/seedData';
import type {
  AppNotification,
  ApprovalRule,
  CompanySettings,
  DocumentApprovalStatus,
  PoStatus,
  SoStatus,
} from '../../models/types';
import {
  appendPoLog,
  createImmutableRecord,
  deleteSupabaseRecord,
  markNotificationReadInSupabase,
  processApprovalDecisionRpc,
  requestDatabaseResetRpc,
  resetTotalDatabaseInSupabase,
  saveSupabaseRecord,
  upsertApprovalRuleInSupabase,
} from '../../services/supabaseService';
import type { DatabaseResetChallenge } from '../../models/executiveSummary';
import { logger } from '../../utils/logger';
import type { DomainControllerDeps } from './controllerTypes';

export function useSystemController(deps: DomainControllerDeps) {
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

  const updateCompanySettings = useCallback(
    async (input: Partial<CompanySettings>) => {
      if (!currentUser || !hasPermission(currentUser.role, 'system:settings')) {
        toast.error('Akses ditolak untuk mengubah pengaturan perusahaan.');
        return;
      }
      const companyName = sanitizeString(
        input.companyName ?? state.settings.companyName,
        160
      );
      if (companyName.length < 2) {
        toast.error('Nama perusahaan minimal 2 karakter.');
        return;
      }
      const exchangeRate = Number(
        input.defaultExchangeRateUsdIdr ?? state.settings.defaultExchangeRateUsdIdr
      );
      if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
        toast.error('Kurs 1 USD harus lebih besar dari 0.');
        return;
      }
      const taxRate = Number(input.taxRatePercent ?? state.settings.taxRatePercent);
      if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
        toast.error('Tarif PPN harus antara 0% sampai 100%.');
        return;
      }

      const prevSettings = state.settings;
      const targetCompanyId = activeCompanyId || state.settings.id || 'company';
      const now = new Date().toISOString();
      const updated: CompanySettings = {
        ...state.settings,
        ...input,
        id: targetCompanyId,
        companyName,
        tagline: sanitizeString(input.tagline ?? state.settings.tagline, 200),
        npwp: sanitizeString(input.npwp ?? state.settings.npwp, 40),
        address: sanitizeString(input.address ?? state.settings.address, 400),
        phone: sanitizeString(input.phone ?? state.settings.phone, 40),
        email: sanitizeString(input.email ?? state.settings.email, 254),
        bankName: sanitizeString(input.bankName ?? state.settings.bankName, 120),
        bankAccountNumber: sanitizeString(
          input.bankAccountNumber ?? state.settings.bankAccountNumber,
          64
        ),
        bankAccountHolder: sanitizeString(
          input.bankAccountHolder ?? state.settings.bankAccountHolder,
          160
        ),
        managerApprovalLimitIdr: Math.max(
          0,
          Number(
            input.managerApprovalLimitIdr ??
              state.settings.managerApprovalLimitIdr ??
              DEFAULT_MANAGER_APPROVAL_LIMIT_IDR
          )
        ),
        defaultExchangeRateUsdIdr: exchangeRate,
        taxRatePercent: taxRate,
        updatedBy: currentUser.uid,
        updatedAt: now,
      };
      setState((prev) => ({ ...prev, settings: updated }));
      try {
        if (authMode === 'supabase' && activeCompanyId) {
          await saveSupabaseRecord('settings', activeCompanyId, { ...updated }, false, activeCompanyId);
        }
        await recordAudit('System', 'Update Pengaturan Perusahaan', targetCompanyId, updated.companyName);
        toast.success('Pengaturan perusahaan diperbarui.');
      } catch (err) {
        setState((prev) => ({ ...prev, settings: prevSettings }));
        const msg = err instanceof Error ? err.message : 'Gagal menyimpan pengaturan perusahaan.';
        toast.error(msg);
      }
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.settings]
  );

  const markNotificationRead = useCallback(
    async (notifId: string) => {
      if (!currentUser) return;
      const notif = state.notifications.find((n) => n.id === notifId);
      if (!notif) return;
      const readBy = Array.from(new Set([...(notif.readBy || []), currentUser.uid]));
      const prevSnap = state.notifications;
      setState((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) => (n.id === notifId ? { ...n, readBy } : n)),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await markNotificationReadInSupabase(notifId, readBy, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, notifications: prevSnap }));
          logger.warn('[Notification read error]', err);
        }
      }
    },
    [activeCompanyId, authMode, currentUser, setState, state.notifications]
  );

  const deleteAuditLog = useCallback(
    async (logId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus riwayat audit.');
        return false;
      }
      const target = state.auditLogs.find((l) => l.id === logId);
      if (
        target &&
        (target.tableName || (target.changedFields && Object.keys(target.changedFields).length > 0))
      ) {
        toast.error('Audit Log tingkat field (database-immutable) tidak boleh dihapus demi jejak kepatuhan.');
        return false;
      }
      const prevAuditLogs = state.auditLogs;
      setState((prev) => ({
        ...prev,
        auditLogs: prev.auditLogs.filter((l) => l.id !== logId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('auditLogs', logId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, auditLogs: prevAuditLogs }));
          toast.error(
            `Gagal menghapus audit log dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      toast.success('Entri Audit Trail dihapus permanen.');
      return true;
    },
    [activeCompanyId, authMode, currentUser, setState, state.auditLogs]
  );

  const deleteNotification = useCallback(
    async (notifId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang dapat menghapus notifikasi sistem.');
        return false;
      }
      const prevNotifs = state.notifications;
      setState((prev) => ({
        ...prev,
        notifications: prev.notifications.filter((n) => n.id !== notifId),
      }));
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await deleteSupabaseRecord('notifications', notifId, activeCompanyId);
        } catch (err) {
          setState((prev) => ({ ...prev, notifications: prevNotifs }));
          toast.error(
            `Gagal menghapus notifikasi dari database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      toast.success('Notifikasi sistem dihapus permanen.');
      return true;
    },
    [activeCompanyId, authMode, currentUser, setState, state.notifications]
  );

  const bulkMarkNotificationsRead = useCallback(
    async (notifIds: string[]): Promise<number> => {
      if (!currentUser) return 0;
      const targetIds = new Set(notifIds);
      const toMark = state.notifications.filter(
        (n) => targetIds.has(n.id) && !(n.readBy || []).includes(currentUser.uid)
      );
      if (toMark.length === 0) {
        toast.info('Notifikasi terpilih sudah berstatus dibaca.');
        return 0;
      }
      const updatedReadMap = new Map<string, string[]>();
      for (const n of toMark) {
        const readBy = Array.from(new Set([...(n.readBy || []), currentUser.uid]));
        if (authMode === 'supabase' && activeCompanyId) {
          try {
            await markNotificationReadInSupabase(n.id, readBy, activeCompanyId);
          } catch (err) {
            toast.error(
              `Gagal menandai notifikasi dibaca: ${err instanceof Error ? err.message : 'Kesalahan database'}`
            );
            continue;
          }
        }
        updatedReadMap.set(n.id, readBy);
      }
      setState((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) =>
          updatedReadMap.has(n.id) ? { ...n, readBy: updatedReadMap.get(n.id)! } : n
        ),
      }));
      toast.success(`${toMark.length} notifikasi ditandai sudah dibaca.`);
      return toMark.length;
    },
    [activeCompanyId, authMode, currentUser, setState, state.notifications]
  );

  const bulkDeleteNotifications = useCallback(
    (ids: string[]) =>
      bulkDeleteFlatCollection('notifications', 'notifications', ids, 'System', 'Notifikasi'),
    [bulkDeleteFlatCollection]
  );

  const bulkDeleteAuditLogs = useCallback(
    async (ids: string[]) => {
      const deletable = ids.filter((id) => {
        const log = state.auditLogs.find((l) => l.id === id);
        return log && !log.tableName && (!log.changedFields || Object.keys(log.changedFields).length === 0);
      });
      if (deletable.length === 0) {
        toast.error('Entri Audit Trail tingkat field bersifat immutable dan tidak dapat dihapus.');
        return 0;
      }
      return bulkDeleteFlatCollection('auditLogs', 'auditLogs', deletable, 'System', 'Audit Log');
    },
    [bulkDeleteFlatCollection, state.auditLogs]
  );

  const decideApprovalRequest = useCallback(
    async (
      requestId: string,
      decision: 'Approved' | 'Rejected',
      decisionNotes?: string
    ): Promise<boolean> => {
      if (!currentUser) return false;
      const req = state.approvalRequests.find((r) => r.id === requestId);
      if (!req) {
        toast.error('Permintaan approval tidak ditemukan.');
        return false;
      }
      if (req.status !== 'Pending') {
        toast.error(`Permintaan ${req.requestNumber} sudah berstatus ${req.status}.`);
        return false;
      }
      if (!canDecideApproval(currentUser.role, req.requiredApproverRole)) {
        toast.error(
          `Dokumen ${req.documentNumber} membutuhkan keputusan role ${req.requiredApproverRole}. Role Anda (${currentUser.role}) tidak memiliki otoritas.`
        );
        return false;
      }

      const cleanNotes = decisionNotes ? sanitizeString(decisionNotes, 500) : '';
      const now = new Date().toISOString();
      const nextDocApprovalStatus: DocumentApprovalStatus =
        decision === 'Approved' ? 'Approved' : 'Rejected';

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await processApprovalDecisionRpc({
            companyId: activeCompanyId,
            request: req,
            decision,
            decisionNotes: cleanNotes,
            decidedBy: currentUser.uid,
            decidedByName: currentUser.displayName,
            decidedByRole: currentUser.role,
          });
          if (req.documentType === 'PURCHASE_ORDER') {
            const targetPo = state.purchaseOrders.find((p) => p.id === req.documentId);
            if (targetPo) {
              const nextPoStatus: PoStatus =
                decision === 'Approved' ? 'Approved by Manager' : 'Draft';
              await saveSupabaseRecord(
                'purchaseOrders',
                targetPo.id,
                {
                  status: nextPoStatus,
                  ...(decision === 'Approved' ? { approvedBy: currentUser.uid } : {}),
                  ...(decision === 'Approved' && req.requiredApproverRole === 'Direktur'
                    ? { directorApprovedBy: currentUser.uid }
                    : {}),
                },
                false,
                activeCompanyId
              );
              await appendPoLog(
                targetPo.id,
                {
                  id: makeId('log'),
                  action:
                    decision === 'Approved'
                      ? `Disetujui ${currentUser.role} via Approval Center (${req.requestNumber})`
                      : `Ditolak ${currentUser.role} via Approval Center (${req.requestNumber})`,
                  actorId: currentUser.uid,
                  actorName: currentUser.displayName,
                  note: cleanNotes || undefined,
                  timestamp: now,
                },
                activeCompanyId
              );
            }
          } else if (req.documentType === 'SALES_ORDER') {
            const targetSo = state.salesOrders.find((s) => s.id === req.documentId);
            if (targetSo) {
              const nextSoStatus: SoStatus =
                decision === 'Approved' ? 'Confirmed' : 'Draft';
              await saveSupabaseRecord(
                'salesOrders',
                targetSo.id,
                { status: nextSoStatus },
                false,
                activeCompanyId
              );
            }
          }
        } catch (err) {
          toast.error(
            `Gagal memproses approval di database: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }

      const requesterNotif: AppNotification = {
        id: makeId('ntf'),
        title: `${req.requestNumber} ${decision === 'Approved' ? 'Disetujui' : 'Ditolak'}`,
        message: `${req.documentNumber} (${req.counterpartyName}) ${decision === 'Approved' ? 'disetujui' : 'ditolak'} oleh ${currentUser.displayName} (${currentUser.role}).${cleanNotes ? ` Catatan: ${cleanNotes}` : ''}`,
        severity: decision === 'Approved' ? 'info' : 'warning',
        targetRoles: Array.from(
          new Set([
            normalizeUserRole(req.requestedByRole),
            req.documentType === 'PURCHASE_ORDER' ? 'Purchasing' : 'Sales',
            ...(req.documentType === 'PURCHASE_ORDER' ? (['Warehouse'] as const) : []),
            'Manager',
            'Direktur',
          ])
        ),
        readBy: [],
        linkModule: req.documentType === 'PURCHASE_ORDER' ? 'purchasing' : 'sales',
        createdAt: now,
      };

      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await createImmutableRecord(
            'notifications',
            requesterNotif.id,
            { ...requesterNotif },
            activeCompanyId
          );
        } catch (notifErr) {
          logger.warn('[decideApprovalRequest] notification insert warning:', notifErr);
        }
      }

      setState((prev) => ({
        ...prev,
        approvalRequests: prev.approvalRequests.map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: decision,
                decidedBy: currentUser.uid,
                decidedByName: currentUser.displayName,
                decidedByRole: currentUser.role,
                decidedAt: now,
                decisionNotes: cleanNotes,
                updatedAt: now,
              }
            : r
        ),
        purchaseOrders:
          req.documentType === 'PURCHASE_ORDER'
            ? prev.purchaseOrders.map((po) =>
                po.id === req.documentId
                  ? {
                      ...po,
                      status: decision === 'Approved' ? 'Approved by Manager' : 'Draft',
                      approvalStatus: nextDocApprovalStatus,
                      approvalRequestId: req.id,
                      ...(decision === 'Approved' ? { approvedBy: currentUser.uid } : {}),
                      ...(decision === 'Approved' && req.requiredApproverRole === 'Direktur'
                        ? { directorApprovedBy: currentUser.uid }
                        : {}),
                      updatedAt: now,
                      logs: [
                        ...(po.logs || []),
                        {
                          id: makeId('log'),
                          action:
                            decision === 'Approved'
                              ? `Disetujui ${currentUser.role} via Approval Center (${req.requestNumber})`
                              : `Ditolak ${currentUser.role} via Approval Center (${req.requestNumber})`,
                          actorId: currentUser.uid,
                          actorName: currentUser.displayName,
                          note: cleanNotes || undefined,
                          timestamp: now,
                        },
                      ],
                    }
                  : po
              )
            : prev.purchaseOrders,
        salesOrders:
          req.documentType === 'SALES_ORDER'
            ? prev.salesOrders.map((so) =>
                so.id === req.documentId
                  ? {
                      ...so,
                      status: decision === 'Approved' ? 'Confirmed' : 'Draft',
                      approvalStatus: nextDocApprovalStatus,
                      approvalRequestId: req.id,
                      updatedAt: now,
                    }
                  : so
              )
            : prev.salesOrders,
        notifications: [requesterNotif, ...prev.notifications],
      }));

      await recordAudit(
        'Approval',
        `${decision} ${req.requestNumber} (${req.documentNumber})`,
        req.documentId,
        req.documentNumber,
        cleanNotes || `${req.documentType} ${decision} oleh ${currentUser.role}`,
        {
          tableName: req.documentType === 'PURCHASE_ORDER' ? 'purchase_orders' : 'sales_orders',
          recordId: req.documentId,
          changedFields: computeChangedFieldsDiff(
            { approvalStatus: 'Pending Approval', approvalDecision: 'Pending' },
            { approvalStatus: nextDocApprovalStatus, approvalDecision: decision, decisionNotes: cleanNotes },
            ['approvalStatus', 'approvalDecision', 'decisionNotes']
          ),
        }
      );

      toast.success(
        `${req.documentNumber} berhasil di-${decision === 'Approved' ? 'Approve' : 'Reject'} (${req.requestNumber}).`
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
      state.approvalRequests,
      state.purchaseOrders,
      state.salesOrders,
    ]
  );

  const toggleApprovalRule = useCallback(
    async (ruleId: string): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'approval:rules')) {
        toast.error('Hanya Direktur yang dapat mengubah aturan Approval Workflow.');
        return false;
      }
      const target = state.approvalRules.find((r) => r.id === ruleId);
      if (!target) return false;
      const now = new Date().toISOString();
      const updatedRule: ApprovalRule = {
        ...target,
        active: !target.active,
        updatedAt: now,
      };
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await upsertApprovalRuleInSupabase(updatedRule, activeCompanyId);
        } catch (err) {
          toast.error(
            `Gagal memperbarui aturan approval: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      setState((prev) => ({
        ...prev,
        approvalRules: prev.approvalRules.map((r) => (r.id === ruleId ? updatedRule : r)),
      }));
      await recordAudit(
        'System',
        `${updatedRule.active ? 'Aktifkan' : 'Nonaktifkan'} Rule ${target.ruleCode}`,
        ruleId,
        target.ruleCode,
        target.ruleName,
        {
          tableName: 'approval_rules',
          recordId: ruleId,
          changedFields: computeChangedFieldsDiff(
            { active: target.active },
            { active: updatedRule.active },
            ['active']
          ),
        }
      );
      toast.success(`Aturan ${target.ruleCode} ${updatedRule.active ? 'diaktifkan' : 'dinonaktifkan'}.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.approvalRules]
  );

  const saveApprovalRule = useCallback(
    async (ruleInput: {
      id: string;
      thresholdAmountIdr: number;
      maxDiscountPercent: number;
      requiredApproverRole: 'Manager' | 'Direktur';
      active: boolean;
      description?: string;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'approval:rules')) {
        toast.error('Hanya Direktur yang dapat mengubah parameter Approval Workflow.');
        return false;
      }
      const existing = state.approvalRules.find((r) => r.id === ruleInput.id);
      if (!existing) return false;
      const now = new Date().toISOString();
      const updatedRule: ApprovalRule = {
        ...existing,
        thresholdAmountIdr: Math.max(0, Number(ruleInput.thresholdAmountIdr) || 0),
        maxDiscountPercent: Math.max(0, Math.min(100, Number(ruleInput.maxDiscountPercent) || 0)),
        requiredApproverRole: ruleInput.requiredApproverRole,
        active: ruleInput.active,
        description:
          ruleInput.description !== undefined
            ? sanitizeString(ruleInput.description, 300)
            : existing.description,
        updatedBy: currentUser.uid,
        updatedAt: now,
      };
      if (authMode === 'supabase' && activeCompanyId) {
        try {
          await upsertApprovalRuleInSupabase(updatedRule, activeCompanyId);
        } catch (err) {
          toast.error(
            `Gagal menyimpan parameter approval: ${err instanceof Error ? err.message : 'Kesalahan jaringan'}`
          );
          return false;
        }
      }
      setState((prev) => ({
        ...prev,
        approvalRules: prev.approvalRules.map((r) => (r.id === updatedRule.id ? updatedRule : r)),
      }));
      await recordAudit(
        'System',
        `Update Rule ${existing.ruleCode}`,
        existing.id,
        existing.ruleCode,
        existing.ruleName,
        {
          tableName: 'approval_rules',
          recordId: existing.id,
          changedFields: computeChangedFieldsDiff(
            existing as unknown as Record<string, unknown>,
            updatedRule as unknown as Record<string, unknown>,
            ['thresholdAmountIdr', 'maxDiscountPercent', 'requiredApproverRole', 'active']
          ),
        }
      );
      toast.success(`Parameter aturan ${existing.ruleCode} berhasil disimpan.`);
      return true;
    },
    [activeCompanyId, authMode, currentUser, recordAudit, setState, state.approvalRules]
  );

  const requestDatabaseResetChallenge =
    useCallback(async (): Promise<DatabaseResetChallenge | null> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang berhak meminta token pengosongan database.');
        return null;
      }
      const targetCompanyId = activeCompanyId || state.settings.id || 'company';
      try {
        if (authMode === 'supabase' && activeCompanyId) {
          return await requestDatabaseResetRpc(activeCompanyId);
        }
        return {
          companyId: targetCompanyId,
          challengeToken: makeId('rst'),
          expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          requiredPhrase: 'KOSONGKAN',
          source: 'preview',
        };
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : 'Gagal menerbitkan token konfirmasi pengosongan database.'
        );
        return null;
      }
    }, [activeCompanyId, authMode, currentUser, makeId, state.settings.id]);

  const resetTotalDatabase = useCallback(
    async (confirmation?: {
      confirmationPhrase: string;
      challengeToken: string;
    }): Promise<boolean> => {
      if (!currentUser || !hasPermission(currentUser.role, 'master:users')) {
        toast.error('Hanya Direktur yang berhak mengosongkan seluruh database.');
        return false;
      }
      const phrase = (confirmation?.confirmationPhrase || '').trim().toUpperCase();
      const token = (confirmation?.challengeToken || '').trim();
      if (phrase !== 'KOSONGKAN' || !token) {
        toast.error('Selesaikan langkah 1 (token konfirmasi) dan ketik KOSONGKAN terlebih dahulu.');
        return false;
      }
      const targetCompanyId = activeCompanyId || state.settings.id || 'company';
      try {
        if (authMode === 'supabase' && activeCompanyId) {
          await resetTotalDatabaseInSupabase(activeCompanyId, currentUser.uid, state.settings, {
            confirmationPhrase: phrase,
            challengeToken: token,
          });
        }
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.removeItem('domestiq_preview_catalog_customized');
          window.localStorage.removeItem('domestiq_public_catalog_v1');
        }
        setState((prev) => ({
          ...createEmptyErpState(),
          users: prev.users,
          settings: {
            ...prev.settings,
            id: targetCompanyId,
            initialSeedCompleted: true,
          },
        }));
        toast.success(
          'Seluruh database transaksi, master, gudang, & akuntansi berhasil dikosongkan total secara atomik.'
        );
        return true;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gagal mengosongkan database total.');
        return false;
      }
    },
    [activeCompanyId, authMode, currentUser, setState, state.settings]
  );

  return {
    updateCompanySettings,
    markNotificationRead,
    deleteAuditLog,
    deleteNotification,
    bulkMarkNotificationsRead,
    bulkDeleteNotifications,
    bulkDeleteAuditLogs,
    decideApprovalRequest,
    toggleApprovalRule,
    saveApprovalRule,
    requestDatabaseResetChallenge,
    resetTotalDatabase,
  };
}
