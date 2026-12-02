import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  CATALOG_VALUE_PILLARS,
  formatCatalogMetaLine,
  formatVariantsSummary,
  getCatalogMonogram,
  type CatalogCategoryGroup,
  type PublicCompanyProfile,
} from '../models/catalogModel';
import { richHtmlToStructuredLines } from '../models/richTextSanitizer';

interface RasterImageResult {
  dataUrl: string;
  width: number;
  height: number;
}

async function loadRasterImageForPdf(
  src: string | undefined,
  maxWidth: number = 480,
  maxHeight: number = 360,
  format: 'image/jpeg' | 'image/png' = 'image/jpeg'
): Promise<RasterImageResult | null> {
  if (!src || typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  const cleanSrc = src.trim();
  if (!cleanSrc) return null;

  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (val: RasterImageResult | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const timer = window.setTimeout(() => finish(null), 5000);
    if (!cleanSrc.startsWith('data:') && !cleanSrc.startsWith('/')) {
      img.crossOrigin = 'anonymous';
    }
    img.referrerPolicy = 'no-referrer';

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const natW = img.naturalWidth || img.width || maxWidth;
        const natH = img.naturalHeight || img.height || maxHeight;
        const scale = Math.min(maxWidth / natW, maxHeight / natH, 1);
        const targetW = Math.max(16, Math.round(natW * scale));
        const targetH = Math.max(16, Math.round(natH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        if (format === 'image/jpeg') {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const dataUrl = canvas.toDataURL(format, 0.86);
        finish({ dataUrl, width: targetW, height: targetH });
      } catch {
        finish(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      finish(null);
    };

    img.src = cleanSrc;
  });
}

function drawContinuationHeader(
  doc: jsPDF,
  companyName: string,
  pageWidth: number,
  margin: number
): number {
  doc.setFillColor(11, 27, 58);
  doc.rect(0, 0, pageWidth, 13, 'F');
  doc.setFillColor(217, 170, 50);
  doc.rect(0, 13, pageWidth, 0.8, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text(companyName.toUpperCase(), margin, 8.4);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(217, 170, 50);
  doc.text('E-KATALOG PRODUK & SOLUSI B2B', pageWidth - margin, 8.4, { align: 'right' });

  return 20;
}

export interface ExportCatalogPdfOptions {
  company: PublicCompanyProfile;
  groups: CatalogCategoryGroup[];
  publicUrl: string;
  fileName?: string;
  hidePrices?: boolean;
  recipientName?: string;
  customNote?: string;
  brochureTitle?: string;
}

export async function exportCatalogBrochurePdf(
  options: ExportCatalogPdfOptions
): Promise<void> {
  const {
    company,
    groups,
    publicUrl,
    hidePrices = true,
    recipientName,
    customNote,
    brochureTitle,
  } = options;
  const companyName = company.companyName || 'PT Domestiq Hub Indonesia';
  const cleanRecipient = (recipientName || '').trim();
  const cleanCustomNote = (customNote || '').trim();
  const mainHeadline = (
    brochureTitle || 'KATALOG PRODUK & SOLUSI BISNIS TERLENGKAP'
  ).toUpperCase();

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 12;
  const contentWidth = pageWidth - margin * 2;
  const footerHeight = 12;
  const maxBodyY = pageHeight - footerHeight;

  // Preload logo, QR code & product images concurrently
  const uniqueImages = new Set<string>();
  for (const grp of groups) {
    for (const item of grp.items) {
      if (item.imageUrl) uniqueImages.add(item.imageUrl);
    }
  }

  const logoSrc =
    company.logoUrl && !company.logoUrl.startsWith('/src/assets/')
      ? company.logoUrl
      : '/assets/aistudio/image_21c89ab0.png';

  const [logoImg, qrDataUrl, ...loadedImages] = await Promise.all([
    loadRasterImageForPdf(logoSrc, 420, 140, 'image/png'),
    QRCode.toDataURL(publicUrl, {
      width: 240,
      margin: 1,
      color: { dark: '#0B1B3A', light: '#FFFFFF' },
    }).catch(() => ''),
    ...Array.from(uniqueImages).map(async (url) => ({
      url,
      img: await loadRasterImageForPdf(url, 420, 315, 'image/jpeg'),
    })),
  ]);

  const imageMap = new Map<string, RasterImageResult>();
  for (const entry of loadedImages) {
    if (entry.img) {
      imageMap.set(entry.url, entry.img);
    }
  }

  const totalItems = groups.reduce((acc, g) => acc + g.items.length, 0);

  // =========================================================================
  // PAGE 1: CORPORATE HEADER + HERO BANNER + 3 VALUE PILLARS
  // =========================================================================
  let y = 0;

  // Soft header backdrop
  doc.setFillColor(244, 247, 251);
  doc.rect(0, 0, pageWidth, 44, 'F');
  doc.setFillColor(217, 170, 50);
  doc.rect(0, 44, pageWidth, 0.9, 'F');

  // Top-left logo card
  if (logoImg) {
    const boxW = 48;
    const boxH = 14;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(margin, 7, boxW, boxH, 2, 2, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, 7, boxW, boxH, 2, 2, 'S');
    const ratio = Math.min((boxW - 4) / logoImg.width, (boxH - 3) / logoImg.height);
    const drawW = logoImg.width * ratio;
    const drawH = logoImg.height * ratio;
    doc.addImage(
      logoImg.dataUrl,
      'PNG',
      margin + (boxW - drawW) / 2,
      7 + (boxH - drawH) / 2,
      drawW,
      drawH
    );
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(11, 27, 58);
    doc.text(companyName.toUpperCase(), margin, 15);
  }

  // Top-right edition metadata
  doc.setFillColor(11, 27, 58);
  doc.roundedRect(pageWidth - margin - 46, 7.5, 46, 6.5, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(217, 170, 50);
  doc.text('E-KATALOG RESMI', pageWidth - margin - 23, 11.8, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  const dateLabel = new Date().toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  doc.text(
    `${groups.length} Kategori · ${totalItems} Produk · ${dateLabel}`,
    pageWidth - margin,
    18.5,
    { align: 'right' }
  );

  // Main Headline Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(11, 27, 58);
  doc.text(mainHeadline, pageWidth / 2, 28.5, {
    align: 'center',
  });

  // Navy Corporate Ribbon Sub-banner
  doc.setFillColor(11, 27, 58);
  doc.roundedRect(margin + 6, 32, contentWidth - 12, 8.5, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  const ribbonText = cleanRecipient
    ? `DISUSUN UNTUK: ${cleanRecipient.toUpperCase()} · ${companyName.toUpperCase()}`
    : `ONE STOP BUSINESS SOLUTION UNTUK KEBUTUHAN PERUSAHAAN · ${companyName.toUpperCase()}`;
  const ribbonFitted = doc.splitTextToSize(ribbonText, contentWidth - 20) as string[];
  doc.text(ribbonFitted[0] || ribbonText, pageWidth / 2, 37.5, { align: 'center' });

  y = 49;

  if (cleanCustomNote) {
    const noteLines = doc.splitTextToSize(`Catatan: ${cleanCustomNote}`, contentWidth - 8) as string[];
    const noteH = 5 + noteLines.slice(0, 2).length * 3.8;
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(margin, y, contentWidth, noteH, 1.5, 1.5, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, y, contentWidth, noteH, 1.5, 1.5, 'S');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text(noteLines.slice(0, 2), margin + 4, y + 4.5);
    y += noteH + 4;
  }

  // 3 Value Proposition Pillars
  const pillarGap = 4;
  const pillarW = (contentWidth - pillarGap * 2) / 3;
  const pillarH = 22;
  CATALOG_VALUE_PILLARS.forEach((pillar, idx) => {
    const px = margin + idx * (pillarW + pillarGap);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(px, y, pillarW, pillarH, 2, 2, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(px, y, pillarW, pillarH, 2, 2, 'S');

    // Gold numeral badge
    doc.setFillColor(27, 94, 153);
    doc.circle(px + 6.5, y + 7, 3.3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    doc.text(`0${idx + 1}`, px + 6.5, y + 8, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(11, 27, 58);
    const titleLines = doc.splitTextToSize(pillar.title, pillarW - 14) as string[];
    doc.text(titleLines.slice(0, 2), px + 12, y + 6.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.7);
    doc.setTextColor(71, 85, 105);
    const descLines = doc.splitTextToSize(pillar.description, pillarW - 6) as string[];
    doc.text(descLines.slice(0, 3), px + 3, y + 13.5);
  });

  y += pillarH + 6;

  // =========================================================================
  // DYNAMIC NUMBERED CATEGORY SECTIONS & PRODUCT CARD GRID (3 PER ROW)
  // =========================================================================
  const colCount = 3;
  const cardGap = 4;
  const cardW = (contentWidth - cardGap * (colCount - 1)) / colCount;
  const imgBoxH = 28;
  const cardH = 58;

  for (const group of groups) {
    const catHeaderH = group.category.description ? 13 : 9;
    // Keep category header attached to at least first row of cards
    if (y + catHeaderH + cardH + 3 > maxBodyY) {
      doc.addPage();
      y = drawContinuationHeader(doc, companyName, pageWidth, margin);
    }

    // Category Numbered Header Bar
    doc.setFillColor(11, 27, 58);
    doc.roundedRect(margin, y, contentWidth, 8.5, 1.5, 1.5, 'F');

    // Gold Number Box
    doc.setFillColor(217, 170, 50);
    doc.roundedRect(margin + 1.5, y + 1.3, 6.2, 5.9, 1, 1, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(11, 27, 58);
    doc.text(String(group.indexNumber), margin + 4.6, y + 5.4, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(255, 255, 255);
    doc.text(group.category.name, margin + 10.5, y + 5.6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(203, 213, 225);
    doc.text(`${group.items.length} Produk`, pageWidth - margin - 3, y + 5.5, {
      align: 'right',
    });

    y += 9.5;
    if (group.category.description) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(71, 85, 105);
      const catDesc = doc.splitTextToSize(group.category.description, contentWidth - 2) as string[];
      doc.text(catDesc[0] || '', margin + 1, y + 2.5);
      y += 4.5;
    }

    // Render rows of 3 cards
    for (let i = 0; i < group.items.length; i += colCount) {
      if (y + cardH + 2 > maxBodyY) {
        doc.addPage();
        y = drawContinuationHeader(doc, companyName, pageWidth, margin);
      }

      const rowItems = group.items.slice(i, i + colCount);
      rowItems.forEach((item, colIdx) => {
        const cx = margin + colIdx * (cardW + cardGap);

        // Card container
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(cx, y, cardW, cardH, 2, 2, 'F');
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.25);
        doc.roundedRect(cx, y, cardW, cardH, 2, 2, 'S');

        // Image area (4:3 clean frame)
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
            'JPEG',
            cx + pad + (innerImgW - drawW) / 2,
            y + pad + (imgBoxH - drawH) / 2,
            drawW,
            drawH
          );
        } else {
          // Clean corporate monogram fallback
          doc.setDrawColor(226, 232, 240);
          doc.circle(cx + cardW / 2, y + pad + imgBoxH / 2, 7.5, 'S');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(27, 94, 153);
          doc.text(
            getCatalogMonogram(item.name),
            cx + cardW / 2,
            y + pad + imgBoxH / 2 + 1.2,
            { align: 'center' }
          );
        }

        // Featured ribbon mark if featured
        if (item.isFeatured) {
          doc.setFillColor(217, 170, 50);
          doc.roundedRect(cx + pad + 1.5, y + pad + 1.5, 16, 4.2, 0.8, 0.8, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6);
          doc.setTextColor(11, 27, 58);
          doc.text('UNGGULAN', cx + pad + 9.5, y + pad + 4.3, { align: 'center' });
        }

        // Brand + Title
        const textStartY = y + pad + imgBoxH + 4.2;
        const cleanTitle = item.brand ? `[${item.brand}] ${item.name}` : item.name;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.1);
        doc.setTextColor(11, 27, 58);
        const titleLines = doc.splitTextToSize(cleanTitle, cardW - 5) as string[];
        doc.text(titleLines.slice(0, 2), cx + 2.5, textStartY);

        // Description (HTML tags cleanly converted to readable text)
        const descStartY = textStartY + (titleLines.length > 1 ? 7.0 : 4.2);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(71, 85, 105);
        const structuredText = item.descriptionHtml
          ? richHtmlToStructuredLines(item.descriptionHtml).join(' ')
          : '';
        const cleanDesc = structuredText || item.description || '';
        const descLines = doc.splitTextToSize(cleanDesc, cardW - 5) as string[];
        doc.text(descLines.slice(0, 3), cx + 2.5, descStartY);

        // Bottom quiet metadata bar (never exposes price when hidePrices is enabled)
        const varSummary = formatVariantsSummary(item.variants);
        const rawMeta = formatCatalogMetaLine(item, { includePrice: !hidePrices });
        const metaLineText = [rawMeta, varSummary ? `Varian: ${varSummary}` : '']
          .filter(Boolean)
          .join(' · ');
        if (metaLineText) {
          doc.setDrawColor(241, 245, 249);
          doc.line(cx + 2.5, y + cardH - 6.2, cx + cardW - 2.5, y + cardH - 6.2);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.5);
          doc.setTextColor(27, 94, 153);
          const metaText = doc.splitTextToSize(metaLineText, cardW - 5) as string[];
          doc.text(metaText[0] || '', cx + 2.5, y + cardH - 2.4);
        }
      });

      y += cardH + 3.5;
    }

    y += 2;
  }

  // =========================================================================
  // CONSULTATION CTA & PUBLIC CATALOG QR FOOTER BAND
  // =========================================================================
  const ctaHeight = 32;
  if (y + ctaHeight > maxBodyY) {
    doc.addPage();
    y = drawContinuationHeader(doc, companyName, pageWidth, margin);
  }

  doc.setFillColor(11, 27, 58);
  doc.roundedRect(margin, y, contentWidth, ctaHeight, 2.5, 2.5, 'F');
  doc.setFillColor(217, 170, 50);
  doc.rect(margin, y, contentWidth, 1.1, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text('Konsultasikan Kebutuhan Pengadaan Anda Sekarang!', margin + 5, y + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `Email: ${company.email || 'sales@domestiqhub.co.id'}   ·   Telp/WA: ${company.phone || '+62 21 6518 2200'}`,
    margin + 5,
    y + 14.5
  );
  const addressLines = doc.splitTextToSize(
    `Alamat: ${company.address || 'Jakarta, Indonesia'}`,
    contentWidth - 38
  ) as string[];
  doc.text(addressLines.slice(0, 2), margin + 5, y + 19.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(217, 170, 50);
  const linkLines = doc.splitTextToSize(`E-Katalog Online: ${publicUrl}`, contentWidth - 38) as string[];
  doc.text(linkLines[0] || '', margin + 5, y + 28.5);

  if (qrDataUrl) {
    const qrBox = 23;
    const qrX = pageWidth - margin - qrBox - 4;
    const qrY = y + 3.5;
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(qrX, qrY, qrBox, qrBox + 3, 1.5, 1.5, 'F');
    doc.addImage(qrDataUrl, 'PNG', qrX + 1.5, qrY + 1, qrBox - 3, qrBox - 3);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    doc.setTextColor(11, 27, 58);
    doc.text('SCAN KATALOG', qrX + qrBox / 2, qrY + qrBox + 1.8, { align: 'center' });
  }

  // =========================================================================
  // CONSISTENT PAGE NUMBER FOOTER
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(margin, pageHeight - 9, pageWidth - margin, pageHeight - 9);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(`${companyName} · Katalog Produk & Solusi B2B`, margin, pageHeight - 4.8);
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - margin, pageHeight - 4.8, {
      align: 'right',
    });
  }

  const safeFile =
    options.fileName ||
    `Katalog-Produk-${companyName.replace(/[^a-zA-Z0-9]+/g, '-')}.pdf`;
  doc.save(safeFile);
}
