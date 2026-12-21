import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeckActionPriorities,
  buildDeckExecutiveTakeaways,
  computeDeckRatios,
  EXECUTIVE_DECK_SLIDES,
  formatCompactIdrDeck,
  type DeckFinancialInputs,
} from './presentationDeck';

const BASE_INPUT: DeckFinancialInputs = {
  revenueIdr: 200_000_000,
  grossProfitIdr: 60_000_000,
  netIncomeIdr: 24_000_000,
  cashAndBankIdr: 300_000_000,
  totalArIdr: 80_000_000,
  totalApIdr: 100_000_000,
  totalStockValueIdr: 120_000_000,
  totalAssetsIdr: 500_000_000,
  totalLiabilitiesIdr: 100_000_000,
  totalEquityIdr: 400_000_000,
  topCustomerShares: [
    { label: 'PT Alpha', valueIdr: 100_000_000 },
    { label: 'PT Beta', valueIdr: 50_000_000 },
    { label: 'PT Gamma', valueIdr: 30_000_000 },
    { label: 'PT Delta', valueIdr: 20_000_000 },
  ],
  overdueInvoicesCount: 2,
  overdueInvoicesTotalIdr: 45_000_000,
  lowStockCount: 3,
  outOfStockCount: 1,
  pendingApprovalCount: 2,
  dormantBuyerCount: 4,
  crmOpenPipelineIdr: 250_000_000,
  crmWinRatePct: 37.5,
};

test('EXECUTIVE_DECK_SLIDES contains 8 sequential investor briefing slides', () => {
  assert.equal(EXECUTIVE_DECK_SLIDES.length, 8);
  assert.equal(EXECUTIVE_DECK_SLIDES[0].id, 'cover');
  assert.equal(EXECUTIVE_DECK_SLIDES[7].id, 'closing');
  EXECUTIVE_DECK_SLIDES.forEach((s, idx) => {
    assert.equal(s.number, idx + 1);
  });
});

test('computeDeckRatios computes margins, liquidity ratios, NWC, and top-3 concentration safely', () => {
  const r = computeDeckRatios(BASE_INPUT);
  assert.equal(r.grossMarginPct, 30);
  assert.equal(r.netMarginPct, 12);
  assert.equal(r.cashToApRatio, 3);
  assert.equal(r.currentRatio, 5);
  assert.equal(r.debtToEquityRatio, 0.25);
  assert.equal(r.netWorkingCapitalIdr, 400_000_000);
  assert.equal(r.top3ConcentrationPct, 90);

  const zero = computeDeckRatios({
    ...BASE_INPUT,
    revenueIdr: 0,
    totalApIdr: 0,
    totalEquityIdr: 0,
    topCustomerShares: [],
  });
  assert.equal(zero.grossMarginPct, 0);
  assert.equal(zero.netMarginPct, 0);
  assert.equal(zero.cashToApRatio, null);
  assert.equal(zero.currentRatio, null);
  assert.equal(zero.debtToEquityRatio, null);
  assert.equal(zero.top3ConcentrationPct, 0);
});

test('buildDeckExecutiveTakeaways and buildDeckActionPriorities generate data-driven boardroom insights', () => {
  const ratios = computeDeckRatios(BASE_INPUT);
  const takeaways = buildDeckExecutiveTakeaways(BASE_INPUT, ratios);
  assert.equal(takeaways.length, 3);
  assert.equal(takeaways[0].tone, 'positive');
  assert.equal(takeaways[1].tone, 'positive');
  assert.equal(takeaways[2].tone, 'positive');

  const actions = buildDeckActionPriorities(BASE_INPUT);
  assert.equal(actions.length, 3);
  assert.equal(actions[0].tone, 'alert');
  assert.match(actions[0].titleId, /2 Faktur/);

  const healthy = buildDeckActionPriorities({
    ...BASE_INPUT,
    overdueInvoicesCount: 0,
    overdueInvoicesTotalIdr: 0,
    lowStockCount: 0,
    outOfStockCount: 0,
    pendingApprovalCount: 0,
    dormantBuyerCount: 0,
  });
  assert.equal(healthy.length, 1);
  assert.equal(healthy[0].tone, 'positive');
});

test('formatCompactIdrDeck formats Indonesian currency scales cleanly', () => {
  assert.equal(formatCompactIdrDeck(1_500_000_000_000), 'Rp 1.50 T');
  assert.equal(formatCompactIdrDeck(2_450_000_000), 'Rp 2.45 M');
  assert.equal(formatCompactIdrDeck(122_700_000), 'Rp 122.7 Jt');
  assert.equal(formatCompactIdrDeck(-15_500_000), '-Rp 15.5 Jt');
});
