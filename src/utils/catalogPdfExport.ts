import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  CATALOG_VALUE_PILLARS,
  formatCatalogMetaLine,
  formatVariantsSummary,
  getCatalogMonogram,
  getCategoryPathLabels,
  getItemGalleryImages,
  sanitizeCatalogQty,
  type CatalogCategoryGroup,
  type CustomRfqItem,
  type PublicCompanyProfile,
} from '../models/catalogModel';
import {
  resolveCompanyLogoSrc,
  sanitizePdfFilename,
  sanitizePdfTextForBuiltinFont,
  type PdfHeaderStyle,
} from '../models/pdfHelpers';
import { richHtmlToStructuredLines } from '../models/richTextSanitizer';
import type { CatalogCategory, CatalogItem } from '../models/types';
import {
  generateQrDataUrl,
  loadRasterImageForPdf,
  registerPdfFonts,
  type PdfFontSuite,
  type PdfRasterImage,
} from '../services/pdfEngine';

export type CatalogPdfLayoutMode = 'grid' | 'spec_sheet';

export interface ExportCatalogPdfOptions {
  company: PublicCompanyProfile;
  groups: CatalogCategoryGroup[];
  categories?: CatalogCategory[];
  customItems?: CustomRfqItem[];
  refCode?: string;
  publicUrl: string;
  fileName?: string;
  hidePrices?: boolean;
  recipientName?: string;
  customNote?: string;
  brochureTitle?: string;
  layoutMode?: CatalogPdfLayoutMode;
  headerStyle?: PdfHeaderStyle;
}

interface TocLinkSlot {
  tocPage: number;
  x: number;
  y: number;
  w: number;
  h: number;
  pageLabelX: number;
  pageLabelY: number;
  categoryId: string;
}

function pText(text: string | undefined, fonts: PdfFontSuite): string {
  const raw = text || '';
  return fonts.hasUnicode ? raw : sanitizePdfTextForBuiltinFont(raw);
}

function buildItemRfqUrl(publicUrl: string, item: CatalogItem): string {
  const key = (item.sku || item.id || '').trim();
  if (!key) return publicUrl;
  const sep = publicUrl.includes('?') ? '&' : '?';
  return `${publicUrl}${sep}quote_sku=${encodeURIComponent(key)}`;
}

function drawContinuationHeader(
  doc: jsPDF,
  fonts: PdfFontSuite,
  companyName: string,
  pageWidth: number,
  margin: number,
  headerStyle: PdfHeaderStyle,
  layoutMode: CatalogPdfLayoutMode
): number {
  const modeLabel =
    layoutMode === 'spec_sheet'
      ? 'SPESIFIKASI TEKNIS B2B'
      : 'E-KATALOG PRODUK RESMI';

  if (headerStyle === 'classic') {
    doc.setFillColor(11, 27, 58);
    doc.rect(0, 0, pageWidth, 12.5, 'F');
    doc.setFillColor(217, 170, 50);
    doc.rect(0, 12.5, pageWidth, 0.7, 'F');

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(255, 255, 255);
    doc.text(pText(companyName.toUpperCase(), fonts), margin, 8.1);

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(217, 170, 50);
    doc.text(modeLabel, pageWidth - margin, 8.1, { align: 'right' });
    return 19.5;
  }

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(11, 27, 58);
  doc.text(pText(companyName.toUpperCase(), fonts), margin, 9);

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(7.3);
  doc.setTextColor(27, 94, 153);
  doc.text(modeLabel, pageWidth - margin, 9, { align: 'right' });

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.line(margin, 12, pageWidth - margin, 12);
  doc.setFillColor(217, 170, 50);
  doc.rect(margin, 12, 30, 0.65, 'F');

  return 19;
}

function drawCoverMasthead(params: {
  doc: jsPDF;
  fonts: PdfFontSuite;
  companyName: string;
  tagline?: string;
  logoImg: PdfRasterImage | null;
  pageWidth: number;
  margin: number;
  contentWidth: number;
  groupsCount: number;
  totalItems: number;
  mainHeadline: string;
  cleanRecipient: string;
  refCode?: string;
  headerStyle: PdfHeaderStyle;
  layoutMode: CatalogPdfLayoutMode;
}): number {
  const {
    doc,
    fonts,
    companyName,
    tagline,
    logoImg,
    pageWidth,
    margin,
    contentWidth,
    groupsCount,
    totalItems,
    mainHeadline,
    cleanRecipient,
    refCode,
    headerStyle,
    layoutMode,
  } = params;

  const dateLabel = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const editionKicker =
    layoutMode === 'spec_sheet'
      ? 'DOKUMEN SPESIFIKASI TEKNIS B2B'
      : 'E-KATALOG PRODUK RESMI B2B';
  const metaSummary = [
    refCode ? `Ref: ${refCode}` : '',
    `${groupsCount} Kategori`,
    `${totalItems} Produk`,
    dateLabel,
  ]
    .filter(Boolean)
    .join('  ·  ');
  const subtitleText = cleanRecipient
    ? `Disusun khusus untuk ${cleanRecipient}  —  ${tagline || 'One Stop B2B Supply Solution'}`
    : `${tagline || 'One Stop Business Solution Untuk Kebutuhan Perusahaan'}  —  ${companyName}`;

  if (headerStyle === 'classic') {
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(15.5);
    const headlineLines = (
      doc.splitTextToSize(pText(mainHeadline, fonts), contentWidth) as string[]
    ).slice(0, 2);
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(8.2);
    const subtitleLines = (
      doc.splitTextToSize(pText(subtitleText, fonts), contentWidth) as string[]
    ).slice(0, 2);

    const titleY = 27.5;
    const subY = titleY + headlineLines.length * 6.0 + 1.2;
    const mastheadH = Math.max(41, subY + subtitleLines.length * 3.8 + 4.5);

    doc.setFillColor(11, 27, 58);
    doc.rect(0, 0, pageWidth, mastheadH, 'F');
    doc.setFillColor(217, 170, 50);
    doc.rect(0, mastheadH, pageWidth, 1.0, 'F');

    if (logoImg) {
      const boxW = 40;
      const boxH = 12;
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(margin, 6.5, boxW, boxH, 1.4, 1.4, 'F');
      const ratio = Math.min((boxW - 4) / logoImg.width, (boxH - 2.6) / logoImg.height);
      const drawW = logoImg.width * ratio;
      const drawH = logoImg.height * ratio;
      doc.addImage(
        logoImg.dataUrl,
        logoImg.format,
        margin + (boxW - drawW) / 2,
        6.5 + (boxH - drawH) / 2,
        drawW,
        drawH
      );
    } else {
      doc.setFont(fonts.sans, 'bold');
      doc.setFontSize(11.5);
      doc.setTextColor(255, 255, 255);
      doc.text(pText(companyName.toUpperCase(), fonts), margin, 13.8);
    }

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(217, 170, 50);
    doc.text(editionKicker, pageWidth - margin, 10.5, { align: 'right' });

    doc.setFont(fonts.mono, 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(203, 213, 225);
    doc.text(pText(metaSummary, fonts), pageWidth - margin, 15.2, { align: 'right' });

    doc.setDrawColor(30, 58, 102);
    doc.setLineWidth(0.25);
    doc.line(margin, 21.2, pageWidth - margin, 21.2);

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(15.5);
    doc.setTextColor(255, 255, 255);
    doc.text(headlineLines, margin, titleY);

    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(203, 213, 225);
    doc.text(subtitleLines, margin, subY);

    return mastheadH + 6.5;
  }

  // Clean Editorial White Letterhead (Ink-Saving & Crisp Executive Look)
  if (logoImg) {
    const boxW = 42;
    const boxH = 12.5;
    const ratio = Math.min(boxW / logoImg.width, boxH / logoImg.height);
    const drawW = logoImg.width * ratio;
    const drawH = logoImg.height * ratio;
    doc.addImage(
      logoImg.dataUrl,
      logoImg.format,
      margin,
      7 + (boxH - drawH) / 2,
      drawW,
      drawH
    );
  } else {
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(12);
    doc.setTextColor(11, 27, 58);
    doc.text(pText(companyName.toUpperCase(), fonts), margin, 14.5);
  }

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(27, 94, 153);
  doc.text(editionKicker, pageWidth - margin, 10.8, { align: 'right' });

  doc.setFont(fonts.mono, 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(100, 116, 139);
  doc.text(pText(metaSummary, fonts), pageWidth - margin, 15.6, { align: 'right' });

  // Architectural two-tone rule
  doc.setFillColor(11, 27, 58);
  doc.rect(margin, 22.5, contentWidth, 0.65, 'F');
  doc.setFillColor(217, 170, 50);
  doc.rect(margin, 22.5, 40, 0.75, 'F');

  let cursorY = 29.5;
  if (cleanRecipient) {
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.3);
    doc.setTextColor(27, 94, 153);
    doc.text(
      pText(`DISUSUN UNTUK: ${cleanRecipient.toUpperCase()}`, fonts),
      margin,
      cursorY
    );
    cursorY += 4.8;
  }

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(16.2);
  doc.setTextColor(11, 27, 58);
  const headlineLines = (
    doc.splitTextToSize(pText(mainHeadline, fonts), contentWidth) as string[]
  ).slice(0, 2);
  doc.text(headlineLines, margin, cursorY);
  cursorY += headlineLines.length * 6.2 + 0.6;

  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(71, 85, 105);
  const subtitleLines = (
    doc.splitTextToSize(pText(subtitleText, fonts), contentWidth) as string[]
  ).slice(0, 2);
  doc.text(subtitleLines, margin, cursorY);
  cursorY += subtitleLines.length * 4.0 + 2.5;

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(margin, cursorY, pageWidth - margin, cursorY);

  return cursorY + 4.8;
}

function drawCategoryBanner(
  doc: jsPDF,
  fonts: PdfFontSuite,
  group: CatalogCategoryGroup,
  y: number,
  margin: number,
  contentWidth: number,
  pageWidth: number
): number {
  const indexLabel = String(group.indexNumber).padStart(2, '0');

  doc.setFont(fonts.mono, 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(184, 137, 24);
  doc.text(indexLabel, margin, y + 5.2);

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(11.4);
  doc.setTextColor(11, 27, 58);
  doc.text(pText(group.category.name, fonts), margin + 8.5, y + 5.2);

  doc.setFont(fonts.mono, 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(100, 116, 139);
  doc.text(`${group.items.length} Produk`, pageWidth - margin, y + 5.1, {
    align: 'right',
  });

  doc.setFillColor(11, 27, 58);
  doc.rect(margin, y + 7.2, contentWidth, 0.55, 'F');
  doc.setFillColor(217, 170, 50);
  doc.rect(margin, y + 7.2, 24, 0.7, 'F');

  let nextY = y + 10.6;
  if (group.category.description) {
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(71, 85, 105);
    const catDesc = (
      doc.splitTextToSize(
        pText(group.category.description, fonts),
        contentWidth
      ) as string[]
    ).slice(0, 2);
    doc.text(catDesc, margin, nextY + 1.0);
    nextY += catDesc.length * 3.7 + 1.4;
  }

  return nextY;
}

interface GridCardMeasurement {
  kickerText: string;
  titleLines: string[];
  descLines: string[];
  variantLine: string;
  footerMetaText: string;
  cardHeight: number;
}

function measureGridCard(
  doc: jsPDF,
  fonts: PdfFontSuite,
  item: CatalogItem,
  cardW: number,
  imgBoxH: number,
  hidePrices: boolean
): GridCardMeasurement {
  const innerPad = 4.2;
  const innerW = cardW - innerPad * 2;

  const kickerText = pText(
    [item.brand?.toUpperCase(), item.sku].filter(Boolean).join('  ·  ') ||
      item.categoryName?.toUpperCase() ||
      'PRODUK B2B',
    fonts
  );

  const cleanTitle = pText(item.name, fonts);
  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(9.2);
  const titleLines = (doc.splitTextToSize(cleanTitle, innerW) as string[]).slice(0, 2);

  const structuredLines = item.descriptionHtml
    ? richHtmlToStructuredLines(item.descriptionHtml)
    : [];
  const rawDescLines =
    structuredLines.length > 0
      ? structuredLines
      : (item.description || '')
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);

  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(7.3);
  const descLines: string[] = [];
  for (const line of rawDescLines) {
    const wrapped = doc.splitTextToSize(pText(line, fonts), innerW) as string[];
    for (const wLine of wrapped) {
      if (descLines.length < 5) {
        descLines.push(wLine);
      }
    }
    if (descLines.length >= 5) break;
  }

  const varSummary = formatVariantsSummary(item.variants);
  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(6.8);
  const variantLine = varSummary
    ? (doc.splitTextToSize(pText(`Varian: ${varSummary}`, fonts), innerW) as string[])[0] || ''
    : '';

  const footerMetaParts: string[] = [];
  if (item.unitLabel?.trim()) footerMetaParts.push(`Satuan: ${item.unitLabel.trim()}`);
  if (!hidePrices && item.priceDisplay?.trim()) footerMetaParts.push(item.priceDisplay.trim());
  const footerMetaText = pText(footerMetaParts.join(' · '), fonts);

  const kickerH = 3.8;
  const titleH = Math.max(1, titleLines.length) * 4.0;
  const descH = Math.max(2, descLines.length) * 3.25;
  const variantH = variantLine ? 4.2 : 0;
  const footerH = 8.4;

  const computed = imgBoxH + 5.0 + kickerH + titleH + 1.8 + descH + variantH + 3.2 + footerH;

  return {
    kickerText,
    titleLines,
    descLines,
    variantLine,
    footerMetaText,
    cardHeight: Math.max(82, Math.min(106, computed)),
  };
}

function getStructuredItemLines(
  doc: jsPDF,
  fonts: PdfFontSuite,
  item: CatalogItem,
  maxWidth: number,
  maxLines: number
): string[] {
  const structured = item.descriptionHtml
    ? richHtmlToStructuredLines(item.descriptionHtml)
    : [];
  const baseLines =
    structured.length > 0
      ? structured
      : (item.description || '')
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);

  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(7.7);
  const out: string[] = [];
  for (const raw of baseLines) {
    const wrapped = doc.splitTextToSize(pText(raw, fonts), maxWidth) as string[];
    for (const line of wrapped) {
      if (out.length < maxLines) out.push(line);
    }
    if (out.length >= maxLines) break;
  }
  return out;
}

export async function exportCatalogBrochurePdf(
  options: ExportCatalogPdfOptions
): Promise<void> {
  const {
    company,
    groups,
    categories = [],
    customItems = [],
    refCode,
    publicUrl,
    hidePrices = true,
    recipientName,
    customNote,
    brochureTitle,
    layoutMode = 'grid',
    headerStyle = 'clean',
  } = options;

  const companyName = company.companyName || 'PT Domestiq Hub Indonesia';
  const cleanRecipient = (recipientName || '').trim();
  const cleanCustomNote = (customNote || '').trim();
  const defaultTitle =
    layoutMode === 'spec_sheet'
      ? 'KATALOG TEKNIS & SPESIFIKASI PRODUK B2B'
      : 'KATALOG PRODUK & SOLUSI PENGADAAN B2B';
  const mainHeadline = (brochureTitle || defaultTitle).toUpperCase();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const fonts = await registerPdfFonts(doc);
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const footerHeight = 13;
  const maxBodyY = pageHeight - footerHeight;

  const uniqueImages = new Set<string>();
  for (const grp of groups) {
    for (const item of grp.items) {
      const gallery = getItemGalleryImages(item);
      if (layoutMode === 'spec_sheet') {
        for (const url of gallery.slice(0, 4)) uniqueImages.add(url);
      } else if (gallery[0]) {
        uniqueImages.add(gallery[0]);
      }
    }
  }

  const logoSrc = resolveCompanyLogoSrc(company.logoUrl);

  const [logoImg, qrDataUrl, ...loadedImages] = await Promise.all([
    loadRasterImageForPdf(logoSrc, 420, 140, 'image/png'),
    generateQrDataUrl(publicUrl),
    ...Array.from(uniqueImages).map(async (url) => ({
      url,
      img: await loadRasterImageForPdf(url, 560, 420, 'image/jpeg'),
    })),
  ]);

  const imageMap = new Map<string, PdfRasterImage>();
  for (const entry of loadedImages) {
    if (entry.img) {
      imageMap.set(entry.url, entry.img);
    }
  }

  const totalItems = groups.reduce((acc, g) => acc + g.items.length, 0);

  // =========================================================================
  // PAGE 1: EDITORIAL MASTHEAD + VALUE STRIP + CLICKABLE TABLE OF CONTENTS
  // =========================================================================
  let y = drawCoverMasthead({
    doc,
    fonts,
    companyName,
    tagline: company.tagline,
    logoImg,
    pageWidth,
    margin,
    contentWidth,
    groupsCount: groups.length,
    totalItems,
    mainHeadline,
    cleanRecipient,
    refCode,
    headerStyle,
    layoutMode,
  });

  if (cleanCustomNote) {
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.7);
    const noteLines = doc.splitTextToSize(
      pText(`Catatan Kebutuhan: ${cleanCustomNote}`, fonts),
      contentWidth - 8
    ) as string[];
    const noteH = 5.4 + noteLines.slice(0, 3).length * 3.8;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.28);
    doc.roundedRect(margin, y, contentWidth, noteH, 1.4, 1.4, 'FD');
    doc.setTextColor(51, 65, 85);
    doc.text(noteLines.slice(0, 3), margin + 4, y + 4.7);
    y += noteH + 4.2;
  }

  // Editorial 3-Column Value Proposition Strip (No bulky circles or heavy boxes)
  const pillarStripH = 22.5;
  doc.setFillColor(248, 250, 252);
  doc.rect(margin, y, contentWidth, pillarStripH, 'F');
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.line(margin, y, margin + contentWidth, y);
  doc.line(margin, y + pillarStripH, margin + contentWidth, y + pillarStripH);

  const pillarColW = contentWidth / 3;
  CATALOG_VALUE_PILLARS.forEach((pillar, idx) => {
    const px = margin + idx * pillarColW;
    if (idx > 0) {
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(px, y + 3, px, y + pillarStripH - 3);
    }

    doc.setFont(fonts.mono, 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(184, 137, 24);
    doc.text(`0${idx + 1}.`, px + 3.5, y + 5.6);

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(11, 27, 58);
    const titleLines = doc.splitTextToSize(pText(pillar.title, fonts), pillarColW - 12) as string[];
    doc.text(titleLines[0] || '', px + 9.2, y + 5.6);

    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(71, 85, 105);
    const descLines = doc.splitTextToSize(pText(pillar.description, fonts), pillarColW - 7) as string[];
    doc.text(descLines.slice(0, 3), px + 3.5, y + 10.4);
  });

  y += pillarStripH + 5.5;

  // =========================================================================
  // CLICKABLE TABLE OF CONTENTS (TYPOGRAPHIC EDITORIAL INDEX)
  // =========================================================================
  const tocSlots: TocLinkSlot[] = [];
  const categoryTargetPages = new Map<string, number>();

  if (groups.length >= 2) {
    const tocCols = groups.length > 5 ? 2 : 1;
    const tocRowCount = Math.ceil(groups.length / tocCols);
    const tocRowH = 6.2;
    const tocBoxH = 9.5 + tocRowCount * tocRowH + 2.5;

    if (y + tocBoxH > maxBodyY) {
      doc.addPage();
      y = drawContinuationHeader(
        doc,
        fonts,
        companyName,
        pageWidth,
        margin,
        headerStyle,
        layoutMode
      );
    }

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(27, 94, 153);
    doc.text('DAFTAR ISI KATEGORI (KLIK UNTUK LOMPAT HALAMAN)', margin, y + 3.6);

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.line(margin, y + 5.4, pageWidth - margin, y + 5.4);

    const tocPage = doc.getCurrentPageInfo().pageNumber;
    const colGap = 8;
    const colW = tocCols === 2 ? (contentWidth - colGap) / 2 : contentWidth;

    groups.forEach((grp, idx) => {
      const col = tocCols === 2 ? Math.floor(idx / tocRowCount) : 0;
      const row = tocCols === 2 ? idx % tocRowCount : idx;
      const rx = margin + col * (colW + colGap);
      const ry = y + 7.2 + row * tocRowH;

      doc.setFont(fonts.mono, 'bold');
      doc.setFontSize(7.3);
      doc.setTextColor(184, 137, 24);
      doc.text(String(grp.indexNumber).padStart(2, '0'), rx, ry + 4.0);

      doc.setFont(fonts.sans, 'bold');
      doc.setFontSize(7.7);
      doc.setTextColor(11, 27, 58);
      const label = pText(`${grp.category.name} (${grp.items.length})`, fonts);
      const fitted = doc.splitTextToSize(label, colW - 22) as string[];
      doc.text(fitted[0] || label, rx + 7.5, ry + 4.0);

      doc.setDrawColor(241, 245, 249);
      doc.setLineWidth(0.2);
      doc.line(rx, ry + tocRowH - 0.3, rx + colW, ry + tocRowH - 0.3);

      tocSlots.push({
        tocPage,
        x: rx,
        y: ry,
        w: colW,
        h: tocRowH,
        pageLabelX: rx + colW,
        pageLabelY: ry + 4.0,
        categoryId: grp.category.id,
      });
    });

    y += tocBoxH + 4.5;
  }

  // =========================================================================
  // RENDER CATEGORY SECTIONS BY SELECTED LAYOUT MODE
  // =========================================================================
  if (layoutMode === 'spec_sheet') {
    for (const group of groups) {
      const catHeaderH = group.category.description ? 19.0 : 11.0;
      const minFirstCardH = 74;
      if (y + catHeaderH + minFirstCardH > maxBodyY) {
        doc.addPage();
        y = drawContinuationHeader(
          doc,
          fonts,
          companyName,
          pageWidth,
          margin,
          headerStyle,
          layoutMode
        );
      }

      categoryTargetPages.set(group.category.id, doc.getCurrentPageInfo().pageNumber);
      y = drawCategoryBanner(doc, fonts, group, y, margin, contentWidth, pageWidth);

      for (const item of group.items) {
        const gallery = getItemGalleryImages(item);
        const leftColW = 51;
        const colGap = 6;
        const rightColX = margin + 4.5 + leftColW + colGap;
        const rightColW = contentWidth - 4.5 - leftColW - colGap - 4.5;

        doc.setFont(fonts.sans, 'bold');
        doc.setFontSize(10.5);
        const titleLines = (
          doc.splitTextToSize(pText(item.name, fonts), rightColW) as string[]
        ).slice(0, 2);

        const descLines = getStructuredItemLines(doc, fonts, item, rightColW, 10);
        const variants = (item.variants || []).slice(0, 5);
        const hasGalleryThumbs = gallery.length > 1;
        const hasHighlights = Boolean((item.highlights || '').trim());

        let hlLines: string[] = [];
        if (hasHighlights) {
          doc.setFont(fonts.sans, 'normal');
          doc.setFontSize(6.7);
          hlLines = (
            doc.splitTextToSize(pText(item.highlights!, fonts), leftColW - 4) as string[]
          ).slice(0, 4);
        }
        const hlBoxH = hasHighlights ? 6.2 + hlLines.length * 3.1 : 0;

        const imgW = leftColW;
        const imgH = 38;
        const leftContentH =
          11 +
          imgH +
          (hasGalleryThumbs ? 14.5 : 0) +
          (hasHighlights ? hlBoxH + 3 : 0) +
          4;

        const varRowH = 5.0;
        const variantsBlockH = variants.length > 0 ? 10.5 + variants.length * varRowH : 0;
        const brandH = item.brand ? 4.2 : 0;
        const rightContentH =
          11.5 +
          brandH +
          titleLines.length * 4.5 +
          2.5 +
          descLines.length * 3.55 +
          (variantsBlockH > 0 ? 3 + variantsBlockH : 0) +
          9.5;

        const specCardH = Math.max(66, leftContentH, rightContentH);

        if (y + specCardH > maxBodyY) {
          doc.addPage();
          y = drawContinuationHeader(
            doc,
            fonts,
            companyName,
            pageWidth,
            margin,
            headerStyle,
            layoutMode
          );
        }

        // Card container (clean white card with hairline border)
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.28);
        doc.roundedRect(margin, y, contentWidth, specCardH, 1.8, 1.8, 'FD');

        // Top metadata row (unboxed breadcrumb left + SKU/UOM right + hairline bottom)
        const hierarchyParts = getCategoryPathLabels(
          categories,
          item.categoryId,
          item.subCategoryId,
          item.subSubCategoryId,
          {
            categoryName: item.categoryName || group.category.name,
            subCategoryName: item.subCategoryName,
            subSubCategoryName: item.subSubCategoryName,
          }
        );
        doc.setFont(fonts.sans, 'normal');
        doc.setFontSize(6.9);
        doc.setTextColor(100, 116, 139);
        doc.text(
          pText(hierarchyParts.join('  ›  ') || group.category.name, fonts),
          margin + 4.5,
          y + 5.1
        );

        const topRightMeta = formatCatalogMetaLine(item, { includePrice: !hidePrices });
        if (topRightMeta) {
          doc.setFont(fonts.mono, 'bold');
          doc.setFontSize(7.0);
          doc.setTextColor(27, 94, 153);
          doc.text(pText(topRightMeta, fonts), margin + contentWidth - 4.5, y + 5.1, {
            align: 'right',
          });
        }

        doc.setDrawColor(241, 245, 249);
        doc.setLineWidth(0.25);
        doc.line(margin + 4.5, y + 7.4, margin + contentWidth - 4.5, y + 7.4);

        // Left column: Photo stage + gallery thumbnails + clean highlights callout
        const imgX = margin + 4.5;
        const imgY = y + 10.2;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.2);
        doc.roundedRect(imgX, imgY, imgW, imgH, 1.4, 1.4, 'FD');

        const mainRaster = gallery[0] ? imageMap.get(gallery[0]) : undefined;
        if (mainRaster) {
          const rScale = Math.min((imgW - 4) / mainRaster.width, (imgH - 4) / mainRaster.height);
          const drawW = mainRaster.width * rScale;
          const drawH = mainRaster.height * rScale;
          doc.addImage(
            mainRaster.dataUrl,
            mainRaster.format,
            imgX + (imgW - drawW) / 2,
            imgY + (imgH - drawH) / 2,
            drawW,
            drawH
          );
        } else {
          doc.setDrawColor(203, 213, 225);
          doc.circle(imgX + imgW / 2, imgY + imgH / 2, 8.5, 'S');
          doc.setFont(fonts.sans, 'bold');
          doc.setFontSize(10.5);
          doc.setTextColor(27, 94, 153);
          doc.text(getCatalogMonogram(item.name), imgX + imgW / 2, imgY + imgH / 2 + 1.4, {
            align: 'center',
          });
        }

        if (item.isFeatured) {
          doc.setFillColor(217, 170, 50);
          doc.roundedRect(imgX + 1.8, imgY + 1.8, 16.5, 4.0, 0.8, 0.8, 'F');
          doc.setFont(fonts.sans, 'bold');
          doc.setFontSize(5.8);
          doc.setTextColor(11, 27, 58);
          doc.text('UNGGULAN', imgX + 10.05, imgY + 4.4, { align: 'center' });
        }

        let leftCursorY = imgY + imgH + 2.5;
        if (hasGalleryThumbs) {
          const thumbs = gallery.slice(1, 4);
          const thumbW = 15.8;
          const thumbH = 11.8;
          thumbs.forEach((tUrl, tIdx) => {
            const tx = imgX + tIdx * (thumbW + 1.8);
            doc.setFillColor(248, 250, 252);
            doc.setDrawColor(226, 232, 240);
            doc.roundedRect(tx, leftCursorY, thumbW, thumbH, 0.9, 0.9, 'FD');
            const tRaster = imageMap.get(tUrl);
            if (tRaster) {
              const s = Math.min((thumbW - 1.4) / tRaster.width, (thumbH - 1.4) / tRaster.height);
              const dw = tRaster.width * s;
              const dh = tRaster.height * s;
              doc.addImage(
                tRaster.dataUrl,
                tRaster.format,
                tx + (thumbW - dw) / 2,
                leftCursorY + (thumbH - dh) / 2,
                dw,
                dh
              );
            }
          });
          leftCursorY += thumbH + 2.5;
        }

        if (hasHighlights) {
          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.2);
          doc.roundedRect(imgX, leftCursorY, imgW, hlBoxH, 1.0, 1.0, 'FD');
          doc.setFont(fonts.sans, 'bold');
          doc.setFontSize(5.9);
          doc.setTextColor(27, 94, 153);
          doc.text('KEUNGGULAN', imgX + 2.0, leftCursorY + 3.4);
          doc.setFont(fonts.sans, 'normal');
          doc.setFontSize(6.6);
          doc.setTextColor(51, 65, 85);
          doc.text(hlLines, imgX + 2.0, leftCursorY + 6.6);
        }

        // Right column: Brand kicker + Title + Spec bullets + Native deterministic Variants table
        let ry = y + 12.2;
        if (item.brand?.trim()) {
          doc.setFont(fonts.sans, 'bold');
          doc.setFontSize(6.9);
          doc.setTextColor(27, 94, 153);
          doc.text(pText(item.brand.toUpperCase(), fonts), rightColX, ry);
          ry += 4.2;
        }

        doc.setFont(fonts.sans, 'bold');
        doc.setFontSize(10.5);
        doc.setTextColor(11, 27, 58);
        doc.text(titleLines, rightColX, ry);
        ry += titleLines.length * 4.5 + 1.8;

        doc.setFont(fonts.sans, 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(71, 85, 105);
        for (const dLine of descLines) {
          doc.text(dLine, rightColX, ry);
          ry += 3.55;
        }

        if (variants.length > 0) {
          ry += 2.2;
          const col1W = rightColW * 0.25;
          const col2W = rightColW * 0.43;
          const headerH = 5.2;

          doc.setFillColor(241, 245, 249);
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.2);
          doc.rect(rightColX, ry, rightColW, headerH, 'FD');

          doc.setFont(fonts.sans, 'bold');
          doc.setFontSize(6.4);
          doc.setTextColor(11, 27, 58);
          doc.text('Tipe', rightColX + 2, ry + 3.5);
          doc.text('Spesifikasi Varian', rightColX + col1W + 2, ry + 3.5);
          doc.text('Kode / Catatan', rightColX + col1W + col2W + 2, ry + 3.5);
          ry += headerH;

          variants.forEach((v, vIdx) => {
            if (vIdx % 2 === 1) {
              doc.setFillColor(248, 250, 252);
              doc.rect(rightColX, ry, rightColW, varRowH, 'F');
            }
            doc.setDrawColor(226, 232, 240);
            doc.line(rightColX, ry + varRowH, rightColX + rightColW, ry + varRowH);

            doc.setFont(fonts.sans, 'normal');
            doc.setFontSize(6.4);
            doc.setTextColor(71, 85, 105);
            doc.text(
              (doc.splitTextToSize(pText(v.attributeType || 'Tipe', fonts), col1W - 3) as string[])[0] || '',
              rightColX + 2,
              ry + 3.4
            );

            doc.setFont(fonts.sans, 'bold');
            doc.setTextColor(11, 27, 58);
            doc.text(
              (doc.splitTextToSize(pText(v.name, fonts), col2W - 3) as string[])[0] || '',
              rightColX + col1W + 2,
              ry + 3.4
            );

            doc.setFont(fonts.mono, 'normal');
            doc.setTextColor(71, 85, 105);
            doc.text(
              (doc.splitTextToSize(pText(v.sku || v.note || '-', fonts), rightColW - col1W - col2W - 3) as string[])[0] || '-',
              rightColX + col1W + col2W + 2,
              ry + 3.4
            );

            ry += varRowH;
          });
        }

        doc.setFont(fonts.sans, 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(27, 94, 153);
        doc.textWithLink(
          pText('Ajukan Penawaran Produk Ini →', fonts),
          margin + contentWidth - 4.5,
          y + specCardH - 3.6,
          {
            url: buildItemRfqUrl(publicUrl, item),
            align: 'right',
          }
        );

        y += specCardH + 4.5;
      }

      y += 2;
    }
  } else {
    // =========================================================================
    // GRID MODE: SPACIOUS 2-COLUMN EDITORIAL PRODUCT CARDS
    // =========================================================================
    const colCount = 2;
    const cardGap = 6;
    const cardW = (contentWidth - cardGap * (colCount - 1)) / colCount;
    const imgBoxH = 42;

    for (const group of groups) {
      const catHeaderH = group.category.description ? 19.0 : 10.6;
      const firstRowSlice = group.items.slice(0, colCount);
      const firstRowMeasures = firstRowSlice.map((it) =>
        measureGridCard(doc, fonts, it, cardW, imgBoxH, hidePrices)
      );
      const firstRowH = Math.max(82, ...firstRowMeasures.map((m) => m.cardHeight));

      if (y + catHeaderH + firstRowH + 2 > maxBodyY) {
        doc.addPage();
        y = drawContinuationHeader(
          doc,
          fonts,
          companyName,
          pageWidth,
          margin,
          headerStyle,
          layoutMode
        );
      }

      categoryTargetPages.set(group.category.id, doc.getCurrentPageInfo().pageNumber);
      y = drawCategoryBanner(doc, fonts, group, y, margin, contentWidth, pageWidth);

      for (let i = 0; i < group.items.length; i += colCount) {
        const rowItems = group.items.slice(i, i + colCount);
        const measures = rowItems.map((it) =>
          measureGridCard(doc, fonts, it, cardW, imgBoxH, hidePrices)
        );
        const rowCardH = Math.max(82, ...measures.map((m) => m.cardHeight));

        if (y + rowCardH + 2 > maxBodyY) {
          doc.addPage();
          y = drawContinuationHeader(
            doc,
            fonts,
            companyName,
            pageWidth,
            margin,
            headerStyle,
            layoutMode
          );
        }

        rowItems.forEach((item, colIdx) => {
          const cx = margin + colIdx * (cardW + cardGap);
          const m = measures[colIdx];
          const innerPad = 4.2;

          // Card surface
          doc.setFillColor(255, 255, 255);
          doc.setDrawColor(203, 213, 225);
          doc.setLineWidth(0.26);
          doc.roundedRect(cx, y, cardW, rowCardH, 2, 2, 'FD');

          // Top image showcase stage
          doc.setFillColor(248, 250, 252);
          doc.roundedRect(cx + 0.3, y + 0.3, cardW - 0.6, imgBoxH, 1.8, 1.8, 'F');
          doc.setFillColor(248, 250, 252);
          doc.rect(cx + 0.3, y + imgBoxH - 2, cardW - 0.6, 2.3, 'F');
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.2);
          doc.line(cx + 0.3, y + imgBoxH + 0.3, cx + cardW - 0.3, y + imgBoxH + 0.3);

          const gallery = getItemGalleryImages(item);
          const mainImgUrl = gallery[0] || item.imageUrl;
          const raster = mainImgUrl ? imageMap.get(mainImgUrl) : undefined;
          if (raster) {
            const rScale = Math.min(
              (cardW - 8) / raster.width,
              (imgBoxH - 5) / raster.height
            );
            const drawW = raster.width * rScale;
            const drawH = raster.height * rScale;
            doc.addImage(
              raster.dataUrl,
              raster.format,
              cx + (cardW - drawW) / 2,
              y + (imgBoxH - drawH) / 2,
              drawW,
              drawH
            );
          } else {
            doc.setDrawColor(203, 213, 225);
            doc.circle(cx + cardW / 2, y + imgBoxH / 2, 9.5, 'S');
            doc.setFont(fonts.sans, 'bold');
            doc.setFontSize(11);
            doc.setTextColor(27, 94, 153);
            doc.text(getCatalogMonogram(item.name), cx + cardW / 2, y + imgBoxH / 2 + 1.5, {
              align: 'center',
            });
          }

          if (item.isFeatured) {
            doc.setFillColor(217, 170, 50);
            doc.roundedRect(cx + 3, y + 3, 17.5, 4.3, 0.8, 0.8, 'F');
            doc.setFont(fonts.sans, 'bold');
            doc.setFontSize(5.9);
            doc.setTextColor(11, 27, 58);
            doc.text('UNGGULAN', cx + 11.75, y + 5.8, { align: 'center' });
          }

          // Metadata kicker
          let cy = y + imgBoxH + 5.2;
          doc.setFont(fonts.sans, 'bold');
          doc.setFontSize(6.7);
          doc.setTextColor(27, 94, 153);
          const kickerFitted = doc.splitTextToSize(m.kickerText, cardW - innerPad * 2) as string[];
          doc.text(kickerFitted[0] || '', cx + innerPad, cy);
          cy += 3.9;

          // Product Title
          doc.setFont(fonts.sans, 'bold');
          doc.setFontSize(9.2);
          doc.setTextColor(11, 27, 58);
          doc.text(m.titleLines, cx + innerPad, cy);
          cy += Math.max(1, m.titleLines.length) * 4.0 + 1.4;

          // Description
          doc.setFont(fonts.sans, 'normal');
          doc.setFontSize(7.3);
          doc.setTextColor(71, 85, 105);
          doc.text(m.descLines, cx + innerPad, cy);
          cy += Math.max(1, m.descLines.length) * 3.25 + 1.2;

          // Variants summary
          if (m.variantLine) {
            doc.setFont(fonts.sans, 'normal');
            doc.setFontSize(6.8);
            doc.setTextColor(100, 116, 139);
            doc.text(m.variantLine, cx + innerPad, cy);
          }

          // Card footer pinned cleanly at bottom
          const footerLineY = y + rowCardH - 8.4;
          doc.setDrawColor(241, 245, 249);
          doc.setLineWidth(0.25);
          doc.line(cx + innerPad, footerLineY, cx + cardW - innerPad, footerLineY);

          if (m.footerMetaText) {
            doc.setFont(fonts.mono, 'bold');
            doc.setFontSize(6.6);
            doc.setTextColor(71, 85, 105);
            doc.text(m.footerMetaText, cx + innerPad, y + rowCardH - 3.3);
          }

          doc.setFont(fonts.sans, 'bold');
          doc.setFontSize(6.9);
          doc.setTextColor(27, 94, 153);
          doc.textWithLink(
            pText('Minta Penawaran →', fonts),
            cx + cardW - innerPad,
            y + rowCardH - 3.3,
            {
              url: buildItemRfqUrl(publicUrl, item),
              align: 'right',
            }
          );
        });

        y += rowCardH + 4.8;
      }

      y += 3;
    }
  }

  // =========================================================================
  // OPTIONAL CUSTOM ITEMS SECTION (WHEN EXPORTED FROM CLIENT RFQ SELECTION)
  // =========================================================================
  if (customItems.length > 0) {
    const estH = 18 + customItems.length * 7;
    if (y + Math.min(estH, 45) > maxBodyY) {
      doc.addPage();
      y = drawContinuationHeader(
        doc,
        fonts,
        companyName,
        pageWidth,
        margin,
        headerStyle,
        layoutMode
      );
    }

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(11, 27, 58);
    doc.text('Permintaan Barang Khusus / Di Luar Katalog', margin, y + 4.5);
    doc.setFillColor(217, 170, 50);
    doc.rect(margin, y + 6.4, 24, 0.7, 'F');

    autoTable(doc, {
      startY: y + 9,
      margin: { left: margin, right: margin, bottom: footerHeight + 4, top: 20 },
      theme: 'grid',
      head: [['No', 'Nama & Spesifikasi Barang', 'Qty', 'Satuan', 'Catatan']],
      body: customItems.map((c, idx) => [
        String(idx + 1),
        pText(c.name, fonts),
        String(sanitizeCatalogQty(c.qty, 1)),
        pText(c.unitLabel || 'Unit', fonts),
        pText(c.notes || '-', fonts),
      ]),
      styles: {
        font: fonts.sans,
        fontSize: 7.4,
        cellPadding: 2.2,
        textColor: [30, 41, 59],
      },
      headStyles: {
        font: fonts.sans,
        fillColor: [11, 27, 58],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 10 },
        2: { cellWidth: 16, halign: 'right', font: fonts.mono, fontStyle: 'bold' },
        3: { cellWidth: 20 },
      },
    });

    const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY;
    y = (finalY ?? y + 30) + 6;
  }

  // =========================================================================
  // CLOSING CONSULTATION DOCK & PUBLIC CATALOG QR CODE
  // =========================================================================
  const ctaHeight = 33;
  if (y + ctaHeight > maxBodyY) {
    doc.addPage();
    y = drawContinuationHeader(
      doc,
      fonts,
      companyName,
      pageWidth,
      margin,
      headerStyle,
      layoutMode
    );
  }

  doc.setFillColor(11, 27, 58);
  doc.roundedRect(margin, y, contentWidth, ctaHeight, 2.2, 2.2, 'F');
  doc.setFillColor(217, 170, 50);
  doc.rect(margin, y, contentWidth, 1.0, 'F');

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(7.0);
  doc.setTextColor(217, 170, 50);
  doc.text('KONSULTASI & PENAWARAN RESMI B2B', margin + 5.5, y + 6.5);

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(11.0);
  doc.setTextColor(255, 255, 255);
  doc.text('Konsultasikan Kebutuhan Pengadaan Anda', margin + 5.5, y + 12.2);

  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(7.7);
  doc.setTextColor(226, 232, 240);
  doc.text(
    pText(
      `Email: ${company.email || 'sales@domestiqhub.co.id'}   ·   Telp/WA: ${company.phone || '+62 21 6518 2200'}`,
      fonts
    ),
    margin + 5.5,
    y + 18.0
  );
  const addressLines = doc.splitTextToSize(
    pText(`Alamat: ${company.address || 'Jakarta, Indonesia'}`, fonts),
    contentWidth - 40
  ) as string[];
  doc.text(addressLines.slice(0, 2), margin + 5.5, y + 22.8);

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(217, 170, 50);
  doc.textWithLink(pText('Buka E-Katalog Online & Minta Penawaran →', fonts), margin + 5.5, y + 29.6, {
    url: publicUrl,
  });

  if (qrDataUrl) {
    const qrBox = 24;
    const qrX = pageWidth - margin - qrBox - 4.5;
    const qrY = y + 3.2;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(qrX, qrY, qrBox, qrBox + 3.2, 1.4, 1.4, 'F');
    doc.addImage(qrDataUrl, 'PNG', qrX + 1.5, qrY + 1.1, qrBox - 3, qrBox - 3);
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(5.4);
    doc.setTextColor(11, 27, 58);
    doc.text('SCAN KATALOG', qrX + qrBox / 2, qrY + qrBox + 1.9, { align: 'center' });
    doc.link(qrX, qrY, qrBox, qrBox + 3.2, { url: publicUrl });
  }

  // =========================================================================
  // ATTACH CLICKABLE TOC PAGE NUMBERS & JUMP LINKS
  // =========================================================================
  for (const slot of tocSlots) {
    const targetPage = categoryTargetPages.get(slot.categoryId);
    if (!targetPage) continue;
    doc.setPage(slot.tocPage);
    doc.setFont(fonts.mono, 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(27, 94, 153);
    doc.text(`Hal. ${targetPage}`, slot.pageLabelX, slot.pageLabelY, { align: 'right' });
    doc.link(slot.x, slot.y, slot.w, slot.h, { pageNumber: targetPage });
  }

  // =========================================================================
  // CONSISTENT PAGE NUMBER FOOTER
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  const modeTag = layoutMode === 'spec_sheet' ? 'Spec Sheet Teknis' : 'Brosur Katalog';
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(margin, pageHeight - 9.5, pageWidth - margin, pageHeight - 9.5);

    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(100, 116, 139);
    doc.text(
      pText(`${companyName} · ${modeTag} B2B`, fonts),
      margin,
      pageHeight - 5.0
    );
    doc.setFont(fonts.mono, 'normal');
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - margin, pageHeight - 5.0, {
      align: 'right',
    });
  }

  const baseName =
    options.fileName ||
    `Katalog-Produk-${companyName}-${layoutMode === 'spec_sheet' ? 'SpecSheet' : 'Brosur'}`;
  doc.save(sanitizePdfFilename(baseName));
}
