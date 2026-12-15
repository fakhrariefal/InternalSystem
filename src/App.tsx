/* eslint-disable react-hooks/purity */
import React, { useState } from 'react';
import { Toaster, toast } from 'sonner';
import { PackageCheck, ShieldCheck, Warehouse, TrendingUp, DollarSign, Menu, Search, Plus, Bell } from 'lucide-react';
import { recordStockMovementAtomicRpc } from './services/supabase/inventory';
import { savePostedGoodsReceiptInSupabase } from './services/supabase/procurement';

export default function App() {
  const [role, setRole] = useState<'Direktur' | 'Manager' | 'Warehouse' | 'Finance' | 'Sales'>('Direktur');
  const [activeTab, setActiveTab] = useState<'dashboard' | 'procurement' | 'inventory' | 'sales' | 'accounting'>('dashboard');
  const [companyId] = useState('11111111-1111-4111-8111-111111111111');
  const [poList, setPoList] = useState([
    {
      id: 'po_0096',
      poNumber: 'PO-2026-0096',
      supplierName: 'UD Grosir Pilar Cikarang',
      warehouseName: 'Gudang: Perumahan The Magnolia Grande Blok Bk No.20',
      warehouseId: 'wh_ckr_01',
      totalAmount: 152000,
      status: 'Ordered',
      items: [
        {
          id: 'item_1',
          productId: 'prd_01',
          sku: 'SKU-PILLAR-01',
          productName: 'Pipa Galvanis 2 inch',
          qty: 4,
          fulfilledQty: 0,
          unitPrice: 38000,
          uomCode: 'Batang'
        }
      ]
    }
  ]);
  const [products, setProducts] = useState<Array<{ id: string; sku: string; name: string; warehouseStocks: Record<string, number> }>>([
    {
      id: 'prd_01',
      sku: 'SKU-PILLAR-01',
      name: 'Pipa Galvanis 2 inch',
      warehouseStocks: { 'wh_ckr_01': 10 }
    }
  ]);

  const handleReceiveGoods = async (po: any) => {
    try {
      const now = new Date().toISOString();
      const item = po.items[0];
      const qtyToReceive = item.qty - item.fulfilledQty;
      const prod = products.find((p) => p.id === item.productId) || products[0];
      const stocks = prod.warehouseStocks as Record<string, number>;
      const beforeQty = stocks[po.warehouseId] ?? 10;
      const afterQty = beforeQty + qtyToReceive;
      const updatedStocks: Record<string, number> = { ...stocks, [po.warehouseId]: afterQty };

      const movement = {
        id: `mov_${Date.now()}`,
        movementNumber: `GR-${Date.now().toString().slice(-6)}`,
        type: 'GOODS_RECEIPT',
        referenceType: 'PO',
        referenceId: po.id,
        referenceNumber: po.poNumber,
        productId: prod.id,
        productSku: prod.sku,
        productName: prod.name,
        warehouseId: po.warehouseId,
        warehouseName: po.warehouseName,
        quantityDelta: qtyToReceive,
        beforeQty,
        afterQty,
        unitCost: item.unitPrice,
        notes: `Goods Receipt dari ${po.poNumber}`,
        createdAt: now,
      };

      // Call atomic RPC rpc_stock_movement_atomic (sets SET domestiq.via_stock_rpc = '1')
      await recordStockMovementAtomicRpc({
        productId: prod.id,
        warehouseStocks: updatedStocks,
        movement,
        companyId,
      });

      const grpo = {
        id: `grpo_${Date.now()}`,
        grpoNumber: `GRPO-2026-${Date.now().toString().slice(-4)}`,
        purchaseOrderId: po.id,
        purchaseOrderNumber: po.poNumber,
        supplierName: po.supplierName,
        warehouseId: po.warehouseId,
        warehouseName: po.warehouseName,
        currency: 'IDR',
        exchangeRate: 1,
        status: 'Open',
        isPosted: true,
        subtotal: po.totalAmount,
        taxAmount: 0,
        totalAmount: po.totalAmount,
        createdAt: now,
        updatedAt: now,
      };

      await savePostedGoodsReceiptInSupabase(grpo, companyId);

      setProducts((prev) => prev.map((p) => p.id === prod.id ? { ...p, warehouseStocks: updatedStocks } : p));
      setPoList((prev) => prev.map((p) => p.id === po.id ? { ...p, status: 'Fully Received' } : p));
      toast.success(`Goods Receipt ${po.poNumber} berhasil dicatat! Stok & Jurnal tercatat.`);
    } catch (err: any) {
      console.error('[Goods Receipt error]', err);
      toast.error(`Gagal menyimpan Goods Receipt ke database: ${err instanceof Error ? err.message : 'Kesalahan database'}`);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7FB] text-[#0B1B3A]">
      <Toaster position="top-right" richColors />
      <header className="bg-[#0B1B3A] text-white px-4 py-3 shadow-md flex justify-between items-center">
        <div className="flex items-center gap-2">
          <Menu className="h-5 w-5 text-slate-300" />
          <span className="font-bold text-sm tracking-wide">Purchase Order</span>
        </div>
        <div className="flex items-center gap-2">
          <Search className="h-5 w-5 text-slate-300 cursor-pointer" />
          <div className="bg-[#1B5E99] text-white px-2 py-1 rounded text-xs flex items-center gap-1 font-bold">
            <span className="text-[#D9AA32]">3</span>
            <Bell className="h-3.5 w-3.5" />
          </div>
          <div className="bg-white text-[#0B1B3A] px-2 py-0.5 rounded text-[10px] font-bold border border-[#D9AA32]">
            DGH
          </div>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as any)}
            className="bg-[#1B5E99] text-white text-[11px] px-2 py-1 rounded font-semibold focus:outline-none"
          >
            <option value="Direktur">Direktur</option>
            <option value="Manager">Manager</option>
            <option value="Warehouse">Warehouse</option>
            <option value="Finance">Finance</option>
            <option value="Sales">Sales</option>
          </select>
        </div>
      </header>

      <main className="p-4 max-w-4xl mx-auto space-y-4 pb-20">
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm space-y-1">
            <span className="text-[11px] text-slate-500">PO Relevan (Recv/Closed)</span>
            <div className="text-xl font-bold font-mono text-[#0B1B3A]">4</div>
          </div>
          <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-sm space-y-1">
            <span className="text-[11px] text-slate-500">Tersinkron (GL / AP)</span>
            <div className="text-xl font-bold font-mono text-[#1B5E99]">4</div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Cari No. PO, supplier, gudang..."
              className="w-full bg-white border border-slate-200 rounded-lg pl-9 pr-3 py-2 text-xs focus:outline-none focus:border-[#1B5E99]"
            />
          </div>
          <button className="bg-white border border-slate-200 px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 text-slate-700">
            <span>Filter</span>
          </button>
        </div>

        <div className="space-y-3">
          {poList.map((po) => (
            <div key={po.id} className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-3">
              <div className="flex justify-between items-start">
                <div>
                  <div className="font-mono font-bold text-sm text-[#0B1B3A]">{po.poNumber}</div>
                  <div className="text-[11px] text-slate-500">1 item · Target 2026-12-22 · Tier Manager</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="bg-[#EBF3FA] text-[#1B5E99] px-2 py-0.5 rounded text-[10px] font-bold">Ordered</span>
                  <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded text-[10px] font-semibold">3W: NO_INVOICE</span>
                </div>
              </div>

              <div>
                <div className="font-semibold text-xs text-[#0B1B3A]">{po.supplierName}</div>
                <div className="text-[11px] text-slate-500">{po.warehouseName}</div>
              </div>

              <div className="flex justify-between items-center bg-[#F4F7FB] px-3 py-2 rounded-lg">
                <span className="text-[11px] text-slate-500">Total PO</span>
                <span className="font-mono font-bold text-sm text-[#0B1B3A]">Rp {po.totalAmount.toLocaleString('id-ID')}</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button className="border border-slate-200 text-[#0B1B3A] py-2 rounded-lg text-xs font-semibold hover:bg-slate-50">
                  Detail PO
                </button>
                {po.status !== 'Fully Received' ? (
                  <button
                    onClick={() => handleReceiveGoods(po)}
                    className="bg-[#1B5E99] text-white py-2 rounded-lg text-xs font-semibold hover:bg-[#154C7E] inline-flex items-center justify-center gap-1.5 shadow-sm"
                  >
                    <PackageCheck className="h-3.5 w-3.5" />
                    Terima Barang
                  </button>
                ) : (
                  <button disabled className="bg-emerald-600 text-white py-2 rounded-lg text-xs font-semibold cursor-default">
                    Selesai Diterima
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </main>

      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 px-4 py-2 flex justify-around items-center text-[10px] text-slate-600 shadow-lg">
        <button onClick={() => setActiveTab('dashboard')} className={`flex flex-col items-center gap-0.5 ${activeTab === 'dashboard' ? 'text-[#1B5E99]' : ''}`}>
          <Warehouse className="h-5 w-5" />
          <span>Beranda</span>
        </button>
        <button onClick={() => setActiveTab('procurement')} className={`flex flex-col items-center gap-0.5 ${activeTab === 'procurement' ? 'text-[#1B5E99]' : ''}`}>
          <PackageCheck className="h-5 w-5" />
          <span>PO</span>
        </button>
        <button onClick={() => setActiveTab('sales')} className={`flex flex-col items-center gap-0.5 ${activeTab === 'sales' ? 'text-[#1B5E99]' : ''}`}>
          <TrendingUp className="h-5 w-5" />
          <span>SO</span>
        </button>
        <button onClick={() => setActiveTab('accounting')} className={`flex flex-col items-center gap-0.5 ${activeTab === 'accounting' ? 'text-[#1B5E99]' : ''}`}>
          <DollarSign className="h-5 w-5" />
          <span>Akunting</span>
        </button>
        <button className="flex flex-col items-center gap-0.5">
          <Menu className="h-5 w-5" />
          <span>Lainnya</span>
        </button>
      </nav>
    </div>
  );
}
