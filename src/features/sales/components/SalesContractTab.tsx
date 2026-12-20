import { Plus, Trash2 } from 'lucide-react';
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
import type { CurrencyCode, Customer, CustomerPriceTier, Product } from '../../../models/types';
import { sanitizeDigits } from './salesShared';

export interface SalesContractTabProps {
  customers: Customer[];
  products: Product[];
  canContract: boolean;
  contractCustomerId: string;
  contractDraftTiers: CustomerPriceTier[];
  setContractDraftTiers: Dispatch<SetStateAction<CustomerPriceTier[]>>;
  onSelectContractCustomer: (cid: string) => void;
  onSaveCustomerContractPrices: (
    customerId: string,
    tiers: CustomerPriceTier[]
  ) => Promise<unknown>;
}

export function SalesContractTab({
  customers,
  products,
  canContract,
  contractCustomerId,
  contractDraftTiers,
  setContractDraftTiers,
  onSelectContractCustomer,
  onSaveCustomerContractPrices,
}: SalesContractTabProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Daftar Harga Kontrak Khusus Buyer (Contract Pricing)</CardTitle>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Harga kontrak otomatis diterapkan saat Sales membuat Quotation atau Sales Order sesuai
          minimal kuantitas dan masa berlaku.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1 flex-1 max-w-md">
            <Label htmlFor="contract-cus">Pilih Buyer / Customer</Label>
            <NativeSelect
              id="contract-cus"
              value={contractCustomerId}
              onChange={(e) => onSelectContractCustomer(e.target.value)}
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.contractPrices?.length || 0} kontrak)
                </option>
              ))}
            </NativeSelect>
          </div>
          {canContract && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const firstProd = products[0];
                if (!firstProd) return;
                setContractDraftTiers((prev) => [
                  ...prev,
                  {
                    productId: firstProd.id,
                    currency: firstProd.currency,
                    minQty: 1,
                    unitPrice: firstProd.sellPrice,
                    validUntil: '2027-12-31',
                  },
                ]);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Item Kontrak
            </Button>
          )}
        </div>

        {contractDraftTiers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 dark:border-white/[0.08] p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada harga kontrak khusus untuk buyer ini. Klik &ldquo;Tambah Item
            Kontrak&rdquo; untuk menambahkan.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[440px] overflow-y-auto pr-1">
            {contractDraftTiers.map((tier, idx) => (
              <div
                key={`tier_${idx}`}
                className="grid grid-cols-12 gap-2.5 items-end rounded-lg border border-slate-200 dark:border-white/[0.08] bg-[#F4F7FB] dark:bg-white/[0.04] p-3 text-xs"
              >
                <div className="col-span-12 sm:col-span-4 space-y-1">
                  <Label className="text-[11px]">Produk</Label>
                  <NativeSelect
                    disabled={!canContract}
                    value={tier.productId}
                    onChange={(e) =>
                      setContractDraftTiers((prev) =>
                        prev.map((t, i) =>
                          i === idx ? { ...t, productId: e.target.value } : t
                        )
                      )
                    }
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="col-span-4 sm:col-span-2 space-y-1">
                  <Label className="text-[11px]">Mata Uang</Label>
                  <NativeSelect
                    disabled={!canContract}
                    value={tier.currency || 'IDR'}
                    onChange={(e) =>
                      setContractDraftTiers((prev) =>
                        prev.map((t, i) =>
                          i === idx
                            ? { ...t, currency: e.target.value as CurrencyCode }
                            : t
                        )
                      )
                    }
                  >
                    <option value="IDR">IDR</option>
                    <option value="USD">USD</option>
                  </NativeSelect>
                </div>
                <div className="col-span-4 sm:col-span-1 space-y-1">
                  <Label className="text-[11px]">Min Qty</Label>
                  <Input
                    disabled={!canContract}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={String(tier.minQty || 1)}
                    onChange={(e) => {
                      const clean = sanitizeDigits(e.target.value);
                      setContractDraftTiers((prev) =>
                        prev.map((t, i) =>
                          i === idx ? { ...t, minQty: clean ? Number(clean) : 1 } : t
                        )
                      );
                    }}
                    className="font-mono text-right bg-white dark:bg-[#111827]"
                  />
                </div>
                <div className="col-span-8 sm:col-span-2 space-y-1">
                  <Label className="text-[11px]">Harga Kontrak</Label>
                  <Input
                    disabled={!canContract}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={String(tier.unitPrice || 0)}
                    onChange={(e) => {
                      const clean = sanitizeDigits(e.target.value);
                      setContractDraftTiers((prev) =>
                        prev.map((t, i) =>
                          i === idx ? { ...t, unitPrice: clean ? Number(clean) : 0 } : t
                        )
                      );
                    }}
                    className="font-mono text-right bg-white dark:bg-[#111827]"
                  />
                </div>
                <div className="col-span-9 sm:col-span-2 space-y-1">
                  <Label className="text-[11px]">Berlaku s/d</Label>
                  <Input
                    disabled={!canContract}
                    type="date"
                    value={tier.validUntil || ''}
                    onChange={(e) =>
                      setContractDraftTiers((prev) =>
                        prev.map((t, i) =>
                          i === idx ? { ...t, validUntil: e.target.value } : t
                        )
                      )
                    }
                    className="bg-white dark:bg-[#111827]"
                  />
                </div>
                <div className="col-span-3 sm:col-span-1 flex justify-end">
                  {canContract && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setContractDraftTiers((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {canContract && (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="accent"
              onClick={() =>
                void onSaveCustomerContractPrices(contractCustomerId, contractDraftTiers)
              }
            >
              Simpan Harga Kontrak Buyer
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
