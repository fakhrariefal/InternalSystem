import { ArrowLeftRight } from 'lucide-react';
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

export interface WarehouseTransferFormProps {
  canInventory: boolean;
  stockProducts: Product[];
  warehouses: Warehouse[];
  trProdId: string;
  setTrProdId: Dispatch<SetStateAction<string>>;
  trFromWh: string;
  setTrFromWh: Dispatch<SetStateAction<string>>;
  trToWh: string;
  setTrToWh: Dispatch<SetStateAction<string>>;
  trQty: string;
  setTrQty: Dispatch<SetStateAction<string>>;
  trNotes: string;
  setTrNotes: Dispatch<SetStateAction<string>>;
  onTransferStock: (payload: {
    productId: string;
    fromWarehouseId: string;
    toWarehouseId: string;
    qty: number;
    notes: string;
  }) => Promise<boolean>;
}

export function WarehouseTransferForm({
  canInventory,
  stockProducts,
  warehouses,
  trProdId,
  setTrProdId,
  trFromWh,
  setTrFromWh,
  trToWh,
  setTrToWh,
  trQty,
  setTrQty,
  trNotes,
  setTrNotes,
  onTransferStock,
}: WarehouseTransferFormProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Mutasi / Transfer Antar Gudang</CardTitle>
      </CardHeader>
      <CardContent>
        {!canInventory ? (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            Hanya role Warehouse atau Direktur yang dapat melakukan mutasi gudang.
          </p>
        ) : (
          <form
            className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await onTransferStock({
                productId: trProdId,
                fromWarehouseId: trFromWh,
                toWarehouseId: trToWh,
                qty: Number(trQty),
                notes: trNotes,
              });
              if (ok) setTrNotes('');
            }}
          >
            <div className="md:col-span-2 space-y-1">
              <Label htmlFor="tr-prod">Produk</Label>
              <SearchableProductSelect
                id="tr-prod"
                products={stockProducts}
                value={trProdId}
                warehouseId={trFromWh}
                onChange={(productId) => setTrProdId(productId)}
                ariaLabel="Pilih produk Transfer Gudang"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="tr-from">Dari Gudang</Label>
              <NativeSelect
                id="tr-from"
                value={trFromWh}
                onChange={(e) => setTrFromWh(e.target.value)}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="tr-to">Ke Gudang Tujuan</Label>
              <NativeSelect
                id="tr-to"
                value={trToWh}
                onChange={(e) => setTrToWh(e.target.value)}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <Label htmlFor="tr-qty">Kuantitas Transfer</Label>
              <Input
                id="tr-qty"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={trQty}
                onChange={(e) => setTrQty(sanitizeDigits(e.target.value))}
                className="font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="tr-notes">Catatan Mutasi</Label>
              <Input
                id="tr-notes"
                placeholder="Permintaan cabang..."
                value={trNotes}
                onChange={(e) => setTrNotes(e.target.value)}
              />
            </div>
            <div className="md:col-span-2">
              <Button type="submit" variant="accent" className="w-full sm:w-auto">
                <ArrowLeftRight className="h-4 w-4" />
                Proses Transfer Stok
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
