import { AlertTriangle, Building2, Mail, MessageCircle, Plus, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button, Input } from '../../../components/ui/primitives';
import { cn } from '../../../lib/utils';
import { formatCurrency } from '../../../models/erpShared';
const formatIdr = (amount: number) => formatCurrency(amount, 'IDR');
import {
  DEFAULT_DORMANT_DAYS,
  type Customer360Summary,
  normalizeWhatsappPhone,
} from '../utils/crmHelpers';

interface CrmCustomer360TabProps {
  summaries: Customer360Summary[];
  canWrite: boolean;
  onCreateLeadForCustomer: (companyName: string, contactName: string, phone: string, email: string, customerId: string) => void;
}

export function CrmCustomer360Tab({
  summaries,
  canWrite,
  onCreateLeadForCustomer,
}: CrmCustomer360TabProps) {
  const [search, setSearch] = useState('');
  const [onlyDormant, setOnlyDormant] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(() => summaries[0]?.customer.id || '');

  const dormantCount = useMemo(
    () => summaries.filter((s) => s.isDormant).length,
    [summaries]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summaries.filter((item) => {
      if (onlyDormant && !item.isDormant) return false;
      if (!q) return true;
      return (
        item.customer.name.toLowerCase().includes(q) ||
        item.customer.code.toLowerCase().includes(q) ||
        (item.customer.contactPerson || '').toLowerCase().includes(q)
      );
    });
  }, [onlyDormant, search, summaries]);

  const activeSummary =
    filtered.find((s) => s.customer.id === selectedId) || filtered[0] || null;

  const waPhone = activeSummary ? normalizeWhatsappPhone(activeSummary.customer.phone) : '';
  const waUrl = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(
        `Halo ${activeSummary?.customer.contactPerson || 'Bapak/Ibu'}, kami dari PT Domestiq Hub Indonesia ingin menyapa & mengecek apakah ada kebutuhan restock pengadaan bulan ini untuk ${activeSummary?.customer.name}.`
      )}`
    : '';

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari customer, kode, atau PIC..."
            className="pl-9"
          />
        </div>
        <button
          type="button"
          onClick={() => setOnlyDormant((prev) => !prev)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0',
            onlyDormant
              ? 'bg-amber-500 text-white border-amber-500'
              : 'bg-white dark:bg-[#111827] text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30 hover:bg-amber-50 dark:hover:bg-amber-500/10'
          )}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          <span>Dormant Buyer (&gt;{DEFAULT_DORMANT_DAYS} hari)</span>
          <span className="tabular-nums">({dormantCount})</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left List */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden max-h-[560px] overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Tidak ada customer yang cocok dengan filter.
            </div>
          ) : (
            filtered.map((item) => {
              const isSelected = activeSummary?.customer.id === item.customer.id;
              return (
                <button
                  key={item.customer.id}
                  type="button"
                  onClick={() => setSelectedId(item.customer.id)}
                  className={cn(
                    'w-full text-left p-3.5 transition-colors cursor-pointer space-y-1',
                    isSelected
                      ? 'bg-[#EBF3FA] dark:bg-[#1A263A]'
                      : 'hover:bg-slate-50 dark:hover:bg-[#172033]/60'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 truncate">
                        {item.customer.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {item.customer.code} · {item.customer.contactPerson || 'PIC -'}
                      </div>
                    </div>
                    {item.isDormant && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 text-[11px] font-semibold shrink-0 tabular-nums">
                        {item.daysSinceLastOrder}h
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs pt-0.5">
                    <span className="font-semibold text-[#0B1B3A] dark:text-slate-200 tabular-nums">
                      {formatIdr(item.totalRevenueIdr)}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      {item.soCount} SO · AR {formatIdr(item.openArIdr)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right Detail Panel */}
        <div className="lg:col-span-7">
          {!activeSummary ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Pilih customer untuk melihat ringkasan 360°.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-[#1B5E99] dark:text-blue-400 shrink-0" />
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                      {activeSummary.customer.code} · {activeSummary.customer.paymentScheme || 'CBD'}
                    </span>
                    {activeSummary.isDormant && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 text-[11px] font-semibold">
                        <AlertTriangle className="h-3 w-3" />
                        Perlu Follow-Up ({activeSummary.daysSinceLastOrder} hari)
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg font-semibold text-[#0B1B3A] dark:text-slate-100">
                    {activeSummary.customer.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    PIC: {activeSummary.customer.contactPerson || '-'}
                    {activeSummary.customer.phone ? ` · ${activeSummary.customer.phone}` : ''}
                    {activeSummary.customer.email ? ` · ${activeSummary.customer.email}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {waUrl && (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      Sapa WA
                    </a>
                  )}
                  {activeSummary.customer.email && (
                    <a
                      href={`mailto:${activeSummary.customer.email}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-[#0B1B3A] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#172033]"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Email
                    </a>
                  )}
                  {canWrite && (
                    <Button
                      size="sm"
                      onClick={() => {
                        const rawContact = (activeSummary.customer.contactPerson || '').trim();
                        const safeContact =
                          rawContact.length >= 2 && rawContact !== '-' && rawContact !== 'N/A'
                            ? rawContact
                            : 'PIC Purchasing';
                        onCreateLeadForCustomer(
                          activeSummary.customer.name,
                          safeContact,
                          activeSummary.customer.phone || '',
                          activeSummary.customer.email || '',
                          activeSummary.customer.id
                        );
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Buat Deal
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50/75 dark:bg-[#0D1422] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Omzet</div>
                  <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums mt-0.5">
                    {formatIdr(activeSummary.totalRevenueIdr)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50/75 dark:bg-[#0D1422] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Piutang Aktif (AR)</div>
                  <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums mt-0.5">
                    {formatIdr(activeSummary.openArIdr)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50/75 dark:bg-[#0D1422] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Order Terakhir</div>
                  <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums mt-0.5">
                    {activeSummary.lastOrderDate || 'Belum ada'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50/75 dark:bg-[#0D1422] p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">SO / Quotation</div>
                  <div className="text-sm font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums mt-0.5">
                    {activeSummary.soCount} / {activeSummary.quotationCount}
                  </div>
                </div>
              </div>

              {/* Recent Sales Orders */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Riwayat Sales Order Terakhir ({activeSummary.recentOrders.length})
                </div>
                {activeSummary.recentOrders.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Belum ada transaksi Sales Order untuk customer ini.
                  </p>
                ) : (
                  <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {activeSummary.recentOrders.map((so) => (
                      <div key={so.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                            {so.soNumber}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 ml-2 tabular-nums">
                            {so.createdAt.slice(0, 10)}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 tabular-nums">
                          <span className="text-slate-500 dark:text-slate-400">{so.status}</span>
                          <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                            {so.currency === 'USD' ? `$${so.totalAmount.toLocaleString()}` : formatIdr(so.totalAmount)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recent Quotations */}
              {activeSummary.recentQuotations.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Riwayat Quotation ({activeSummary.recentQuotations.length})
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-white/[0.08] overflow-hidden divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {activeSummary.recentQuotations.map((qt) => (
                      <div key={qt.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-semibold text-[#0B1B3A] dark:text-slate-100 tabular-nums">
                            {qt.quotationNumber}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 ml-2 tabular-nums">
                            s/d {qt.validUntil}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 tabular-nums">
                          <span className="text-slate-500 dark:text-slate-400">{qt.status}</span>
                          <span className="font-semibold text-[#0B1B3A] dark:text-slate-100">
                            {formatIdr(qt.totalAmount)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
