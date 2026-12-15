import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  CATALOG_VALUE_PILLARS,
  formatCatalogMetaLine,
  formatVariantsSummary,
  getCatalogMonogram,
  getCategoryPathLabels,
  getItemGalleryImages,
  type CatalogCategoryGroup,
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
      ? 'KATALOG TEKNIS / SPEC SHEET B2B'
      : 'E-KATALOG PRODUK & SOLUSI B2B';

  if (headerStyle === 'classic') {
    doc.setFillColor(11, 27, 58);
    doc.rect(0, 0, pageWidth, 13, 'F');
    doc.setFillColor(217, 170, 50);
    doc.rect(0, 13, pageWidth, 0.8, 'F');

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text(pText(companyName.toUpperCase(), fonts), margin, 8.4);

    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(217, 170, 50);
    doc.text(modeLabel, pageWidth - margin, 8.4, { align: 'right' });
    return 20;
  }

  // Clean ink-saving continuation header
  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(11, 27, 58);
  doc.text(pText(companyName.toUpperCase(), fonts), margin, 9);

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(27, 94, 153);
  doc.text(modeLabel, pageWidth - margin, 9, { align: 'right' });

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(margin, 12, pageWidth - margin, 12);
  doc.setFillColor(217, 170, 50);
  doc.rect(margin, 12, 32, 0.7, 'F');

  return 19;
}

function drawCoverMasthead(params: {
  doc: jsPDF;
  fonts: PdfFontSuite;
  companyName: string;
  logoImg: PdfRasterImage | null;
  pageWidth: number;
  margin: number;
  contentWidth: number;
  groupsCount: number;
  totalItems: number;
  mainHeadline: string;
  cleanRecipient: string;
  headerStyle: PdfHeaderStyle;
  layoutMode: CatalogPdfLayoutMode;
}): number {
  const {
    doc,
    fonts,
    companyName,
    logoImg,
    pageWidth,
    margin,
    contentWidth,
    groupsCount,
    totalItems,
    mainHeadline,
    cleanRecipient,
    headerStyle,
    layoutMode,
  } = params;

  const dateLabel = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const editionBadge = layoutMode === 'spec_sheet' ? 'KATALOG SPEC SHEET' : 'E-KATALOG RESMI';

  if (headerStyle === 'classic') {
    // Classic corporate navy masthead banner + gold accent bar
    doc.setFillColor(11, 27, 58);
    doc.rect(0, 0, pageWidth, 43, 'F');
    doc.setFillColor(217, 170, 50);
    doc.rect(0, 43, pageWidth, 1.0, 'F');

    if (logoImg) {
      const boxW = 46;
      const boxH = 13.5;
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(margin, 6.5, boxW, boxH, 1.8, 1.8, 'F');
      const ratio = Math.min((boxW - 4) / logoImg.width, (boxH - 3) / logoImg.height);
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
      doc.setFontSize(12);
      doc.setTextColor(255, 255, 255);
      doc.text(pText(companyName.toUpperCase(), fonts), margin, 14.5);
    }

    // Edition badge
    doc.setFillColor(217, 170, 50);
    doc.roundedRect(pageWidth - margin - 46, 6.8, 46, 6.4, 1.4, 1.4, 'F');
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(11, 27, 58);
    doc.text(editionBadge, pageWidth - margin - 23, 11.1, { align: 'center' });

    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(203, 213, 225);
    doc.text(
      `${groupsCount} Kategori · ${totalItems} Produk · ${dateLabel}`,
      pageWidth - margin,
      18,
      { align: 'right' }
    );

    // Main Headline
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(15.2);
    doc.setTextColor(255, 255, 255);
    const headlineLines = doc.splitTextToSize(pText(mainHeadline, fonts), contentWidth) as string[];
    doc.text(headlineLines[0] || pText(mainHeadline, fonts), pageWidth / 2, 28, { align: 'center' });

    doc.setFillColor(27, 94, 153);
    doc.roundedRect(margin + 6, 32, contentWidth - 12, 7.6, 1.5, 1.5, 'F');
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.7);
    doc.setTextColor(255, 255, 255);
    const ribbonText = cleanRecipient
      ? `DISUSUN UNTUK: ${cleanRecipient.toUpperCase()} · ${companyName.toUpperCase()}`
      : `ONE STOP BUSINESS SOLUTION UNTUK KEBUTUHAN PERUSAHAAN · ${companyName.toUpperCase()}`;
    const ribbonFitted = doc.splitTextToSize(pText(ribbonText, fonts), contentWidth - 20) as string[];
    doc.text(ribbonFitted[0] || pText(ribbonText, fonts), pageWidth / 2, 37, { align: 'center' });

    return 48;
  }

  // Clean Ink-Saving Modern Masthead
  doc.setFillColor(248, 250, 252);
  doc.rect(0, 0, pageWidth, 43, 'F');
  doc.setFillColor(11, 27, 58);
  doc.rect(0, 43, pageWidth, 0.7, 'F');
  doc.setFillColor(217, 170, 50);
  doc.rect(margin, 43, 46, 0.8, 'F');

  if (logoImg) {
    const boxW = 46;
    const boxH = 13.5;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, 6.5, boxW, boxH, 1.8, 1.8, 'FD');
    const ratio = Math.min((boxW - 4) / logoImg.width, (boxH - 3) / logoImg.height);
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
    doc.setFontSize(12);
    doc.setTextColor(11, 27, 58);
    doc.text(pText(companyName.toUpperCase(), fonts), margin, 14.5);
  }

  doc.setFillColor(11, 27, 58);
  doc.roundedRect(pageWidth - margin - 46, 6.8, 46, 6.4, 1.4, 1.4, 'F');
  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(217, 170, 50);
  doc.text(editionBadge, pageWidth - margin - 23, 11.1, { align: 'center' });

  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${groupsCount} Kategori · ${totalItems} Produk · ${dateLabel}`,
    pageWidth - margin,
    18,
    { align: 'right' }
  );

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(15.2);
  doc.setTextColor(11, 27, 58);
  const headlineLines = doc.splitTextToSize(pText(mainHeadline, fonts), contentWidth) as string[];
  doc.text(headlineLines[0] || pText(mainHeadline, fonts), pageWidth / 2, 28, { align: 'center' });

  doc.setFillColor(11, 27, 58);
  doc.roundedRect(margin + 6, 32, contentWidth - 12, 7.6, 1.5, 1.5, 'F');
  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(7.7);
  doc.setTextColor(255, 255, 255);
  const ribbonText = cleanRecipient
    ? `DISUSUN UNTUK: ${cleanRecipient.toUpperCase()} · ${companyName.toUpperCase()}`
    : `ONE STOP BUSINESS SOLUTION UNTUK KEBUTUHAN PERUSAHAAN · ${companyName.toUpperCase()}`;
  const ribbonFitted = doc.splitTextToSize(pText(ribbonText, fonts), contentWidth - 20) as string[];
  doc.text(ribbonFitted[0] || pText(ribbonText, fonts), pageWidth / 2, 37, { align: 'center' });

  return 48;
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
  doc.setFillColor(11, 27, 58);
  doc.roundedRect(margin, y, contentWidth, 8.4, 1.5, 1.5, 'F');

  doc.setFillColor(217, 170, 50);
  doc.roundedRect(margin + 1.5, y + 1.25, 6.2, 5.9, 1, 1, 'F');
  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(8.4);
  doc.setTextColor(11, 27, 58);
  doc.text(String(group.indexNumber), margin + 4.6, y + 5.3, { align: 'center' });

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(9.4);
  doc.setTextColor(255, 255, 255);
  doc.text(pText(group.category.name, fonts), margin + 10.5, y + 5.5);

  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(203, 213, 225);
  doc.text(`${group.items.length} Produk`, pageWidth - margin - 3, y + 5.4, {
    align: 'right',
  });

  let nextY = y + 9.6;
  if (group.category.description) {
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(71, 85, 105);
    const catDesc = doc.splitTextToSize(
      pText(group.category.description, fonts),
      contentWidth - 2
    ) as string[];
    doc.text(catDesc[0] || '', margin + 1, nextY + 2.3);
    nextY += 4.4;
  }

  return nextY;
}

interface GridCardMeasurement {
  titleLines: string[];
  descLines: string[];
  metaLineText: string;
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
  const cleanTitle = pText(item.brand ? `[${item.brand}] ${item.name}` : item.name, fonts);
  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(8.0);
  const titleLines = (doc.splitTextToSize(cleanTitle, cardW - 5) as string[]).slice(0, 2);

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
  doc.setFontSize(6.8);
  const descLines: string[] = [];
  for (const line of rawDescLines) {
    const wrapped = doc.splitTextToSize(pText(line, fonts), cardW - 5.5) as string[];
    for (const wLine of wrapped) {
      if (descLines.length < 6) {
        descLines.push(wLine);
      }
    }
    if (descLines.length >= 6) break;
  }

  const varSummary = formatVariantsSummary(item.variants);
  const rawMeta = formatCatalogMetaLine(item, { includePrice: !hidePrices });
  const metaLineText = pText(
    [rawMeta, varSummary ? `Varian: ${varSummary}` : ''].filter(Boolean).join(' · '),
    fonts
  );

  // Dynamic vertical height budget
  const titleH = Math.max(1, titleLines.length) * 3.5;
  const descH = Math.max(2, descLines.length) * 2.95;
  const footerMetaH = metaLineText ? 5.2 : 0;
  const ctaLinkH = 4.6;
  const computed = 2 + imgBoxH + 4.2 + titleH + 1.8 + descH + 2.5 + footerMetaH + ctaLinkH + 2;

  return {
    titleLines,
    descLines,
    metaLineText,
    cardHeight: Math.max(60, Math.min(88, computed)),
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
      : 'KATALOG PRODUK & SOLUSI BISNIS TERLENGKAP';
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
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const footerHeight = 12;
  const maxBodyY = pageHeight - footerHeight;

  // Preload logo, QR code & product gallery images concurrently via shared pdfEngine caches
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
      img: await loadRasterImageForPdf(url, 480, 360, 'image/jpeg'),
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
  // PAGE 1: CORPORATE HEADER + HERO BANNER + 3 VALUE PILLARS
  // =========================================================================
  let y = drawCoverMasthead({
    doc,
    fonts,
    companyName,
    logoImg,
    pageWidth,
    margin,
    contentWidth,
    groupsCount: groups.length,
    totalItems,
    mainHeadline,
    cleanRecipient,
    headerStyle,
    layoutMode,
  });

  if (cleanCustomNote) {
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.5);
    const noteLines = doc.splitTextToSize(
      pText(`Catatan: ${cleanCustomNote}`, fonts),
      contentWidth - 8
    ) as string[];
    const noteH = 4.8 + noteLines.slice(0, 2).length * 3.7;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, y, contentWidth, noteH, 1.5, 1.5, 'FD');
    doc.setTextColor(51, 65, 85);
    doc.text(noteLines.slice(0, 2), margin + 4, y + 4.3);
    y += noteH + 3.5;
  }

  // 3 Value Proposition Pillars
  const pillarGap = 3.5;
  const pillarW = (contentWidth - pillarGap * 2) / 3;
  const pillarH = 21;
  CATALOG_VALUE_PILLARS.forEach((pillar, idx) => {
    const px = margin + idx * (pillarW + pillarGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(px, y, pillarW, pillarH, 1.8, 1.8, 'FD');

    doc.setFillColor(27, 94, 153);
    doc.circle(px + 6.2, y + 6.8, 3.1, 'F');
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(255, 255, 255);
    doc.text(`0${idx + 1}`, px + 6.2, y + 7.8, { align: 'center' });

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(8.0);
    doc.setTextColor(11, 27, 58);
    const titleLines = doc.splitTextToSize(pText(pillar.title, fonts), pillarW - 13) as string[];
    doc.text(titleLines.slice(0, 2), px + 11.4, y + 6.0);

    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(6.6);
    doc.setTextColor(71, 85, 105);
    const descLines = doc.splitTextToSize(pText(pillar.description, fonts), pillarW - 5.5) as string[];
    doc.text(descLines.slice(0, 3), px + 2.8, y + 13.0);
  });

  y += pillarH + 5;

  // =========================================================================
  // CLICKABLE TABLE OF CONTENTS (WHEN >= 2 CATEGORIES)
  // =========================================================================
  const tocSlots: TocLinkSlot[] = [];
  const categoryTargetPages = new Map<string, number>();

  if (groups.length >= 2) {
    const tocCols = groups.length > 6 ? 2 : 1;
    const tocRowCount = Math.ceil(groups.length / tocCols);
    const tocRowH = 5.4;
    const tocBoxH = 8.5 + tocRowCount * tocRowH + 2.5;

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

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.28);
    doc.roundedRect(margin, y, contentWidth, tocBoxH, 1.8, 1.8, 'FD');

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(11, 27, 58);
    doc.text('DAFTAR ISI KATEGORI (KLIK UNTUK LOMPAT HALAMAN)', margin + 3.5, y + 5.2);

    const tocPage = doc.getCurrentPageInfo().pageNumber;
    const colW = tocCols === 2 ? (contentWidth - 10) / 2 : contentWidth - 7;

    groups.forEach((grp, idx) => {
      const col = tocCols === 2 ? Math.floor(idx / tocRowCount) : 0;
      const row = tocCols === 2 ? idx % tocRowCount : idx;
      const rx = margin + 3.5 + col * (colW + 3);
      const ry = y + 8.5 + row * tocRowH;

      doc.setFillColor(217, 170, 50);
      doc.roundedRect(rx, ry + 0.5, 4.4, 4.0, 0.7, 0.7, 'F');
      doc.setFont(fonts.sans, 'bold');
      doc.setFontSize(6.7);
      doc.setTextColor(11, 27, 58);
      doc.text(String(grp.indexNumber), rx + 2.2, ry + 3.3, { align: 'center' });

      doc.setFont(fonts.sans, 'bold');
      doc.setFontSize(7.3);
      doc.setTextColor(27, 94, 153);
      const label = pText(`${grp.category.name} (${grp.items.length})`, fonts);
      const fitted = doc.splitTextToSize(label, colW - 22) as string[];
      doc.text(fitted[0] || label, rx + 6, ry + 3.4);

      tocSlots.push({
        tocPage,
        x: rx,
        y: ry,
        w: colW,
        h: tocRowH,
        pageLabelX: rx + colW - 1,
        pageLabelY: ry + 3.4,
        categoryId: grp.category.id,
      });
    });

    y += tocBoxH + 5;
  }

  // =========================================================================
  // RENDER CATEGORY SECTIONS BY SELECTED LAYOUT MODE
  // =========================================================================
  if (layoutMode === 'spec_sheet') {
    for (const group of groups) {
      const catHeaderH = group.category.description ? 14 : 9.6;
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
        const rightColX = margin + 56;
        const rightColW = contentWidth - 59;
        const titleStr = pText(item.brand ? `[${item.brand}] ${item.name}` : item.name, fonts);
        doc.setFont(fonts.sans, 'bold');
        doc.setFontSize(10);
        const titleLines = (doc.splitTextToSize(titleStr, rightColW) as string[]).slice(0, 2);

        const descLines = getStructuredItemLines(doc, fonts, item, rightColW, 11);
        const variants = item.variants || [];
        const hasGalleryThumbs = gallery.length > 1;
        const hasHighlights = Boolean((item.highlights || '').trim());

        const leftMinH = 38 + (hasGalleryThumbs ? 14 : 0) + (hasHighlights ? 13 : 0) + 8;
        const variantsBlockH = variants.length > 0 ? 11 + Math.min(4, variants.length) * 5.2 : 0;
        const rightMinH =
          12 + titleLines.length * 4.4 + descLines.length * 3.5 + variantsBlockH + 10;
        const specCardH = Math.max(72, Math.min(130, Math.max(leftMinH, rightMinH)));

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

        // Card container
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.3);
        doc.roundedRect(margin, y, contentWidth, specCardH, 2, 2, 'FD');

        // Top spec bar inside card
        doc.setFillColor(244, 247, 251);
        doc.rect(margin + 0.3, y + 0.3, contentWidth - 0.6, 7.2, 'F');
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y + 7.5, margin + contentWidth, y + 7.5);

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
        doc.setFont(fonts.sans, 'bold');
        doc.setFontSize(7.0);
        doc.setTextColor(71, 85, 105);
        doc.text(
          pText(hierarchyParts.join('  ›  ') || group.category.name, fonts),
          margin + 3.2,
          y + 4.9
        );

        const topRightMeta = formatCatalogMetaLine(item, { includePrice: !hidePrices });
        if (topRightMeta) {
          doc.setFont(fonts.mono, 'bold');
          doc.setFontSize(7.1);
          doc.setTextColor(27, 94, 153);
          doc.text(pText(topRightMeta, fonts), margin + contentWidth - 3.2, y + 4.9, {
            align: 'right',
          });
        }

        // Left column: Main photo + gallery thumbnails + highlights
        const imgX = margin + 3.2;
        const imgY = y + 10.2;
        const imgW = 49;
        const imgH = 36;
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(imgX, imgY, imgW, imgH, 1.4, 1.4, 'FD');

        const mainRaster = gallery[0] ? imageMap.get(gallery[0]) : undefined;
        if (mainRaster) {
          const rScale = Math.min((imgW - 2) / mainRaster.width, (imgH - 2) / mainRaster.height);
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
          doc.circle(imgX + imgW / 2, imgY + imgH / 2, 8, 'S');
          doc.setFont(fonts.sans, 'bold');
          doc.setFontSize(10);
          doc.setTextColor(27, 94, 153);
          doc.text(getCatalogMonogram(item.name), imgX + imgW / 2, imgY + imgH / 2 + 1.4, {
            align: 'center',
          });
        }

        if (item.isFeatured) {
          doc.setFillColor(217, 170, 50);
          doc.roundedRect(imgX + 1.5, imgY + 1.5, 17, 4.2, 0.8, 0.8, 'F');
          doc.setFont(fonts.sans, 'bold');
          doc.setFontSize(6.0);
          doc.setTextColor(11, 27, 58);
          doc.text('UNGGULAN', imgX + 10, imgY + 4.3, { align: 'center' });
        }

        let leftCursorY = imgY + imgH + 2.5;
        if (hasGalleryThumbs) {
          const thumbs = gallery.slice(1, 4);
          const thumbW = 15.2;
          const thumbH = 11.4;
          thumbs.forEach((tUrl, tIdx) => {
            const tx = imgX + tIdx * (thumbW + 1.7);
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

        if (hasHighlights && leftCursorY + 10 < y + specCardH - 3) {
          doc.setFont(fonts.sans, 'normal');
          doc.setFontSize(6.4);
          const hlLines = (
            doc.splitTextToSize(pText(`Keunggulan: ${item.highlights}`, fonts), imgW - 3) as string[]
          ).slice(0, 3);
          const hlBoxH = Math.max(8.5, hlLines.length * 2.9 + 3);
          doc.setFillColor(239, 246, 255);
          doc.setDrawColor(191, 219, 254);
          doc.roundedRect(imgX, leftCursorY, imgW, hlBoxH, 1, 1, 'FD');
          doc.setTextColor(30, 58, 138);
          doc.text(hlLines, imgX + 1.6, leftCursorY + 3.6);
        }

        // Right column: Title + structured bullets + variants + RFQ link
        let ry = y + 12.2;
        doc.setFont(fonts.sans, 'bold');
        doc.setFontSize(10);
        doc.setTextColor(11, 27, 58);
        doc.text(titleLines, rightColX, ry);
        ry += titleLines.length * 4.4 + 1.2;

        doc.setFont(fonts.sans, 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(51, 65, 85);
        for (const dLine of descLines) {
          doc.text(dLine, rightColX, ry);
          ry += 3.45;
        }

        if (variants.length > 0 && ry + 12 < y + specCardH - 7) {
          ry += 1.2;
          const visibleVars = variants.slice(0, 4);
          autoTable(doc, {
            startY: ry,
            margin: { left: rightColX, right: margin + 3 },
            tableWidth: rightColW - 1,
            theme: 'grid',
            head: [
              [
                { content: 'Tipe / Atribut' },
                { content: 'Spesifikasi Varian' },
                { content: 'Kode SKU Varian' },
              ],
            ],
            body: visibleVars.map((v) => [
              pText(v.attributeType || 'Tipe', fonts),
              pText(v.name, fonts),
              pText(v.sku || v.note || '-', fonts),
            ]),
            styles: {
              font: fonts.sans,
              fontSize: 6.4,
              cellPadding: 1.2,
              textColor: [30, 41, 59],
            },
            headStyles: {
              font: fonts.sans,
              fillColor: [241, 245, 249],
              textColor: [11, 27, 58],
              fontStyle: 'bold',
              fontSize: 6.4,
            },
          });
        }

        // Bottom right clickable RFQ link
        doc.setFont(fonts.sans, 'bold');
        doc.setFontSize(7.3);
        doc.setTextColor(27, 94, 153);
        const rfqText = pText('Ajukan Penawaran Produk Ini →', fonts);
        doc.textWithLink(rfqText, margin + contentWidth - 3.5, y + specCardH - 3.2, {
          url: buildItemRfqUrl(publicUrl, item),
          align: 'right',
        });

        y += specCardH + 4;
      }

      y += 2;
    }
  } else {
    // =========================================================================
    // GRID MODE: DYNAMIC HEIGHT CARDS (3 PER ROW, PRESERVES STRUCTURED BULLETS)
    // =========================================================================
    const colCount = 3;
    const cardGap = 3.8;
    const cardW = (contentWidth - cardGap * (colCount - 1)) / colCount;
    const imgBoxH = 26;

    for (const group of groups) {
      const catHeaderH = group.category.description ? 13.5 : 9.6;
      const firstRowSlice = group.items.slice(0, colCount);
      const firstRowMeasures = firstRowSlice.map((it) =>
        measureGridCard(doc, fonts, it, cardW, imgBoxH, hidePrices)
      );
      const firstRowH = Math.max(60, ...firstRowMeasures.map((m) => m.cardHeight));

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
        const rowCardH = Math.max(60, ...measures.map((m) => m.cardHeight));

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

          doc.setFillColor(255, 255, 255);
          doc.setDrawColor(203, 213, 225);
          doc.setLineWidth(0.25);
          doc.roundedRect(cx, y, cardW, rowCardH, 2, 2, 'FD');

          const pad = 2;
          const innerImgW = cardW - pad * 2;
          doc.setFillColor(248, 250, 252);
          doc.roundedRect(cx + pad, y + pad, innerImgW, imgBoxH, 1.2, 1.2, 'F');

          const raster = item.imageUrl ? imageMap.get(item.imageUrl) : undefined;
          if (raster) {
            const rScale = Math.min((innerImgW - 2) / raster.width, (imgBoxH - 2) / raster.height);
            const drawW = raster.width * rScale;
            const drawH = raster.height * rScale;
            doc.addImage(
              raster.dataUrl,
              raster.format,
              cx + pad + (innerImgW - drawW) / 2,
              y + pad + (imgBoxH - drawH) / 2,
              drawW,
              drawH
            );
          } else {
            doc.setDrawColor(226, 232, 240);
            doc.circle(cx + cardW / 2, y + pad + imgBoxH / 2, 7.2, 'S');
            doc.setFont(fonts.sans, 'bold');
            doc.setFontSize(9.2);
            doc.setTextColor(27, 94, 153);
            doc.text(getCatalogMonogram(item.name), cx + cardW / 2, y + pad + imgBoxH / 2 + 1.2, {
              align: 'center',
            });
          }

          if (item.isFeatured) {
            doc.setFillColor(217, 170, 50);
            doc.roundedRect(cx + pad + 1.4, y + pad + 1.4, 16, 4.1, 0.8, 0.8, 'F');
            doc.setFont(fonts.sans, 'bold');
            doc.setFontSize(5.9);
            doc.setTextColor(11, 27, 58);
            doc.text('UNGGULAN', cx + pad + 9.4, y + pad + 4.1, { align: 'center' });
          }

          const textStartY = y + pad + imgBoxH + 4.0;
          doc.setFont(fonts.sans, 'bold');
          doc.setFontSize(8.0);
          doc.setTextColor(11, 27, 58);
          doc.text(m.titleLines, cx + 2.5, textStartY);

          const descStartY = textStartY + Math.max(1, m.titleLines.length) * 3.5 + 1.5;
          doc.setFont(fonts.sans, 'normal');
          doc.setFontSize(6.8);
          doc.setTextColor(71, 85, 105);
          doc.text(m.descLines, cx + 2.5, descStartY);

          const metaY = y + rowCardH - 7.8;
          if (m.metaLineText) {
            doc.setDrawColor(241, 245, 249);
            doc.line(cx + 2.5, metaY - 2.9, cx + cardW - 2.5, metaY - 2.9);
            doc.setFont(fonts.mono, 'bold');
            doc.setFontSize(6.2);
            doc.setTextColor(27, 94, 153);
            const metaText = doc.splitTextToSize(m.metaLineText, cardW - 5) as string[];
            doc.text(metaText[0] || '', cx + 2.5, metaY);
          }

          // Clickable RFQ action per card
          doc.setFont(fonts.sans, 'bold');
          doc.setFontSize(6.4);
          doc.setTextColor(11, 27, 58);
          doc.textWithLink(pText('Minta Penawaran →', fonts), cx + 2.5, y + rowCardH - 2.6, {
            url: buildItemRfqUrl(publicUrl, item),
          });
        });

        y += rowCardH + 3.5;
      }

      y += 2;
    }
  }

  // =========================================================================
  // CONSULTATION CTA & PUBLIC CATALOG QR FOOTER BAND
  // =========================================================================
  const ctaHeight = 32;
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
  doc.roundedRect(margin, y, contentWidth, ctaHeight, 2.5, 2.5, 'F');
  doc.setFillColor(217, 170, 50);
  doc.rect(margin, y, contentWidth, 1.1, 'F');

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(10.8);
  doc.setTextColor(255, 255, 255);
  doc.text('Konsultasikan Kebutuhan Pengadaan Anda Sekarang!', margin + 5, y + 8);

  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(226, 232, 240);
  doc.text(
    pText(
      `Email: ${company.email || 'sales@domestiqhub.co.id'}   ·   Telp/WA: ${company.phone || '+62 21 6518 2200'}`,
      fonts
    ),
    margin + 5,
    y + 14.5
  );
  const addressLines = doc.splitTextToSize(
    pText(`Alamat: ${company.address || 'Jakarta, Indonesia'}`, fonts),
    contentWidth - 38
  ) as string[];
  doc.text(addressLines.slice(0, 2), margin + 5, y + 20.2);

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(217, 170, 50);
  doc.textWithLink(pText('Buka E-Katalog Online & Minta Penawaran →', fonts), margin + 5, y + 28.5, {
    url: publicUrl,
  });

  if (qrDataUrl) {
    const qrBox = 23;
    const qrX = pageWidth - margin - qrBox - 4;
    const qrY = y + 3.5;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(qrX, qrY, qrBox, qrBox + 3, 1.5, 1.5, 'F');
    doc.addImage(qrDataUrl, 'PNG', qrX + 1.5, qrY + 1, qrBox - 3, qrBox - 3);
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(5.5);
    doc.setTextColor(11, 27, 58);
    doc.text('SCAN KATALOG', qrX + qrBox / 2, qrY + qrBox + 1.8, { align: 'center' });
    doc.link(qrX, qrY, qrBox, qrBox + 3, { url: publicUrl });
  }

  // =========================================================================
  // ATTACH CLICKABLE TOC PAGE NUMBERS & JUMP LINKS
  // =========================================================================
  for (const slot of tocSlots) {
    const targetPage = categoryTargetPages.get(slot.categoryId);
    if (!targetPage) continue;
    doc.setPage(slot.tocPage);
    doc.setFont(fonts.mono, 'bold');
    doc.setFontSize(7.1);
    doc.setTextColor(11, 27, 58);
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
    doc.setLineWidth(0.2);
    doc.line(margin, pageHeight - 9, pageWidth - margin, pageHeight - 9);

    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      pText(`${companyName} · ${modeTag} B2B`, fonts),
      margin,
      pageHeight - 4.8
    );
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - margin, pageHeight - 4.8, {
      align: 'right',
    });
  }

  const baseName =
    options.fileName ||
    `Katalog-Produk-${companyName}-${layoutMode === 'spec_sheet' ? 'SpecSheet' : 'Brosur'}`;
  doc.save(sanitizePdfFilename(baseName));
}
