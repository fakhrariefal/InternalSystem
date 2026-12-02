import type { CatalogBrand, CatalogCategory, CatalogItem } from './types';

function makeProductThumbSvg(
  accentHex: string,
  badgeText: string,
  iconType: 'helmet' | 'bolt' | 'valve' | 'wrench' | 'box' | 'sparkle',
  variantHex: string = '#FFFFFF'
): string {
  const iconSvg =
    iconType === 'helmet'
      ? `<path d="M52 72c0-18 14-32 32-32s32 14 32 32H52zm-6 0h76c3 0 5 3 5 6v4H41v-4c0-3 2-6 5-6zm28-32v14m20-10v10" stroke="#0B1B3A" stroke-width="4" fill="${accentHex}" stroke-linecap="round" stroke-linejoin="round"/>`
      : iconType === 'bolt'
        ? `<rect x="52" y="34" width="64" height="58" rx="6" fill="${variantHex}" stroke="#0B1B3A" stroke-width="4"/><path d="M88 44L72 65h14l-6 18 18-22H84l4-17z" fill="${accentHex}" stroke="#0B1B3A" stroke-width="2.5" stroke-linejoin="round"/>`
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
    <rect x="12" y="10" width="48" height="16" rx="3" fill="#0B1B3A"/>
    <text x="36" y="21" text-anchor="middle" font-family="Arial,sans-serif" font-size="8" font-weight="700" fill="#D9AA32">${badgeText}</text>
  </svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim())}`;
}

export function createInitialCatalogBrands(): CatalogBrand[] {
  return [
    { id: 'ebrnd_01', name: 'MSA Safety', description: 'Perlengkapan keselamatan & proteksi kepala standar ANSI', active: true },
    { id: 'ebrnd_02', name: 'Krusher', description: 'Sepatu safety kulit heavy-duty SNI', active: true },
    { id: 'ebrnd_03', name: 'Schneider Electric', description: 'Komponen panel distribusi & proteksi arus industri', active: true },
    { id: 'ebrnd_04', name: 'Philips Lighting', description: 'Solusi pencahayaan industrial & gudang efisiensi tinggi', active: true },
    { id: 'ebrnd_05', name: 'Kitz Industrial', description: 'Valve stainless steel & brass bertekanan tinggi', active: true },
    { id: 'ebrnd_06', name: 'Makita', description: 'Power tools cordless & bengkel proyek', active: true },
    { id: 'ebrnd_07', name: 'Tekiro & SKF', description: 'Hand tools presisi & bearing maintenance industri', active: true },
    { id: 'ebrnd_08', name: 'Domestiq Pro', description: 'Kebutuhan packing, kimia kebersihan & MRO custom PT Domestiq Hub Indonesia', active: true },
  ];
}

export function createInitialCatalogSeed(now: string): {
  catalogBrands: CatalogBrand[];
  catalogCategories: CatalogCategory[];
  catalogItems: CatalogItem[];
} {
  const catalogBrands = createInitialCatalogBrands();

  const catalogCategories: CatalogCategory[] = [
    // Level 1 (Kategori Utama)
    {
      id: 'ecat_01',
      name: 'Alat Pelindung Diri (APD / K3)',
      description: 'Perlengkapan keselamatan kerja standar proyek konstruksi, manufaktur, dan logistik.',
      parentId: null,
      level: 1,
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
      parentId: null,
      level: 1,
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
      parentId: null,
      level: 1,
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
      parentId: null,
      level: 1,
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
      parentId: null,
      level: 1,
      sortOrder: 5,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },

    // Level 2 (Sub-kategori)
    {
      id: 'ecat_l2_01',
      name: 'Pelindung Kepala & Wajah',
      description: 'Helm safety proyek, visor pelindung, dan suspensi standar ANSI.',
      parentId: 'ecat_01',
      level: 2,
      sortOrder: 1,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecat_l2_02',
      name: 'Pelindung Kaki (Safety Shoes)',
      description: 'Sepatu safety tahan benturan 200 Joule & tahan minyak.',
      parentId: 'ecat_01',
      level: 2,
      sortOrder: 2,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecat_l2_03',
      name: 'Komponen Panel & Proteksi',
      description: 'MCB, MCCB, kontaktor, dan relai kontrol daya industri.',
      parentId: 'ecat_02',
      level: 2,
      sortOrder: 1,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecat_l2_04',
      name: 'Pencahayaan Area Pabrik & Gudang',
      description: 'Lampu LED Highbay & floodlight tahan cuaca IP65/IP66.',
      parentId: 'ecat_02',
      level: 2,
      sortOrder: 2,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecat_l2_05',
      name: 'Industrial Valve & Flange',
      description: 'Katup aliran fluida industri dan sambungan flange standar ANSI/JIS.',
      parentId: 'ecat_03',
      level: 2,
      sortOrder: 1,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecat_l2_06',
      name: 'Power Tools & Hand Tools',
      description: 'Mesin bor baterai, gerinda, dan set perkakas bengkel.',
      parentId: 'ecat_04',
      level: 2,
      sortOrder: 1,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecat_l2_07',
      name: 'Packing Logistik & Chemical',
      description: 'Stretch film palet, karton box, dan degreaser bengkel.',
      parentId: 'ecat_05',
      level: 2,
      sortOrder: 1,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },

    // Level 3 (Sub-sub-kategori opsional contoh)
    {
      id: 'ecat_l3_01',
      name: 'Helm Proyek Standar ANSI',
      description: 'Varian helm keselamatan konstruksi berat & kelistrikan.',
      parentId: 'ecat_l2_01',
      level: 3,
      sortOrder: 1,
      active: true,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ecat_l3_02',
      name: 'Breaker & Kontaktor 3-Phase',
      description: 'Proteksi sirkuit 3 fasa hingga kapasitas beban tinggi.',
      parentId: 'ecat_l2_03',
      level: 3,
      sortOrder: 1,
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
      subCategoryId: 'ecat_l2_01',
      subCategoryName: 'Pelindung Kepala & Wajah',
      subSubCategoryId: 'ecat_l3_01',
      subSubCategoryName: 'Helm Proyek Standar ANSI',
      brand: 'MSA Safety',
      name: 'Helm Proyek Safety MSA V-Gard',
      sku: 'PPE-HLM-001',
      description:
        'Helm keselamatan polietilena high-density standar ANSI/ISEA Z89.1 dengan suspensi Fas-Trac nyaman untuk proyek konstruksi & tambang.',
      descriptionHtml:
        '<p><strong>Helm Keselamatan Kerja Standar Proyek Nasional &amp; Internasional.</strong> Terbuat dari material cangkang <em>High-Density Polyethylene (HDPE)</em> dengan ketahanan benturan optimal.</p><ul><li><strong>Standar Uji:</strong> ANSI/ISEA Z89.1 Type I Class E &amp; C</li><li><strong>Suspensi:</strong> 4-Point Fas-Trac III Ratchet yang nyaman dipakai seharian</li><li><strong>Kustomisasi:</strong> Tersedia opsi sablon/stiker logo perusahaan klien</li></ul>',
      highlights: 'Tahan benturan · Tersedia opsi logo perusahaan',
      unitLabel: 'PCS',
      priceDisplay: 'Rp 135.000 / Pcs',
      imageUrl: makeProductThumbSvg('#D9AA32', 'APD K3', 'helmet'),
      galleryImages: [
        makeProductThumbSvg('#D9AA32', 'APD K3', 'helmet'),
        makeProductThumbSvg('#1B5E99', 'VARIAN BIRU', 'helmet'),
      ],
      variants: [
        { id: 'var_01_1', attributeType: 'Warna', name: 'Kuning Proyek (Standar)', sku: 'PPE-HLM-001-YLW', note: 'Supervisor & Lapangan' },
        { id: 'var_01_2', attributeType: 'Warna', name: 'Putih (Manajemen / HSE)', sku: 'PPE-HLM-001-WHT', note: 'Engineer & Manajer' },
        { id: 'var_01_3', attributeType: 'Warna', name: 'Merah / Biru / Hijau', sku: 'PPE-HLM-001-COL', note: 'Tim Teknis & Tamu' },
      ],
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
      subCategoryId: 'ecat_l2_02',
      subCategoryName: 'Pelindung Kaki (Safety Shoes)',
      brand: 'Krusher',
      name: 'Sepatu Safety Krusher Steel Toe',
      sku: 'PPE-SHO-002',
      description:
        'Sepatu kerja kulit asli berpelindung baja 200 Joule dengan sol anti-slip tahan oli dan bahan kimia ringan.',
      descriptionHtml:
        '<p>Dirancang khusus untuk ketahanan maksimal di area pabrik, bengkel, dan konstruksi berat.</p><ul><li><strong>Pelindung Jari:</strong> Extra-wide Steel Toe Cap 200 Joule</li><li><strong>Outsole:</strong> Dual-density PU anti-slip, tahan oli, dan antistatik</li><li><strong>Sertifikasi:</strong> SNI 7079 &amp; EN ISO 20345</li></ul>',
      highlights: 'SNI 7079 · Ukuran 38–45 ready stock',
      unitLabel: 'PASANG',
      priceDisplay: 'Rp 545.000 / Psg',
      imageUrl: makeProductThumbSvg('#1B5E99', 'SAFETY', 'helmet'),
      galleryImages: [makeProductThumbSvg('#1B5E99', 'SAFETY', 'helmet')],
      variants: [
        { id: 'var_02_1', attributeType: 'Model', name: 'Dallas (Low Cut Slip-On)', sku: 'PPE-SHO-002-LOW' },
        { id: 'var_02_2', attributeType: 'Model', name: 'Texas (High Cut Tali)', sku: 'PPE-SHO-002-HI' },
        { id: 'var_02_3', attributeType: 'Ukuran', name: 'Size 38 s/d 45', sku: 'PPE-SHO-002-SZ' },
      ],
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
      subCategoryId: 'ecat_l2_03',
      subCategoryName: 'Komponen Panel & Proteksi',
      subSubCategoryId: 'ecat_l3_02',
      subSubCategoryName: 'Breaker & Kontaktor 3-Phase',
      brand: 'Schneider Electric',
      name: 'MCB & Kontaktor Panel Schneider Acti9',
      sku: 'ELK-MCB-007',
      description:
        'Perangkat pemutus arus otomatis 3-Phase dan kontaktor magnetik untuk proteksi motor serta panel induk.',
      descriptionHtml:
        '<p><strong>Solusi Proteksi Distribusi Daya Industri</strong> dengan respons trip akurat dan daya tahan siklus switching tinggi.</p><ul><li><strong>Seri Resmi:</strong> Acti9 iC60N / Easy9 &amp; TeSys D Kontaktor</li><li><strong>Kapasitas Putus:</strong> 6kA – 10kA standar IEC 60898-1</li><li><strong>Kelengkapan:</strong> Dukungan Certificate of Origin &amp; garansi resmi</li></ul>',
      highlights: 'Original Bergaransi · Siap pengadaan proyek MEP',
      unitLabel: 'PCS',
      priceDisplay: 'Rp 375.000 / Pcs',
      imageUrl: makeProductThumbSvg('#D9AA32', 'ELEKTRIK', 'bolt'),
      galleryImages: [
        makeProductThumbSvg('#D9AA32', 'ELEKTRIK', 'bolt'),
        makeProductThumbSvg('#0EA5E9', '3-PHASE', 'bolt', '#F8FAFC'),
      ],
      variants: [
        { id: 'var_03_1', attributeType: 'Kapasitas', name: 'MCB 3P 16A Curva C', sku: 'ELK-MCB-007-16A' },
        { id: 'var_03_2', attributeType: 'Kapasitas', name: 'MCB 3P 32A Curva C', sku: 'ELK-MCB-007-32A' },
        { id: 'var_03_3', attributeType: 'Tipe', name: 'Kontaktor LC1D25 (220V Coil)', sku: 'ELK-KNT-025' },
      ],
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
      subCategoryId: 'ecat_l2_04',
      subCategoryName: 'Pencahayaan Area Pabrik & Gudang',
      brand: 'Philips Lighting',
      name: 'Lampu LED Highbay Philips 150W IP65',
      sku: 'ELK-LED-008',
      description:
        'Lampu gantung gudang dan area produksi efisiensi tinggi tahan debu serta cipratan air IP65.',
      descriptionHtml:
        '<p>Pencahayaan industri hemat energi hingga 55% dibanding lampu konvensional HPI-T.</p><ul><li><strong>Efikasi Cahaya:</strong> 130 lm/W (Total 19.500 Lumen)</li><li><strong>Proteksi:</strong> IP65 Dustproof &amp; Waterproof + IK07 Impact Rating</li></ul>',
      highlights: '19.500 Lumen · Umur pakai 50.000 jam',
      unitLabel: 'UNIT',
      priceDisplay: 'Rp 1.590.000 / Unit',
      imageUrl: makeProductThumbSvg('#1B5E99', 'LIGHTING', 'bolt'),
      galleryImages: [makeProductThumbSvg('#1B5E99', 'LIGHTING', 'bolt')],
      variants: [
        { id: 'var_04_1', attributeType: 'Daya', name: '100 Watt (Cool Daylight 6500K)', sku: 'ELK-LED-100' },
        { id: 'var_04_2', attributeType: 'Daya', name: '150 Watt (Cool Daylight 6500K)', sku: 'ELK-LED-150' },
        { id: 'var_04_3', attributeType: 'Daya', name: '200 Watt (Gudang Tinggi >10m)', sku: 'ELK-LED-200' },
      ],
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
      subCategoryId: 'ecat_l2_05',
      subCategoryName: 'Industrial Valve & Flange',
      brand: 'Kitz Industrial',
      name: 'Ball Valve Stainless Steel SS316 2 Inch',
      sku: 'PIP-VLV-012',
      description:
        'Katup bola industri anti-korosi material SS316 PN40 untuk instalasi fluida, steam, dan kimia ringan.',
      descriptionHtml:
        '<p>Katup presisi <em>Full Bore 2-Piece / 3-Piece</em> dengan PTFE seat tahan temperatur dan korosi kimia.</p><ul><li><strong>Material Body:</strong> CF8M / Stainless Steel 316</li><li><strong>Koneksi:</strong> Drat BSPT/NPT maupun Flange ANSI 150#</li></ul>',
      highlights: 'Tahan korosi tinggi · Sertifikat mill test tersedia',
      unitLabel: 'PCS',
      priceDisplay: 'Rp 820.000 / Pcs',
      imageUrl: makeProductThumbSvg('#0EA5E9', 'PIPING', 'valve'),
      galleryImages: [makeProductThumbSvg('#0EA5E9', 'PIPING', 'valve')],
      variants: [
        { id: 'var_05_1', attributeType: 'Ukuran', name: '1 Inch (DN25)', sku: 'PIP-VLV-100' },
        { id: 'var_05_2', attributeType: 'Ukuran', name: '2 Inch (DN50)', sku: 'PIP-VLV-200' },
        { id: 'var_05_3', attributeType: 'Ukuran', name: '3 Inch (Flange End)', sku: 'PIP-VLV-300' },
      ],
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
      subCategoryId: 'ecat_l2_05',
      subCategoryName: 'Industrial Valve & Flange',
      brand: 'Domestiq Pro',
      name: 'Pipa HDPE PN12.5 & Flange Carbon Steel',
      sku: 'PIP-HDP-013',
      description:
        'Paket pipa jaringan air bersih bertekanan dan sambungan flange ANSI 150# untuk infrastruktur pabrik.',
      highlights: 'Custom panjang & fitting lengkap',
      unitLabel: 'ROLL',
      priceDisplay: 'Rp 3.490.000 / Roll',
      imageUrl: makeProductThumbSvg('#1B5E99', 'FLUID', 'valve'),
      galleryImages: [makeProductThumbSvg('#1B5E99', 'FLUID', 'valve')],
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
      subCategoryId: 'ecat_l2_06',
      subCategoryName: 'Power Tools & Hand Tools',
      brand: 'Makita',
      name: 'Mesin Bor Cordless Makita 18V & Gerinda Bosch',
      sku: 'TLS-DRL-015',
      description:
        'Perkakas listrik bertenaga baterai brushless & mesin gerinda heavy-duty untuk tim maintenance lapangan.',
      highlights: 'Garansi resmi 12 bulan · Baterai Li-Ion 2x',
      unitLabel: 'SET',
      priceDisplay: 'Hubungi Sales B2B',
      imageUrl: makeProductThumbSvg('#D9AA32', 'TOOLS', 'wrench'),
      galleryImages: [makeProductThumbSvg('#D9AA32', 'TOOLS', 'wrench')],
      variants: [
        { id: 'var_07_1', attributeType: 'Paket', name: 'Bor Hammer Cordless + 2 Baterai 5.0Ah', sku: 'TLS-DRL-015-5AH' },
        { id: 'var_07_2', attributeType: 'Paket', name: 'Gerinda Tangan 4 Inch Heavy-Duty', sku: 'TLS-GRD-015-4IN' },
      ],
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
      subCategoryId: 'ecat_l2_06',
      subCategoryName: 'Power Tools & Hand Tools',
      brand: 'Tekiro & SKF',
      name: 'Kunci Ring Pas Set Tekiro & Bearing SKF',
      sku: 'TLS-WRC-017',
      description:
        'Set kunci Chrome-Vanadium presisi tinggi dan bearing industri SKF untuk perawatan mesin produksi.',
      highlights: 'Standar DIN/JIS · Ready berbagai ukuran',
      unitLabel: 'SET',
      priceDisplay: 'Rp 675.000 / Set',
      imageUrl: makeProductThumbSvg('#1B5E99', 'MRO PART', 'wrench'),
      galleryImages: [makeProductThumbSvg('#1B5E99', 'MRO PART', 'wrench')],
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
      subCategoryId: 'ecat_l2_07',
      subCategoryName: 'Packing Logistik & Chemical',
      brand: 'Domestiq Pro',
      name: 'Stretch Film Wrapping & Master Box Kardus',
      sku: 'PKG-STF-021',
      description:
        'Plastik wrapping palet elastis daya rekat tinggi dan karton box double wall custom ukuran gudang.',
      highlights: 'Bisa custom cetak logo & ukuran box',
      unitLabel: 'ROLL',
      priceDisplay: 'Rp 85.000 / Roll',
      imageUrl: makeProductThumbSvg('#D9AA32', 'PACKING', 'box'),
      galleryImages: [makeProductThumbSvg('#D9AA32', 'PACKING', 'box')],
      variants: [
        { id: 'var_09_1', attributeType: 'Ukuran', name: '50 cm x 300 m (17 Micron)', sku: 'PKG-STF-021-300' },
        { id: 'var_09_2', attributeType: 'Tipe', name: 'Master Box Double Wall Custom Print', sku: 'PKG-BOX-CUST' },
      ],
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
      subCategoryId: 'ecat_l2_07',
      subCategoryName: 'Packing Logistik & Chemical',
      brand: 'Domestiq Pro',
      name: 'Industrial Degreaser HD & Kain Majun Katun',
      sku: 'CLN-DGR-025',
      description:
        'Cairan pembersih oli & gemuk mesin non-korosif kemasan jerigen 20L beserta kain majun katun bersih.',
      highlights: 'Aman untuk lantai bengkel & logam',
      unitLabel: 'DRUM 20L',
      priceDisplay: 'Rp 640.000 / Drum',
      imageUrl: makeProductThumbSvg('#0EA5E9', 'HYGIENE', 'sparkle'),
      galleryImages: [makeProductThumbSvg('#0EA5E9', 'HYGIENE', 'sparkle')],
      isFeatured: false,
      published: true,
      sortOrder: 2,
      createdBy: 'usr_superadmin_01',
      createdAt: now,
      updatedAt: now,
    },
  ];

  return { catalogBrands, catalogCategories, catalogItems };
}
