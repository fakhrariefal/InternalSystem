import type { CatalogCategory, CatalogItem } from './types';

function makeProductThumbSvg(
  accentHex: string,
  badgeText: string,
  iconType: 'helmet' | 'bolt' | 'valve' | 'wrench' | 'box' | 'sparkle'
): string {
  const iconSvg =
    iconType === 'helmet'
      ? `<path d="M52 72c0-18 14-32 32-32s32 14 32 32H52zm-6 0h76c3 0 5 3 5 6v4H41v-4c0-3 2-6 5-6zm28-32v14m20-10v10" stroke="#0B1B3A" stroke-width="4" fill="${accentHex}" stroke-linecap="round" stroke-linejoin="round"/>`
      : iconType === 'bolt'
        ? `<rect x="52" y="34" width="64" height="58" rx="6" fill="#FFFFFF" stroke="#0B1B3A" stroke-width="4"/><path d="M88 44L72 65h14l-6 18 18-22H84l4-17z" fill="${accentHex}" stroke="#0B1B3A" stroke-width="2.5" stroke-linejoin="round"/>`
        : iconType === 'valve'
          ? `<path d="M44 68h80M66 56v24m36-24v24M84 44v24M68 44h32" stroke="#0B1B3A" stroke-width="5" stroke-linecap="round"/><circle cx="84" cy="68" r="11" fill="${accentHex}" stroke="#0B1B3A" stroke-width="4"/>`
          : iconType === 'wrench'
            ? `<path d="M54 84l34-34c-2-7 1-14 7-18 5-3 12-2 16 2l-9 9 6 6 9-9c4 4 5 11 2 16-4 6-11 9-18 7L67 97c-4 4-10 4-13 0s-4-9 0-13z" fill="${accentHex}" stroke="#0B1B3A" stroke-width="3.5" stroke-linejoin="round"/>`
            : iconType === 'box'
              ? `<path d="M52 50l32-16 32 16v34l-32 16-32-16V50zm0 0l32 16 32-16m-32 16v34" fill="none" stroke="#0B1B3A" stroke-width="4" stroke-linejoin="round"/><path d="M52 50l32-16 32 16-32 16-32-16z" fill="${accentHex}" opacity="0.4"/>`
              : `<rect x="58" y="42" width="52" height="52" rx="10" fill="${accentHex}" stroke="#0B1B3A" stroke-width="4"/><path d="M84 52v32M68 68h32" stroke="#0B1B3A" stroke-width="4" stroke-linecap="round"/>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 168 126">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#F4F7FB"/>
        <stop offset="100%" stop-color="#E2E8F0"/>
      </linearGradient>
    </defs>
    <rect width="168" height="126" fill="url(#bg)"/>
    <circle cx="84" cy="64" r="46" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5"/>
    ${iconSvg}
    <rect x="12" y="10" width="44" height="16" rx="3" fill="#0B1B3A"/>
    <text x="34" y="21" text-anchor="middle" font-family="Arial,sans-serif" font-size="8" font-weight="700" fill="#D9AA32">${badgeText}</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim())}`;
}

export function createInitialCatalogSeed(now: string): {
  catalogCategories: CatalogCategory[];
  catalogItems: CatalogItem[];
} {
  const catalogCategories: CatalogCategory[] = [
    {
      id: 'ecat_01',
      name: 'Alat Pelindung Diri (APD / K3)',
      description: 'Perlengkapan keselamatan kerja standar proyek konstruksi, manufaktur, dan logistik.',
      sortOrder: 1,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecat_02',
      name: 'Kelistrikan & Otomasi Industri',
      description: 'Komponen panel kontrol, proteksi arus, kabel daya, dan pencahayaan area pabrik.',
      sortOrder: 2,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecat_03',
      name: 'Perpipaan, Valve & Plumbing',
      description: 'Sistem perpipaan bertekanan tinggi, ball valve stainless steel, flange, dan fitting.',
      sortOrder: 3,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecat_04',
      name: 'Perkakas, MRO & Bengkel',
      description: 'Power tools, hand tools presisi, kawat las, bearing, dan kebutuhan maintenance.',
      sortOrder: 4,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecat_05',
      name: 'Kemasan, ATK & Kebersihan Industri',
      description: 'Material packing gudang, perlengkapan kantor korporat, serta cairan kimia kebersihan.',
      sortOrder: 5,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const catalogItems: CatalogItem[] = [
    {
      id: 'ecit_01',
      categoryId: 'ecat_01',
      categoryName: 'Alat Pelindung Diri (APD / K3)',
      name: 'Helm Proyek Safety MSA V-Gard',
      sku: 'PPE-HLM-001',
      description: 'Helm keselamatan polietilena high-density standar ANSI/ISEA Z89.1 dengan suspensi Fas-Trac nyaman.',
      highlights: 'Tahan benturan · Tersedia opsi logo perusahaan',
      unitLabel: 'PCS',
      priceDisplay: 'Rp 135.000 / Pcs',
      imageUrl: makeProductThumbSvg('#D9AA32', 'APD K3', 'helmet'),
      isFeatured: true,
      published: true,
      sortOrder: 1,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecit_02',
      categoryId: 'ecat_01',
      categoryName: 'Alat Pelindung Diri (APD / K3)',
      name: 'Sepatu Safety Krusher Steel Toe',
      sku: 'PPE-SHO-002',
      description: 'Sepatu kerja kulit asli berpelindung baja 200 Joule dengan sol anti-slip tahan oli dan bahan kimia.',
      highlights: 'SNI 7079 · Ukuran 38–45 ready stock',
      unitLabel: 'PASANG',
      priceDisplay: 'Rp 545.000 / Psg',
      imageUrl: makeProductThumbSvg('#1B5E99', 'SAFETY', 'helmet'),
      isFeatured: false,
      published: true,
      sortOrder: 2,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecit_03',
      categoryId: 'ecat_02',
      categoryName: 'Kelistrikan & Otomasi Industri',
      name: 'MCB & Kontaktor Panel Schneider Acti9',
      sku: 'ELK-MCB-007',
      description: 'Perangkat pemutus arus otomatis 3-Phase dan kontaktor magnetik untuk proteksi motor serta panel induk.',
      highlights: 'Original Bergaransi · Siap pengadaan proyek MEP',
      unitLabel: 'PCS',
      priceDisplay: 'Rp 375.000 / Pcs',
      imageUrl: makeProductThumbSvg('#D9AA32', 'ELEKTRIK', 'bolt'),
      isFeatured: true,
      published: true,
      sortOrder: 1,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecit_04',
      categoryId: 'ecat_02',
      categoryName: 'Kelistrikan & Otomasi Industri',
      name: 'Lampu LED Highbay Philips 150W IP65',
      sku: 'ELK-LED-008',
      description: 'Lampu gantung gudang dan area produksi efisiensi tinggi tahan debu serta cipratan air IP65.',
      highlights: '19.500 Lumen · Umur pakai 50.000 jam',
      unitLabel: 'UNIT',
      priceDisplay: 'Rp 1.590.000 / Unit',
      imageUrl: makeProductThumbSvg('#1B5E99', 'LIGHTING', 'bolt'),
      isFeatured: false,
      published: true,
      sortOrder: 2,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecit_05',
      categoryId: 'ecat_03',
      categoryName: 'Perpipaan, Valve & Plumbing',
      name: 'Ball Valve Stainless Steel SS316 2 Inch',
      sku: 'PIP-VLV-012',
      description: 'Katup bola industri anti-korosi material SS316 PN40 untuk instalasi fluida, steam, dan kimia ringan.',
      highlights: 'Tahan korosi tinggi · Sertifikat mill test tersedia',
      unitLabel: 'PCS',
      priceDisplay: 'Rp 820.000 / Pcs',
      imageUrl: makeProductThumbSvg('#0EA5E9', 'PIPING', 'valve'),
      isFeatured: true,
      published: true,
      sortOrder: 1,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecit_06',
      categoryId: 'ecat_03',
      categoryName: 'Perpipaan, Valve & Plumbing',
      name: 'Pipa HDPE PN12.5 & Flange Carbon Steel',
      sku: 'PIP-HDP-013',
      description: 'Paket pipa jaringan air bersih bertekanan dan sambungan flange ANSI 150# untuk infrastruktur pabrik.',
      highlights: 'Custom panjang & fitting lengkap',
      unitLabel: 'ROLL',
      priceDisplay: 'Rp 3.490.000 / Roll',
      imageUrl: makeProductThumbSvg('#1B5E99', 'FLUID', 'valve'),
      isFeatured: false,
      published: true,
      sortOrder: 2,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecit_07',
      categoryId: 'ecat_04',
      categoryName: 'Perkakas, MRO & Bengkel',
      name: 'Mesin Bor Cordless Makita 18V & Gerinda Bosch',
      sku: 'TLS-DRL-015',
      description: 'Perkakas listrik bertenaga baterai brushless & mesin gerinda heavy-duty untuk tim maintenance lapangan.',
      highlights: 'Garansi resmi 12 bulan · Baterai Li-Ion 2x',
      unitLabel: 'SET',
      priceDisplay: 'Hubungi Sales B2B',
      imageUrl: makeProductThumbSvg('#D9AA32', 'TOOLS', 'wrench'),
      isFeatured: true,
      published: true,
      sortOrder: 1,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecit_08',
      categoryId: 'ecat_04',
      categoryName: 'Perkakas, MRO & Bengkel',
      name: 'Kunci Ring Pas Set Tekiro & Bearing SKF',
      sku: 'TLS-WRC-017',
      description: 'Set kunci Chrome-Vanadium presisi tinggi dan bearing industri SKF untuk perawatan mesin produksi.',
      highlights: 'Standar DIN/JIS · Ready berbagai ukuran',
      unitLabel: 'SET',
      priceDisplay: 'Rp 675.000 / Set',
      imageUrl: makeProductThumbSvg('#1B5E99', 'MRO PART', 'wrench'),
      isFeatured: false,
      published: true,
      sortOrder: 2,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecit_09',
      categoryId: 'ecat_05',
      categoryName: 'Kemasan, ATK & Kebersihan Industri',
      name: 'Stretch Film Wrapping & Master Box Kardus',
      sku: 'PKG-STF-021',
      description: 'Plastik wrapping palet elastis daya rekat tinggi dan karton box double wall custom ukuran gudang.',
      highlights: 'Bisa custom cetak logo & ukuran box',
      unitLabel: 'ROLL',
      priceDisplay: 'Rp 85.000 / Roll',
      imageUrl: makeProductThumbSvg('#D9AA32', 'PACKING', 'box'),
      isFeatured: false,
      published: true,
      sortOrder: 1,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecit_10',
      categoryId: 'ecat_05',
      categoryName: 'Kemasan, ATK & Kebersihan Industri',
      name: 'Industrial Degreaser HD & Kain Majun Katun',
      sku: 'CLN-DGR-025',
      description: 'Cairan pembersih oli & gemuk mesin non-korosif kemasan jerigen 20L beserta kain majun katun bersih.',
      highlights: 'Aman untuk lantai bengkel & logam',
      unitLabel: 'DRUM 20L',
      priceDisplay: 'Rp 640.000 / Drum',
      imageUrl: makeProductThumbSvg('#0EA5E9', 'HYGIENE', 'sparkle'),
      isFeatured: false,
      published: true,
      sortOrder: 2,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
  ];

  return { catalogCategories, catalogItems };
}
