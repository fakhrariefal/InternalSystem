import { Lock, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  NativeSelect,
} from '../../../components/ui/primitives';
import type { ErpController } from '../../../controllers/useErpController';
import {
  formatCompactIdr,
  formatCurrency,
  isDateInClosedPeriod,
  validateBalancedJournalLines,
} from '../../../models/erpLogic';
import type {
  AccountingPeriod,
  AccountingPeriodLock,
  ChartAccount,
  JournalEntryType,
} from '../../../models/types';
import { sanitizeIntegerDigits, type DraftJournalLine } from './accountingShared';

export interface JournalEntryFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sortedAccounts: ChartAccount[];
  periodClosings: AccountingPeriodLock[];
  accountingPeriods: AccountingPeriod[];
  onCreateJournalEntry: ErpController['createJournalEntry'];
}

export function JournalEntryForm({
  open,
  onOpenChange,
  sortedAccounts,
  periodClosings,
  accountingPeriods,
  onCreateJournalEntry,
}: JournalEntryFormProps) {
  const [jrnDate, setJrnDate] = useState('2026-11-22');
  const [jrnType, setJrnType] = useState<JournalEntryType>('Jurnal Umum');
  const [jrnRefNo, setJrnRefNo] = useState('');
  const [jrnDesc, setJrnDesc] = useState('');
  const [jrnLines, setJrnLines] = useState<DraftJournalLine[]>([]);
  const [jrnSaving, setJrnSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const defaultDebitAcc =
      sortedAccounts.find((a) => a.code === '6104')?.id || sortedAccounts[0]?.id || '';
    const defaultCreditAcc =
      sortedAccounts.find((a) => a.code === '1102')?.id ||
      sortedAccounts[1]?.id ||
      sortedAccounts[0]?.id ||
      '';
    setJrnDate(new Date().toISOString().slice(0, 10));
    setJrnType('Jurnal Umum');
    setJrnRefNo('');
    setJrnDesc('');
    setJrnLines([
      { key: 'line_1', accountId: defaultDebitAcc, debitIdr: '', creditIdr: '', memo: '' },
      { key: 'line_2', accountId: defaultCreditAcc, debitIdr: '', creditIdr: '', memo: '' },
    ]);
  }, [open, sortedAccounts]);

  const draftValidation = useMemo(
    () =>
      validateBalancedJournalLines(
        jrnLines.map((l) => ({
          accountId: l.accountId,
          debitIdr: Number(l.debitIdr) || 0,
          creditIdr: Number(l.creditIdr) || 0,
        }))
      ),
    [jrnLines]
  );

  const missingDebitForBalance = Math.max(
    0,
    draftValidation.totalCreditIdr - draftValidation.totalDebitIdr
  );
  const missingCreditForBalance = Math.max(
    0,
    draftValidation.totalDebitIdr - draftValidation.totalCreditIdr
  );

  const jrnDatePeriodCheck = useMemo(
    () => isDateInClosedPeriod(jrnDate, periodClosings, accountingPeriods),
    [jrnDate, accountingPeriods, periodClosings]
  );

  const handleDebitChange = (lineKey: string, rawValue: string) => {
    const sanitized = sanitizeIntegerDigits(rawValue);
    setJrnLines((prev) =>
      prev.map((x) =>
        x.key === lineKey
          ? {
              ...x,
              debitIdr: sanitized,
              creditIdr: Number(sanitized) > 0 ? '' : x.creditIdr,
            }
          : x
      )
    );
  };

  const handleCreditChange = (lineKey: string, rawValue: string) => {
    const sanitized = sanitizeIntegerDigits(rawValue);
    setJrnLines((prev) =>
      prev.map((x) =>
        x.key === lineKey
          ? {
              ...x,
              creditIdr: sanitized,
              debitIdr: Number(sanitized) > 0 ? '' : x.debitIdr,
            }
          : x
      )
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" structured>
        <DialogHeader structured>
          <DialogTitle>Buat Jurnal Umum Baru (Double-Entry)</DialogTitle>
          <DialogDescription>
            Masukkan nilai Debit atau Kredit (hanya angka rupiah). Gunakan tombol &ldquo;Isi Sisa&rdquo; untuk menyamakan otomatis.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col flex-1 min-h-0"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!draftValidation.valid) return;
            setJrnSaving(true);
            try {
              const ok = await onCreateJournalEntry({
                entryDate: jrnDate,
                journalType: jrnType,
                referenceNumber: jrnRefNo,
                description: jrnDesc,
                lines: jrnLines.map((l) => ({
                  accountId: l.accountId,
                  debitIdr: Number(l.debitIdr) || 0,
                  creditIdr: Number(l.creditIdr) || 0,
                  memo: l.memo,
                })),
              });
              if (ok) {
                onOpenChange(false);
              }
            } catch (err) {
              console.error('Error posting journal:', err);
              toast.error('Terjadi kesalahan saat memposting jurnal.');
            } finally {
              setJrnSaving(false);
            }
          }}
        >
          <DialogBody>
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="jrn-date">Tanggal Posting (Posting Date)</Label>
                  <Input
                    id="jrn-date"
                    type="date"
                    required
                    value={jrnDate}
                    onChange={(e) => setJrnDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="jrn-type">Tipe Jurnal</Label>
                  <NativeSelect
                    id="jrn-type"
                    value={jrnType}
                    onChange={(e) => setJrnType(e.target.value as JournalEntryType)}
                  >
                    <option value="Jurnal Umum">Jurnal Umum</option>
                    <option value="Kas & Bank">Kas &amp; Bank</option>
                    <option value="Penyesuaian">Penyesuaian</option>
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="jrn-ref">No. Bukti / Referensi</Label>
                  <Input
                    id="jrn-ref"
                    placeholder="Contoh: BKK-2026-011"
                    value={jrnRefNo}
                    onChange={(e) => setJrnRefNo(e.target.value)}
                  />
                </div>
              </div>

              {jrnDatePeriodCheck.locked && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 dark:border-rose-500/25 bg-red-50 dark:bg-rose-500/12 px-3 py-2 text-xs text-red-800 dark:text-rose-300">
                  <Lock className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-rose-400" />
                  <div>
                    <strong>
                      Periode {jrnDatePeriodCheck.periodKey} berstatus{' '}
                      {jrnDatePeriodCheck.status || 'Locked'}.
                    </strong>{' '}
                    Posting jurnal pada tanggal ini diblokir oleh kontrol tutup buku. Pilih tanggal di periode berstatus Open.
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="jrn-desc">Keterangan Transaksi</Label>
                <Input
                  id="jrn-desc"
                  required
                  placeholder="Contoh: Biaya operasional administrasi bank / transfer antar rekening"
                  value={jrnDesc}
                  onChange={(e) => setJrnDesc(e.target.value)}
                />
              </div>
            </div>

            <div className="border-t border-slate-100 dark:border-white/[0.06] pt-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Baris Akun Jurnal (Min. 2 Baris)
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setJrnLines((prev) => [
                      ...prev,
                      {
                        key: `line_${Date.now()}_${prev.length}`,
                        accountId: sortedAccounts[0]?.id || '',
                        debitIdr: '',
                        creditIdr: '',
                        memo: '',
                      },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Baris
                </Button>
              </div>

              {/* MOBILE STACKED CARD ENTRY (< md) */}
              <div className="space-y-3 md:hidden">
                {jrnLines.map((line, idx) => {
                  const debitVal = Number(line.debitIdr) || 0;
                  const creditVal = Number(line.creditIdr) || 0;
                  return (
                    <div
                      key={`m_line_${line.key}`}
                      className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/60 dark:bg-white/[0.03] p-3.5 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#0B1B3A] dark:text-slate-100">
                          Baris #{idx + 1}
                        </span>
                        {jrnLines.length > 2 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={`Hapus baris ${idx + 1}`}
                            className="text-red-600 dark:text-rose-400 hover:bg-red-50 dark:hover:bg-rose-500/15 px-2"
                            onClick={() =>
                              setJrnLines((prev) => prev.filter((x) => x.key !== line.key))
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </Button>
                        )}
                      </div>

                      <div className="space-y-1">
                        <Label>Akun (Chart of Accounts)</Label>
                        <NativeSelect
                          aria-label={`Akun baris ${idx + 1}`}
                          value={line.accountId}
                          onChange={(e) =>
                            setJrnLines((prev) =>
                              prev.map((x) =>
                                x.key === line.key ? { ...x, accountId: e.target.value } : x
                              )
                            )
                          }
                        >
                          {sortedAccounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.code} — {a.name}
                            </option>
                          ))}
                        </NativeSelect>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <Label className="text-[#154C7E] dark:text-sky-300">Debit (IDR)</Label>
                          <Input
                            aria-label={`Debit baris ${idx + 1}`}
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            placeholder="0"
                            className="text-right font-mono font-semibold text-[#154C7E] dark:text-sky-300 bg-white dark:bg-[#111827]"
                            value={line.debitIdr}
                            onChange={(e) => handleDebitChange(line.key, e.target.value)}
                          />
                          {debitVal > 0 ? (
                            <div className="text-[11px] font-mono tabular-nums text-[#154C7E] dark:text-sky-300 text-right font-medium">
                              {formatCurrency(debitVal)}
                            </div>
                          ) : missingDebitForBalance > 0 && creditVal === 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleDebitChange(line.key, String(missingDebitForBalance))
                              }
                              className="w-full mt-1 inline-flex items-center justify-center gap-1 rounded-md border border-[#BFD9EF] dark:border-sky-400/25 bg-[#EBF3FA] dark:bg-sky-500/15 px-2 py-1.5 text-[11px] font-semibold text-[#154C7E] dark:text-sky-300 hover:bg-[#dcebf7] dark:hover:bg-sky-500/25 cursor-pointer"
                            >
                              <Sparkles className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                Isi {formatCompactIdr(missingDebitForBalance)}
                              </span>
                            </button>
                          ) : null}
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[#8F670D] dark:text-amber-300">Kredit (IDR)</Label>
                          <Input
                            aria-label={`Kredit baris ${idx + 1}`}
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            placeholder="0"
                            className="text-right font-mono font-semibold text-[#8F670D] dark:text-amber-300 bg-white dark:bg-[#111827]"
                            value={line.creditIdr}
                            onChange={(e) => handleCreditChange(line.key, e.target.value)}
                          />
                          {creditVal > 0 ? (
                            <div className="text-[11px] font-mono tabular-nums text-[#8F670D] dark:text-amber-300 text-right font-medium">
                              {formatCurrency(creditVal)}
                            </div>
                          ) : missingCreditForBalance > 0 && debitVal === 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleCreditChange(line.key, String(missingCreditForBalance))
                              }
                              className="w-full mt-1 inline-flex items-center justify-center gap-1 rounded-md border border-[#EED58B] bg-[#FDF7E3] dark:bg-amber-500/12 px-2 py-1.5 text-[11px] font-semibold text-[#8F670D] dark:text-amber-300 hover:bg-[#faefc9] dark:hover:bg-amber-500/20 cursor-pointer"
                            >
                              <Sparkles className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                Isi {formatCompactIdr(missingCreditForBalance)}
                              </span>
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <Label>Memo Baris (Opsional)</Label>
                        <Input
                          aria-label={`Memo baris ${idx + 1}`}
                          placeholder="Catatan singkat baris ini..."
                          className="bg-white dark:bg-[#111827]"
                          value={line.memo}
                          onChange={(e) =>
                            setJrnLines((prev) =>
                              prev.map((x) =>
                                x.key === line.key ? { ...x, memo: e.target.value } : x
                              )
                            )
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* DESKTOP TABLE ENTRY (md+) */}
              <div className="hidden md:block border border-slate-200 dark:border-white/[0.08] rounded-xl overflow-x-auto bg-white dark:bg-[#111827]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-white/[0.03] border-b border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400">
                    <tr>
                      <th className="py-2.5 px-3.5">Akun (CoA)</th>
                      <th className="py-2.5 px-2">Memo Baris</th>
                      <th className="py-2.5 px-2 w-40 text-right">Debit (IDR)</th>
                      <th className="py-2.5 px-2 w-40 text-right">Kredit (IDR)</th>
                      <th className="py-2.5 px-2 w-10" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {jrnLines.map((line, idx) => {
                      const debitVal = Number(line.debitIdr) || 0;
                      const creditVal = Number(line.creditIdr) || 0;
                      return (
                        <tr key={line.key} className="align-top">
                          <td className="py-2.5 px-3.5 min-w-[220px]">
                            <NativeSelect
                              aria-label={`Akun baris ${idx + 1}`}
                              value={line.accountId}
                              onChange={(e) =>
                                setJrnLines((prev) =>
                                  prev.map((x) =>
                                    x.key === line.key ? { ...x, accountId: e.target.value } : x
                                  )
                                )
                              }
                            >
                              {sortedAccounts.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.code} — {a.name}
                                </option>
                              ))}
                            </NativeSelect>
                          </td>
                          <td className="py-2.5 px-2">
                            <Input
                              aria-label={`Memo baris ${idx + 1}`}
                              placeholder="Opsional..."
                              value={line.memo}
                              onChange={(e) =>
                                setJrnLines((prev) =>
                                  prev.map((x) =>
                                    x.key === line.key ? { ...x, memo: e.target.value } : x
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="py-2.5 px-2">
                            <Input
                              aria-label={`Debit baris ${idx + 1}`}
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              placeholder="0"
                              className="text-right font-mono font-semibold text-[#154C7E] dark:text-sky-300"
                              value={line.debitIdr}
                              onChange={(e) => handleDebitChange(line.key, e.target.value)}
                            />
                            {debitVal > 0 ? (
                              <div className="mt-1 text-[10px] font-mono tabular-nums text-[#154C7E] dark:text-sky-300 text-right">
                                {formatCurrency(debitVal)}
                              </div>
                            ) : missingDebitForBalance > 0 && creditVal === 0 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  handleDebitChange(line.key, String(missingDebitForBalance))
                                }
                                className="mt-1 w-full text-[10px] font-semibold text-[#154C7E] dark:text-sky-300 bg-[#EBF3FA] dark:bg-sky-500/15 hover:bg-[#dcebf7] dark:hover:bg-sky-500/25 rounded px-1.5 py-0.5 text-right cursor-pointer"
                              >
                                Isi {formatCurrency(missingDebitForBalance)}
                              </button>
                            ) : null}
                          </td>
                          <td className="py-2.5 px-2">
                            <Input
                              aria-label={`Kredit baris ${idx + 1}`}
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              placeholder="0"
                              className="text-right font-mono font-semibold text-[#8F670D] dark:text-amber-300"
                              value={line.creditIdr}
                              onChange={(e) => handleCreditChange(line.key, e.target.value)}
                            />
                            {creditVal > 0 ? (
                              <div className="mt-1 text-[10px] font-mono tabular-nums text-[#8F670D] dark:text-amber-300 text-right">
                                {formatCurrency(creditVal)}
                              </div>
                            ) : missingCreditForBalance > 0 && debitVal === 0 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  handleCreditChange(line.key, String(missingCreditForBalance))
                                }
                                className="mt-1 w-full text-[10px] font-semibold text-[#8F670D] dark:text-amber-300 bg-[#FDF7E3] dark:bg-amber-500/12 hover:bg-[#faefc9] dark:hover:bg-amber-500/20 rounded px-1.5 py-0.5 text-right cursor-pointer"
                              >
                                Isi {formatCurrency(missingCreditForBalance)}
                              </button>
                            ) : null}
                          </td>
                          <td className="py-2.5 px-2 text-center">
                            {jrnLines.length > 2 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                aria-label={`Hapus baris ${idx + 1}`}
                                className="h-8 w-8 text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-rose-300 hover:bg-red-50 dark:hover:bg-rose-500/15"
                                onClick={() =>
                                  setJrnLines((prev) => prev.filter((x) => x.key !== line.key))
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </DialogBody>

          <DialogFooter>
            <div className="text-xs space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                <span>
                  Debit: <strong className="text-[#154C7E] dark:text-sky-300">{formatCompactIdr(draftValidation.totalDebitIdr)}</strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  Kredit: <strong className="text-[#8F670D] dark:text-amber-300">{formatCompactIdr(draftValidation.totalCreditIdr)}</strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  Selisih: <strong className="text-[#0B1B3A] dark:text-slate-100">{formatCompactIdr(draftValidation.differenceIdr)}</strong>
                </span>
              </div>
              <div
                className={`font-semibold text-[11px] ${
                  draftValidation.valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#8F670D] dark:text-amber-300'
                }`}
              >
                {draftValidation.valid ? 'Seimbang — Siap Diposting' : draftValidation.error}
              </div>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2 shrink-0">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Batal
              </Button>
              <Button
                type="submit"
                variant="default"
                disabled={!draftValidation.valid || jrnSaving || jrnDatePeriodCheck.locked}
              >
                {jrnSaving ? 'Menyimpan...' : 'Posting ke Buku Besar'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
