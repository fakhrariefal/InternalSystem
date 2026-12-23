import type { PurchaseRequisition } from '../../../models/enterpriseProTypes';
import type { GoodsReturn, PurchaseOrder, Supplier, VendorRfq } from '../../../models/types';

export interface VendorScorecard {
  supplierId: string;
  supplierName: string;
  supplierCode: string;
  poCount: number;
  receivedPoCount: number;
  onTimeDeliveryPct: number;
  qualityAcceptancePct: number;
  priceCompetitivenessPct: number;
  compositeScore: number;
  grade: 'A' | 'B' | 'C' | 'D';
  returnedQty: number;
  orderedQty: number;
}

/**
 * Evaluates supplier performance objectively across On-Time Delivery, Quality Rejection, and RFQ Price Competitiveness.
 */
export function computeVendorScorecards(params: {
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  goodsReturns: GoodsReturn[];
  vendorRfqs: VendorRfq[];
}): VendorScorecard[] {
  const { suppliers, purchaseOrders, goodsReturns, vendorRfqs } = params;

  return suppliers
    .filter((s) => s.active !== false)
    .map((sup) => {
      const supPos = purchaseOrders.filter(
        (po) => po.supplierId === sup.id && po.status !== 'Cancelled'
      );
      const receivedPos = supPos.filter((po) =>
        ['Partially Received', 'Fully Received', 'Closed'].includes(po.status)
      );

      // 1. On-Time Delivery Rate
      let onTimeCount = 0;
      for (const po of receivedPos) {
        const receivedDate = (po.updatedAt || po.createdAt || '').slice(0, 10);
        if (!po.expectedDate || !receivedDate || receivedDate <= po.expectedDate) {
          onTimeCount += 1;
        }
      }
      const onTimeDeliveryPct =
        receivedPos.length > 0 ? Math.round((onTimeCount / receivedPos.length) * 100) : 85;

      // 2. Quality Acceptance Rate (1 - ReturnedQty / OrderedQty)
      const orderedQty = supPos.reduce(
        (sum, po) => sum + po.items.reduce((a, it) => a + (Number(it.qty) || 0), 0),
        0
      );
      const returnedQty = goodsReturns
        .filter((gr) => gr.returnType === 'PURCHASE_RETURN' && gr.counterpartyId === sup.id)
        .reduce(
          (sum, gr) => sum + gr.items.reduce((a, it) => a + (Number(it.qty) || 0), 0),
          0
        );
      const qualityAcceptancePct =
        orderedQty > 0
          ? Math.max(0, Math.min(100, Math.round(((orderedQty - returnedQty) / orderedQty) * 100)))
          : 100;

      // 3. Price Competitiveness (RFQ wins / lowest bids)
      let rfqBids = 0;
      let rfqLowest = 0;
      for (const rfq of vendorRfqs) {
        if (!rfq.quotes || rfq.quotes.length === 0) continue;
        const supQuote = rfq.quotes.find((q) => q.supplierId === sup.id);
        if (!supQuote) continue;
        const quoteTotal = (q: typeof supQuote): number =>
          rfq.items.reduce(
            (sum, it) => sum + (Number(it.qty) || 0) * (Number(q.unitPrices?.[it.productId]) || 0),
            0
          );
        const supTotal = quoteTotal(supQuote);
        if (supTotal <= 0) continue;
        rfqBids += 1;
        const totals = rfq.quotes.map(quoteTotal).filter((v) => v > 0);
        const minTotal = totals.length > 0 ? Math.min(...totals) : supTotal;
        if (supTotal <= minTotal * 1.02) {
          rfqLowest += 1;
        }
      }
      const priceCompetitivenessPct =
        rfqBids > 0 ? Math.round((rfqLowest / rfqBids) * 100) : 80;

      // Weighted composite: OTD 40% + Quality 40% + Price 20%
      const compositeScore = Math.round(
        onTimeDeliveryPct * 0.4 + qualityAcceptancePct * 0.4 + priceCompetitivenessPct * 0.2
      );
      const grade: VendorScorecard['grade'] =
        compositeScore >= 88 ? 'A' : compositeScore >= 75 ? 'B' : compositeScore >= 60 ? 'C' : 'D';

      return {
        supplierId: sup.id,
        supplierName: sup.name,
        supplierCode: sup.code,
        poCount: supPos.length,
        receivedPoCount: receivedPos.length,
        onTimeDeliveryPct,
        qualityAcceptancePct,
        priceCompetitivenessPct,
        compositeScore,
        grade,
        returnedQty,
        orderedQty,
      };
    })
    .sort((a, b) => b.compositeScore - a.compositeScore);
}

export function buildNextPrNumber(existingNumbers: string[], year = new Date().getFullYear()): string {
  let maxSeq = 0;
  const prefix = `PR-${year}-`;
  for (const num of existingNumbers) {
    if (num && num.startsWith(prefix)) {
      const seq = Number(num.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function computePrEstimatedTotalIdr(pr: PurchaseRequisition): number {
  return pr.items.reduce(
    (sum, it) => sum + (Number(it.qty) || 0) * (Number(it.estimatedUnitPriceIdr) || 0),
    0
  );
}
