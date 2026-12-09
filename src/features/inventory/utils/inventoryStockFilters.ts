import type { Product } from '../../../models/types';
import { convertToIdr } from '../../../models/erpShared';
import {
  getTotalProductStock,
  isIndentNonStockProduct,
  isLowStockProduct,
} from './inventoryCalculations';

export type StockAvailabilityFilter = 'ALL' | 'READY' | 'LOW' | 'OUT' | 'INDENT';

export type StockSortOption =
  | 'DEFAULT'
  | 'ATP_DESC'
  | 'ATP_ASC'
  | 'ON_HAND_DESC'
  | 'NAME_ASC'
  | 'VALUE_DESC';

export interface InventoryStockMetrics {
  onHand: number;
  reserved: number;
  atp: number;
  hppUnitIdr: number;
  totalValueIdr: number;
  isLow: boolean;
  isIndent: boolean;
  isReady: boolean;
  isOutOfStock: boolean;
}

export interface StockQuickCounts {
  all: number;
  ready: number;
  low: number;
  out: number;
  indent: number;
}

export function computeProductStockMetrics(params: {
  product: Product;
  selectedWh: string;
  reservedMap: Record<string, number>;
  warehouseReservedMap: Record<string, number>;
  usdToIdrRate: number;
}): InventoryStockMetrics {
  const { product, selectedWh, reservedMap, warehouseReservedMap, usdToIdrRate } = params;
  const onHand =
    selectedWh === 'ALL'
      ? getTotalProductStock(product)
      : Number(product.warehouseStocks?.[selectedWh] ?? 0);
  const reserved =
    selectedWh === 'ALL'
      ? Number(reservedMap[product.id] ?? 0)
      : Number(warehouseReservedMap[`${selectedWh}::${product.id}`] ?? 0);
  const atp = Math.max(0, onHand - reserved);
  const hppUnitIdr =
    product.movingAvgCostIdr ?? convertToIdr(product.buyPrice, product.currency, usdToIdrRate);
  const totalValueIdr = Math.round(onHand * hppUnitIdr * 100) / 100;
  const isLow = isLowStockProduct(product);
  const isIndent = isIndentNonStockProduct(product);

  return {
    onHand,
    reserved,
    atp,
    hppUnitIdr,
    totalValueIdr,
    isLow,
    isIndent,
    isReady: atp > 0,
    isOutOfStock: onHand <= 0,
  };
}

export function computeStockQuickCounts(params: {
  products: Product[];
  selectedWh: string;
  reservedMap: Record<string, number>;
  warehouseReservedMap: Record<string, number>;
  usdToIdrRate: number;
}): StockQuickCounts {
  let ready = 0;
  let low = 0;
  let out = 0;
  let indent = 0;

  for (const product of params.products) {
    const metrics = computeProductStockMetrics({
      product,
      selectedWh: params.selectedWh,
      reservedMap: params.reservedMap,
      warehouseReservedMap: params.warehouseReservedMap,
      usdToIdrRate: params.usdToIdrRate,
    });
    if (metrics.isReady) ready += 1;
    if (metrics.isLow) low += 1;
    if (metrics.isOutOfStock) out += 1;
    if (metrics.isIndent) indent += 1;
  }

  return {
    all: params.products.length,
    ready,
    low,
    out,
    indent,
  };
}

export function extractInventoryFilterOptions(products: Product[]): {
  categories: string[];
  brands: string[];
} {
  const catSet = new Set<string>();
  const brandSet = new Set<string>();

  for (const p of products) {
    const cat = (p.categoryName || '').trim();
    if (cat) catSet.add(cat);
    const brand = (p.brand || '').trim();
    if (brand) brandSet.add(brand);
  }

  return {
    categories: Array.from(catSet).sort((a, b) => a.localeCompare(b, 'id')),
    brands: Array.from(brandSet).sort((a, b) => a.localeCompare(b, 'id')),
  };
}

export function matchesProductSearchText(product: Product, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const fields = [
    product.sku,
    product.name,
    product.brand,
    product.categoryName,
    product.subCategoryName,
    product.subSubCategoryName,
    product.highlights,
  ];
  return fields.some((value) => (value || '').toLowerCase().includes(q));
}

export function filterAndSortStockProducts(params: {
  products: Product[];
  search: string;
  selectedWh: string;
  onlyInSelectedWh: boolean;
  availability: StockAvailabilityFilter;
  category: string;
  brand: string;
  sortBy: StockSortOption;
  reservedMap: Record<string, number>;
  warehouseReservedMap: Record<string, number>;
  usdToIdrRate: number;
}): Product[] {
  const {
    products,
    search,
    selectedWh,
    onlyInSelectedWh,
    availability,
    category,
    brand,
    sortBy,
    reservedMap,
    warehouseReservedMap,
    usdToIdrRate,
  } = params;

  const filteredWithMetrics = products
    .map((product) => ({
      product,
      metrics: computeProductStockMetrics({
        product,
        selectedWh,
        reservedMap,
        warehouseReservedMap,
        usdToIdrRate,
      }),
    }))
    .filter(({ product, metrics }) => {
      if (!matchesProductSearchText(product, search)) return false;

      if (category && category !== 'ALL') {
        if ((product.categoryName || '').trim() !== category) return false;
      }

      if (brand && brand !== 'ALL') {
        if ((product.brand || '').trim() !== brand) return false;
      }

      if (selectedWh !== 'ALL' && onlyInSelectedWh && metrics.onHand <= 0) {
        return false;
      }

      if (availability === 'READY' && !metrics.isReady) return false;
      if (availability === 'LOW' && !metrics.isLow) return false;
      if (availability === 'OUT' && !metrics.isOutOfStock) return false;
      if (availability === 'INDENT' && !metrics.isIndent) return false;

      return true;
    });

  if (sortBy === 'DEFAULT') {
    return filteredWithMetrics.map((entry) => entry.product);
  }

  const sorted = [...filteredWithMetrics].sort((a, b) => {
    switch (sortBy) {
      case 'ATP_DESC':
        if (b.metrics.atp !== a.metrics.atp) return b.metrics.atp - a.metrics.atp;
        return a.product.name.localeCompare(b.product.name, 'id');
      case 'ATP_ASC':
        if (a.metrics.atp !== b.metrics.atp) return a.metrics.atp - b.metrics.atp;
        return a.product.name.localeCompare(b.product.name, 'id');
      case 'ON_HAND_DESC':
        if (b.metrics.onHand !== a.metrics.onHand) return b.metrics.onHand - a.metrics.onHand;
        return a.product.name.localeCompare(b.product.name, 'id');
      case 'VALUE_DESC':
        if (b.metrics.totalValueIdr !== a.metrics.totalValueIdr) {
          return b.metrics.totalValueIdr - a.metrics.totalValueIdr;
        }
        return a.product.name.localeCompare(b.product.name, 'id');
      case 'NAME_ASC':
        return a.product.name.localeCompare(b.product.name, 'id');
      default:
        return 0;
    }
  });

  return sorted.map((entry) => entry.product);
}
