import { Plus, Trash2, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Button, Input, NativeSelect, Textarea } from '../../../components/ui/primitives';
import type { SaveCrmLeadInput } from '../../../controllers/domains/useCrmController';
import type {
  CrmLead,
  CrmLeadItem,
  CrmLeadSource,
  CrmLeadStage,
  Product,
  UserProfile,
} from '../../../models/types';
import {
  CRM_LOST_REASONS,
  CRM_SOURCE_LABELS,
  CRM_STAGES,
  getDefaultProbabilityForStage,
} from '../utils/crmHelpers';

interface CrmLeadFormDialogProps {
  open: boolean;
  initialLead: CrmLead | null;
  users: UserProfile[];
  products: Product[];
  defaultOwnerId?: string;
  onClose: () => void;
  onSubmit: (input: SaveCrmLeadInput) => Promise<CrmLead | null>;
}

const SOURCE_OPTIONS = Object.entries(CRM_SOURCE_LABELS) as Array<
  [CrmLeadSource, { id: string; en: string }]
>;

export function CrmLeadFormDialog({
  open,
  initialLead,
  users,
  products,
  defaultOwnerId,
  onClose,
  onSubmit,
}: CrmLeadFormDialogProps) {
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [source, setSource] = useState<CrmLeadSource>('WHATSAPP');
  const [stage, setStage] = useState<CrmLeadStage>('NEW');
  const [estimatedValueIdr, setEstimatedValueIdr] = useState('');
  const [probabilityPercent, setProbabilityPercent] = useState('15');
  const [expectedCloseDate, setExpectedCloseDate] = useState('');
  const [nextFollowUpDate, setNextFollowUpDate] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [lostReason, setLostReason] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<CrmLeadItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initialLead) {
      setCompanyName(initialLead.companyName);
      setContactName(initialLead.contactName);
      setPhone(initialLead.phone || '');
      setEmail(initialLead.email || '');
      setSource(initialLead.source);
      setStage(initialLead.stage);
      setEstimatedValueIdr(String(initialLead.estimatedValueIdr || ''));
      setProbabilityPercent(String(initialLead.probabilityPercent ?? 15));
      setExpectedCloseDate(initialLead.expectedCloseDate || '');
      setNextFollowUpDate(initialLead.nextFollowUpDate || '');
      setOwnerId(initialLead.ownerId || defaultOwnerId || '');
      setLostReason(initialLead.lostReason || '');
      setNotes(initialLead.notes || '');
      setItems(initialLead.items || []);
    } else {
      const today = new Date().toISOString().slice(0, 10);
      const nextTwoWeeks = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
      setCompanyName('');
      setContactName('');
      setPhone('');
      setEmail('');
      setSource('WHATSAPP');
      setStage('NEW');
      setEstimatedValueIdr('');
      setProbabilityPercent('15');
      setExpectedCloseDate(nextTwoWeeks);
      setNextFollowUpDate(today);
      setOwnerId(defaultOwnerId || users[0]?.uid || '');
      setLostReason('');
      setNotes('');
      setItems([]);
    }
    setError(null);
  }, [defaultOwnerId, initialLead, open, users]);

  if (!open) return null;

  const salesUsers = users.filter(
    (u) => u.active && ['Direktur', 'Manager', 'Sales'].includes(u.role)
  );
  const ownerOptions = salesUsers.length > 0 ? salesUsers : users;

  const addItemRow = () => {
    const firstProd = products[0];
    setItems((prev) => [
      ...prev,
      {
        id: `cli_${Date.now()}_${prev.length}`,
        productId: firstProd?.id,
        sku: firstProd?.sku || '',
        name: firstProd?.name || '',
        unitLabel: firstProd?.uomCode || 'PCS',
        qty: 1,
        estimatedUnitPrice: firstProd?.sellPrice || 0,
      },
    ]);
  };

  const updateItemRow = (idx: number, patch: Partial<CrmLeadItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const removeItemRow = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const applyItemsSumToEstimate = () => {
    const sum = items.reduce(
      (acc, it) => acc + (Number(it.qty) || 0) * (Number(it.estimatedUnitPrice) || 0),
      0
    );
    setEstimatedValueIdr(String(Math.round(sum)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCompany = companyName.trim();
    const cleanContact =
      contactName.trim().length >= 2 && contactName.trim() !== '-'
        ? contactName.trim()
        : 'PIC Purchasing';

    if (cleanCompany.length < 2) {
      setError('Nama perusahaan / prospek wajib diisi minimal 2 karakter.');
      return;
    }
    if (stage === 'LOST' && lostReason.trim().length < 3) {
      setError('Alasan kalah wajib diisi saat tahap Deal adalah Kalah (Lost).');
      return;
    }
    setSaving(true);
    setError(null);
    const ownerObj = ownerOptions.find((u) => u.uid === ownerId);
    const computedItemsTotal = items.reduce(
      (acc, it) => acc + (Number(it.qty) || 0) * (Number(it.estimatedUnitPrice) || 0),
      0
    );
    const estVal =
      Number(estimatedValueIdr) > 0 ? Number(estimatedValueIdr) : computedItemsTotal;

    const saved = await onSubmit({
      id: initialLead?.id,
      isNew: !initialLead,
      companyName: cleanCompany,
      contactName: cleanContact,
      phone: phone.trim(),
      email: email.trim(),
      source,
      stage,
      estimatedValueIdr: estVal,
      probabilityPercent: Number(probabilityPercent) || 0,
      expectedCloseDate: expectedCloseDate || undefined,
      nextFollowUpDate: nextFollowUpDate || undefined,
      ownerId: ownerId || null,
      ownerName: ownerObj?.displayName,
      lostReason: stage === 'LOST' ? lostReason.trim() : undefined,
      notes: notes.trim(),
      items: items.filter((it) => it.name.trim().length > 0),
    });
    setSaving(false);
    if (saved) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label={initialLead ? 'Edit Prospek CRM' : 'Tambah Prospek CRM'}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#111827] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-white/[0.08]">
          <div>
            <h2 className="text-base font-semibold text-[#0B1B3A] dark:text-slate-100">
              {initialLead ? `Edit Prospek ${initialLead.leadCode}` : 'Tambah Prospek / Deal Baru'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Lengkapi kontak buyer, nilai estimasi deal, dan jadwal follow-up pertama.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Nama Perusahaan / Buyer *</span>
              <Input
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="PT Contoh Industri"
                required
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Nama PIC</span>
              <Input
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Bpk. / Ibu ... (opsional)"
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>No. WhatsApp / Telepon</span>
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0812..."
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Email</span>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="procurement@perusahaan.co.id"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Sumber Prospek</span>
              <NativeSelect
                value={source}
                onChange={(e) => setSource(e.target.value as CrmLeadSource)}
              >
                {SOURCE_OPTIONS.map(([key, meta]) => (
                  <option key={key} value={key}>
                    {meta.id}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Tahap Pipeline</span>
              <NativeSelect
                value={stage}
                onChange={(e) => {
                  const next = e.target.value as CrmLeadStage;
                  setStage(next);
                  setProbabilityPercent(String(getDefaultProbabilityForStage(next)));
                }}
              >
                {CRM_STAGES.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.labelId}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>PIC Sales</span>
              <NativeSelect value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                <option value="">Belum Ditugaskan</option>
                {ownerOptions.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.displayName} ({u.role})
                  </option>
                ))}
              </NativeSelect>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300 sm:col-span-2">
              <span>Estimasi Nilai Deal (IDR)</span>
              <Input
                type="number"
                min={0}
                value={estimatedValueIdr}
                onChange={(e) => setEstimatedValueIdr(e.target.value)}
                placeholder="0"
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Peluang (%)</span>
              <Input
                type="number"
                min={0}
                max={100}
                value={probabilityPercent}
                onChange={(e) => setProbabilityPercent(e.target.value)}
                className="tabular-nums"
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Target Closing</span>
              <Input
                type="date"
                value={expectedCloseDate}
                onChange={(e) => setExpectedCloseDate(e.target.value)}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Jadwal Follow-Up Berikutnya</span>
              <Input
                type="date"
                value={nextFollowUpDate}
                onChange={(e) => setNextFollowUpDate(e.target.value)}
              />
            </label>
            {stage === 'LOST' && (
              <label className="space-y-1 text-xs font-medium text-rose-700 dark:text-rose-300">
                <span>Alasan Kalah *</span>
                <Input
                  list="crm-lost-reason-options"
                  value={lostReason}
                  onChange={(e) => setLostReason(e.target.value)}
                  placeholder="Pilih atau ketik alasan..."
                />
                <datalist id="crm-lost-reason-options">
                  {CRM_LOST_REASONS.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </label>
            )}
          </div>

          {/* Optional requested items */}
          <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0D1422] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#0B1B3A] dark:text-slate-200">
                Produk Diminta (Opsional, ikut terbawa saat konversi Quotation/SO)
              </span>
              <div className="flex items-center gap-2">
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={applyItemsSumToEstimate}
                    className="text-xs font-medium text-[#1B5E99] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Hitung ke Estimasi
                  </button>
                )}
                <Button type="button" variant="outline" size="sm" onClick={addItemRow}>
                  <Plus className="h-3.5 w-3.5" />
                  Item
                </Button>
              </div>
            </div>
            {items.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Belum ada item produk dicatat. Anda bisa menambahkan nanti dari detail deal.
              </p>
            ) : (
              <div className="space-y-2">
                {items.map((it, idx) => (
                  <div key={it.id} className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-5">
                      <NativeSelect
                        value={it.productId || ''}
                        onChange={(e) => {
                          const p = products.find((prod) => prod.id === e.target.value);
                          if (p) {
                            updateItemRow(idx, {
                              productId: p.id,
                              sku: p.sku,
                              name: p.name,
                              unitLabel: p.uomCode,
                              estimatedUnitPrice: p.sellPrice || 0,
                            });
                          }
                        }}
                      >
                        <option value="">— Item Custom —</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.sku} · {p.name}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="col-span-2">
                      <Input
                        type="number"
                        min={1}
                        value={it.qty}
                        onChange={(e) => updateItemRow(idx, { qty: Math.max(1, Number(e.target.value) || 1) })}
                        className="tabular-nums"
                        placeholder="Qty"
                      />
                    </div>
                    <div className="col-span-4">
                      <Input
                        type="number"
                        min={0}
                        value={it.estimatedUnitPrice ?? 0}
                        onChange={(e) =>
                          updateItemRow(idx, { estimatedUnitPrice: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="tabular-nums"
                        placeholder="Harga est."
                      />
                    </div>
                    <div className="col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeItemRow(idx)}
                        aria-label="Hapus item"
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300 block">
            <span>Catatan Kebutuhan / Konteks Negosiasi</span>
            <Textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Detail kebutuhan proyek, spesifikasi khusus, termin yang diminta..."
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/[0.08]">
            <Button type="button" variant="outline" onClick={onClose}>
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Menyimpan...' : initialLead ? 'Simpan Perubahan' : 'Tambah ke Pipeline'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
