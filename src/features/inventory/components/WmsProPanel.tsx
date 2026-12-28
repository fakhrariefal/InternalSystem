import {
  MapPin,
  Plus,
  Printer,
  QrCode,
  Route,
  Truck,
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
import { usePrintDocument } from '../../../components/PrintableDocumentModal';
import { useI18n } from '../../../lib/i18n';
import type {
  EnterpriseProData,
  WarehouseBinLocation,
  WmsDeliveryOrder,
} from '../../../models/enterpriseProTypes';
import { formatCurrency } from '../../../models/erpShared';
import type { ErpState } from '../../../models/types';
import { loadEnterpriseProData, saveEnterpriseProData } from '../../../services/enterpriseProStore';
import {
  buildNextDoNumber,
  buildSortedPickingSlip,
  computeRemainingDeliveryItems,
  COURIER_3PL_OPTIONS,
  formatBinCode,
} from '../utils/wmsPro';

interface WmsProPanelProps {
  mode: 'delivery' | 'bins';
  state: ErpState;
  canInventory: boolean;
  onOpenScanner: () => void;
}

export function WmsProPanel({
  mode,
  state,
  canInventory,
  onOpenScanner,
}: WmsProPanelProps) {
  const { tr } = useI18n();
  const { openPrintPreview } = usePrintDocument();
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

  // --- Partial Delivery / 3PL State ---
  const shippableSos = useMemo(
    () =>
      state.salesOrders.filter((so) =>
        ['Confirmed', 'Partially Delivered', 'Delivered', 'Invoiced', 'Closed'].includes(so.status)
      ),
    [state.salesOrders]
  );

  const [selectedSoId, setSelectedSoId] = useState(shippableSos[0]?.id || '');
  const activeSo = useMemo(
    () => shippableSos.find((s) => s.id === selectedSoId) || shippableSos[0],
    [shippableSos, selectedSoId]
  );

  const remainingLines = useMemo(
    () => (activeSo ? computeRemainingDeliveryItems(activeSo, proData.wmsDeliveryOrders) : []),
    [activeSo, proData.wmsDeliveryOrders]
  );

  const [shipQtys, setShipQtys] = useState<Record<string, string>>({});
  const [courierName, setCourierName] = useState<string>(COURIER_3PL_OPTIONS[0]);
  const [trackingNumber, setTrackingNumber] = useState('');
  const [freightBearer, setFreightBearer] = useState<'FRANCO' | 'COLLECT'>('FRANCO');
  const [freightCostIdr, setFreightCostIdr] = useState('0');
  const [driverName, setDriverName] = useState('');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [doNotes, setDoNotes] = useState('');
  const [previewDo, setPreviewDo] = useState<WmsDeliveryOrder | null>(null);

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const line of remainingLines) {
      next[line.productId] = String(line.remainingQty);
    }
    setShipQtys(next);
  }, [activeSo?.id, proData.wmsDeliveryOrders.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCreatePartialDo = () => {
    if (!activeSo) {
      toast.error(tr('Pilih Sales Order terlebih dahulu.', 'Select a Sales Order first.'));
      return;
    }
    const itemsToShip = remainingLines
      .map((line) => {
        const qty = Math.max(0, Math.min(line.remainingQty, Number(shipQtys[line.productId]) || 0));
        return {
          productId: line.productId,
          sku: line.sku,
          name: line.name,
          uomCode: line.uomCode,
          orderedQty: line.orderedQty,
          shippedQty: qty,
        };
      })
      .filter((it) => it.shippedQty > 0);

    if (itemsToShip.length === 0) {
      toast.error(
        tr('Masukkan minimal 1 item dengan kuantitas kirim > 0.', 'Enter at least 1 item with ship qty > 0.')
      );
      return;
    }

    const doNumber = buildNextDoNumber(proData.wmsDeliveryOrders.map((d) => d.doNumber));
    const record: WmsDeliveryOrder = {
      id: `do_${Date.now()}`,
      doNumber,
      salesOrderId: activeSo.id,
      soNumber: activeSo.soNumber,
      customerName: activeSo.customerName,
      shipDate: new Date().toISOString().slice(0, 10),
      courierName,
      trackingNumber: trackingNumber.trim() || undefined,
      freightBearer,
      freightCostIdr: Math.max(0, Number(freightCostIdr) || 0),
      driverName: driverName.trim() || undefined,
      vehiclePlate: vehiclePlate.trim() || undefined,
      status: 'DISPATCHED',
      items: itemsToShip,
      notes: doNotes.trim() || undefined,
      createdAt: new Date().toISOString(),
    };

    persist((prev) => ({
      ...prev,
      wmsDeliveryOrders: [record, ...prev.wmsDeliveryOrders],
    }));
    setTrackingNumber('');
    setFreightCostIdr('0');
    setDoNotes('');
    setPreviewDo(record);
    toast.success(tr(`Surat Jalan ${doNumber} diterbitkan.`, `Delivery Order ${doNumber} created.`));
  };

  // --- Bin Location & Picking Slip State ---
  const stockProducts = useMemo(
    () => state.products.filter((p) => !p.isService && p.active !== false),
    [state.products]
  );
  const [binWhId, setBinWhId] = useState(state.warehouses[0]?.id || '');
  const [binProdId, setBinProdId] = useState(stockProducts[0]?.id || '');
  const [binZone, setBinZone] = useState('A');
  const [binAisle, setBinAisle] = useState('01');
  const [binRack, setBinRack] = useState('01');
  const [binCode, setBinCode] = useState('B1');
  const [pickSoId, setPickSoId] = useState(shippableSos[0]?.id || '');

  const handleSaveBinLocation = () => {
    const whId = binWhId || state.warehouses[0]?.id;
    const prod = stockProducts.find((p) => p.id === binProdId) || stockProducts[0];
    if (!whId || !prod) {
      toast.error(tr('Gudang dan produk wajib dipilih.', 'Warehouse and product are required.'));
      return;
    }
    const existingIdx = proData.warehouseBins.findIndex(
      (b) => b.warehouseId === whId && b.productId === prod.id
    );
    const updatedLoc: WarehouseBinLocation = {
      id: existingIdx >= 0 ? proData.warehouseBins[existingIdx].id : `bin_${Date.now()}`,
      warehouseId: whId,
      productId: prod.id,
      sku: prod.sku,
      productName: prod.name,
      zone: binZone.trim().toUpperCase() || 'A',
      aisle: binAisle.trim() || '01',
      rack: binRack.trim() || '01',
      bin: binCode.trim().toUpperCase() || 'B1',
      updatedAt: new Date().toISOString(),
    };

    persist((prev) => {
      const next = [...prev.warehouseBins];
      if (existingIdx >= 0) next[existingIdx] = updatedLoc;
      else next.unshift(updatedLoc);
      return { ...prev, warehouseBins: next };
    });

    toast.success(
      tr(
        `Lokasi rak ${prod.sku} disimpan di ${formatBinCode(updatedLoc)}.`,
        `Bin location for ${prod.sku} saved as ${formatBinCode(updatedLoc)}.`
      )
    );
  };

  const activePickSo = useMemo(
    () => shippableSos.find((s) => s.id === pickSoId) || shippableSos[0],
    [shippableSos, pickSoId]
  );

  const pickingSlip = useMemo(
    () => (activePickSo ? buildSortedPickingSlip(activePickSo, proData.warehouseBins) : []),
    [activePickSo, proData.warehouseBins]
  );

  if (mode === 'delivery') {
    return (
      <div className="space-y-4">
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Truck className="h-4 w-4 text-[#D9AA32]" />
                {tr('Pengiriman Parsial & Surat Jalan Multi-Trip (3PL)', 'Partial Delivery & Multi-Trip DO (3PL)')}
              </CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {tr(
                  'Buat beberapa Surat Jalan (SJ) bertahap dari 1 Sales Order lengkap dengan ekspedisi 3PL, nomor resi/AWB, dan beban ongkir.',
                  'Create staged Delivery Orders from a single Sales Order with 3PL courier, AWB tracking, and freight bearer.'
                )}
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={onOpenScanner}>
              <QrCode className="h-4 w-4" />
              {tr('Scan Barcode / QR', 'Scan Barcode / QR')}
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              {tr(
                'Catatan: Surat Jalan multi-trip ini mencatat manifest pengiriman & resi 3PL (cetak SJ). Untuk pemotongan stok fisik & update status resmi SO, tetap proses Pengiriman di menu Sales Order.',
                'Note: Multi-trip DO logs printable dispatch manifests and 3PL tracking. Physical stock deduction and official SO fulfillment must still be processed in Sales Order.'
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <Label>{tr('Pilih Sales Order', 'Select Sales Order')}</Label>
                <NativeSelect value={selectedSoId} onChange={(e) => setSelectedSoId(e.target.value)}>
                  {shippableSos.map((so) => (
                    <option key={so.id} value={so.id}>
                      {so.soNumber} — {so.customerName} ({so.status})
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div>
                <Label>{tr('Ekspedisi / 3PL', '3PL Courier')}</Label>
                <NativeSelect value={courierName} onChange={(e) => setCourierName(e.target.value)}>
                  {COURIER_3PL_OPTIONS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </NativeSelect>
              </div>
              <div>
                <Label>{tr('No. Resi / AWB', 'Tracking / AWB #')}</Label>
                <Input
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  placeholder="JTR-2026-88991"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
              <div>
                <Label>{tr('Beban Ongkir', 'Freight Bearer')}</Label>
                <NativeSelect
                  value={freightBearer}
                  onChange={(e) => setFreightBearer(e.target.value as 'FRANCO' | 'COLLECT')}
                >
                  <option value="FRANCO">FRANCO (Penjual)</option>
                  <option value="COLLECT">COLLECT (Pembeli)</option>
                </NativeSelect>
              </div>
              <div>
                <Label>{tr('Biaya Ongkir (IDR)', 'Freight Cost (IDR)')}</Label>
                <Input
                  type="number"
                  value={freightCostIdr}
                  onChange={(e) => setFreightCostIdr(e.target.value)}
                />
              </div>
              <div>
                <Label>{tr('Nama Driver', 'Driver Name')}</Label>
                <Input value={driverName} onChange={(e) => setDriverName(e.target.value)} placeholder="Pak Joko" />
              </div>
              <div>
                <Label>{tr('No. Polisi', 'Vehicle Plate')}</Label>
                <Input value={vehiclePlate} onChange={(e) => setVehiclePlate(e.target.value)} placeholder="B 9123 KDA" />
              </div>
              <div>
                <Label>{tr('Catatan Kirim', 'Delivery Note')}</Label>
                <Input value={doNotes} onChange={(e) => setDoNotes(e.target.value)} placeholder="Trip 1 / Parsial" />
              </div>
            </div>

            {activeSo && (
              <div className="rounded-lg border border-slate-200 dark:border-[#1F293B] overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">SKU / Item</th>
                      <th className="text-right px-3 py-2 font-medium">{tr('Order', 'Ordered')}</th>
                      <th className="text-right px-3 py-2 font-medium">{tr('Terkirim', 'Shipped')}</th>
                      <th className="text-right px-3 py-2 font-medium">{tr('Sisa', 'Remaining')}</th>
                      <th className="text-right px-3 py-2 font-medium w-32">{tr('Kirim Trip Ini', 'Ship Now')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                    {remainingLines.map((line) => (
                      <tr key={line.productId}>
                        <td className="px-3 py-2">
                          <div className="font-medium">{line.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">{line.sku} · {line.uomCode}</div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{line.orderedQty}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                          {line.alreadyShippedQty}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold">
                          {line.remainingQty}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Input
                            type="number"
                            min={0}
                            max={line.remainingQty}
                            disabled={line.remainingQty <= 0}
                            className="h-8 text-right tabular-nums"
                            value={shipQtys[line.productId] ?? '0'}
                            onChange={(e) =>
                              setShipQtys((prev) => ({ ...prev, [line.productId]: e.target.value }))
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end">
              <Button
                type="button"
                variant="gold"
                disabled={!canInventory || !activeSo}
                onClick={handleCreatePartialDo}
              >
                <Plus className="h-4 w-4" />
                {tr('Terbitkan Surat Jalan Parsial', 'Issue Partial Delivery Order')}
              </Button>
            </div>
          </CardContent>
        </Card>

        {previewDo && (
          <Card className="border-[#D9AA32]/60 bg-amber-50/40 dark:bg-amber-500/5">
            <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs space-y-0.5">
                <div className="font-semibold text-[#0B1B3A] dark:text-white">
                  {previewDo.doNumber} · {previewDo.soNumber} — {previewDo.customerName}
                </div>
                <div className="text-slate-600 dark:text-slate-300">
                  {previewDo.courierName}
                  {previewDo.trackingNumber ? ` · Resi: ${previewDo.trackingNumber}` : ''}
                  {` · ${previewDo.freightBearer} (${formatCurrency(previewDo.freightCostIdr, 'IDR')})`}
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    openPrintPreview({
                      docType: 'SURAT_JALAN',
                      filenameBase: previewDo.doNumber,
                      orientation: 'portrait',
                      documentTitle: 'RINGKASAN SURAT JALAN PARSIAL (MULTI-TRIP 3PL)',
                      documentNumber: previewDo.doNumber,
                      company: state.settings,
                      leftMeta: [
                        { label: 'No. Sales Order', value: previewDo.soNumber },
                        { label: 'Pelanggan', value: previewDo.customerName },
                        { label: 'Ekspedisi / 3PL', value: previewDo.courierName },
                        { label: 'No. Resi / AWB', value: previewDo.trackingNumber || '-' },
                      ],
                      rightMeta: [
                        { label: 'Tanggal Kirim', value: previewDo.shipDate },
                        { label: 'Status', value: previewDo.status },
                        { label: 'Beban Ongkir', value: previewDo.freightBearer },
                        { label: 'Biaya Ongkir', value: formatCurrency(previewDo.freightCostIdr, 'IDR') },
                      ],
                      columns: [
                        { header: 'No', align: 'center' },
                        { header: 'SKU', mono: true },
                        { header: 'Nama Barang' },
                        { header: 'Qty SO', align: 'right', mono: true },
                        { header: 'Qty Kirim', align: 'right', mono: true, bold: true },
                        { header: 'Satuan', align: 'center' },
                      ],
                      rows: previewDo.items.map((it, idx) => [
                        String(idx + 1),
                        it.sku,
                        it.name,
                        String(it.orderedQty),
                        String(it.shippedQty),
                        it.uomCode,
                      ]),
                      notesTitle: 'Catatan Pengiriman',
                      notesText:
                        [
                          previewDo.driverName ? `Supir: ${previewDo.driverName}` : '',
                          previewDo.vehiclePlate ? `No. Pol: ${previewDo.vehiclePlate}` : '',
                          previewDo.notes || '',
                        ]
                          .filter(Boolean)
                          .join(' | ') || 'Dokumen manifest pengiriman parsial (tidak memotong stok otomatis).',
                      signatures: [
                        { roleLabel: 'Bagian Gudang', signerName: 'Staff Gudang' },
                        { roleLabel: 'Kurir / Driver', signerName: previewDo.driverName || previewDo.courierName },
                        { roleLabel: 'Penerima', signerName: previewDo.customerName },
                      ],
                      qrVerification: {
                        title: 'VERIFIKASI DIGITAL SURAT JALAN PARSIAL',
                        code: previewDo.doNumber,
                        payload: `DO|${previewDo.doNumber}|SO:${previewDo.soNumber}|${previewDo.shipDate}`,
                        detailLine: `Ref SO: ${previewDo.soNumber} | 3PL: ${previewDo.courierName} | Ongkir: ${formatCurrency(previewDo.freightCostIdr, 'IDR')}`,
                      },
                    })
                  }
                >
                  <Printer className="h-3.5 w-3.5" />
                  {tr('Cetak Ringkasan SJ', 'Print DO')}
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setPreviewDo(null)}>
                  {tr('Tutup', 'Close')}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>{tr('Riwayat Surat Jalan Multi-Trip', 'Delivery Order History')}</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">No. SJ</th>
                  <th className="text-left px-4 py-2.5 font-medium">SO / Customer</th>
                  <th className="text-left px-4 py-2.5 font-medium">3PL / Resi</th>
                  <th className="text-right px-4 py-2.5 font-medium">{tr('Item Dikirim', 'Items')}</th>
                  <th className="text-right px-4 py-2.5 font-medium">{tr('Ongkir', 'Freight')}</th>
                  <th className="text-left px-4 py-2.5 font-medium">{tr('Status', 'Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                {proData.wmsDeliveryOrders.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                    <td className="px-4 py-2.5">
                      <div className="font-mono font-medium">{d.doNumber}</div>
                      <div className="text-slate-500">{d.shipDate}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium">{d.customerName}</div>
                      <div className="text-slate-500">{d.soNumber}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div>{d.courierName}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {d.trackingNumber || d.vehiclePlate || '-'}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {d.items.reduce((s, it) => s + it.shippedQty, 0)} unit ({d.items.length} SKU)
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      <div>{formatCurrency(d.freightCostIdr, 'IDR')}</div>
                      <div className="text-[11px] text-slate-500">{d.freightBearer}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusLabel
                        status={d.status}
                        tone={d.status === 'DELIVERED' ? 'success' : 'info'}
                      />
                    </td>
                  </tr>
                ))}
                {proData.wmsDeliveryOrders.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                      {tr('Belum ada Surat Jalan parsial yang dibuat.', 'No partial delivery orders yet.')}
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
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#D9AA32]" />
              {tr('Pemetaan Lokasi Rak & Bin Gudang (Zone-Aisle-Rack-Bin)', 'Warehouse Bin & Rack Mapping')}
            </CardTitle>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {tr(
                'Atur posisi fisik SKU di gudang untuk mempercepat proses pengambilan barang dan cetak Picking Slip terurut.',
                'Assign physical bin locations per SKU to speed up picking with sorted picking routes.'
              )}
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onOpenScanner}>
            <QrCode className="h-4 w-4" />
            {tr('Scan Kamera / Barcode', 'Camera Barcode Scan')}
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
            <div className="lg:col-span-2">
              <Label>{tr('Gudang', 'Warehouse')}</Label>
              <NativeSelect value={binWhId} onChange={(e) => setBinWhId(e.target.value)}>
                {state.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.code} — {w.name}</option>
                ))}
              </NativeSelect>
            </div>
            <div className="lg:col-span-2">
              <Label>{tr('Produk (SKU)', 'Product (SKU)')}</Label>
              <NativeSelect value={binProdId} onChange={(e) => setBinProdId(e.target.value)}>
                {stockProducts.map((p) => (
                  <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
                ))}
              </NativeSelect>
            </div>
            <div>
              <Label>Zone</Label>
              <Input value={binZone} onChange={(e) => setBinZone(e.target.value)} placeholder="A" />
            </div>
            <div>
              <Label>Aisle / Rack</Label>
              <div className="grid grid-cols-2 gap-1.5">
                <Input value={binAisle} onChange={(e) => setBinAisle(e.target.value)} placeholder="01" />
                <Input value={binRack} onChange={(e) => setBinRack(e.target.value)} placeholder="02" />
              </div>
            </div>
            <div>
              <Label>Bin</Label>
              <Input value={binCode} onChange={(e) => setBinCode(e.target.value)} placeholder="B1" />
            </div>
          </div>
          <div className="flex justify-between items-center pt-1">
            <span className="text-xs text-slate-500">
              {tr('Preview Kode Rak:', 'Preview Bin Code:')}{' '}
              <strong className="font-mono text-[#1B5E99] dark:text-sky-400">
                {formatBinCode({ zone: binZone, aisle: binAisle, rack: binRack, bin: binCode })}
              </strong>
            </span>
            <Button type="button" onClick={handleSaveBinLocation} disabled={!canInventory}>
              <Plus className="h-4 w-4" />
              {tr('Simpan Lokasi Rak', 'Save Bin Location')}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>{tr('Daftar Lokasi Bin Tersimpan', 'Assigned Warehouse Bins')}</CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">{tr('Kode Rak', 'Bin Code')}</th>
                  <th className="text-left px-4 py-2.5 font-medium">{tr('Produk', 'Product')}</th>
                  <th className="text-left px-4 py-2.5 font-medium">{tr('Gudang', 'WH')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                {proData.warehouseBins.map((b) => {
                  const wh = state.warehouses.find((w) => w.id === b.warehouseId);
                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#1B5E99] dark:text-sky-400">
                        {formatBinCode(b)}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{b.productName}</div>
                        <div className="font-mono text-[11px] text-slate-500">{b.sku}</div>
                      </td>
                      <td className="px-4 py-2.5">{wh?.code || '-'}</td>
                    </tr>
                  );
                })}
                {proData.warehouseBins.length === 0 && (
                  <tr>
                    <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                      {tr('Belum ada lokasi rak yang ditetapkan.', 'No bin locations assigned yet.')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <Route className="h-4 w-4 text-[#1B5E99] dark:text-sky-400" />
              {tr('Generator Picking Slip Terurut', 'Sorted Picking Slip Generator')}
            </CardTitle>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!activePickSo || pickingSlip.length === 0}
              onClick={() => {
                if (!activePickSo || pickingSlip.length === 0) return;
                openPrintPreview({
                  docType: 'SURAT_JALAN',
                  filenameBase: `PICK-${activePickSo.soNumber}`,
                  orientation: 'portrait',
                  documentTitle: 'PICKING SLIP GUDANG (RUTE RAK TERURUT)',
                  documentNumber: `PICK-${activePickSo.soNumber}`,
                  company: state.settings,
                  leftMeta: [
                    { label: 'No. Sales Order', value: activePickSo.soNumber },
                    { label: 'Pelanggan', value: activePickSo.customerName || '-' },
                  ],
                  rightMeta: [
                    { label: 'Tanggal SO', value: (activePickSo.createdAt || '').slice(0, 10) || '-' },
                    { label: 'Total Item', value: `${pickingSlip.length} SKU` },
                  ],
                  columns: [
                    { header: 'No', align: 'center' },
                    { header: 'Urutan Rak', mono: true, bold: true },
                    { header: 'SKU', mono: true },
                    { header: 'Nama Produk' },
                    { header: 'Qty Ambil', align: 'right', mono: true, bold: true },
                    { header: 'Satuan', align: 'center' },
                    { header: 'Cek', align: 'center' },
                  ],
                  rows: pickingSlip.map((line, idx) => [
                    String(idx + 1),
                    line.zone === 'UNASSIGNED' ? 'BELUM DI-MAP' : line.binCode,
                    line.sku,
                    line.productName,
                    String(line.qtyToPick),
                    line.uomCode,
                    '☐',
                  ]),
                  signatures: [
                    { roleLabel: 'Petugas Picker', signerName: 'Staff Gudang' },
                    { roleLabel: 'Checker / Supervisor', signerName: 'Kepala Gudang' },
                  ],
                  qrVerification: {
                    title: 'VERIFIKASI DIGITAL PICKING SLIP',
                    code: `PICK-${activePickSo.soNumber}`,
                    payload: `PICK|${activePickSo.soNumber}|SKUS:${pickingSlip.length}`,
                    detailLine: `SO: ${activePickSo.soNumber} | Customer: ${activePickSo.customerName} | Total: ${pickingSlip.length} SKU`,
                  },
                });
              }}
            >
              <Printer className="h-3.5 w-3.5" />
              {tr('Cetak', 'Print')}
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label>{tr('Pilih Sales Order', 'Select SO')}</Label>
              <NativeSelect value={pickSoId} onChange={(e) => setPickSoId(e.target.value)}>
                {shippableSos.map((so) => (
                  <option key={so.id} value={so.id}>
                    {so.soNumber} — {so.customerName}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-[#1F293B] overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">{tr('Urutan Rak', 'Bin Route')}</th>
                    <th className="text-left px-3 py-2 font-medium">SKU / Item</th>
                    <th className="text-right px-3 py-2 font-medium">{tr('Ambil', 'Pick Qty')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                  {pickingSlip.map((line) => (
                    <tr key={line.productId}>
                      <td className="px-3 py-2 font-mono font-semibold">
                        {line.zone === 'UNASSIGNED' ? (
                          <StatusLabel status={tr('Belum di-map', 'Unassigned')} tone="warning" />
                        ) : (
                          <span className="text-[#1B5E99] dark:text-sky-400">{line.binCode}</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium">{line.productName}</div>
                        <div className="font-mono text-[11px] text-slate-500">{line.sku}</div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">
                        {line.qtyToPick} {line.uomCode}
                      </td>
                    </tr>
                  ))}
                  {pickingSlip.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-3 py-5 text-center text-slate-500">
                        {tr('Pilih SO aktif untuk melihat rute pengambilan barang.', 'Select an active SO to generate picking route.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
