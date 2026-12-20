import { PackageMinus, QrCode } from 'lucide-react';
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

export interface GoodsIssueFormProps {
  canInventory: boolean;
  stockProducts: Product[];
  warehouses: Warehouse[];
  giProdId: string;
  setGiProdId: Dispatch<SetStateAction<string>>;
  giWhId: string;
  setGiWhId: Dispatch<SetStateAction<string>>;
  giQty: string;
  setGiQty: Dispatch<SetStateAction<string>>;
  giNotes: string;
  setGiNotes: Dispatch<SetStateAction<string>>;
  onOpenScannerGi: () => void;
  onIssueGoods: (payload: {
    productId: string;
    warehouseId: string;
    qty: number;
    notes: string;
  }) => Promise<boolean>;
}

export function GoodsIssueForm({
  canInventory,
  stockProducts,
  warehouses,
  giProdId,
  setGiProdId,
  giWhId,
  setGiWhId,
  giQty,
  setGiQty,
  giNotes,
  setGiNotes,
  onOpenScannerGi,
  onIssueGoods,
}: GoodsIssueFormProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle>Goods Issue (Pengeluaran Barang Manual)</CardTitle>
        {canInventory && (
          <Button type="button" variant="outline" size="sm" onClick={onOpenScannerGi}>
            <QrCode className="h-3.5 w-3.5 text-[#1B5E99] dark:text-sky-400" />
            Scan SKU Barang
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {!canInventory ? (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            Hanya role Warehouse atau Direktur yang dapat melakukan Goods Issue.
          </p>
        ) : (
          <form
            className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await onIssueGoods({
                productId: giProdId,
                warehouseId: giWhId,
                qty: Number(giQty),
                notes: giNotes,
              });
              if (ok) setGiNotes('');
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="gi-prod">Produk</Label>
              <SearchableProductSelect
                id="gi-prod"
                products={stockProducts}
                value={giProdId}
                warehouseId={giWhId}
                onChange={(productId) => setGiProdId(productId)}
                ariaLabel="Pilih produk Goods Issue"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gi-wh">Gudang Sumber</Label>
              <NativeSelect
                id="gi-wh"
                value={giWhId}
                onChange={(e) => setGiWhId(e.target.value)}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="gi-qty">Kuantitas Keluar</Label>
              <Input
                id="gi-qty"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={giQty}
                onChange={(e) => setGiQty(sanitizeDigits(e.target.value))}
                className="font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="gi-notes">Alasan / Referensi</Label>
              <Input
                id="gi-notes"
                placeholder="Pemakaian proyek / sample..."
                value={giNotes}
                onChange={(e) => setGiNotes(e.target.value)}
              />
            </div>
            <div className="md:col-span-2">
              <Button type="submit" variant="default" className="w-full sm:w-auto">
                <PackageMinus className="h-4 w-4" />
                Proses Goods Issue
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
