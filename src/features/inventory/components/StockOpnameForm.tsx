import { ClipboardCheck, QrCode } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  NativeSelect,
} from '../../../components/ui/primitives';
import type { Product, Warehouse } from '../../../models/types';
import { sanitizeDigits } from './inventoryShared';
import { SearchableProductSelect } from './SearchableProductSelect';

export interface StockOpnameFormProps {
  canInventory: boolean;
  stockProducts: Product[];
  warehouses: Warehouse[];
  opProdId: string;
  setOpProdId: Dispatch<SetStateAction<string>>;
  opWhId: string;
  setOpWhId: Dispatch<SetStateAction<string>>;
  opCounted: string;
  setOpCounted: Dispatch<SetStateAction<string>>;
  opNotes: string;
  setOpNotes: Dispatch<SetStateAction<string>>;
  opProduct?: Product;
  opSystemQty: number;
  onOpenScannerOpname: () => void;
  onRecordStockOpname: (payload: {
    productId: string;
    warehouseId: string;
    countedQty: number;
    notes: string;
  }) => Promise<boolean>;
}

export function StockOpnameForm({
  canInventory,
  stockProducts,
  warehouses,
  opProdId,
  setOpProdId,
  opWhId,
  setOpWhId,
  opCounted,
  setOpCounted,
  opNotes,
  setOpNotes,
  opProduct,
  opSystemQty,
  onOpenScannerOpname,
  onRecordStockOpname,
}: StockOpnameFormProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle>Stock Opname &amp; Penyesuaian (Adjustment)</CardTitle>
        {canInventory && (
          <Button type="button" variant="outline" size="sm" onClick={onOpenScannerOpname}>
            <QrCode className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
            Scan SKU Opname
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {!canInventory ? (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            Hanya role Warehouse atau Direktur yang dapat mencatat Stock Opname.
          </p>
        ) : (
          <form
            className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await onRecordStockOpname({
                productId: opProdId,
                warehouseId: opWhId,
                countedQty: Number(opCounted),
                notes: opNotes,
              });
              if (ok) setOpNotes('');
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="op-prod">Produk</Label>
              <SearchableProductSelect
                id="op-prod"
                products={stockProducts}
                value={opProdId}
                warehouseId={opWhId}
                onChange={(productId) => setOpProdId(productId)}
                ariaLabel="Pilih produk Stock Opname"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="op-wh">Gudang</Label>
              <NativeSelect
                id="op-wh"
                value={opWhId}
                onChange={(e) => setOpWhId(e.target.value)}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label>Stok Tercatat di Sistem</Label>
              <div className="min-h-[44px] md:min-h-[40px] px-3 flex items-center rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.03] font-mono text-sm tabular-nums">
                {opSystemQty} {opProduct?.uomCode}
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="op-counted">Hasil Hitung Fisik (Actual Qty)</Label>
              <Input
                id="op-counted"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={opCounted}
                onChange={(e) => setOpCounted(sanitizeDigits(e.target.value))}
                className="font-mono tabular-nums"
              />
            </div>
            <div className="md:col-span-2 space-y-1">
              <Label htmlFor="op-notes">Keterangan Selisih Opname</Label>
              <Input
                id="op-notes"
                placeholder="Barang rusak / hasil audit berkala..."
                value={opNotes}
                onChange={(e) => setOpNotes(e.target.value)}
              />
            </div>
            <div className="md:col-span-2">
              <Button type="submit" variant="default" className="w-full sm:w-auto">
                <ClipboardCheck className="h-4 w-4" />
                Simpan Adjustment Opname
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
