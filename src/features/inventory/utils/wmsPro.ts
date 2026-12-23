import type {
  PartialDeliveryItem,
  WarehouseBinLocation,
  WmsDeliveryOrder,
} from '../../../models/enterpriseProTypes';
import type { SalesOrder } from '../../../models/types';

export const COURIER_3PL_OPTIONS = [
  'Armada Internal',
  'JNE Trucking (JTR)',
  'Dakota Kargo',
  'Indah Kargo',
  'Lalamove',
  'Deliveree',
  'Ekspedisi Lainnya',
] as const;

export function formatBinCode(loc: Pick<WarehouseBinLocation, 'zone' | 'aisle' | 'rack' | 'bin'>): string {
  const z = (loc.zone || 'A').trim().toUpperCase();
  const a = (loc.aisle || '01').trim().padStart(2, '0');
  const r = (loc.rack || '01').trim().padStart(2, '0');
  const b = (loc.bin || 'B1').trim().toUpperCase();
  return `${z}-${a}-${r}-${b}`;
}

export function buildNextDoNumber(existingNumbers: string[], year = new Date().getFullYear()): string {
  let maxSeq = 0;
  const prefix = `SJ-${year}-`;
  for (const num of existingNumbers) {
    if (num && num.startsWith(prefix)) {
      const seq = Number(num.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

/**
 * Computes remaining quantities to ship per line item across all prior Delivery Orders for an SO.
 */
export function computeRemainingDeliveryItems(
  so: SalesOrder,
  existingDos: WmsDeliveryOrder[]
): Array<PartialDeliveryItem & { alreadyShippedQty: number; remainingQty: number }> {
  const shippedByProduct = new Map<string, number>();
  for (const d of existingDos) {
    if (d.salesOrderId !== so.id) continue;
    for (const it of d.items) {
      shippedByProduct.set(it.productId, (shippedByProduct.get(it.productId) || 0) + (Number(it.shippedQty) || 0));
    }
  }

  return so.items.map((item) => {
    const alreadyShippedQty = shippedByProduct.get(item.productId) || 0;
    const remainingQty = Math.max(0, Number(item.qty) - alreadyShippedQty);
    return {
      productId: item.productId,
      sku: item.sku,
      name: item.productName,
      uomCode: item.uomCode || 'PCS',
      orderedQty: Number(item.qty) || 0,
      alreadyShippedQty,
      remainingQty,
      shippedQty: remainingQty,
    };
  });
}

export interface PickingSlipLine {
  productId: string;
  sku: string;
  productName: string;
  uomCode: string;
  qtyToPick: number;
  binCode: string;
  zone: string;
}

/**
 * Generates an aisle/rack-sorted picking slip route for warehouse staff.
 */
export function buildSortedPickingSlip(
  so: SalesOrder,
  bins: WarehouseBinLocation[]
): PickingSlipLine[] {
  const binByProd = new Map<string, WarehouseBinLocation>();
  for (const b of bins) {
    if (b.warehouseId === so.warehouseId || !binByProd.has(b.productId)) {
      binByProd.set(b.productId, b);
    }
  }

  return so.items
    .map((it) => {
      const loc = binByProd.get(it.productId);
      const binCode = loc ? formatBinCode(loc) : 'ZZ-00-00-UNASSIGNED';
      return {
        productId: it.productId,
        sku: it.sku,
        productName: it.productName,
        uomCode: it.uomCode || 'PCS',
        qtyToPick: Number(it.qty) || 0,
        binCode,
        zone: loc ? loc.zone.toUpperCase() : 'UNASSIGNED',
      };
    })
    .sort((a, b) => a.binCode.localeCompare(b.binCode));
}
