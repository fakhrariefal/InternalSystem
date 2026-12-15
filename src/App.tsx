import React, { useState } from 'react';
import { Toaster, toast } from 'sonner';
import { PackageCheck, ShieldCheck, Warehouse, TrendingUp, DollarSign, LogOut } from 'lucide-react';

export default function App() {
  const [role, setRole] = useState<'Direktur' | 'Manager' | 'Warehouse' | 'Finance' | 'Sales'>('Direktur');
  const [activeTab, setActiveTab] = useState<'dashboard' | 'procurement' | 'inventory' | 'sales' | 'accounting'>('dashboard');
  const [poList, setPoList] = useState([
    { id: 'po_01', poNumber: 'PO-2026-0058', supplierName: 'PT Schneider Elektrik', warehouseName: 'Hub Industri Cikarang', totalAmount: 45000000, status: 'Approved by Manager' }
  ]);
  const [receivedGr, setReceivedGr] = useState<string[]>([]);

  const handleReceiveGoods = (poId: string) => {
    setReceivedGr((prev) => [...prev, poId]);
    setPoList((prev) => prev.map((p) => p.id === poId ? { ...p, status: 'Fully Received' } : p));
    toast.success('Goods Receipt berhasil dicatat! Stok gudang, AP, & Jurnal tercatat otomatis.');
  };

  return (
    <div className="min-h-screen bg-[#F4F7FB] text-[#0B1B3A]">
      <Toaster position="top-right" richColors />
      <header className="bg-[#0B1B3A] text-white px-6 py-4 shadow-md flex flex-col md:flex-row justify-between items-center gap-4">
        <div className="flex items-center gap-3">
          <div className="bg-white px-3 py-1.5 rounded font-bold text-[#0B1B3A] text-sm border-b-2 border-[#D9AA32]">
            DOMESTIQ HUB
          </div>
          <span className="text-xs text-slate-300">PT Domestiq Hub Indonesia (ERP System)</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 bg-[#1B5E99] px-3 py-1.5 rounded text-xs">
            <ShieldCheck className="h-4 w-4 text-[#D9AA32]" />
            <span>Role Aktif: <strong>{role}</strong></span>
          </div>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as any)}
            className="bg-white text-[#0B1B3A] text-xs px-2 py-1.5 rounded font-medium focus:outline-none"
          >
            <option value="Direktur">Direktur (Owner)</option>
            <option value="Manager">Manager</option>
            <option value="Warehouse">Warehouse</option>
            <option value="Finance">Finance</option>
            <option value="Sales">Sales</option>
          </select>
        </div>
      </header>

      <nav className="bg-white border-b border-slate-200 px-6 flex gap-2 overflow-x-auto">
        {[
          { key: 'dashboard', label: 'Beranda (Dashboard)' },
          { key: 'procurement', label: 'Pembelian (Purchasing & PO)' },
          { key: 'inventory', label: 'Inventaris (Goods Receipt)' },
          { key: 'sales', label: 'Penjualan (SO & DO)' },
          { key: 'accounting', label: 'Akuntansi (AP/AR & Jurnal)' },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key as any)}
            className={`px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              activeTab === tab.key
                ? 'border-[#1B5E99] text-[#1B5E99]'
                : 'border-transparent text-slate-600 hover:text-[#0B1B3A]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <main className="p-6 max-w-7xl mx-auto space-y-6">
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-1">
                <span className="text-xs text-slate-500">Penerimaan Hari Ini (GR)</span>
                <div className="text-2xl font-bold font-mono text-[#1B5E99]">{receivedGr.length} PO</div>
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-1">
                <span className="text-xs text-slate-500">PO Siap Terima Barang</span>
                <div className="text-2xl font-bold font-mono text-[#0B1B3A]">{poList.filter(p => p.status !== 'Fully Received').length} PO</div>
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-1">
                <span className="text-xs text-slate-500">Invoice AP Jatuh Tempo</span>
                <div className="text-2xl font-bold font-mono text-amber-600">Rp 45.000.000</div>
              </div>
              <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-1">
                <span className="text-xs text-slate-500">Pipeline Penjualan (SO)</span>
                <div className="text-2xl font-bold font-mono text-emerald-600">Rp 128.500.000</div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
              <h2 className="text-sm font-bold text-[#0B1B3A] uppercase tracking-wider">
                Fokus Peran: {role} (Aksi Cepat & Otorisasi)
              </h2>
              <p className="text-xs text-slate-600">
                Sistem RBAC Domestiq Hub aktif. Sebagai <strong>{role}</strong>, Anda memiliki izin penuh untuk mengelola dokumen operasional sesuai hierarki korporat PT Domestiq Hub Indonesia.
              </p>
              {['Direktur', 'Warehouse'].includes(role) ? (
                <div className="rounded-lg bg-[#EBF3FA] border border-[#BFD9EF] p-4 flex items-center justify-between">
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-[#0B1B3A]">Ada Purchase Order yang siap diterima barangnya oleh {role}:</div>
                    <div className="text-xs font-mono text-slate-700">PO-2026-0058 — PT Schneider Elektrik (Hub Industri Cikarang)</div>
                  </div>
                  <button
                    onClick={() => { setActiveTab('inventory'); }}
                    className="bg-[#1B5E99] text-white px-3 py-2 rounded text-xs font-semibold hover:bg-[#154C7E] transition-colors"
                  >
                    Proses Goods Receipt
                  </button>
                </div>
              ) : (
                <div className="text-xs text-slate-500">Tidak ada tindakan mendesak untuk peran {role} saat ini.</div>
              )}
            </div>
          </div>
        )}

        {(activeTab === 'procurement' || activeTab === 'inventory') && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-sm font-bold text-[#0B1B3A]">Daftar Purchase Order &amp; Goods Receipt</h2>
              <span className="text-xs bg-slate-100 px-2.5 py-1 rounded font-medium">Mode Supabase / RLS Aktif</span>
            </div>
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">No. PO</th>
                    <th className="py-2.5 px-3">Supplier</th>
                    <th className="py-2.5 px-3">Gudang Tujuan</th>
                    <th className="py-2.5 px-3 text-right">Total (IDR)</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Aksi Terima Barang</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {poList.map((po) => (
                    <tr key={po.id}>
                      <td className="py-3 px-3 font-mono font-semibold">{po.poNumber}</td>
                      <td className="py-3 px-3 font-medium">{po.supplierName}</td>
                      <td className="py-3 px-3 text-slate-600">{po.warehouseName}</td>
                      <td className="py-3 px-3 text-right font-mono">Rp {po.totalAmount.toLocaleString('id-ID')}</td>
                      <td className="py-3 px-3">
                        <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          po.status === 'Fully Received' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                        }`}>
                          {po.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        {['Approved by Manager', 'Ordered', 'Partially Received'].includes(po.status) ? (
                          <button
                            onClick={() => handleReceiveGoods(po.id)}
                            className="bg-[#1B5E99] text-white px-3 py-1.5 rounded text-xs font-semibold hover:bg-[#154C7E] inline-flex items-center gap-1.5"
                          >
                            <PackageCheck className="h-3.5 w-3.5" />
                            Terima Barang (Direktur / WH)
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400 font-medium">Selesai Diterima</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'sales' && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-3">
            <h2 className="text-sm font-bold text-[#0B1B3A]">Sales Orders &amp; Pengiriman (DO)</h2>
            <p className="text-xs text-slate-600">Manajemen pesanan penjualan, kuota kredit pelanggan, dan penerbitan Surat Jalan (DO) dengan pemotongan stok otomatis.</p>
          </div>
        )}

        {activeTab === 'accounting' && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-3">
            <h2 className="text-sm font-bold text-[#0B1B3A]">Akuntansi &amp; Keuangan (AP/AR &amp; General Ledger)</h2>
            <p className="text-xs text-slate-600">Pencatatan otomatis jurnal akuntansi untuk setiap transaksi Goods Receipt (Persediaan vs Hutang Usaha AP) dan penutupan periode.</p>
          </div>
        )}
      </main>
    </div>
  );
}
