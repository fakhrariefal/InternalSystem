import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Moon,
  Printer,
  RotateCcw,
  ShieldAlert,
  Sun,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { cn } from '../../../lib/utils';
import { formatCurrency } from '../../../models/erpShared';
import {
  buildDeckActionPriorities,
  buildDeckExecutiveTakeaways,
  computeDeckRatios,
  EXECUTIVE_DECK_SLIDES,
  formatCompactIdrDeck,
  type DeckFinancialInputs,
  type DeckInsightItem,
} from '../utils/presentationDeck';

export interface DeckRankedItem {
  label: string;
  sublabel?: string;
  valueIdr: number;
  sharePercent: number;
}

export interface DeckPnlPoint {
  displayLabel: string;
  revenueIdr: number;
  grossProfitIdr: number;
  netIncomeIdr: number;
}

export interface DeckTradePoint {
  label: string;
  poTotalIdr: number;
  soTotalIdr: number;
}

export interface ExecutivePresentationDeckProps {
  open: boolean;
  onClose: () => void;
  onPrintBriefing: () => void;
  lang: 'id' | 'en';
  companyName: string;
  tagline?: string;
  presenterName?: string;
  presenterRole?: string;
  periodLabel: string;
  exchangeRate: number;
  revenueIdr: number;
  cogsIdr: number;
  grossProfitIdr: number;
  expensesIdr: number;
  netIncomeIdr: number;
  cashAndBankIdr: number;
  totalArIdr: number;
  totalApIdr: number;
  totalStockValueIdr: number;
  totalAssetsIdr: number;
  totalLiabilitiesIdr: number;
  totalEquityIdr: number;
  isBalanced: boolean;
  pnlSeries: DeckPnlPoint[];
  tradeSeries: DeckTradePoint[];
  kpiTrends: {
    rev: { percent: number | null; direction: 'up' | 'down' | 'flat' };
    gp: { percent: number | null; direction: 'up' | 'down' | 'flat' };
    ni: { percent: number | null; direction: 'up' | 'down' | 'flat' };
  };
  topCustomers: DeckRankedItem[];
  topProducts: DeckRankedItem[];
  topSuppliers: DeckRankedItem[];
  productCount: number;
  warehouseCount: number;
  customerCount: number;
  outstandingSoCount: number;
  outstandingSoValueIdr: number;
  outstandingPoCount: number;
  outstandingPoValueIdr: number;
  arCurrentIdr: number;
  arOverdueIdr: number;
  apCurrentIdr: number;
  apOverdueIdr: number;
  overdueInvoicesCount: number;
  overdueInvoicesTotalIdr: number;
  lowStockCount: number;
  outOfStockCount: number;
  pendingApprovalCount: number;
  dormantBuyerCount: number;
  crmOpenPipelineIdr: number;
  crmWeightedPipelineIdr: number;
  crmActiveDealsCount: number;
  crmWinRatePct: number;
}

function formatAxisIdr(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}M`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(0)}Jt`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(0)}Rb`;
  return String(Math.round(val));
}

function InsightBadge({
  item,
  lang,
  dark,
}: {
  item: DeckInsightItem;
  lang: 'id' | 'en';
  dark: boolean;
}) {
  const toneStyles =
    item.tone === 'positive'
      ? dark
        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
        : 'border-emerald-200 bg-emerald-50 text-emerald-900'
      : item.tone === 'caution'
      ? dark
        ? 'border-amber-400/30 bg-amber-400/10 text-amber-200'
        : 'border-amber-200 bg-amber-50 text-amber-900'
      : item.tone === 'alert'
      ? dark
        ? 'border-rose-500/35 bg-rose-500/12 text-rose-200'
        : 'border-rose-200 bg-rose-50 text-rose-900'
      : dark
      ? 'border-white/15 bg-white/5 text-slate-200'
      : 'border-slate-200 bg-slate-50 text-slate-800';

  const Icon =
    item.tone === 'positive'
      ? CheckCircle2
      : item.tone === 'alert'
      ? ShieldAlert
      : AlertTriangle;

  return (
    <div className={cn('rounded-2xl border p-4 space-y-1.5', toneStyles)}>
      <div className="flex items-center gap-2 text-sm font-bold">
        <Icon className="h-4 w-4 shrink-0" />
        <span>{lang === 'en' ? item.titleEn : item.titleId}</span>
      </div>
      <p className={cn('text-xs sm:text-[13px] leading-relaxed', dark ? 'text-slate-300' : 'text-slate-600')}>
        {lang === 'en' ? item.detailEn : item.detailId}
      </p>
    </div>
  );
}

function TrendPill({
  trend,
  dark,
}: {
  trend: { percent: number | null; direction: 'up' | 'down' | 'flat' };
  dark: boolean;
}) {
  if (trend.percent === null) return null;
  const isUp = trend.direction === 'up';
  const isDown = trend.direction === 'down';
  const Icon = isUp ? TrendingUp : isDown ? TrendingDown : null;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold tabular-nums',
        isUp
          ? dark
            ? 'bg-emerald-500/15 text-emerald-300'
            : 'bg-emerald-100 text-emerald-800'
          : isDown
          ? dark
            ? 'bg-rose-500/15 text-rose-300'
            : 'bg-rose-100 text-rose-800'
          : dark
          ? 'bg-white/10 text-slate-300'
          : 'bg-slate-200 text-slate-700'
      )}
    >
      {Icon && <Icon className="h-3.5 w-3.5" />}
      {trend.percent > 0 ? '+' : ''}
      {trend.percent.toFixed(1)}%
    </span>
  );
}

export function ExecutivePresentationDeck(props: ExecutivePresentationDeckProps) {
  const { open, onClose, onPrintBriefing, lang } = props;
  const tr = useCallback((id: string, en: string) => (lang === 'en' ? en : id), [lang]);

  const [slideIndex, setSlideIndex] = useState(0);
  const [dark, setDark] = useState(true);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [chartTab, setChartTab] = useState<'pnl' | 'trade'>('pnl');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const totalSlides = EXECUTIVE_DECK_SLIDES.length;
  const currentSlide = EXECUTIVE_DECK_SLIDES[slideIndex] || EXECUTIVE_DECK_SLIDES[0];

  useEffect(() => {
    if (!open) return;
    setSlideIndex(0);
    setOverviewOpen(false);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial inside embedded preview iframes
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const goNext = useCallback(() => {
    setSlideIndex((i) => Math.min(totalSlides - 1, i + 1));
  }, [totalSlides]);

  const goPrev = useCallback(() => {
    setSlideIndex((i) => Math.max(0, i - 1));
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (overviewOpen) setOverviewOpen(false);
        else onClose();
      } else if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key.toLowerCase() === 'g') {
        setOverviewOpen((v) => !v);
      } else if (e.key.toLowerCase() === 'f') {
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goNext, goPrev, onClose, open, overviewOpen, toggleFullscreen]);

  const deckInputs: DeckFinancialInputs = useMemo(
    () => ({
      revenueIdr: props.revenueIdr,
      grossProfitIdr: props.grossProfitIdr,
      netIncomeIdr: props.netIncomeIdr,
      cashAndBankIdr: props.cashAndBankIdr,
      totalArIdr: props.totalArIdr,
      totalApIdr: props.totalApIdr,
      totalStockValueIdr: props.totalStockValueIdr,
      totalAssetsIdr: props.totalAssetsIdr,
      totalLiabilitiesIdr: props.totalLiabilitiesIdr,
      totalEquityIdr: props.totalEquityIdr,
      topCustomerShares: props.topCustomers.map((c) => ({
        label: c.label,
        valueIdr: c.valueIdr,
      })),
      overdueInvoicesCount: props.overdueInvoicesCount,
      overdueInvoicesTotalIdr: props.overdueInvoicesTotalIdr,
      lowStockCount: props.lowStockCount,
      outOfStockCount: props.outOfStockCount,
      pendingApprovalCount: props.pendingApprovalCount,
      dormantBuyerCount: props.dormantBuyerCount,
      crmOpenPipelineIdr: props.crmOpenPipelineIdr,
      crmWinRatePct: props.crmWinRatePct,
    }),
    [props]
  );

  const ratios = useMemo(() => computeDeckRatios(deckInputs), [deckInputs]);
  const takeaways = useMemo(
    () => buildDeckExecutiveTakeaways(deckInputs, ratios),
    [deckInputs, ratios]
  );
  const priorities = useMemo(() => buildDeckActionPriorities(deckInputs), [deckInputs]);

  if (!open) return null;

  const formattedDate = new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  const cardSurface = dark
    ? 'bg-white/[0.045] border-white/10'
    : 'bg-white border-slate-200/90 shadow-xs';
  const mutedText = dark ? 'text-slate-400' : 'text-slate-500';
  const headingText = dark ? 'text-white' : 'text-[#0B1B3A]';
  const goldText = dark ? 'text-[#E5BC4F]' : 'text-[#A67408]';
  const gridStroke = dark ? 'rgba(148,163,184,0.14)' : 'rgba(148,163,184,0.28)';
  const tickColor = dark ? '#94A3B8' : '#64748B';
  const tooltipStyle = {
    backgroundColor: dark ? '#0F172A' : '#FFFFFF',
    borderColor: dark ? 'rgba(255,255,255,0.15)' : '#E2E8F0',
    borderRadius: 12,
    color: dark ? '#F8FAFC' : '#0B1B3A',
    fontSize: 12,
  };

  const nwcChartData = [
    { name: tr('Kas & Bank', 'Cash'), value: props.cashAndBankIdr, color: '#2563EB' },
    { name: tr('Piutang (AR)', 'AR'), value: props.totalArIdr, color: '#0EA5E9' },
    { name: tr('Persediaan', 'Inventory'), value: props.totalStockValueIdr, color: '#D9AA32' },
    { name: tr('Hutang (AP)', 'AP'), value: -props.totalApIdr, color: '#EF4444' },
  ];

  const brandShort = (props.companyName || 'Domestiq Hub')
    .replace(/^PT\.?\s+/i, '')
    .replace(/\s+Indonesia$/i, '')
    .trim();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr('Mode Presentasi Eksekutif', 'Executive Presentation Deck')}
      className={cn(
        'fixed inset-0 z-[100] flex flex-col overflow-hidden transition-colors duration-300',
        dark
          ? 'bg-[#060B16] text-white'
          : 'bg-[#F4F7FB] text-[#0B1B3A]'
      )}
    >
      {/* Subtle Ambient Boardroom Glow */}
      {dark && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <div className="absolute -top-40 -right-32 h-[520px] w-[520px] rounded-full bg-blue-600/18 blur-[120px]" />
          <div className="absolute -bottom-48 -left-24 h-[460px] w-[460px] rounded-full bg-[#D9AA32]/10 blur-[120px]" />
        </div>
      )}

      {/* Top Presenter Header */}
      <header
        className={cn(
          'relative z-10 h-14 px-4 sm:px-6 flex items-center justify-between gap-3 border-b shrink-0 backdrop-blur-md',
          dark ? 'border-white/10 bg-[#060B16]/80' : 'border-slate-200 bg-white/85'
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-white shadow-xs flex items-center justify-center p-1 shrink-0">
            <img
              src="/assets/aistudio/image_adf18c6a.png"
              alt={brandShort}
              className="h-5 w-auto object-contain"
            />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-2">
              <span className={cn('text-sm font-bold truncate', headingText)}>{brandShort}</span>
              <span className={cn('text-[11px] font-semibold uppercase tracking-wider hidden sm:inline', goldText)}>
                {tr('Investor Briefing', 'Investor Briefing')}
              </span>
            </div>
            <div className={cn('text-[11px] truncate tabular-nums', mutedText)}>
              {props.periodLabel} · {formattedDate}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setOverviewOpen((v) => !v)}
            aria-label={tr('Daftar semua slide', 'All slides overview')}
            title={`${tr('Semua Slide', 'All Slides')} (G)`}
            className={cn(
              'h-9 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
              overviewOpen
                ? 'bg-[#D9AA32] border-[#D9AA32] text-[#0B1B3A]'
                : dark
                ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                : 'border-slate-200 bg-white text-[#0B1B3A] hover:bg-slate-50'
            )}
          >
            <LayoutGrid className="h-4 w-4" />
            <span className="hidden sm:inline">{tr('Slide', 'Slides')}</span>
          </button>

          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            aria-label={dark ? tr('Gunakan tema proyektor terang', 'Switch to light projector theme') : tr('Gunakan tema gelap', 'Switch to dark boardroom theme')}
            title={dark ? tr('Tema Terang', 'Light Theme') : tr('Tema Gelap', 'Dark Theme')}
            className={cn(
              'h-9 w-9 rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer',
              dark
                ? 'border-white/15 bg-white/5 text-[#E5BC4F] hover:bg-white/10'
                : 'border-slate-200 bg-white text-[#0B1B3A] hover:bg-slate-50'
            )}
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label={tr('Layar penuh', 'Toggle fullscreen')}
            title={`${tr('Layar Penuh', 'Fullscreen')} (F)`}
            className={cn(
              'hidden sm:inline-flex h-9 w-9 rounded-lg border items-center justify-center transition-colors cursor-pointer',
              dark
                ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                : 'border-slate-200 bg-white text-[#0B1B3A] hover:bg-slate-50'
            )}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onPrintBriefing}
            aria-label={tr('Cetak briefing PDF', 'Print briefing PDF')}
            title={tr('Cetak Briefing PDF', 'Print PDF Briefing')}
            className={cn(
              'hidden md:inline-flex h-9 px-3 rounded-lg border text-xs font-semibold items-center gap-1.5 transition-colors cursor-pointer',
              dark
                ? 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                : 'border-slate-200 bg-white text-[#0B1B3A] hover:bg-slate-50'
            )}
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{tr('PDF', 'PDF')}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label={tr('Keluar mode presentasi', 'Exit presentation mode')}
            title={`${tr('Keluar', 'Exit')} (Esc)`}
            className={cn(
              'h-9 px-2.5 sm:px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
              dark
                ? 'border-rose-400/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
                : 'border-slate-300 bg-white text-[#0B1B3A] hover:bg-slate-100'
            )}
          >
            <X className="h-4 w-4" />
            <span className="hidden sm:inline">{tr('Keluar', 'Exit')}</span>
          </button>
        </div>
      </header>

      {/* Main Slide Stage */}
      <main className="relative z-10 flex-1 overflow-y-auto px-4 py-5 sm:px-8 sm:py-6 flex items-start lg:items-center justify-center">
        <div className="w-full max-w-[1280px] mx-auto">
          {/* Slide Header (except Cover & Closing which are editorial full-stage) */}
          {currentSlide.id !== 'cover' && currentSlide.id !== 'closing' && (
            <div className="mb-5 sm:mb-7 flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-4 border-b border-current/10">
              <div className="space-y-1">
                <div className={cn('text-xs font-bold uppercase tracking-[0.18em]', goldText)}>
                  {String(currentSlide.number).padStart(2, '0')} · {lang === 'en' ? currentSlide.titleEn : currentSlide.titleId}
                </div>
                <h2 className={cn('text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight', headingText)}>
                  {lang === 'en' ? currentSlide.subtitleEn : currentSlide.subtitleId}
                </h2>
              </div>
              <div className={cn('text-xs tabular-nums shrink-0', mutedText)}>
                1 USD = Rp {props.exchangeRate.toLocaleString('id-ID')}
              </div>
            </div>
          )}

          {/* SLIDE 1: COVER */}
          {currentSlide.id === 'cover' && (
            <section className="py-6 sm:py-12 lg:py-14 flex flex-col justify-between gap-10">
              <div className="space-y-6 max-w-4xl">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-2xl bg-white shadow-lg flex items-center justify-center p-2">
                    <img
                      src="/assets/aistudio/image_adf18c6a.png"
                      alt={props.companyName}
                      className="h-full w-auto object-contain"
                    />
                  </div>
                  <div>
                    <div className={cn('text-xs font-bold uppercase tracking-[0.2em]', goldText)}>
                      {tr('Presentasi Pemegang Saham & Investor', 'Shareholder & Investor Briefing')}
                    </div>
                    <div className={cn('text-sm sm:text-base font-semibold', dark ? 'text-slate-200' : 'text-slate-700')}>
                      {props.companyName}
                    </div>
                  </div>
                </div>

                <h1 className={cn('text-3xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.08]', headingText)}>
                  {tr('Laporan Kinerja Keuangan & Strategis', 'Financial & Strategic Performance Review')}
                </h1>

                <div className="h-1 w-24 rounded-full bg-[#D9AA32]" />

                <p className={cn('text-sm sm:text-lg max-w-2xl leading-relaxed', dark ? 'text-slate-300' : 'text-slate-600')}>
                  {props.tagline ||
                    tr(
                      'Ringkasan menyeluruh profitabilitas, likuiditas, pipeline komersial, serta ketahanan operasional untuk pengambilan keputusan strategis.',
                      'Comprehensive view of profitability, liquidity, commercial pipeline, and operational resilience for strategic decisions.'
                    )}
                </p>

                <div className={cn('flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm', mutedText)}>
                  <span>
                    <strong className={headingText}>{tr('Periode:', 'Period:')}</strong> {props.periodLabel}
                  </span>
                  <span>·</span>
                  <span>
                    <strong className={headingText}>{tr('Tanggal:', 'Date:')}</strong> {formattedDate}
                  </span>
                  {props.presenterName && (
                    <>
                      <span>·</span>
                      <span>
                        <strong className={headingText}>{props.presenterName}</strong>
                        {props.presenterRole ? ` (${props.presenterRole})` : ''}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Cover Hero Preview Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {[
                  {
                    label: tr('Pendapatan Usaha', 'Total Revenue'),
                    value: formatCompactIdrDeck(props.revenueIdr),
                    sub: `${tr('Margin kotor', 'Gross margin')} ${ratios.grossMarginPct.toFixed(1)}%`,
                  },
                  {
                    label: tr('Laba Bersih', 'Net Income'),
                    value: formatCompactIdrDeck(props.netIncomeIdr),
                    sub: `${tr('Margin bersih', 'Net margin')} ${ratios.netMarginPct.toFixed(1)}%`,
                  },
                  {
                    label: tr('Kas & Bank', 'Cash & Bank'),
                    value: formatCompactIdrDeck(props.cashAndBankIdr),
                    sub:
                      ratios.cashToApRatio !== null
                        ? `${ratios.cashToApRatio.toFixed(1)}× ${tr('menutup hutang aktif', 'open AP coverage')}`
                        : tr('Tanpa hutang aktif', 'Zero open payables'),
                  },
                ].map((kpi) => (
                  <div key={kpi.label} className={cn('rounded-2xl border p-5 sm:p-6', cardSurface)}>
                    <div className={cn('text-xs font-medium uppercase tracking-wider', mutedText)}>
                      {kpi.label}
                    </div>
                    <div className={cn('mt-2 text-2xl sm:text-3xl font-bold tabular-nums tracking-tight', headingText)}>
                      {kpi.value}
                    </div>
                    <div className={cn('mt-1 text-xs font-medium', goldText)}>{kpi.sub}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* SLIDE 2: FINANCIAL HIGHLIGHTS */}
          {currentSlide.id === 'financials' && (
            <section className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  {
                    label: tr('Pendapatan Usaha', 'Total Revenue'),
                    value: formatCompactIdrDeck(props.revenueIdr),
                    exact: formatCurrency(props.revenueIdr, 'IDR'),
                    trend: props.kpiTrends.rev,
                    accent: 'bg-blue-500',
                  },
                  {
                    label: tr('Laba Kotor', 'Gross Profit'),
                    value: formatCompactIdrDeck(props.grossProfitIdr),
                    exact: `${tr('Margin', 'Margin')} ${ratios.grossMarginPct.toFixed(1)}%`,
                    trend: props.kpiTrends.gp,
                    accent: 'bg-[#D9AA32]',
                  },
                  {
                    label: tr('Laba Bersih', 'Net Income'),
                    value: formatCompactIdrDeck(props.netIncomeIdr),
                    exact: `${tr('Margin', 'Margin')} ${ratios.netMarginPct.toFixed(1)}%`,
                    trend: props.kpiTrends.ni,
                    accent: props.netIncomeIdr >= 0 ? 'bg-emerald-500' : 'bg-rose-500',
                  },
                  {
                    label: tr('Kas & Bank', 'Cash & Bank'),
                    value: formatCompactIdrDeck(props.cashAndBankIdr),
                    exact: `${tr('NWC', 'NWC')} ${formatCompactIdrDeck(ratios.netWorkingCapitalIdr)}`,
                    trend: null,
                    accent: 'bg-sky-500',
                  },
                ].map((card) => (
                  <div key={card.label} className={cn('rounded-2xl border p-5 sm:p-6 space-y-3', cardSurface)}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn('text-xs font-semibold uppercase tracking-wider', mutedText)}>
                        {card.label}
                      </span>
                      <span className={cn('h-2 w-2 rounded-full shrink-0', card.accent)} />
                    </div>
                    <div className={cn('text-2xl sm:text-3xl font-bold tabular-nums tracking-tight', headingText)}>
                      {card.value}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn('text-xs tabular-nums', mutedText)}>{card.exact}</span>
                      {card.trend && <TrendPill trend={card.trend} dark={dark} />}
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-3">
                <div className={cn('text-xs font-bold uppercase tracking-[0.16em]', goldText)}>
                  {tr('Intisari Eksekutif Otomatis', 'Automated Executive Takeaways')}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {takeaways.map((t) => (
                    <InsightBadge key={t.titleId} item={t} lang={lang} dark={dark} />
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* SLIDE 3: GROWTH & PROFITABILITY */}
          {currentSlide.id === 'growth' && (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className={cn('lg:col-span-8 rounded-2xl border p-5 sm:p-6 flex flex-col', cardSurface)}>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <div className={cn('text-sm font-bold', headingText)}>
                      {chartTab === 'pnl'
                        ? tr('Tren 6 Bulan: Omzet, Laba Kotor & Laba Bersih', '6-Month Trend: Revenue, Gross & Net Profit')
                        : tr('Perbandingan Volume PO vs SO (6 Bulan)', 'PO vs SO Volume (6 Months)')}
                    </div>
                    <div className={cn('text-xs', mutedText)}>
                      {tr('Nilai dalam Rupiah (IDR)', 'Values in Indonesian Rupiah (IDR)')}
                    </div>
                  </div>
                  <div className={cn('inline-flex rounded-lg border p-0.5', dark ? 'border-white/15 bg-white/5' : 'border-slate-200 bg-slate-100')}>
                    {(
                      [
                        { id: 'pnl', label: tr('Omzet & Laba', 'P&L') },
                        { id: 'trade', label: 'PO vs SO' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setChartTab(opt.id)}
                        className={cn(
                          'px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer',
                          chartTab === opt.id
                            ? 'bg-[#D9AA32] text-[#0B1B3A]'
                            : dark
                            ? 'text-slate-300 hover:text-white'
                            : 'text-slate-600 hover:text-[#0B1B3A]'
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="h-[260px] sm:h-[320px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    {chartTab === 'pnl' ? (
                      <AreaChart data={props.pnlSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="deckRevGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.38} />
                            <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                          </linearGradient>
                          <linearGradient id="deckGpGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#D9AA32" stopOpacity={0.32} />
                            <stop offset="95%" stopColor="#D9AA32" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                        <XAxis dataKey="displayLabel" stroke={tickColor} fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis stroke={tickColor} fontSize={11} tickLine={false} axisLine={false} tickFormatter={formatAxisIdr} width={54} />
                        <Tooltip contentStyle={tooltipStyle} formatter={(val) => formatCurrency(Number(val) || 0, 'IDR')} />
                        <Area type="monotone" dataKey="revenueIdr" name={tr('Pendapatan', 'Revenue')} stroke="#3B82F6" strokeWidth={2.5} fill="url(#deckRevGrad)" />
                        <Area type="monotone" dataKey="grossProfitIdr" name={tr('Laba Kotor', 'Gross Profit')} stroke="#D9AA32" strokeWidth={2.5} fill="url(#deckGpGrad)" />
                        <Area type="monotone" dataKey="netIncomeIdr" name={tr('Laba Bersih', 'Net Income')} stroke="#10B981" strokeWidth={2.2} fill="transparent" />
                      </AreaChart>
                    ) : (
                      <BarChart data={props.tradeSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                        <XAxis dataKey="label" stroke={tickColor} fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis stroke={tickColor} fontSize={11} tickLine={false} axisLine={false} tickFormatter={formatAxisIdr} width={54} />
                        <Tooltip contentStyle={tooltipStyle} formatter={(val) => formatCurrency(Number(val) || 0, 'IDR')} />
                        <Bar dataKey="soTotalIdr" name="Sales Order" fill="#3B82F6" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="poTotalIdr" name="Purchase Order" fill="#D9AA32" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Right Column: P&L Breakdown */}
              <div className={cn('lg:col-span-4 rounded-2xl border p-5 sm:p-6 flex flex-col justify-between gap-5', cardSurface)}>
                <div className="space-y-4">
                  <div className={cn('text-sm font-bold', headingText)}>
                    {tr('Struktur Laba Rugi', 'P&L Breakdown')}
                  </div>
                  {[
                    { label: tr('Pendapatan', 'Revenue'), val: props.revenueIdr, pct: 100, color: 'bg-blue-500' },
                    {
                      label: tr('HPP (COGS)', 'Cost of Goods'),
                      val: props.cogsIdr,
                      pct: props.revenueIdr > 0 ? Math.min(100, (props.cogsIdr / props.revenueIdr) * 100) : 0,
                      color: 'bg-slate-400',
                    },
                    {
                      label: tr('Laba Kotor', 'Gross Profit'),
                      val: props.grossProfitIdr,
                      pct: Math.max(0, Math.min(100, ratios.grossMarginPct)),
                      color: 'bg-[#D9AA32]',
                    },
                    {
                      label: tr('Beban Operasional', 'OpEx'),
                      val: props.expensesIdr,
                      pct: props.revenueIdr > 0 ? Math.min(100, (props.expensesIdr / props.revenueIdr) * 100) : 0,
                      color: 'bg-rose-400',
                    },
                    {
                      label: tr('Laba Bersih', 'Net Income'),
                      val: props.netIncomeIdr,
                      pct: Math.max(0, Math.min(100, ratios.netMarginPct)),
                      color: props.netIncomeIdr >= 0 ? 'bg-emerald-500' : 'bg-rose-500',
                    },
                  ].map((row) => (
                    <div key={row.label} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs sm:text-[13px]">
                        <span className={mutedText}>{row.label}</span>
                        <span className={cn('font-bold tabular-nums', headingText)}>
                          {formatCompactIdrDeck(row.val)}
                        </span>
                      </div>
                      <div className={cn('h-2 rounded-full overflow-hidden', dark ? 'bg-white/10' : 'bg-slate-200')}>
                        <div
                          className={cn('h-full rounded-full transition-all', row.color)}
                          style={{ width: `${Math.max(2, row.pct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className={cn('rounded-xl p-3.5 text-xs', dark ? 'bg-white/5 text-slate-300' : 'bg-slate-50 text-slate-600')}>
                  {tr('Margin Kotor:', 'Gross Margin:')}{' '}
                  <strong className={headingText}>{ratios.grossMarginPct.toFixed(1)}%</strong> ·{' '}
                  {tr('Margin Bersih:', 'Net Margin:')}{' '}
                  <strong className={headingText}>{ratios.netMarginPct.toFixed(1)}%</strong>
                </div>
              </div>
            </section>
          )}

          {/* SLIDE 4: BALANCE SHEET & LIQUIDITY */}
          {currentSlide.id === 'balance_liquidity' && (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              <div className={cn('lg:col-span-5 rounded-2xl border p-5 sm:p-6 flex flex-col justify-between gap-5', cardSurface)}>
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className={cn('text-sm font-bold', headingText)}>
                      {tr('Ringkasan Neraca', 'Balance Sheet Snapshot')}
                    </div>
                    <span
                      className={cn(
                        'px-2 py-0.5 rounded-full text-[11px] font-bold',
                        props.isBalanced
                          ? dark
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-500/20 text-rose-300'
                      )}
                    >
                      {props.isBalanced ? tr('Seimbang', 'Balanced') : tr('Cek Jurnal', 'Check')}
                    </span>
                  </div>

                  <div className="space-y-3">
                    {[
                      { label: tr('Total Aset', 'Total Assets'), val: props.totalAssetsIdr, highlight: true },
                      { label: tr('Total Liabilitas', 'Total Liabilities'), val: props.totalLiabilitiesIdr },
                      { label: tr('Total Ekuitas', 'Total Equity'), val: props.totalEquityIdr },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className={cn(
                          'flex items-center justify-between gap-3 rounded-xl px-4 py-3.5',
                          row.highlight
                            ? dark
                              ? 'bg-blue-500/15 border border-blue-400/25'
                              : 'bg-blue-50 border border-blue-200'
                            : dark
                            ? 'bg-white/5'
                            : 'bg-slate-50'
                        )}
                      >
                        <span className={cn('text-sm font-medium', mutedText)}>{row.label}</span>
                        <span className={cn('text-lg sm:text-xl font-bold tabular-nums', headingText)}>
                          {formatCompactIdrDeck(row.val)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 pt-2">
                  {[
                    {
                      label: tr('Current Ratio', 'Current Ratio'),
                      val: ratios.currentRatio !== null ? `${ratios.currentRatio.toFixed(1)}×` : '—',
                    },
                    {
                      label: tr('Kas / AP', 'Cash / AP'),
                      val: ratios.cashToApRatio !== null ? `${ratios.cashToApRatio.toFixed(1)}×` : '—',
                    },
                    {
                      label: tr('Debt / Equity', 'Debt / Equity'),
                      val: ratios.debtToEquityRatio !== null ? `${ratios.debtToEquityRatio.toFixed(2)}×` : '—',
                    },
                  ].map((m) => (
                    <div key={m.label} className={cn('rounded-xl p-3 text-center', dark ? 'bg-white/5' : 'bg-slate-50')}>
                      <div className={cn('text-[11px] font-medium', mutedText)}>{m.label}</div>
                      <div className={cn('mt-1 text-base sm:text-lg font-bold tabular-nums', goldText)}>
                        {m.val}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className={cn('lg:col-span-7 rounded-2xl border p-5 sm:p-6 flex flex-col justify-between gap-4', cardSurface)}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <div className={cn('text-sm font-bold', headingText)}>
                      {tr('Komposisi Modal Kerja Bersih (NWC)', 'Net Working Capital Breakdown')}
                    </div>
                    <div className={cn('text-xs', mutedText)}>
                      {tr('Kas + Piutang + Nilai Stok − Hutang Usaha', 'Cash + AR + Inventory − AP')}
                    </div>
                  </div>
                  <div className={cn('text-2xl sm:text-3xl font-bold tabular-nums', goldText)}>
                    {formatCompactIdrDeck(ratios.netWorkingCapitalIdr)}
                  </div>
                </div>

                <div className="h-[240px] sm:h-[280px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={nwcChartData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                      <XAxis dataKey="name" stroke={tickColor} fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis stroke={tickColor} fontSize={11} tickLine={false} axisLine={false} tickFormatter={formatAxisIdr} width={54} />
                      <Tooltip contentStyle={tooltipStyle} formatter={(val) => formatCurrency(Number(val) || 0, 'IDR')} />
                      <Bar dataKey="value" radius={[8, 8, 4, 4]}>
                        {nwcChartData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>
          )}

          {/* SLIDE 5: COMMERCIAL PIPELINE & TOP ACCOUNTS */}
          {currentSlide.id === 'commercial' && (
            <section className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: tr('Pipeline CRM Terbuka', 'Open CRM Pipeline'), val: formatCompactIdrDeck(props.crmOpenPipelineIdr) },
                  { label: tr('Weighted Pipeline', 'Weighted Pipeline'), val: formatCompactIdrDeck(props.crmWeightedPipelineIdr) },
                  { label: tr('Deal Aktif', 'Active Deals'), val: String(props.crmActiveDealsCount) },
                  { label: tr('Win Rate CRM', 'CRM Win Rate'), val: `${props.crmWinRatePct.toFixed(1)}%` },
                ].map((k) => (
                  <div key={k.label} className={cn('rounded-2xl border p-4 sm:p-5', cardSurface)}>
                    <div className={cn('text-xs font-medium uppercase tracking-wider', mutedText)}>{k.label}</div>
                    <div className={cn('mt-1.5 text-xl sm:text-2xl font-bold tabular-nums', headingText)}>{k.val}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {[
                  {
                    title: tr('Top 5 Pelanggan', 'Top 5 Customers'),
                    note: `${tr('Konsentrasi Top 3:', 'Top-3 concentration:')} ${ratios.top3ConcentrationPct.toFixed(1)}%`,
                    items: props.topCustomers.slice(0, 5),
                    barColor: 'bg-blue-500',
                  },
                  {
                    title: tr('Nilai Stok per Kategori', 'Stock Value by Category'),
                    note: tr('Distribusi aset persediaan', 'Inventory asset distribution'),
                    items: props.topProducts.slice(0, 5),
                    barColor: 'bg-[#D9AA32]',
                  },
                ].map((panel) => (
                  <div key={panel.title} className={cn('rounded-2xl border p-5 sm:p-6 space-y-4', cardSurface)}>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className={cn('text-sm font-bold', headingText)}>{panel.title}</h3>
                      <span className={cn('text-xs tabular-nums', mutedText)}>{panel.note}</span>
                    </div>
                    {panel.items.length === 0 ? (
                      <p className={cn('text-xs py-6 text-center', mutedText)}>
                        {tr('Belum ada data pada periode ini.', 'No data recorded for this period.')}
                      </p>
                    ) : (
                      <div className="space-y-3.5">
                        {panel.items.map((item, idx) => (
                          <div key={`${item.label}-${idx}`} className="space-y-1">
                            <div className="flex items-center justify-between gap-3 text-xs sm:text-[13px]">
                              <span className={cn('truncate font-medium', headingText)}>
                                {idx + 1}. {item.label}
                              </span>
                              <span className={cn('tabular-nums font-bold shrink-0', headingText)}>
                                {formatCompactIdrDeck(item.valueIdr)}
                                <span className={cn('ml-1.5 font-normal text-[11px]', mutedText)}>
                                  {item.sharePercent.toFixed(0)}%
                                </span>
                              </span>
                            </div>
                            <div className={cn('h-2 rounded-full overflow-hidden', dark ? 'bg-white/10' : 'bg-slate-200')}>
                              <div
                                className={cn('h-full rounded-full', panel.barColor)}
                                style={{ width: `${Math.max(4, Math.min(100, item.sharePercent))}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* SLIDE 6: OPERATIONS & SUPPLY CHAIN */}
          {currentSlide.id === 'operations' && (
            <section className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: tr('SKU Aktif', 'Active SKUs'), val: String(props.productCount), sub: `${props.customerCount} ${tr('customer', 'customers')}` },
                  { label: tr('Gudang Aktif', 'Warehouses'), val: String(props.warehouseCount), sub: tr('Multi-lokasi', 'Multi-location') },
                  { label: tr('SO Berjalan', 'Open SO'), val: String(props.outstandingSoCount), sub: formatCompactIdrDeck(props.outstandingSoValueIdr) },
                  { label: tr('PO Berjalan', 'Open PO'), val: String(props.outstandingPoCount), sub: formatCompactIdrDeck(props.outstandingPoValueIdr) },
                ].map((k) => (
                  <div key={k.label} className={cn('rounded-2xl border p-4 sm:p-5', cardSurface)}>
                    <div className={cn('text-xs font-medium uppercase tracking-wider', mutedText)}>{k.label}</div>
                    <div className={cn('mt-1.5 text-2xl sm:text-3xl font-bold tabular-nums', headingText)}>{k.val}</div>
                    <div className={cn('mt-0.5 text-xs tabular-nums', goldText)}>{k.sub}</div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* AR / AP Aging Health */}
                <div className={cn('rounded-2xl border p-5 sm:p-6 space-y-5', cardSurface)}>
                  <div className={cn('text-sm font-bold', headingText)}>
                    {tr('Kesehatan Aging Piutang & Hutang', 'AR & AP Aging Health')}
                  </div>
                  {[
                    {
                      label: tr('Piutang Usaha (AR)', 'Accounts Receivable (AR)'),
                      current: props.arCurrentIdr,
                      overdue: props.arOverdueIdr,
                    },
                    {
                      label: tr('Hutang Usaha (AP)', 'Accounts Payable (AP)'),
                      current: props.apCurrentIdr,
                      overdue: props.apOverdueIdr,
                    },
                  ].map((row) => {
                    const total = row.current + row.overdue;
                    const overduePct = total > 0 ? (row.overdue / total) * 100 : 0;
                    return (
                      <div key={row.label} className="space-y-2">
                        <div className="flex items-center justify-between text-xs sm:text-sm">
                          <span className={cn('font-semibold', headingText)}>{row.label}</span>
                          <span className={cn('font-bold tabular-nums', headingText)}>
                            {formatCompactIdrDeck(total)}
                          </span>
                        </div>
                        <div className={cn('h-3.5 rounded-full overflow-hidden flex', dark ? 'bg-white/10' : 'bg-slate-200')}>
                          <div className="bg-emerald-500 h-full" style={{ width: `${100 - overduePct}%` }} />
                          <div className="bg-rose-500 h-full" style={{ width: `${overduePct}%` }} />
                        </div>
                        <div className={cn('flex items-center justify-between text-xs tabular-nums', mutedText)}>
                          <span>{tr('Lancar:', 'Current:')} {formatCompactIdrDeck(row.current)}</span>
                          <span className={row.overdue > 0 ? 'text-rose-400 font-semibold' : undefined}>
                            {tr('Jatuh Tempo:', 'Overdue:')} {formatCompactIdrDeck(row.overdue)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Top 5 Suppliers */}
                <div className={cn('rounded-2xl border p-5 sm:p-6 space-y-4', cardSurface)}>
                  <div className={cn('text-sm font-bold flex items-center gap-2', headingText)}>
                    <Boxes className={cn('h-4 w-4', goldText)} />
                    <span>{tr('Top 5 Supplier Utama', 'Top 5 Key Suppliers')}</span>
                  </div>
                  {props.topSuppliers.length === 0 ? (
                    <p className={cn('text-xs py-6 text-center', mutedText)}>
                      {tr('Belum ada data pembelian pada periode ini.', 'No supplier spend recorded yet.')}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {props.topSuppliers.slice(0, 5).map((sup, i) => (
                        <div key={`${sup.label}-${i}`} className="flex items-center justify-between gap-3 text-xs sm:text-[13px]">
                          <span className={cn('truncate', headingText)}>
                            {i + 1}. {sup.label}
                          </span>
                          <span className={cn('tabular-nums font-bold shrink-0', headingText)}>
                            {formatCompactIdrDeck(sup.valueIdr)}{' '}
                            <span className={cn('font-normal text-[11px]', mutedText)}>
                              ({sup.sharePercent.toFixed(0)}%)
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* SLIDE 7: GOVERNANCE & WATCHLIST */}
          {currentSlide.id === 'governance' && (
            <section className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  {
                    label: tr('Faktur Jatuh Tempo', 'Overdue Invoices'),
                    val: String(props.overdueInvoicesCount),
                    sub: formatCompactIdrDeck(props.overdueInvoicesTotalIdr),
                    status: props.overdueInvoicesCount > 0 ? 'alert' : 'ok',
                  },
                  {
                    label: tr('Stok Kritis / Habis', 'Low / Out-of-Stock'),
                    val: String(props.lowStockCount),
                    sub: `${props.outOfStockCount} ${tr('habis total', 'out of stock')}`,
                    status: props.outOfStockCount > 0 ? 'alert' : props.lowStockCount > 0 ? 'warn' : 'ok',
                  },
                  {
                    label: tr('Antrian Approval', 'Pending Approvals'),
                    val: String(props.pendingApprovalCount),
                    sub: tr('Menunggu keputusan', 'Awaiting review'),
                    status: props.pendingApprovalCount > 0 ? 'warn' : 'ok',
                  },
                  {
                    label: tr('Buyer Tidak Aktif', 'Dormant Buyers'),
                    val: String(props.dormantBuyerCount),
                    sub: tr('> 45 hari tanpa order', '> 45 days inactive'),
                    status: props.dormantBuyerCount > 0 ? 'warn' : 'ok',
                  },
                ].map((w) => (
                  <div key={w.label} className={cn('rounded-2xl border p-5 space-y-2', cardSurface)}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn('text-xs font-medium', mutedText)}>{w.label}</span>
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-full text-[10.5px] font-bold',
                          w.status === 'alert'
                            ? 'bg-rose-500/20 text-rose-400'
                            : w.status === 'warn'
                            ? 'bg-amber-400/20 text-amber-400'
                            : 'bg-emerald-500/20 text-emerald-400'
                        )}
                      >
                        {w.status === 'alert'
                          ? tr('Prioritas', 'Priority')
                          : w.status === 'warn'
                          ? tr('Perhatian', 'Watch')
                          : tr('Aman', 'Clear')}
                      </span>
                    </div>
                    <div className={cn('text-3xl font-bold tabular-nums', headingText)}>{w.val}</div>
                    <div className={cn('text-xs tabular-nums', mutedText)}>{w.sub}</div>
                  </div>
                ))}
              </div>

              <div className="space-y-3">
                <div className={cn('text-xs font-bold uppercase tracking-[0.16em]', goldText)}>
                  {tr('Prioritas Tindak Lanjut Manajemen', 'Recommended Management Actions')}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {priorities.map((p) => (
                    <InsightBadge key={p.titleId} item={p} lang={lang} dark={dark} />
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* SLIDE 8: CLOSING & Q&A */}
          {currentSlide.id === 'closing' && (
            <section className="py-4 sm:py-16 text-center flex flex-col items-center gap-5 sm:gap-8 max-w-3xl mx-auto">
              <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-2xl bg-white shadow-lg flex items-center justify-center p-2">
                <img
                  src="/assets/aistudio/image_adf18c6a.png"
                  alt={props.companyName}
                  className="h-full w-auto object-contain"
                />
              </div>

              <div className="space-y-2 sm:space-y-3">
                <div className={cn('text-[11px] sm:text-xs font-bold uppercase tracking-[0.22em]', goldText)}>
                  {tr('Terima Kasih · Sesi Diskusi & Q&A', 'Thank You · Discussion & Q&A')}
                </div>
                <h2 className={cn('text-2xl sm:text-5xl font-bold tracking-tight', headingText)}>
                  {tr('Pertanyaan & Arahan Strategis?', 'Questions & Strategic Direction?')}
                </h2>
                <p className={cn('text-xs sm:text-base max-w-xl mx-auto leading-relaxed', dark ? 'text-slate-300' : 'text-slate-600')}>
                  {props.companyName} — {tr('seluruh angka ditarik langsung secara real-time dari sistem ERP.', 'all figures reflect live real-time ERP data.')}
                </p>
              </div>

              <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3.5">
                {[
                  { label: tr('Laba Bersih', 'Net Income'), val: formatCompactIdrDeck(props.netIncomeIdr) },
                  { label: tr('Modal Kerja Bersih', 'Net Working Capital'), val: formatCompactIdrDeck(ratios.netWorkingCapitalIdr) },
                  { label: tr('Pipeline CRM', 'CRM Pipeline'), val: formatCompactIdrDeck(props.crmOpenPipelineIdr) },
                ].map((k) => (
                  <div key={k.label} className={cn('rounded-2xl border p-3 sm:p-4 flex sm:block items-center justify-between gap-3', cardSurface)}>
                    <div className={cn('text-xs', mutedText)}>{k.label}</div>
                    <div className={cn('sm:mt-1 text-lg sm:text-xl font-bold tabular-nums', headingText)}>{k.val}</div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSlideIndex(0)}
                  className={cn(
                    'min-h-[42px] px-4 rounded-xl border text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer',
                    dark
                      ? 'border-white/20 bg-white/5 text-white hover:bg-white/10'
                      : 'border-slate-300 bg-white text-[#0B1B3A] hover:bg-slate-50'
                  )}
                >
                  <RotateCcw className="h-4 w-4" />
                  {tr('Kembali ke Slide 1', 'Restart Deck')}
                </button>
                <button
                  type="button"
                  onClick={onPrintBriefing}
                  className="min-h-[42px] px-5 rounded-xl bg-[#D9AA32] text-[#0B1B3A] hover:bg-[#c89b26] text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  {tr('Cetak / Export PDF', 'Print / Export PDF')}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className={cn(
                    'min-h-[42px] px-4 rounded-xl text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer',
                    dark
                      ? 'bg-blue-600 text-white hover:bg-blue-500'
                      : 'bg-[#0B1B3A] text-white hover:bg-[#13284F]'
                  )}
                >
                  {tr('Kembali ke Dashboard', 'Back to Dashboard')}
                </button>
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Slide Overview Grid Modal (G) */}
      {overviewOpen && (
        <div
          className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-sm p-4 sm:p-8 flex items-center justify-center overflow-y-auto"
          onClick={() => setOverviewOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'w-full max-w-4xl rounded-2xl border p-5 sm:p-6 space-y-4 shadow-2xl',
              dark ? 'bg-[#0D1526] border-white/15 text-white' : 'bg-white border-slate-200 text-[#0B1B3A]'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold">{tr('Pilih Slide Presentasi', 'Jump to Slide')}</h3>
              <button
                type="button"
                onClick={() => setOverviewOpen(false)}
                className="h-8 w-8 rounded-lg inline-flex items-center justify-center hover:bg-white/10 cursor-pointer"
                aria-label={tr('Tutup daftar slide', 'Close slide overview')}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {EXECUTIVE_DECK_SLIDES.map((slide, idx) => {
                const active = idx === slideIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => {
                      setSlideIndex(idx);
                      setOverviewOpen(false);
                    }}
                    className={cn(
                      'text-left rounded-xl border p-3.5 transition-all cursor-pointer space-y-1.5',
                      active
                        ? 'border-[#D9AA32] bg-[#D9AA32]/15 ring-1 ring-[#D9AA32]'
                        : dark
                        ? 'border-white/10 bg-white/[0.03] hover:bg-white/[0.08]'
                        : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                    )}
                  >
                    <div className={cn('text-[11px] font-bold tabular-nums', goldText)}>
                      {tr('Slide', 'Slide')} {String(slide.number).padStart(2, '0')}
                    </div>
                    <div className={cn('text-sm font-bold leading-snug', headingText)}>
                      {lang === 'en' ? slide.titleEn : slide.titleId}
                    </div>
                    <div className={cn('text-[11px] line-clamp-2', mutedText)}>
                      {lang === 'en' ? slide.subtitleEn : slide.subtitleId}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Sleek Bottom Presenter Controls */}
      <footer
        className={cn(
          'relative z-10 h-16 px-4 sm:px-6 border-t flex items-center justify-between gap-3 shrink-0 backdrop-blur-md',
          dark ? 'border-white/10 bg-[#060B16]/85' : 'border-slate-200 bg-white/90'
        )}
      >
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={goPrev}
            disabled={slideIndex === 0}
            className={cn(
              'h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer',
              dark
                ? 'border-white/15 bg-white/5 text-white hover:bg-white/10'
                : 'border-slate-200 bg-white text-[#0B1B3A] hover:bg-slate-50'
            )}
          >
            <ChevronLeft className="h-4 w-4 sm:hidden" />
            <ArrowLeft className="h-3.5 w-3.5 hidden sm:inline" />
            <span className="hidden sm:inline">{tr('Sebelumnya', 'Previous')}</span>
          </button>
          <span className={cn('text-xs font-bold tabular-nums px-1', headingText)}>
            {String(slideIndex + 1).padStart(2, '0')} / {String(totalSlides).padStart(2, '0')}
          </span>
        </div>

        {/* Clickable Slide Dot Progress Track */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {EXECUTIVE_DECK_SLIDES.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSlideIndex(idx)}
              title={`${s.number}. ${lang === 'en' ? s.titleEn : s.titleId}`}
              aria-label={`${tr('Ke slide', 'Go to slide')} ${s.number}: ${lang === 'en' ? s.titleEn : s.titleId}`}
              className={cn(
                'h-2 rounded-full transition-all cursor-pointer shrink-0',
                idx === slideIndex
                  ? 'w-7 bg-[#D9AA32]'
                  : idx < slideIndex
                  ? dark
                    ? 'w-2.5 bg-blue-500/70 hover:bg-blue-400'
                    : 'w-2.5 bg-[#1B5E99]/60 hover:bg-[#1B5E99]'
                  : dark
                  ? 'w-2.5 bg-white/20 hover:bg-white/40'
                  : 'w-2.5 bg-slate-300 hover:bg-slate-400'
              )}
            />
          ))}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className={cn('hidden lg:inline text-[11px]', mutedText)}>
            ← / → · G {tr('Slide', 'Slides')} · Esc {tr('Keluar', 'Exit')}
          </span>
          <button
            type="button"
            onClick={goNext}
            disabled={slideIndex === totalSlides - 1}
            className="h-9 px-3.5 rounded-lg bg-[#D9AA32] hover:bg-[#c89b26] text-[#0B1B3A] text-xs font-bold inline-flex items-center gap-1.5 transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="hidden sm:inline">{tr('Berikutnya', 'Next')}</span>
            <ArrowRight className="h-3.5 w-3.5 hidden sm:inline" />
            <ChevronRight className="h-4 w-4 sm:hidden" />
          </button>
        </div>
      </footer>
    </div>
  );
}
