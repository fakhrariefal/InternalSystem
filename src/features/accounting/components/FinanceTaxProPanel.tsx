import {
  Building2,
  CheckCircle2,
  Download,
  FileCheck2,
  FileSpreadsheet,
  Landmark,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { SegmentedSubToggle } from '../../../components/SubMenuNav';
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
  Textarea,
} from '../../../components/ui/primitives';
import { useI18n } from '../../../lib/i18n';
import type {
  BankStatementLine,
  EnterpriseProData,
  FixedAssetCategory,
  FixedAssetRecord,
  WithholdingTaxRecord,
  WithholdingTaxType,
} from '../../../models/enterpriseProTypes';
import { formatCurrency } from '../../../models/erpShared';
import type { ChartAccount, ErpState } from '../../../models/types';
import { loadEnterpriseProData, saveEnterpriseProData } from '../../../services/enterpriseProStore';
import {
  autoMatchBankStatements,
  buildEbupotCsv,
  buildEfakturKeluaranCsv,
  buildEfakturMasukanCsv,
  calculateWithholdingTax,
  computeFxRevaluation,
  computeMonthlyDepreciation,
  computeNetBookValue,
  formatNsfpNumber,
  parseBankStatementCsv,
  WHT_RATE_META,
} from '../utils/taxAndFinancePro';

type FinanceProSection = 'efaktur' | 'withholding' | 'bank-recon' | 'assets' | 'fx-reval';

interface FinanceTaxProPanelProps {
  state: ErpState;
  sortedAccounts: ChartAccount[];
  cashBankAccounts: ChartAccount[];
  exchangeRateUsdIdr: number;
  taxRatePercent: number;
  canWrite: boolean;
  onCreateJournalEntry: (input: {
    entryDate: string;
    journalType: 'Jurnal Umum' | 'Pembelian (AP)' | 'Penjualan (AR)' | 'Kas & Bank' | 'Penyesuaian';
    referenceNumber?: string;
    description: string;
    lines: Array<{ accountId: string; debitIdr: number; creditIdr: number; memo?: string }>;
  }) => Promise<boolean>;
  onRecordInvoicePayment: (
    invoiceId: string,
    input: {
      amount: number;
      paymentMethod: string;
      cashBankAccountId?: string;
      referenceNo: string;
      notes: string;
    }
  ) => Promise<boolean>;
}

const FIXED_ASSET_CATEGORIES: FixedAssetCategory[] = [
  'Kendaraan',
  'Mesin & Peralatan',
  'Rak & Gudang',
  'IT & Elektronik',
  'Bangunan',
  'Inventaris Kantor',
];

function downloadCsvFile(filename: string, csvText: string): void {
  const blob = new Blob([`\uFEFF${csvText}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function FinanceTaxProPanel({
  state,
  sortedAccounts,
  cashBankAccounts,
  exchangeRateUsdIdr,
  taxRatePercent,
  canWrite,
  onCreateJournalEntry,
  onRecordInvoicePayment,
}: FinanceTaxProPanelProps) {
  const { lang, tr } = useI18n();
  const companyId = state.settings.id || 'default';
  const [section, setSection] = useState<FinanceProSection>('efaktur');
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

  // --- e-Faktur DJP State ---
  const [nsfpPrefixInput, setNsfpPrefixInput] = useState(proData.nsfpPrefix);
  const [nsfpSeqInput, setNsfpSeqInput] = useState(String(proData.nsfpNextSeq));

  useEffect(() => {
    setNsfpPrefixInput(proData.nsfpPrefix);
    setNsfpSeqInput(String(proData.nsfpNextSeq));
  }, [proData.nsfpPrefix, proData.nsfpNextSeq]);

  const arInvoices = useMemo(
    () => state.invoices.filter((inv) => inv.ledgerType === 'AR' && inv.totalAmount > 0),
    [state.invoices]
  );
  const apInvoices = useMemo(
    () => state.invoices.filter((inv) => inv.ledgerType === 'AP' && inv.totalAmount > 0),
    [state.invoices]
  );

  const efakturOutPreview = useMemo(
    () =>
      buildEfakturKeluaranCsv({
        invoices: state.invoices,
        customers: state.customers,
        nsfpMap: proData.nsfpMap,
        taxRatePercent,
        exchangeRateUsdIdr,
      }),
    [state.invoices, state.customers, proData.nsfpMap, taxRatePercent, exchangeRateUsdIdr]
  );

  const efakturInPreview = useMemo(
    () =>
      buildEfakturMasukanCsv({
        invoices: state.invoices,
        suppliers: state.suppliers,
        taxRatePercent,
        exchangeRateUsdIdr,
      }),
    [state.invoices, state.suppliers, taxRatePercent, exchangeRateUsdIdr]
  );

  const handleAssignNsfpBulk = () => {
    const prefix = nsfpPrefixInput.trim() || '010.004-26.';
    let seq = Math.max(1, Number(nsfpSeqInput) || 1);
    const nextMap = { ...proData.nsfpMap };
    let assigned = 0;

    for (const inv of arInvoices) {
      if (!nextMap[inv.id] && !inv.taxInvoiceNumber) {
        nextMap[inv.id] = formatNsfpNumber(prefix, seq);
        seq += 1;
        assigned += 1;
      }
    }

    persist((prev) => ({
      ...prev,
      nsfpPrefix: prefix,
      nsfpNextSeq: seq,
      nsfpMap: nextMap,
    }));

    if (assigned > 0) {
      toast.success(
        tr(
          `${assigned} nomor NSFP berhasil diberikan otomatis ke faktur AR.`,
          `${assigned} NSFP numbers auto-assigned to AR invoices.`
        )
      );
    } else {
      toast.info(
        tr('Semua faktur AR sudah memiliki nomor seri faktur pajak.', 'All AR invoices already have NSFP numbers.')
      );
    }
  };

  // --- PPh 23 / 4(2) State ---
  const [whtInvoiceId, setWhtInvoiceId] = useState(apInvoices[0]?.id || '');
  const [whtType, setWhtType] = useState<WithholdingTaxType>('PPH23');
  const [whtHasNpwp, setWhtHasNpwp] = useState(true);
  const [whtBaseInput, setWhtBaseInput] = useState('');
  const [whtNotes, setWhtNotes] = useState('');

  const selectedApForWht = useMemo(
    () => apInvoices.find((inv) => inv.id === whtInvoiceId) || apInvoices[0],
    [apInvoices, whtInvoiceId]
  );

  useEffect(() => {
    if (!selectedApForWht) return;
    const fx =
      selectedApForWht.currency === 'USD'
        ? selectedApForWht.exchangeRate || exchangeRateUsdIdr
        : 1;
    const approxDpp = Math.round(
      (selectedApForWht.totalAmount * fx) / (1 + (taxRatePercent > 0 ? taxRatePercent / 100 : 0.11))
    );
    setWhtBaseInput(String(approxDpp));
    const sup = state.suppliers.find((s) => s.id === selectedApForWht.counterpartyId);
    setWhtHasNpwp(Boolean(sup?.npwp && sup.npwp.replace(/\D/g, '').length >= 10));
  }, [selectedApForWht, exchangeRateUsdIdr, taxRatePercent, state.suppliers]);

  const whtCalc = useMemo(
    () =>
      calculateWithholdingTax({
        taxType: whtType,
        taxBaseIdr: Number(whtBaseInput) || 0,
        hasNpwp: whtHasNpwp,
      }),
    [whtType, whtBaseInput, whtHasNpwp]
  );

  const handleCreateBupot = () => {
    if (!selectedApForWht) {
      toast.error(tr('Pilih faktur AP terlebih dahulu.', 'Select an AP invoice first.'));
      return;
    }
    const base = Math.max(0, Number(whtBaseInput) || 0);
    if (base <= 0) {
      toast.error(tr('DPP pemotongan harus lebih besar dari 0.', 'Tax base must be greater than 0.'));
      return;
    }
    const sup = state.suppliers.find((s) => s.id === selectedApForWht.counterpartyId);
    const seq = proData.withholdingTaxes.length + 1;
    const period = (selectedApForWht.issueDate || new Date().toISOString().slice(0, 10)).slice(0, 7);
    const record: WithholdingTaxRecord = {
      id: `wht_${Date.now()}`,
      bupotNumber: `BP-${period.replace('-', '')}-${String(seq).padStart(4, '0')}`,
      invoiceId: selectedApForWht.id,
      invoiceNumber: selectedApForWht.invoiceNumber,
      supplierName: selectedApForWht.counterpartyName,
      supplierNpwp: sup?.npwp || '',
      taxType: whtType,
      hasNpwp: whtHasNpwp,
      taxBaseIdr: base,
      ratePercent: whtCalc.effectiveRatePct,
      taxAmountIdr: whtCalc.taxAmountIdr,
      netPayableIdr: whtCalc.netPayableIdr,
      taxPeriod: period,
      status: 'ISSUED',
      notes: whtNotes.trim() || undefined,
      createdAt: new Date().toISOString(),
    };
    persist((prev) => ({
      ...prev,
      withholdingTaxes: [record, ...prev.withholdingTaxes],
    }));
    setWhtNotes('');
    toast.success(tr(`Bukti potong ${record.bupotNumber} diterbitkan.`, `Withholding slip ${record.bupotNumber} issued.`));
  };

  // --- Bank Reconciliation State ---
  const [bankName, setBankName] = useState('BCA');
  const [csvDraft, setCsvDraft] = useState('');
  const [reconBankAccountId, setReconBankAccountId] = useState(cashBankAccounts[0]?.id || '');
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);

  const loadSampleStatement = () => {
    const openSample = state.invoices
      .filter((inv) => inv.status !== 'PAID' && inv.balanceDue > 0)
      .slice(0, 3);
    const today = new Date().toISOString().slice(0, 10);
    if (openSample.length === 0) {
      setCsvDraft(
        `Tanggal,Keterangan,Nominal,Tipe,Referensi\n${today},TRF MASUK PELUNASAN INV-SAMPLE,15000000,CR,BCA-001\n${today},BIAYA ADMIN BANK BULANAN,25000,DB,ADM-001`
      );
      return;
    }
    const rows = openSample.map((inv, idx) => {
      const fx = inv.currency === 'USD' ? inv.exchangeRate || exchangeRateUsdIdr : 1;
      const amtIdr = Math.round(inv.balanceDue * fx);
      const dir = inv.ledgerType === 'AR' ? 'CR' : 'DB';
      return `${today},TRF ${inv.invoiceNumber} ${inv.counterpartyName.slice(0, 18)},${amtIdr},${dir},REF-${idx + 1}`;
    });
    rows.push(`${today},BIAYA ADMIN BANK BULANAN,25000,DB,ADM-01`);
    setCsvDraft(['Tanggal,Keterangan,Nominal,Tipe,Referensi', ...rows].join('\n'));
  };

  const handleParseAndImportCsv = (rawText?: string) => {
    const source = rawText ?? csvDraft;
    const parsed = parseBankStatementCsv(source, bankName);
    if (parsed.length === 0) {
      toast.error(
        tr(
          'Tidak ada baris mutasi valid yang terbaca. Format: Tanggal,Keterangan,Nominal,CR/DB,Ref',
          'No valid statement lines parsed. Format: Date,Description,Amount,CR/DB,Ref'
        )
      );
      return;
    }
    const withIds: BankStatementLine[] = parsed.map((row, idx) => ({
      ...row,
      id: `bs_${Date.now()}_${idx}`,
    }));
    const matched = autoMatchBankStatements(
      [...withIds, ...proData.bankStatements],
      state.invoices,
      exchangeRateUsdIdr
    );
    persist((prev) => ({ ...prev, bankStatements: matched }));
    setCsvDraft('');
    const suggestedCount = withIds.filter((_, i) => matched[i]?.matchStatus === 'AUTO_SUGGESTED').length;
    toast.success(
      tr(
        `${withIds.length} mutasi diimpor (${suggestedCount} otomatis cocok dengan faktur terbuka).`,
        `${withIds.length} lines imported (${suggestedCount} auto-matched with open invoices).`
      )
    );
  };

  const handleCsvFileUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      handleParseAndImportCsv(content);
    };
    reader.readAsText(file);
  };

  const handleRunAutoMatch = () => {
    const updated = autoMatchBankStatements(
      proData.bankStatements,
      state.invoices,
      exchangeRateUsdIdr
    );
    persist((prev) => ({ ...prev, bankStatements: updated }));
    toast.success(tr('Pencocokan otomatis selesai diperbarui.', 'Auto-matching refreshed.'));
  };

  const handleConfirmBankMatch = async (line: BankStatementLine) => {
    if (!line.matchedInvoiceId) return;
    const inv = state.invoices.find((i) => i.id === line.matchedInvoiceId);
    if (!inv) {
      toast.error(tr('Faktur tidak ditemukan.', 'Invoice not found.'));
      return;
    }
    setReconcilingId(line.id);
    try {
      const fx = inv.currency === 'USD' ? inv.exchangeRate || exchangeRateUsdIdr : 1;
      const convertedAmt = inv.currency === 'USD' ? Number((line.amountIdr / fx).toFixed(2)) : line.amountIdr;
      const payAmt = Math.min(inv.balanceDue, convertedAmt);
      const ok = await onRecordInvoicePayment(inv.id, {
        amount: payAmt,
        paymentMethod: `Transfer Bank ${line.bankName}`,
        cashBankAccountId: reconBankAccountId || cashBankAccounts[0]?.id,
        referenceNo: line.referenceNo || `RECON-${line.txDate}`,
        notes: `Rekonsiliasi mutasi bank: ${line.description}`,
      });
      if (ok) {
        persist((prev) => ({
          ...prev,
          bankStatements: prev.bankStatements.map((r) =>
            r.id === line.id
              ? { ...r, matchStatus: 'MATCHED', reconciledAt: new Date().toISOString() }
              : r
          ),
        }));
      }
    } finally {
      setReconcilingId(null);
    }
  };

  // --- Fixed Assets State ---
  const [faCode, setFaCode] = useState('');
  const [faName, setFaName] = useState('');
  const [faCategory, setFaCategory] = useState<FixedAssetCategory>('Mesin & Peralatan');
  const [faAcqDate, setFaAcqDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [faCost, setFaCost] = useState('');
  const [faResidual, setFaResidual] = useState('0');
  const [faLifeMonths, setFaLifeMonths] = useState('60');
  const [postingDep, setPostingDep] = useState(false);

  const currentPeriodKey = new Date().toISOString().slice(0, 7);
  const totalMonthlyDepIdr = useMemo(
    () =>
      proData.fixedAssets.reduce((sum, a) => {
        if (a.lastPostedPeriod === currentPeriodKey) return sum;
        return sum + computeMonthlyDepreciation(a);
      }, 0),
    [proData.fixedAssets, currentPeriodKey]
  );

  const totalNetBookValueIdr = useMemo(
    () => proData.fixedAssets.reduce((sum, a) => sum + computeNetBookValue(a), 0),
    [proData.fixedAssets]
  );

  const handleAddFixedAsset = () => {
    const cost = Math.max(0, Number(faCost) || 0);
    const residual = Math.max(0, Number(faResidual) || 0);
    const life = Math.max(1, Number(faLifeMonths) || 12);
    if (!faName.trim() || cost <= 0) {
      toast.error(tr('Nama aset dan harga perolehan wajib diisi.', 'Asset name and cost are required.'));
      return;
    }
    const seq = proData.fixedAssets.length + 1;
    const record: FixedAssetRecord = {
      id: `fa_${Date.now()}`,
      assetCode: faCode.trim() || `AST-${new Date().getFullYear()}-${String(seq).padStart(3, '0')}`,
      name: faName.trim(),
      category: faCategory,
      acquisitionDate: faAcqDate,
      acquisitionCostIdr: cost,
      residualValueIdr: Math.min(residual, cost),
      usefulLifeMonths: life,
      accumulatedDepreciationIdr: 0,
      status: 'ACTIVE',
    };
    persist((prev) => ({ ...prev, fixedAssets: [record, ...prev.fixedAssets] }));
    setFaCode('');
    setFaName('');
    setFaCost('');
    setFaResidual('0');
    toast.success(tr(`Aset tetap ${record.assetCode} ditambahkan.`, `Fixed asset ${record.assetCode} added.`));
  };

  const handlePostMonthlyDepreciation = async () => {
    if (totalMonthlyDepIdr <= 0) {
      toast.info(
        tr(
          `Penyusutan periode ${currentPeriodKey} sudah diposting atau bernilai Rp 0.`,
          `Depreciation for ${currentPeriodKey} is already posted or Rp 0.`
        )
      );
      return;
    }
    const expenseAcc = sortedAccounts.find(
      (a) => a.category === 'Beban' && /penyusutan|depresiasi/i.test(a.name)
    );
    const accumAcc = sortedAccounts.find(
      (a) => a.category === 'Aset' && /akumulasi.*(penyusutan|depresiasi)/i.test(a.name)
    );

    if (!expenseAcc || !accumAcc) {
      toast.error(
        tr(
          'Posting dibatalkan: buat akun "Beban Penyusutan" dan "Akumulasi Penyusutan" terlebih dahulu di Daftar Akun (CoA).',
          'Posting blocked: please create "Depreciation Expense" and "Accumulated Depreciation" accounts in CoA first.'
        )
      );
      return;
    }

    setPostingDep(true);
    try {
      const ok = await onCreateJournalEntry({
        entryDate: new Date().toISOString().slice(0, 10),
        journalType: 'Penyesuaian',
        referenceNumber: `DEP-${currentPeriodKey}`,
        description: `Penyusutan Aset Tetap Garis Lurus Periode ${currentPeriodKey}`,
        lines: [
          {
            accountId: expenseAcc.id,
            debitIdr: totalMonthlyDepIdr,
            creditIdr: 0,
            memo: `Beban penyusutan ${currentPeriodKey}`,
          },
          {
            accountId: accumAcc.id,
            debitIdr: 0,
            creditIdr: totalMonthlyDepIdr,
            memo: `Akumulasi penyusutan ${currentPeriodKey}`,
          },
        ],
      });
      if (ok) {
        persist((prev) => ({
          ...prev,
          fixedAssets: prev.fixedAssets.map((a) => {
            if (a.lastPostedPeriod === currentPeriodKey) return a;
            const dep = computeMonthlyDepreciation(a);
            if (dep <= 0) return a;
            const nextAcc = a.accumulatedDepreciationIdr + dep;
            const maxDep = Math.max(0, a.acquisitionCostIdr - a.residualValueIdr);
            return {
              ...a,
              accumulatedDepreciationIdr: nextAcc,
              lastPostedPeriod: currentPeriodKey,
              status: nextAcc >= maxDep ? 'FULLY_DEPRECIATED' : 'ACTIVE',
            };
          }),
        }));
      }
    } finally {
      setPostingDep(false);
    }
  };

  // --- FX Revaluation State ---
  const [closingRateInput, setClosingRateInput] = useState(String(exchangeRateUsdIdr));
  const [postingFx, setPostingFx] = useState(false);

  const fxPreview = useMemo(
    () => computeFxRevaluation(state.invoices, Number(closingRateInput) || exchangeRateUsdIdr),
    [state.invoices, closingRateInput, exchangeRateUsdIdr]
  );

  const fxAlreadyPosted = proData.fxLastPostedPeriod === currentPeriodKey;

  const handlePostFxRevaluation = async () => {
    if (fxAlreadyPosted) {
      toast.info(
        tr(
          `Revaluasi kurs periode ${currentPeriodKey} sudah diposting sebelumnya.`,
          `FX revaluation for ${currentPeriodKey} has already been posted.`
        )
      );
      return;
    }
    const netGl = fxPreview.totalGainLossIdr;
    if (netGl === 0) {
      toast.info(
        tr(
          'Tidak ada selisih kurs belum terealisasi untuk diposting.',
          'No unrealized FX gain/loss to post.'
        )
      );
      return;
    }
    const arAcc = sortedAccounts.find((a) => a.category === 'Aset' && /piutang/i.test(a.name));
    const apAcc = sortedAccounts.find((a) => a.category === 'Kewajiban' && /hutang|utang/i.test(a.name));
    const fxGainAcc =
      sortedAccounts.find((a) => a.category === 'Pendapatan' && /kurs|valas|fx/i.test(a.name)) ||
      sortedAccounts.find((a) => a.category === 'Pendapatan' && /lain/i.test(a.name));
    const fxLossAcc =
      sortedAccounts.find((a) => a.category === 'Beban' && /kurs|valas|fx/i.test(a.name)) ||
      sortedAccounts.find((a) => a.category === 'Beban' && /lain/i.test(a.name));

    const arDiffIdr = Math.round(
      fxPreview.rows
        .filter((r) => r.ledgerType === 'AR')
        .reduce((s, r) => s + r.unrealizedGainLossIdr, 0)
    );
    const apDiffIdr = Math.round(
      fxPreview.rows
        .filter((r) => r.ledgerType === 'AP')
        .reduce((s, r) => s + r.unrealizedGainLossIdr, 0)
    );

    if ((arDiffIdr !== 0 && !arAcc) || (apDiffIdr !== 0 && !apAcc)) {
      toast.error(
        tr(
          'Akun Piutang Usaha / Hutang Usaha belum tersedia di CoA.',
          'AR / AP accounts are missing in Chart of Accounts.'
        )
      );
      return;
    }

    const lines: Array<{ accountId: string; debitIdr: number; creditIdr: number; memo: string }> = [];
    if (arDiffIdr !== 0 && arAcc) {
      const absAr = Math.abs(arDiffIdr);
      const plAcc = arDiffIdr > 0 ? fxGainAcc : fxLossAcc;
      if (!plAcc) {
        toast.error(tr('Akun laba/rugi selisih kurs belum tersedia di CoA.', 'FX gain/loss account missing in CoA.'));
        return;
      }
      if (arDiffIdr > 0) {
        lines.push({ accountId: arAcc.id, debitIdr: absAr, creditIdr: 0, memo: 'Revaluasi Piutang USD' });
        lines.push({ accountId: plAcc.id, debitIdr: 0, creditIdr: absAr, memo: 'Laba kurs AR belum terealisasi' });
      } else {
        lines.push({ accountId: plAcc.id, debitIdr: absAr, creditIdr: 0, memo: 'Rugi kurs AR belum terealisasi' });
        lines.push({ accountId: arAcc.id, debitIdr: 0, creditIdr: absAr, memo: 'Revaluasi Piutang USD' });
      }
    }
    if (apDiffIdr !== 0 && apAcc) {
      const absAp = Math.abs(apDiffIdr);
      const plAcc = apDiffIdr > 0 ? fxGainAcc : fxLossAcc;
      if (!plAcc) {
        toast.error(tr('Akun laba/rugi selisih kurs belum tersedia di CoA.', 'FX gain/loss account missing in CoA.'));
        return;
      }
      if (apDiffIdr > 0) {
        lines.push({ accountId: apAcc.id, debitIdr: absAp, creditIdr: 0, memo: 'Revaluasi Hutang USD' });
        lines.push({ accountId: plAcc.id, debitIdr: 0, creditIdr: absAp, memo: 'Laba kurs AP belum terealisasi' });
      } else {
        lines.push({ accountId: plAcc.id, debitIdr: absAp, creditIdr: 0, memo: 'Rugi kurs AP belum terealisasi' });
        lines.push({ accountId: apAcc.id, debitIdr: 0, creditIdr: absAp, memo: 'Revaluasi Hutang USD' });
      }
    }

    if (lines.length === 0) return;

    setPostingFx(true);
    try {
      const ok = await onCreateJournalEntry({
        entryDate: new Date().toISOString().slice(0, 10),
        journalType: 'Penyesuaian',
        referenceNumber: `FXREV-${currentPeriodKey}`,
        description: `Revaluasi Kurs USD Akhir Bulan ${currentPeriodKey} @ Rp ${Number(closingRateInput).toLocaleString('id-ID')}`,
        lines,
      });
      if (ok) {
        persist((prev) => ({
          ...prev,
          fxLastPostedPeriod: currentPeriodKey,
          fxLastClosingRate: Number(closingRateInput) || exchangeRateUsdIdr,
        }));
      }
    } finally {
      setPostingFx(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-[#0B1B3A] dark:text-slate-100 flex items-center gap-2">
            <Landmark className="h-4 w-4 text-[#D9AA32]" />
            {tr('Kepatuhan Pajak, Rekonsiliasi Bank & Aset Tetap', 'Indonesian Tax, Bank Recon & Fixed Assets')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {tr(
              'Ekspor e-Faktur DJP & e-Bupot PPh, pencocokan mutasi bank otomatis, penyusutan aset tetap, serta revaluasi kurs USD akhir bulan.',
              'DJP e-Faktur & e-Bupot CSV exports, automated bank reconciliation, straight-line depreciation, and month-end FX revaluation.'
            )}
          </p>
        </div>
      </div>

      <SegmentedSubToggle<FinanceProSection>
        lang={lang}
        value={section}
        onChange={setSection}
        options={[
          { value: 'efaktur', label: tr('e-Faktur DJP', 'DJP e-Faktur') },
          {
            value: 'withholding',
            label: tr('PPh 23 / 4(2)', 'WHT PPh 23/4(2)'),
            badge:
              proData.withholdingTaxes.length > 0
                ? {
                    count: proData.withholdingTaxes.length,
                    tone: 'info',
                    tooltipId: `${proData.withholdingTaxes.length} bukti potong`,
                    tooltipEn: `${proData.withholdingTaxes.length} withholding slips`,
                  }
                : null,
          },
          { value: 'bank-recon', label: tr('Rekonsiliasi Bank', 'Bank Recon') },
          { value: 'assets', label: tr('Aset Tetap', 'Fixed Assets') },
          { value: 'fx-reval', label: tr('Revaluasi Kurs', 'FX Revaluation') },
        ]}
      />

      {section === 'efaktur' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Faktur Keluaran (AR)', 'Output VAT Invoices')}</p>
                <p className="text-xl font-semibold tabular-nums text-[#0B1B3A] dark:text-white mt-1">
                  {efakturOutPreview.rowCount}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                  PPN: {formatCurrency(efakturOutPreview.totalPpnIdr, 'IDR')}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Faktur Masukan (AP)', 'Input VAT Invoices')}</p>
                <p className="text-xl font-semibold tabular-nums text-[#0B1B3A] dark:text-white mt-1">
                  {efakturInPreview.rowCount}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                  PPN: {formatCurrency(efakturInPreview.totalPpnIdr, 'IDR')}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Estimasi Kurang/(Lebih) Bayar PPN', 'Net VAT Payable/(Credit)')}</p>
                <p className="text-xl font-semibold tabular-nums text-[#1B5E99] dark:text-sky-400 mt-1">
                  {formatCurrency(efakturOutPreview.totalPpnIdr - efakturInPreview.totalPpnIdr, 'IDR')}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {tr(`Tarif efektif ${taxRatePercent}%`, `Effective rate ${taxRatePercent}%`)}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>{tr('Pengaturan NSFP & Unduh CSV e-Faktur', 'NSFP Series & Download e-Faktur CSV')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <Label>{tr('Prefix NSFP DJP', 'DJP NSFP Prefix')}</Label>
                  <Input
                    value={nsfpPrefixInput}
                    onChange={(e) => setNsfpPrefixInput(e.target.value)}
                    placeholder="010.004-26."
                  />
                </div>
                <div>
                  <Label>{tr('Nomor Urut Berikutnya', 'Next Sequence')}</Label>
                  <Input
                    type="number"
                    value={nsfpSeqInput}
                    onChange={(e) => setNsfpSeqInput(e.target.value)}
                  />
                </div>
                <Button type="button" onClick={handleAssignNsfpBulk} disabled={!canWrite}>
                  <FileCheck2 className="h-4 w-4" />
                  {tr('Auto-Assign NSFP ke AR', 'Auto-Assign NSFP')}
                </Button>
              </div>
              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-[#1F293B]">
                <Button
                  type="button"
                  variant="gold"
                  onClick={() => {
                    downloadCsvFile(
                      `eFaktur_Keluaran_${currentPeriodKey}.csv`,
                      efakturOutPreview.csv
                    );
                    toast.success(tr('CSV e-Faktur Keluaran (FK/OF) diunduh.', 'Output e-Faktur CSV downloaded.'));
                  }}
                >
                  <Download className="h-4 w-4" />
                  {tr('Unduh CSV Pajak Keluaran (FK/OF)', 'Download Output CSV (FK/OF)')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    downloadCsvFile(
                      `eFaktur_Masukan_${currentPeriodKey}.csv`,
                      efakturInPreview.csv
                    );
                    toast.success(tr('CSV e-Faktur Masukan (FM) diunduh.', 'Input e-Faktur CSV downloaded.'));
                  }}
                >
                  <Download className="h-4 w-4" />
                  {tr('Unduh CSV Pajak Masukan (FM)', 'Download Input CSV (FM)')}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{tr('Daftar Faktur AR & Nomor Seri (NSFP)', 'AR Invoices & Assigned NSFP')}</CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('No. Invoice', 'Invoice #')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Customer', 'Customer')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Tanggal', 'Date')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Total (IDR)', 'Total (IDR)')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">NSFP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                  {arInvoices.slice(0, 12).map((inv) => {
                    const fx = inv.currency === 'USD' ? inv.exchangeRate || exchangeRateUsdIdr : 1;
                    const assigned = proData.nsfpMap[inv.id] || inv.taxInvoiceNumber;
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5 font-medium tabular-nums">{inv.invoiceNumber}</td>
                        <td className="px-4 py-2.5">{inv.counterpartyName}</td>
                        <td className="px-4 py-2.5 tabular-nums">{inv.issueDate}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatCurrency(Math.round(inv.totalAmount * fx), 'IDR')}
                        </td>
                        <td className="px-4 py-2.5 tabular-nums">
                          {assigned ? (
                            <span className="font-mono text-[#1B5E99] dark:text-sky-400">{assigned}</span>
                          ) : (
                            <StatusLabel status={tr('Belum di-assign', 'Unassigned')} tone="warning" />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {arInvoices.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                        {tr('Belum ada faktur penjualan (AR).', 'No AR invoices available.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {section === 'withholding' && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{tr('Terbitkan Bukti Potong PPh 23 / 4(2) / 21', 'Issue Withholding Tax Slip (e-Bupot)')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <Label>{tr('Faktur Pembelian (AP)', 'AP Invoice')}</Label>
                  <NativeSelect value={whtInvoiceId} onChange={(e) => setWhtInvoiceId(e.target.value)}>
                    {apInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} — {inv.counterpartyName}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div>
                  <Label>{tr('Jenis Pajak', 'Tax Type')}</Label>
                  <NativeSelect
                    value={whtType}
                    onChange={(e) => setWhtType(e.target.value as WithholdingTaxType)}
                  >
                    {Object.entries(WHT_RATE_META).map(([k, meta]) => (
                      <option key={k} value={k}>
                        {meta.labelId}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div>
                  <Label>{tr('DPP Pemotongan (IDR)', 'Tax Base (IDR)')}</Label>
                  <Input
                    type="number"
                    value={whtBaseInput}
                    onChange={(e) => setWhtBaseInput(e.target.value)}
                  />
                </div>
                <div>
                  <Label>{tr('Status NPWP Vendor', 'Vendor NPWP')}</Label>
                  <NativeSelect
                    value={whtHasNpwp ? 'YES' : 'NO'}
                    onChange={(e) => setWhtHasNpwp(e.target.value === 'YES')}
                  >
                    <option value="YES">{tr('Ber-NPWP (Tarif Normal)', 'Has NPWP (Standard Rate)')}</option>
                    <option value="NO">{tr('Non-NPWP (Tarif Naik)', 'No NPWP (Penalty Multiplier)')}</option>
                  </NativeSelect>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                <div className="md:col-span-2">
                  <Label>{tr('Catatan (Opsional)', 'Notes (Optional)')}</Label>
                  <Input
                    value={whtNotes}
                    onChange={(e) => setWhtNotes(e.target.value)}
                    placeholder={tr('Contoh: Jasa pengiriman ekspedisi / sewa gudang', 'e.g. Freight service / warehouse rental')}
                  />
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-[#1F293B] px-3 py-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">{tr('Tarif Efektif', 'Effective Rate')}</span>
                    <span className="font-semibold tabular-nums">{whtCalc.effectiveRatePct}%</span>
                  </div>
                  <div className="flex justify-between mt-0.5">
                    <span className="text-slate-500">{tr('Potongan PPh', 'WHT Amount')}</span>
                    <span className="font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                      {formatCurrency(whtCalc.taxAmountIdr, 'IDR')}
                    </span>
                  </div>
                </div>
                <Button type="button" onClick={handleCreateBupot} disabled={!canWrite || apInvoices.length === 0}>
                  <Plus className="h-4 w-4" />
                  {tr('Simpan Bukti Potong', 'Issue Slip')}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>{tr('Daftar Bukti Potong e-Bupot', 'Issued e-Bupot Records')}</CardTitle>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={proData.withholdingTaxes.length === 0}
                onClick={() => {
                  downloadCsvFile(
                    `eBupot_PPh_${currentPeriodKey}.csv`,
                    buildEbupotCsv(proData.withholdingTaxes)
                  );
                  toast.success(tr('CSV e-Bupot berhasil diunduh.', 'e-Bupot CSV downloaded.'));
                }}
              >
                <FileSpreadsheet className="h-4 w-4" />
                {tr('Ekspor CSV e-Bupot', 'Export e-Bupot CSV')}
              </Button>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">No. Bupot</th>
                    <th className="text-left px-4 py-2.5 font-medium">Invoice / Vendor</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Jenis', 'Type')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">DPP</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Tarif', 'Rate')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('PPh Dipotong', 'WHT')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Net Bayar', 'Net Pay')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Aksi', 'Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                  {proData.withholdingTaxes.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="px-4 py-2.5 font-mono font-medium">{rec.bupotNumber}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{rec.supplierName}</div>
                        <div className="text-slate-500">{rec.invoiceNumber}</div>
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusLabel status={`${rec.taxType} ${rec.hasNpwp ? '' : '(Non-NPWP)'}`} tone="info" />
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatCurrency(rec.taxBaseIdr, 'IDR')}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{rec.ratePercent}%</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-amber-600 dark:text-amber-400 font-medium">
                        {formatCurrency(rec.taxAmountIdr, 'IDR')}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                        {formatCurrency(rec.netPayableIdr, 'IDR')}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-slate-400 hover:text-red-500"
                          onClick={() =>
                            persist((prev) => ({
                              ...prev,
                              withholdingTaxes: prev.withholdingTaxes.filter((x) => x.id !== rec.id),
                            }))
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {proData.withholdingTaxes.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                        {tr('Belum ada bukti potong PPh yang diterbitkan.', 'No withholding tax slips issued yet.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {section === 'bank-recon' && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{tr('Impor Rekening Koran CSV (BCA / Mandiri / BRI / BNI)', 'Import Bank Statement CSV')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                <div>
                  <Label>{tr('Nama Bank', 'Bank Name')}</Label>
                  <NativeSelect value={bankName} onChange={(e) => setBankName(e.target.value)}>
                    <option value="BCA">BCA</option>
                    <option value="Mandiri">Bank Mandiri</option>
                    <option value="BRI">BRI</option>
                    <option value="BNI">BNI</option>
                    <option value="OCBC">OCBC / Lainnya</option>
                  </NativeSelect>
                </div>
                <div>
                  <Label>{tr('Akun Kas / Bank Jurnal Pelunasan', 'Settlement Cash/Bank Account')}</Label>
                  <NativeSelect
                    value={reconBankAccountId}
                    onChange={(e) => setReconBankAccountId(e.target.value)}
                  >
                    {cashBankAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.code} — {acc.name}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={loadSampleStatement}>
                    {tr('Muat Contoh Mutasi', 'Load Sample CSV')}
                  </Button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5">
                    <Upload className="h-3.5 w-3.5" />
                    {tr('Pilih File CSV', 'Upload CSV')}
                    <input
                      type="file"
                      accept=".csv,.txt"
                      className="hidden"
                      onChange={(e) => handleCsvFileUpload(e.target.files?.[0])}
                    />
                  </label>
                </div>
              </div>
              <div>
                <Label>{tr('Tempel Baris CSV (Tanggal,Keterangan,Nominal,CR/DB,Ref)', 'Paste CSV Lines')}</Label>
                <Textarea
                  rows={4}
                  value={csvDraft}
                  onChange={(e) => setCsvDraft(e.target.value)}
                  placeholder="2026-12-22,TRF INV-2026-0001 PT CONTOH,15000000,CR,REF001"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => handleParseAndImportCsv()} disabled={!canWrite || !csvDraft.trim()}>
                  <Upload className="h-4 w-4" />
                  {tr('Impor & Cocokkan Otomatis', 'Import & Auto-Match')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleRunAutoMatch}
                  disabled={proData.bankStatements.length === 0}
                >
                  <RefreshCw className="h-4 w-4" />
                  {tr('Jalankan Auto-Match Ulang', 'Re-Run Auto-Match')}
                </Button>
                {proData.bankStatements.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => persist((prev) => ({ ...prev, bankStatements: [] }))}
                  >
                    {tr('Bersihkan Daftar', 'Clear List')}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{tr('Hasil Pencocokan Mutasi Bank', 'Bank Statement Match Queue')}</CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Tanggal', 'Date')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Keterangan Mutasi', 'Description')}</th>
                    <th className="text-center px-4 py-2.5 font-medium">{tr('Arah', 'Dir')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Nominal (IDR)', 'Amount (IDR)')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Rekomendasi Faktur', 'Matched Invoice')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Status', 'Status')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Aksi', 'Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                  {proData.bankStatements.map((line) => (
                    <tr key={line.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="px-4 py-2.5 tabular-nums">{line.txDate}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{line.description}</div>
                        <div className="text-slate-500">{line.bankName} {line.referenceNo ? `· ${line.referenceNo}` : ''}</div>
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <StatusLabel
                          status={line.direction === 'CREDIT' ? 'CR (Masuk)' : 'DB (Keluar)'}
                          tone={line.direction === 'CREDIT' ? 'success' : 'warning'}
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                        {formatCurrency(line.amountIdr, 'IDR')}
                      </td>
                      <td className="px-4 py-2.5">
                        {line.matchedInvoiceNumber ? (
                          <div>
                            <span className="font-mono font-medium text-[#1B5E99] dark:text-sky-400">
                              {line.matchedInvoiceNumber}
                            </span>
                            {typeof line.matchConfidence === 'number' && line.matchConfidence > 0 && (
                              <span className="ml-1.5 text-[11px] text-slate-500">
                                ({line.matchConfidence}%)
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusLabel
                          status={
                            line.matchStatus === 'MATCHED'
                              ? tr('Terrekonsiliasi', 'Reconciled')
                              : line.matchStatus === 'AUTO_SUGGESTED'
                              ? tr('Cocok Otomatis', 'Suggested')
                              : tr('Belum Cocok', 'Unmatched')
                          }
                          tone={
                            line.matchStatus === 'MATCHED'
                              ? 'success'
                              : line.matchStatus === 'AUTO_SUGGESTED'
                              ? 'info'
                              : 'neutral'
                          }
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {line.matchStatus === 'AUTO_SUGGESTED' && line.matchedInvoiceId && (
                          <Button
                            type="button"
                            size="sm"
                            variant="gold"
                            disabled={!canWrite || reconcilingId === line.id}
                            onClick={() => handleConfirmBankMatch(line)}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {reconcilingId === line.id
                              ? tr('Memproses...', 'Posting...')
                              : tr('Konfirmasi Lunas', 'Confirm Pay')}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {proData.bankStatements.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                        {tr(
                          'Belum ada mutasi bank diimpor. Klik "Muat Contoh Mutasi" untuk uji cepat atau unggah CSV bank.',
                          'No bank statement imported yet. Click "Load Sample CSV" or upload a bank CSV file.'
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {section === 'assets' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Total Nilai Buku Bersih (NBV)', 'Total Net Book Value')}</p>
                <p className="text-xl font-semibold tabular-nums text-[#0B1B3A] dark:text-white mt-1">
                  {formatCurrency(totalNetBookValueIdr, 'IDR')}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-slate-500 dark:text-slate-400">{tr(`Penyusutan Bulan Ini (${currentPeriodKey})`, `Monthly Depreciation (${currentPeriodKey})`)}</p>
                <p className="text-xl font-semibold tabular-nums text-amber-600 dark:text-amber-400 mt-1">
                  {formatCurrency(totalMonthlyDepIdr, 'IDR')}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{tr('Jumlah Aset Aktif', 'Active Assets')}</p>
                  <p className="text-xl font-semibold tabular-nums text-[#0B1B3A] dark:text-white mt-1">
                    {proData.fixedAssets.filter((a) => a.status === 'ACTIVE').length}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="gold"
                  size="sm"
                  disabled={!canWrite || postingDep || totalMonthlyDepIdr <= 0}
                  onClick={handlePostMonthlyDepreciation}
                >
                  <Building2 className="h-4 w-4" />
                  {postingDep
                    ? tr('Posting...', 'Posting...')
                    : tr('Posting Jurnal Penyusutan', 'Post Depreciation')}
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>{tr('Tambah Aset Tetap Baru', 'Register Fixed Asset')}</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
              <div>
                <Label>{tr('Kode Aset', 'Asset Code')}</Label>
                <Input value={faCode} onChange={(e) => setFaCode(e.target.value)} placeholder="AST-2026-002" />
              </div>
              <div className="sm:col-span-2">
                <Label>{tr('Nama Aset', 'Asset Name')}</Label>
                <Input value={faName} onChange={(e) => setFaName(e.target.value)} placeholder="Forklift Elektrik Gudang" />
              </div>
              <div>
                <Label>{tr('Kategori', 'Category')}</Label>
                <NativeSelect
                  value={faCategory}
                  onChange={(e) => setFaCategory(e.target.value as FixedAssetCategory)}
                >
                  {FIXED_ASSET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </NativeSelect>
              </div>
              <div>
                <Label>{tr('Tgl Perolehan', 'Acquisition Date')}</Label>
                <Input type="date" value={faAcqDate} onChange={(e) => setFaAcqDate(e.target.value)} />
              </div>
              <div>
                <Label>{tr('Umur (Bulan)', 'Useful Life (Mo)')}</Label>
                <Input type="number" value={faLifeMonths} onChange={(e) => setFaLifeMonths(e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <Label>{tr('Harga Perolehan (IDR)', 'Acquisition Cost (IDR)')}</Label>
                <Input type="number" value={faCost} onChange={(e) => setFaCost(e.target.value)} placeholder="120000000" />
              </div>
              <div className="sm:col-span-2">
                <Label>{tr('Nilai Residu (IDR)', 'Residual Value (IDR)')}</Label>
                <Input type="number" value={faResidual} onChange={(e) => setFaResidual(e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <Button type="button" className="w-full" onClick={handleAddFixedAsset} disabled={!canWrite}>
                  <Plus className="h-4 w-4" />
                  {tr('Daftarkan Aset Tetap', 'Add Fixed Asset')}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{tr('Daftar Aset Tetap & Jadwal Garis Lurus', 'Fixed Assets & Straight-Line Schedule')}</CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Kode / Aset', 'Code / Asset')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Kategori', 'Category')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Perolehan', 'Cost')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Akumulasi', 'Accum. Dep.')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Nilai Buku (NBV)', 'NBV')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Beban / Bln', 'Monthly')}</th>
                    <th className="text-left px-4 py-2.5 font-medium">{tr('Status', 'Status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                  {proData.fixedAssets.map((a) => {
                    const nbv = computeNetBookValue(a);
                    const monthly = computeMonthlyDepreciation(a);
                    const postedThisMonth = a.lastPostedPeriod === currentPeriodKey;
                    return (
                      <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                        <td className="px-4 py-2.5">
                          <div className="font-medium">{a.name}</div>
                          <div className="font-mono text-[11px] text-slate-500">{a.assetCode} · {a.acquisitionDate}</div>
                        </td>
                        <td className="px-4 py-2.5">{a.category}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatCurrency(a.acquisitionCostIdr, 'IDR')}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                          {formatCurrency(a.accumulatedDepreciationIdr, 'IDR')}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums font-semibold">
                          {formatCurrency(nbv, 'IDR')}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-amber-600 dark:text-amber-400">
                          {formatCurrency(monthly, 'IDR')}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusLabel
                            status={
                              a.status === 'FULLY_DEPRECIATED'
                                ? tr('Lunas Susut', 'Fully Dep.')
                                : postedThisMonth
                                ? tr(`Posted ${currentPeriodKey}`, `Posted ${currentPeriodKey}`)
                                : tr('Aktif', 'Active')
                            }
                            tone={a.status === 'FULLY_DEPRECIATED' ? 'neutral' : postedThisMonth ? 'success' : 'info'}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}

      {section === 'fx-reval' && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>{tr('Revaluasi Kurs USD Akhir Bulan', 'Month-End USD FX Revaluation')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                <div>
                  <Label>{tr('Kurs Penutup Akhir Bulan (IDR / 1 USD)', 'Closing Rate (IDR / 1 USD)')}</Label>
                  <Input
                    type="number"
                    value={closingRateInput}
                    onChange={(e) => setClosingRateInput(e.target.value)}
                  />
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-[#1F293B] px-3 py-2 text-xs">
                  <p className="text-slate-500">{tr('Faktur USD Terbuka', 'Open USD Invoices')}</p>
                  <p className="text-base font-semibold tabular-nums mt-0.5">{fxPreview.rows.length}</p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-[#1F293B] px-3 py-2 text-xs">
                  <p className="text-slate-500">{tr('Laba / (Rugi) Kurs Belum Terealisasi', 'Unrealized FX Gain / (Loss)')}</p>
                  <p
                    className={`text-base font-semibold tabular-nums mt-0.5 ${
                      fxPreview.totalGainLossIdr >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatCurrency(fxPreview.totalGainLossIdr, 'IDR')}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="gold"
                  disabled={!canWrite || postingFx || fxAlreadyPosted || fxPreview.totalGainLossIdr === 0}
                  onClick={handlePostFxRevaluation}
                >
                  <RefreshCw className="h-4 w-4" />
                  {postingFx
                    ? tr('Posting...', 'Posting...')
                    : tr('Posting Jurnal Revaluasi', 'Post FX Journal')}
                </Button>
              </div>
              {proData.fxLastPostedPeriod && (
                <p className="text-xs text-emerald-600 dark:text-emerald-400">
                  {tr(
                    `Revaluasi terakhir diposting untuk periode ${proData.fxLastPostedPeriod} pada kurs Rp ${Number(proData.fxLastClosingRate || 0).toLocaleString('id-ID')}.`,
                    `Last FX revaluation posted for ${proData.fxLastPostedPeriod} at Rp ${Number(proData.fxLastClosingRate || 0).toLocaleString('id-ID')}.`
                  )}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{tr('Rincian Eksposur Faktur USD', 'Open USD Invoice Exposure')}</CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1F293B]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-medium">Invoice</th>
                    <th className="text-center px-4 py-2.5 font-medium">{tr('Buku', 'Ledger')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Sisa (USD)', 'Open USD')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Kurs Buku', 'Booked Rate')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Kurs Penutup', 'Closing Rate')}</th>
                    <th className="text-right px-4 py-2.5 font-medium">{tr('Selisih (IDR)', 'Unrealized G/L')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1F293B]">
                  {fxPreview.rows.map((r) => (
                    <tr key={r.invoiceId} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="px-4 py-2.5">
                        <div className="font-mono font-medium">{r.invoiceNumber}</div>
                        <div className="text-slate-500">{r.counterpartyName}</div>
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <StatusLabel status={r.ledgerType} tone={r.ledgerType === 'AR' ? 'info' : 'warning'} />
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatCurrency(r.balanceUsd, 'USD')}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">Rp {r.bookedRate.toLocaleString('id-ID')}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">Rp {r.closingRate.toLocaleString('id-ID')}</td>
                      <td
                        className={`px-4 py-2.5 text-right tabular-nums font-semibold ${
                          r.unrealizedGainLossIdr >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {formatCurrency(r.unrealizedGainLossIdr, 'IDR')}
                      </td>
                    </tr>
                  ))}
                  {fxPreview.rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        {tr(
                          'Tidak ada faktur AP/AR dalam mata uang USD yang masih terbuka.',
                          'No open USD AP/AR invoices found.'
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
