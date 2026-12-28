import {
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardList,
  Plus,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  NativeSelect,
  StatusLabel,
} from '../../../components/ui/primitives';
import { useI18n } from '../../../lib/i18n';
import type {
  EnterpriseProData,
  PurchaseRequisition,
  PurchaseRequisitionPriority,
} from '../../../models/enterpriseProTypes';
import { formatCurrency } from '../../../models/erpShared';
import type { CurrencyCode, ErpState } from '../../../models/types';
import { loadEnterpriseProData, saveEnterpriseProData } from '../../../services/enterpriseProStore';
import {
  buildNextPrNumber,
  computePrEstimatedTotalIdr,
  computeVendorScorecards,
} from '../utils/procurementGovernance';

interface ProcurementGovernancePanelProps {
  activeSection: 'requisitions' | 'vendor-score';
  state: ErpState;
  currentUserName?: string;
  canCreatePo: boolean;
  canApprovePo: boolean;
  onCreateDraftPo: (input: {
    supplierId: string;
    warehouseId: string;
    currency: CurrencyCode;
    expectedDate?: string;
    notes?: string;
    items: Array<{
      productId: string;
      qty: number;
      unitPrice: number;
      productName?: string;
      sku?: string;
      uomCode?: string;
    }>;
    submitImmediately?: boolean;
  }) => Promise<boolean>;
}

export function ProcurementGovernancePanel({
  activeSection,
  state,
  currentUserName = 'User Internal',
  canCreatePo,
  canApprovePo,
  onCreateDraftPo,
}: ProcurementGovernancePanelProps) {
  const { tr } = useI18n();
  const companyId = state.settings.id || 'default';
  const [proData, setProData] = useState<EnterpriseProData>(() =>
    loadEnterpriseProData(companyId, state)
  );

  useEffect(() => {
    setProData(loadEnterpriseProData(companyId, state));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const persist = (updater: (prev: EnterpriseProData) => EnterpriseProData) => {
    setProData((prev) => {
      const next = updater(prev);
      saveEnterpriseProData(companyId, next);
      return next;
    });
  };

  // --- PR Form State ---
  const [department, setDepartment] = useState('Gudang & Logistik');
  const [warehouseId, setWarehouseId] = useState(state.warehouses[0]?.id || '');
  const [neededDate, setNeededDate] = useState(
    () => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );
  const [priority, setPriority] = useState<PurchaseRequisitionPriority>('NORMAL');
  const [prodId, setProdId] = useState(state.products[0]?.id || '');
  const [reqQty, setReqQty] = useState('10');
  const [notes, setNotes] = useState('');
  const [convertSupplierByPr, setConvertSupplierByPr] = useState<Record<string, string>>({});
  const [convertingPrId, setConvertingPrId] = useState<string | null>(null);

  const handleCreatePr = () => {
    const prod = state.products.find((p) => p.id === prodId) || state.products[0];
    const wh = warehouseId || state.warehouses[0]?.id;
    const qty = Math.max(1, Number(reqQty) || 0);
    if (!prod || !wh) {
      toast.error(tr('Produk dan gudang wajib dipilih.', 'Product and warehouse required.'));
      return;
    }

    const prNumber = buildNextPrNumber(proData.purchaseRequisitions.map((r) => r.prNumber));
    const record: PurchaseRequisition = {
      id: `pr_${Date.now()}`,
      prNumber,
      requesterName: currentUserName,
      department: department.trim() || 'Operasional',
      warehouseId: wh,
      neededDate,
      priority,
      status: 'PENDING',
      items: [
        {
          productId: prod.id,
          sku: prod.sku,
          name: prod.name,
          uomCode: prod.uomCode || 'PCS',
          qty,
          estimatedUnitPriceIdr: prod.buyPrice || 100000,
        },
      ],
      notes: notes.trim() || undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    persist((prev) => ({
      ...prev,
      purchaseRequisitions: [record, ...prev.purchaseRequisitions],
    }));
    setNotes('');
    setReqQty('10');
    toast.success(tr(`Permintaan pembelian ${prNumber} diajukan.`, `Purchase Requisition ${prNumber} submitted.`));
  };

  const handleUpdatePrStatus = (prId: string, status: 'APPROVED' | 'REJECTED') => {
    persist((prev) => ({
      ...prev,
      purchaseRequisitions: prev.purchaseRequisitions.map((r) =>
        r.id === prId
          ? {
              ...r,
              status,
              approvedBy: currentUserName,
              updatedAt: new Date().toISOString(),
            }
          : r
      ),
    }));
    toast.success(
      status === 'APPROVED'
        ? tr('PR disetujui dan siap dikonversi menjadi Draft PO.', 'PR approved and ready to convert to Draft PO.')
        : tr('PR ditolak.', 'PR rejected.')
    );
  };

  const handleConvertPrToPo = async (pr: PurchaseRequisition) => {
    const supplierId = convertSupplierByPr[pr.id] || state.suppliers[0]?.id;
    if (!supplierId) {
      toast.error(tr('Pilih supplier tujuan terlebih dahulu.', 'Select a supplier first.'));
      return;
    }
    setConvertingPrId(pr.id);
    try {
      const ok = await onCreateDraftPo({
        supplierId,
        warehouseId: pr.warehouseId || state.warehouses[0]?.id || '',
        currency: 'IDR',
        expectedDate: pr.neededDate,
        notes: `Dibuat dari ${pr.prNumber} (${pr.department}): ${pr.notes || ''}`.trim(),
        items: pr.items.map((it) => ({
          productId: it.productId || state.products[0]?.id || '',
          qty: it.qty,
          unitPrice: it.estimatedUnitPriceIdr,
          productName: it.name,
          sku: it.sku,
          uomCode: it.uomCode,
        })),
        submitImmediately: false,
      });
      if (ok) {
        persist((prev) => ({
          ...prev,
          purchaseRequisitions: prev.purchaseRequisitions.map((r) =>
            r.id === pr.id
              ? {
                  ...r,
                  status: 'CONVERTED',
                  convertedPoNumber: tr('Draft PO dibuat', 'Draft PO created'),
                  updatedAt: new Date().toISOString(),
                }
              : r
          ),
        }));
      }
    } finally {
      setConvertingPrId(null);
    }
  };

  // --- Vendor Scorecards ---
  const scorecards = useMemo(
    () =>
      computeVendorScorecards({
        suppliers: state.suppliers,
        purchaseOrders: state.purchaseOrders,
        goodsReturns: state.goodsReturns,
        vendorRfqs: state.vendorRfqs,
      }),
    [state.suppliers, state.purchaseOrders, state.goodsReturns, state.vendorRfqs]
  );

  if (activeSection === 'requisitions') {
    return (
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-[#D9AA32]" />
              {tr('Ajukan Permintaan Pembelian Internal (PR)', 'Submit Internal Purchase Requisition (PR)')}
            </CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <div>
              <Label>{tr('Divisi / Departemen', 'Department')}</Label>
              <NativeSelect value={department} onChange={(e) => setDepartment(e.target.value)}>
                <option value="Gudang & Logistik">Gudang & Logistik</option>
                <option value="Produksi / Operasional">Produksi / Operasional</option>
                <option value="Sales & Proyek">Sales & Proyek</option>
                <option value="Finance & GA">Finance & GA</option>
              </NativeSelect>
            </div>
            <div>
              <Label>{tr('Gudang Tujuan', 'Warehouse')}</Label>
              <NativeSelect value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
                {state.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} — {w.name}</option>
                ))}
              </NativeSelect>
            </div>
            <div>
              <Label>{tr('Produk', 'Product')}</Label>
              <NativeSelect value={prodId} onChange={(e) => setProdId(e.target.value)}>
                {state.products.map((p) => (
                  <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
                ))}
              </NativeSelect>
            </div>
            <div>
              <Label>{tr('Qty', 'Qty')}</Label>
              <Input type="number" min="1" value={reqQty} onChange={(e) => setReqQty(e.target.value)} />
            </div>
            <div>
              <Label>{tr('Tgl Dibutuhkan', 'Needed Date')}</Label>
              <Input type="date" value={neededDate} onChange={(e) => setNeededDate(e.target.value)} />
            </div>
            <div>
              <Label>{tr('Prioritas', 'Priority')}</Label>
              <NativeSelect
                value={priority}
                onChange={(e) => setPriority(e.target.value as PurchaseRequisitionPriority)}
              >
                <option value="NORMAL">Normal</option>
                <option value="HIGH">Tinggi (High)</option>
                <option value="URGENT">Mendesak (Urgent)</option>
              </NativeSelect>
            </div>
            <div className="sm:col-span-4 lg:col-span-4">
              <Label>{tr('Alasan / Kebutuhan', 'Justification / Notes')}</Label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={tr('Contoh: Kebutuhan proyek pelanggan / restock safety stock', 'e.g. Project supply / safety stock replenishment')}
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-2">
              <Button type="button" className="w-full" onClick={handleCreatePr}>
                <Plus className="h-4 w-4" />
                {tr('Ajukan PR Internal', 'Submit PR')}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{tr('Daftar Permintaan Pembelian (PR)', 'Purchase Requisition Queue')}</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">No. PR</th>
                  <th className="text-left px-4 py-2.5 font-medium">{tr('Divisi / Peminta', 'Dept / Requester')}</th>
                  <th className="text-left px-4 py-2.5 font-medium">{tr('Item', 'Items')}</th>
                  <th className="text-right px-4 py-2.5 font-medium">{tr('Est. Nilai', 'Est. Value')}</th>
                  <th className="text-left px-4 py-2.5 font-medium">{tr('Status', 'Status')}</th>
                  <th className="text-right px-4 py-2.5 font-medium">{tr('Tindakan', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                {proData.purchaseRequisitions.map((pr) => (
                  <tr key={pr.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                    <td className="px-4 py-2.5">
                      <div className="font-mono font-medium">{pr.prNumber}</div>
                      <div className="text-[11px] text-slate-500">
                        {pr.neededDate} · {pr.priority}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium">{pr.department}</div>
                      <div className="text-[11px] text-slate-500">{pr.requesterName}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      {pr.items.map((it, idx) => (
                        <div key={idx} className="truncate max-w-xs">
                          {it.qty} {it.uomCode} × {it.name}
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                      {formatCurrency(computePrEstimatedTotalIdr(pr), 'IDR')}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusLabel
                        status={pr.status}
                        tone={
                          pr.status === 'CONVERTED'
                            ? 'success'
                            : pr.status === 'APPROVED'
                            ? 'info'
                            : pr.status === 'REJECTED'
                            ? 'danger'
                            : 'warning'
                        }
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {pr.status === 'PENDING' && canApprovePo && (
                        <div className="inline-flex gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleUpdatePrStatus(pr.id, 'APPROVED')}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            {tr('Setujui', 'Approve')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => handleUpdatePrStatus(pr.id, 'REJECTED')}
                          >
                            <XCircle className="h-3.5 w-3.5 text-red-500" />
                          </Button>
                        </div>
                      )}
                      {pr.status === 'APPROVED' && canCreatePo && (
                        <div className="inline-flex items-center gap-1.5">
                          <NativeSelect
                            className="h-8 text-xs w-40"
                            value={convertSupplierByPr[pr.id] || state.suppliers[0]?.id || ''}
                            onChange={(e) =>
                              setConvertSupplierByPr((prev) => ({
                                ...prev,
                                [pr.id]: e.target.value,
                              }))
                            }
                          >
                            {state.suppliers.map((s) => (
                              <option key={s.id} value={s.id}>{s.name}</option>
                            ))}
                          </NativeSelect>
                          <Button
                            type="button"
                            size="sm"
                            variant="gold"
                            disabled={convertingPrId === pr.id}
                            onClick={() => handleConvertPrToPo(pr)}
                          >
                            <ArrowRight className="h-3.5 w-3.5" />
                            {convertingPrId === pr.id
                              ? tr('Membuat...', 'Creating...')
                              : tr('Buat Draft PO', 'Create PO')}
                          </Button>
                        </div>
                      )}
                      {pr.status === 'CONVERTED' && (
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          {tr('Sudah jadi Draft PO', 'Converted to PO')}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {proData.purchaseRequisitions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                      {tr('Belum ada permintaan pembelian internal.', 'No internal purchase requisitions yet.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Supplier Dievaluasi', 'Evaluated Suppliers')}</p>
            <p className="text-xl font-semibold tabular-nums text-[#0B1B3A] dark:text-white mt-1">
              {scorecards.length}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Vendor Grade A (Prioritas)', 'Grade A Preferred')}</p>
            <p className="text-xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
              {scorecards.filter((s) => s.grade === 'A').length}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Vendor Perlu Evaluasi (C/D)', 'Review Needed (C/D)')}</p>
            <p className="text-xl font-semibold tabular-nums text-amber-600 dark:text-amber-400 mt-1">
              {scorecards.filter((s) => s.grade === 'C' || s.grade === 'D').length}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[#D9AA32]" />
            {tr('Kartu Evaluasi & Skor Performa Supplier', 'Supplier Performance Scorecards')}
          </CardTitle>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {tr(
              'Bobot objektif: Ketepatan Waktu Kirim / OTD (40%) · Kualitas Bebas Retur (40%) · Daya Saing Harga RFQ (20%).',
              'Weighted formula: On-Time Delivery (40%) · Return-Free Quality (40%) · RFQ Price Competitiveness (20%).'
            )}
          </p>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">#</th>
                <th className="text-left px-4 py-2.5 font-medium">Supplier</th>
                <th className="text-right px-4 py-2.5 font-medium">PO</th>
                <th className="text-right px-4 py-2.5 font-medium">OTD (40%)</th>
                <th className="text-right px-4 py-2.5 font-medium">{tr('Kualitas (40%)', 'Quality (40%)')}</th>
                <th className="text-right px-4 py-2.5 font-medium">{tr('Harga RFQ (20%)', 'Price (20%)')}</th>
                <th className="text-right px-4 py-2.5 font-medium">{tr('Skor Total', 'Score')}</th>
                <th className="text-center px-4 py-2.5 font-medium">Grade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
              {scorecards.map((s, idx) => (
                <tr key={s.supplierId} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                  <td className="px-4 py-2.5 tabular-nums text-slate-400">{idx + 1}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium">{s.supplierName}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {s.supplierCode} · {s.returnedQty > 0 ? `${s.returnedQty} unit retur` : '0 retur'}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{s.poCount}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{s.onTimeDeliveryPct}%</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{s.qualityAcceptancePct}%</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{s.priceCompetitivenessPct}%</td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-[#0B1B3A] dark:text-white">
                    {s.compositeScore}
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <StatusLabel
                      status={`Grade ${s.grade}`}
                      tone={
                        s.grade === 'A'
                          ? 'success'
                          : s.grade === 'B'
                          ? 'info'
                          : s.grade === 'C'
                          ? 'warning'
                          : 'danger'
                      }
                    />
                  </td>
                </tr>
              ))}
              {scorecards.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                    {tr('Belum ada supplier aktif untuk dievaluasi.', 'No active suppliers to evaluate.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
