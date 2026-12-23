import type { EnterpriseProData } from '../models/enterpriseProTypes';
import type { ErpState } from '../models/types';

const STORAGE_PREFIX = 'dqh_erp_enterprise_pro_v1_';

export function buildDefaultEnterpriseProData(state: ErpState): EnterpriseProData {
  const currentMonth = new Date().toISOString().slice(0, 7);
  const firstWh = state.warehouses[0];
  const sampleProducts = state.products.filter((p) => !p.isService).slice(0, 6);
  const salesUsers = state.users.filter((u) =>
    ['Sales', 'Direktur', 'Manager'].includes(u.role)
  );

  return {
    nsfpPrefix: '010.004-26.',
    nsfpStartSeq: 100001,
    nsfpNextSeq: 100001,
    nsfpMap: {},
    withholdingTaxes: [],
    bankStatements: [],
    fixedAssets: [
      {
        id: 'fa_seed_1',
        assetCode: 'AST-2025-001',
        name: 'Mobil Box Operasional Grand Max',
        category: 'Kendaraan',
        acquisitionDate: '2025-01-15',
        acquisitionCostIdr: 185000000,
        residualValueIdr: 25000000,
        usefulLifeMonths: 60,
        accumulatedDepreciationIdr: 58666667,
        status: 'ACTIVE',
        notes: 'Armada distribusi Jabodetabek',
      },
      {
        id: 'fa_seed_2',
        assetCode: 'AST-2025-002',
        name: 'Rak Pallet Heavy Duty Gudang Utama (4 Set)',
        category: 'Rak & Gudang',
        acquisitionDate: '2025-06-01',
        acquisitionCostIdr: 72000000,
        residualValueIdr: 6000000,
        usefulLifeMonths: 96,
        accumulatedDepreciationIdr: 12375000,
        status: 'ACTIVE',
        notes: 'Zona A & B gudang utama',
      },
      {
        id: 'fa_seed_3',
        assetCode: 'AST-2026-001',
        name: 'Laptop & Barcode Terminal Staf',
        category: 'IT & Elektronik',
        acquisitionDate: '2026-02-10',
        acquisitionCostIdr: 48000000,
        residualValueIdr: 4000000,
        usefulLifeMonths: 48,
        accumulatedDepreciationIdr: 9166667,
        status: 'ACTIVE',
        notes: 'Perangkat operasional Finance & Gudang',
      },
    ],
    wmsDeliveryOrders: [],
    warehouseBins: firstWh
      ? sampleProducts.map((p, idx) => ({
          id: `bin_seed_${p.id}`,
          warehouseId: firstWh.id,
          productId: p.id,
          sku: p.sku,
          productName: p.name,
          zone: idx < 3 ? 'A' : 'B',
          aisle: `0${(idx % 3) + 1}`,
          rack: `0${(idx % 2) + 1}`,
          bin: `B${idx + 1}`,
          maxCapacity: Math.max(50, (p.maxStock || 100)),
          updatedAt: new Date().toISOString(),
        }))
      : [],
    salesQuotas: salesUsers.slice(0, 4).map((u, idx) => ({
      id: `sq_seed_${u.uid}`,
      userId: u.uid,
      userName: u.displayName,
      periodKey: currentMonth,
      targetRevenueIdr: idx === 0 ? 250000000 : 150000000,
      commissionRatePercent: u.role === 'Sales' ? 2.5 : 1.5,
    })),
    purchaseRequisitions: firstWh
      ? [
          {
            id: 'pr_seed_1',
            prNumber: 'PR-2026-0001',
            requesterName: 'Kepala Gudang',
            department: 'Gudang & Logistik',
            warehouseId: firstWh.id,
            neededDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
            priority: 'HIGH',
            status: 'PENDING',
            items: sampleProducts.slice(0, 2).map((p) => ({
              productId: p.id,
              sku: p.sku,
              name: p.name,
              uomCode: p.uomCode || 'PCS',
              qty: Math.max(10, p.moq || 10),
              estimatedUnitPriceIdr: p.buyPrice || 100000,
            })),
            notes: 'Restock pengamanan kebutuhan proyek akhir bulan.',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ]
      : [],
  };
}

export function loadEnterpriseProData(companyId: string, state: ErpState): EnterpriseProData {
  const key = `${STORAGE_PREFIX}${companyId || 'default'}`;
  try {
    const raw = window.localStorage?.getItem(key);
    if (!raw) return buildDefaultEnterpriseProData(state);
    const parsed = JSON.parse(raw) as Partial<EnterpriseProData>;
    const defaults = buildDefaultEnterpriseProData(state);
    return {
      nsfpPrefix: typeof parsed.nsfpPrefix === 'string' ? parsed.nsfpPrefix : defaults.nsfpPrefix,
      nsfpStartSeq: Number(parsed.nsfpStartSeq) || defaults.nsfpStartSeq,
      nsfpNextSeq: Number(parsed.nsfpNextSeq) || defaults.nsfpNextSeq,
      nsfpMap: parsed.nsfpMap && typeof parsed.nsfpMap === 'object' ? parsed.nsfpMap : {},
      withholdingTaxes: Array.isArray(parsed.withholdingTaxes) ? parsed.withholdingTaxes : [],
      bankStatements: Array.isArray(parsed.bankStatements) ? parsed.bankStatements : [],
      fixedAssets: Array.isArray(parsed.fixedAssets) ? parsed.fixedAssets : defaults.fixedAssets,
      wmsDeliveryOrders: Array.isArray(parsed.wmsDeliveryOrders) ? parsed.wmsDeliveryOrders : [],
      warehouseBins: Array.isArray(parsed.warehouseBins)
        ? parsed.warehouseBins
        : defaults.warehouseBins,
      salesQuotas: Array.isArray(parsed.salesQuotas) ? parsed.salesQuotas : defaults.salesQuotas,
      purchaseRequisitions: Array.isArray(parsed.purchaseRequisitions)
        ? parsed.purchaseRequisitions
        : defaults.purchaseRequisitions,
      fxLastPostedPeriod: parsed.fxLastPostedPeriod,
      fxLastClosingRate: parsed.fxLastClosingRate,
    };
  } catch {
    return buildDefaultEnterpriseProData(state);
  }
}

export function saveEnterpriseProData(companyId: string, data: EnterpriseProData): void {
  const key = `${STORAGE_PREFIX}${companyId || 'default'}`;
  try {
    window.localStorage?.setItem(key, JSON.stringify(data));
  } catch {
    // ignore storage quota errors gracefully
  }
}
