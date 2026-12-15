import jsPDF from 'jspdf';
import autoTable, { type RowInput, type Styles } from 'jspdf-autotable';
import QRCode from 'qrcode';
import {
  resolveCompanyLogoSrc,
  sanitizePdfFilename,
  sanitizePdfTextForBuiltinFont,
  type PdfHeaderStyle,
} from '../models/pdfHelpers';
import type { PrintableDocumentData, PrintTableColumn } from '../models/printDocumentModel';
import type { CompanySettings } from '../models/types';

export interface PdfFontSuite {
  hasUnicode: boolean;
  sans: string;
  mono: string;
}

export interface PdfRasterImage {
  dataUrl: string;
  width: number;
  height: number;
  format: 'PNG' | 'JPEG';
}

interface LoadedFontFiles {
  sansRegular: string;
  sansBold: string;
  monoRegular: string;
  monoBold: string;
}

let cachedFontFilesPromise: Promise<LoadedFontFiles | null> | null = null;
const cachedImages = new Map<string, Promise<PdfRasterImage | null>>();
const cachedQrCodes = new Map<string, Promise<string | null>>();

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

async function fetchFontBase64(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Font fetch failed: ${url} (${res.status})`);
  }
  const buf = await res.arrayBuffer();
  return uint8ToBase64(new Uint8Array(buf));
}

export async function loadPdfFontSuite(): Promise<LoadedFontFiles | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return null;
  }
  if (!cachedFontFilesPromise) {
    cachedFontFilesPromise = Promise.all([
      fetchFontBase64('/fonts/LiberationSans-Regular.ttf'),
      fetchFontBase64('/fonts/LiberationSans-Bold.ttf'),
      fetchFontBase64('/fonts/JetBrainsMono-Regular.ttf'),
      fetchFontBase64('/fonts/JetBrainsMono-Bold.ttf'),
    ])
      .then(([sansRegular, sansBold, monoRegular, monoBold]) => ({
        sansRegular,
        sansBold,
        monoRegular,
        monoBold,
      }))
      .catch(() => null);
  }
  return cachedFontFilesPromise;
}

export async function registerPdfFonts(doc: jsPDF): Promise<PdfFontSuite> {
  const files = await loadPdfFontSuite();
  if (!files) {
    return { hasUnicode: false, sans: 'helvetica', mono: 'courier' };
  }
  try {
    doc.addFileToVFS('LiberationSans-Regular.ttf', files.sansRegular);
    doc.addFont('LiberationSans-Regular.ttf', 'LiberationSans', 'normal');
    doc.addFileToVFS('LiberationSans-Bold.ttf', files.sansBold);
    doc.addFont('LiberationSans-Bold.ttf', 'LiberationSans', 'bold');
    doc.addFileToVFS('JetBrainsMono-Regular.ttf', files.monoRegular);
    doc.addFont('JetBrainsMono-Regular.ttf', 'JetBrainsMono', 'normal');
    doc.addFileToVFS('JetBrainsMono-Bold.ttf', files.monoBold);
    doc.addFont('JetBrainsMono-Bold.ttf', 'JetBrainsMono', 'bold');
    doc.setFont('LiberationSans', 'normal');
    return { hasUnicode: true, sans: 'LiberationSans', mono: 'JetBrainsMono' };
  } catch {
    return { hasUnicode: false, sans: 'helvetica', mono: 'courier' };
  }
}

export async function loadRasterImageForPdf(
  src: string | undefined,
  maxWidth: number = 480,
  maxHeight: number = 360,
  format: 'image/jpeg' | 'image/png' = 'image/jpeg'
): Promise<PdfRasterImage | null> {
  if (!src || typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  const cleanSrc = src.trim();
  if (!cleanSrc) return null;
  const cacheKey = `${cleanSrc}::${maxWidth}x${maxHeight}::${format}`;
  const existing = cachedImages.get(cacheKey);
  if (existing) return existing;

  const promise = new Promise<PdfRasterImage | null>((resolve) => {
    const img = new Image();
    let settled = false;
    const finish = (val: PdfRasterImage | null) => {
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
        const dataUrl = canvas.toDataURL(format, 0.88);
        finish({
          dataUrl,
          width: targetW,
          height: targetH,
          format: format === 'image/png' ? 'PNG' : 'JPEG',
        });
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

  cachedImages.set(cacheKey, promise);
  return promise;
}

export async function generateQrDataUrl(payload: string): Promise<string | null> {
  const existing = cachedQrCodes.get(payload);
  if (existing) return existing;
  const p = QRCode.toDataURL(payload, {
    margin: 1,
    width: 180,
    color: { dark: '#0B1B3A', light: '#FFFFFF' },
  }).catch(() => null);
  cachedQrCodes.set(payload, p);
  return p;
}

function pdfText(text: string | undefined, fonts: PdfFontSuite): string {
  const raw = text || '';
  return fonts.hasUnicode ? raw : sanitizePdfTextForBuiltinFont(raw);
}

function getLastAutoTableFinalY(doc: jsPDF, fallbackY: number): number {
  return (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? fallbackY;
}

function drawCorporateHeader(
  doc: jsPDF,
  fonts: PdfFontSuite,
  company: CompanySettings,
  logoImg: PdfRasterImage | null,
  documentTitle: string,
  docBadge: string,
  headerStyle: PdfHeaderStyle
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const companyName = pdfText(company.companyName || 'PT Domestiq Hub Indonesia', fonts);
  const addressText = pdfText(company.address || 'Jakarta, Indonesia', fonts);
  const contactLine = pdfText(
    `NPWP: ${company.npwp || '-'}  |  Telp: ${company.phone || '-'}  |  Email: ${company.email || '-'}`,
    fonts
  );
  const printedLabel = `Dicetak: ${new Date().toLocaleDateString('id-ID')}`;

  if (headerStyle === 'classic') {
    doc.setFillColor(11, 27, 58);
    doc.rect(0, 0, pageWidth, 23, 'F');
    doc.setFillColor(217, 170, 50);
    doc.rect(0, 23, pageWidth, 0.9, 'F');

    let textX = margin;
    if (logoImg) {
      const boxW = 34;
      const boxH = 14;
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(margin, 4.5, boxW, boxH, 1.5, 1.5, 'F');
      const ratio = Math.min((boxW - 3) / logoImg.width, (boxH - 2) / logoImg.height);
      const drawW = logoImg.width * ratio;
      const drawH = logoImg.height * ratio;
      doc.addImage(
        logoImg.dataUrl,
        logoImg.format,
        margin + (boxW - drawW) / 2,
        4.5 + (boxH - drawH) / 2,
        drawW,
        drawH
      );
      textX = margin + boxW + 4;
    }

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text(companyName, textX, 9.2);

    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.1);
    doc.setTextColor(226, 232, 240);
    const addrLines = doc.splitTextToSize(addressText, pageWidth - textX - 42) as string[];
    doc.text(addrLines[0] || '', textX, 14);
    doc.text(contactLine, textX, 18.6);

    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(203, 213, 225);
    doc.text(printedLabel, pageWidth - margin, 9.2, { align: 'right' });

    const titleBarY = 26.5;
    doc.setFillColor(244, 247, 251);
    doc.setDrawColor(216, 226, 239);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, titleBarY, pageWidth - margin * 2, 8.5, 1.2, 1.2, 'FD');

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(11, 27, 58);
    doc.text(pdfText(documentTitle, fonts), margin + 3.5, titleBarY + 5.7);

    if (docBadge) {
      doc.setFont(fonts.mono, 'bold');
      doc.setFontSize(8);
      doc.setTextColor(27, 94, 153);
      doc.text(pdfText(docBadge, fonts), pageWidth - margin - 3.5, titleBarY + 5.7, {
        align: 'right',
      });
    }

    return titleBarY + 12.2;
  }

  // Clean Modern White Letterhead (Ink-Saving & Crisp Corporate Look)
  let textX = margin;
  if (logoImg) {
    const boxW = 36;
    const boxH = 13.5;
    const ratio = Math.min(boxW / logoImg.width, boxH / logoImg.height);
    const drawW = logoImg.width * ratio;
    const drawH = logoImg.height * ratio;
    doc.addImage(
      logoImg.dataUrl,
      logoImg.format,
      margin,
      6.5 + (boxH - drawH) / 2,
      drawW,
      drawH
    );
    textX = margin + drawW + 4.5;
  }

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(11.2);
  doc.setTextColor(11, 27, 58);
  doc.text(companyName, textX, 10);

  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  const addrLines = doc.splitTextToSize(addressText, pageWidth - textX - 44) as string[];
  doc.text(addrLines[0] || '', textX, 14.6);
  doc.text(contactLine, textX, 19);

  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(6.9);
  doc.setTextColor(100, 116, 139);
  doc.text(printedLabel, pageWidth - margin, 10, { align: 'right' });

  doc.setFillColor(11, 27, 58);
  doc.rect(margin, 22.5, pageWidth - margin * 2, 0.7, 'F');
  doc.setFillColor(217, 170, 50);
  doc.rect(margin, 23.3, 38, 0.7, 'F');

  const titleBarY = 26.5;
  doc.setFillColor(244, 247, 251);
  doc.setDrawColor(216, 226, 239);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, titleBarY, pageWidth - margin * 2, 8.5, 1.2, 1.2, 'FD');

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(9.2);
  doc.setTextColor(11, 27, 58);
  doc.text(pdfText(documentTitle, fonts), margin + 3.5, titleBarY + 5.7);

  if (docBadge) {
    doc.setFont(fonts.mono, 'bold');
    doc.setFontSize(8);
    doc.setTextColor(27, 94, 153);
    doc.text(pdfText(docBadge, fonts), pageWidth - margin - 3.5, titleBarY + 5.7, {
      align: 'right',
    });
  }

  return titleBarY + 12.2;
}

function drawContinuationHeader(
  doc: jsPDF,
  fonts: PdfFontSuite,
  company: CompanySettings,
  documentTitle: string,
  docBadge: string,
  headerStyle: PdfHeaderStyle
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const companyName = pdfText(company.companyName || 'PT Domestiq Hub Indonesia', fonts);

  if (headerStyle === 'classic') {
    doc.setFillColor(11, 27, 58);
    doc.rect(0, 0, pageWidth, 13.5, 'F');
    doc.setFillColor(217, 170, 50);
    doc.rect(0, 13.5, pageWidth, 0.7, 'F');

    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text(`${companyName} — ${pdfText(documentTitle, fonts)}`, margin, 8.8);

    doc.setFont(fonts.mono, 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(217, 170, 50);
    doc.text(pdfText(docBadge, fonts), pageWidth - margin, 8.8, { align: 'right' });
  } else {
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(8);
    doc.setTextColor(11, 27, 58);
    doc.text(`${companyName} — ${pdfText(documentTitle, fonts)}`, margin, 9.2);

    doc.setFont(fonts.mono, 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(27, 94, 153);
    doc.text(pdfText(docBadge, fonts), pageWidth - margin, 9.2, { align: 'right' });

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.line(margin, 12.2, pageWidth - margin, 12.2);
  }

  return 20;
}

function drawAlignedMetadataGrid(
  doc: jsPDF,
  fonts: PdfFontSuite,
  startY: number,
  data: PrintableDocumentData
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const colGap = 6;
  const colWidth = (pageWidth - margin * 2 - colGap) / 2;
  const labelWidth = 28;
  const colonXOffset = 29;
  const valueXOffset = 31.5;
  const valueMaxWidth = colWidth - valueXOffset - 2;
  const lineH = 3.85;
  const rowGap = 1.3;

  const renderColumn = (colX: number, rows: PrintableDocumentData['leftMeta']): number => {
    let y = startY + 3.6;
    for (const row of rows) {
      doc.setFont(fonts.sans, 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(71, 85, 105);
      const labelLines = doc.splitTextToSize(pdfText(row.label, fonts), labelWidth) as string[];
      doc.text(labelLines[0] || pdfText(row.label, fonts), colX + 2, y);

      doc.setFont(fonts.sans, 'bold');
      doc.setTextColor(100, 116, 139);
      doc.text(':', colX + colonXOffset, y);

      doc.setFont(fonts.sans, 'bold');
      doc.setTextColor(15, 23, 42);
      const valText = pdfText((row.value || '-').trim() || '-', fonts);
      const valLines = doc.splitTextToSize(valText, valueMaxWidth) as string[];
      doc.text(valLines, colX + valueXOffset, y);

      y += Math.max(1, valLines.length) * lineH + rowGap;
    }
    return y;
  };

  const leftEndY = renderColumn(margin, data.leftMeta);
  const rightEndY = renderColumn(margin + colWidth + colGap, data.rightMeta);
  const blockEndY = Math.max(leftEndY, rightEndY) + 1.4;

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(margin, blockEndY, pageWidth - margin, blockEndY);
  doc.setFont(fonts.sans, 'normal');

  return blockEndY + 3.2;
}

function drawSummaryBadge(
  doc: jsPDF,
  fonts: PdfFontSuite,
  startY: number,
  badge: NonNullable<PrintableDocumentData['summaryBadge']>
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const boxW = pageWidth - margin * 2;
  const toneColors: Record<
    NonNullable<PrintableDocumentData['summaryBadge']>['tone'],
    { bg: [number, number, number]; border: [number, number, number]; text: [number, number, number] }
  > = {
    success: { bg: [236, 253, 245], border: [167, 243, 208], text: [6, 95, 70] },
    warning: { bg: [254, 243, 199], border: [245, 158, 11], text: [120, 53, 15] },
    danger: { bg: [254, 242, 242], border: [254, 202, 202], text: [153, 27, 27] },
    info: { bg: [239, 246, 255], border: [191, 219, 254], text: [30, 58, 138] },
  };
  const palette = toneColors[badge.tone];

  doc.setFillColor(palette.bg[0], palette.bg[1], palette.bg[2]);
  doc.setDrawColor(palette.border[0], palette.border[1], palette.border[2]);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, startY, boxW, 7.2, 1.2, 1.2, 'FD');

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(palette.text[0], palette.text[1], palette.text[2]);
  doc.text(pdfText(badge.label, fonts), margin + 3.5, startY + 4.8);

  return startY + 10.2;
}

function drawVectorChartBars(
  doc: jsPDF,
  fonts: PdfFontSuite,
  startY: number,
  chart: NonNullable<PrintableDocumentData['chartBars']>,
  company: CompanySettings,
  documentTitle: string,
  docBadge: string,
  headerStyle: PdfHeaderStyle
): number {
  if (chart.items.length === 0) return startY;
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const boxW = pageWidth - margin * 2;
  const barRowH = 9.2;
  const chartH = 14 + chart.items.length * barRowH;

  const y = ensureSpaceForBlock(
    doc,
    fonts,
    startY,
    chartH + 4,
    company,
    documentTitle,
    docBadge,
    headerStyle,
    20
  );

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(216, 226, 239);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, y, boxW, chartH, 1.4, 1.4, 'FD');

  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(8);
  doc.setTextColor(11, 27, 58);
  doc.text(pdfText(chart.title.toUpperCase(), fonts), margin + 3.5, y + 5.5);

  if (chart.unitLabel) {
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfText(chart.unitLabel, fonts), pageWidth - margin - 3.5, y + 5.5, {
      align: 'right',
    });
  }

  const maxVal = Math.max(
    1,
    ...chart.items.flatMap((it) => [Math.abs(it.primaryValue), Math.abs(it.secondaryValue || 0)])
  );

  const labelColW = 24;
  const valColW = 38;
  const trackX = margin + 3.5 + labelColW + 2;
  const trackW = boxW - 7 - labelColW - valColW - 4;

  let curY = y + 10.5;
  for (const item of chart.items) {
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(30, 41, 59);
    doc.text(pdfText(item.label, fonts), margin + 3.5, curY + 2.8);

    // Primary bar (Navy)
    const pRatio = Math.max(0, Math.min(1, Math.abs(item.primaryValue) / maxVal));
    doc.setFillColor(226, 232, 240);
    doc.rect(trackX, curY, trackW, 2.8, 'F');
    doc.setFillColor(11, 27, 58);
    if (pRatio > 0) {
      doc.rect(trackX, curY, Math.max(1.2, trackW * pRatio), 2.8, 'F');
    }

    // Secondary bar (Gold/Blue)
    if (item.secondaryValue !== undefined) {
      const sRatio = Math.max(0, Math.min(1, Math.abs(item.secondaryValue) / maxVal));
      doc.setFillColor(27, 94, 153);
      if (sRatio > 0) {
        doc.rect(trackX, curY + 3.3, Math.max(1.2, trackW * sRatio), 2.3, 'F');
      }
    }

    doc.setFont(fonts.mono, 'bold');
    doc.setFontSize(6.9);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfText(item.primaryLabel, fonts), pageWidth - margin - 3.5, curY + 2.6, {
      align: 'right',
    });
    if (item.secondaryLabel) {
      doc.setFont(fonts.mono, 'normal');
      doc.setFontSize(6.4);
      doc.setTextColor(27, 94, 153);
      doc.text(pdfText(item.secondaryLabel, fonts), pageWidth - margin - 3.5, curY + 5.7, {
        align: 'right',
      });
    }

    curY += barRowH;
  }

  return y + chartH + 4;
}

function ensureSpaceForBlock(
  doc: jsPDF,
  fonts: PdfFontSuite,
  currentY: number,
  neededMm: number,
  company: CompanySettings,
  documentTitle: string,
  docBadge: string,
  headerStyle: PdfHeaderStyle,
  bottomReserveMm: number = 18
): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (currentY + neededMm > pageHeight - bottomReserveMm) {
    doc.addPage();
    return drawContinuationHeader(doc, fonts, company, documentTitle, docBadge, headerStyle);
  }
  return currentY;
}

function buildColumnStyles(
  doc: jsPDF,
  columns: PrintTableColumn[],
  fonts: PdfFontSuite
): Record<number, Partial<Styles>> {
  const styles: Record<number, Partial<Styles>> = {};
  const colCount = columns.length;
  const availWidth = doc.internal.pageSize.getWidth() - 28;

  columns.forEach((col, idx) => {
    const colStyle: Partial<Styles> = {
      halign: col.align || 'left',
    };
    if (col.bold) {
      colStyle.fontStyle = 'bold';
    }
    if (col.mono) {
      colStyle.font = fonts.mono;
    }

    const headerLower = col.header.toLowerCase();
    if (colCount > 2) {
      if (headerLower === 'no') colStyle.cellWidth = 9;
      else if (headerLower === 'sku' || headerLower.startsWith('kode')) colStyle.cellWidth = 23;
      else if (headerLower === 'satuan') colStyle.cellWidth = 15;
      else if (headerLower === 'qty' || headerLower === 'order' || headerLower === 'qty diminta')
        colStyle.cellWidth = 14;
      else if (headerLower === 'terkirim' || headerLower === 'dikirim') colStyle.cellWidth = 15;
      else if (headerLower.includes('harga')) colStyle.cellWidth = 28;
      else if (headerLower === 'total' || headerLower.startsWith('nominal') || headerLower.startsWith('saldo'))
        colStyle.cellWidth = 31;
      else if (headerLower.startsWith('%')) colStyle.cellWidth = 22;
      else if (headerLower.includes('batch')) colStyle.cellWidth = 30;
    } else if (colCount === 2 && idx === 0) {
      colStyle.cellWidth = Math.min(62, availWidth * 0.34);
      colStyle.fillColor = [244, 247, 251];
      colStyle.fontStyle = 'bold';
    }

    styles[idx] = colStyle;
  });

  return styles;
}

function drawStatusWatermarkAllPages(
  doc: jsPDF,
  fonts: PdfFontSuite,
  watermark: NonNullable<PrintableDocumentData['statusWatermark']>
): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const rgb: [number, number, number] =
    watermark.tone === 'success'
      ? [21, 128, 61]
      : watermark.tone === 'warning'
      ? [180, 83, 9]
      : watermark.tone === 'danger'
      ? [185, 28, 28]
      : [100, 116, 139];

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    try {
      const gStateCtor = (doc as unknown as { GState?: new (opts: { opacity: number }) => unknown }).GState;
      const setGState = (doc as unknown as { setGState?: (s: unknown) => void }).setGState;
      if (gStateCtor && setGState) {
        doc.saveGraphicsState();
        setGState.call(doc, new gStateCtor({ opacity: 0.11 }));
        doc.setFont(fonts.sans, 'bold');
        doc.setFontSize(46);
        doc.setTextColor(...rgb);
        doc.text(pdfText(watermark.label, fonts), pageWidth / 2, pageHeight * 0.56, {
          align: 'center',
          angle: 34,
        });
        doc.restoreGraphicsState();
        continue;
      }
    } catch {
      // Fallback below
    }

    // Soft fallback tint without transparency state
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(40);
    doc.setTextColor(
      Math.round(rgb[0] * 0.14 + 255 * 0.86),
      Math.round(rgb[1] * 0.14 + 255 * 0.86),
      Math.round(rgb[2] * 0.14 + 255 * 0.86)
    );
    doc.text(pdfText(watermark.label, fonts), pageWidth / 2, pageHeight * 0.56, {
      align: 'center',
      angle: 34,
    });
  }
}

export async function exportPrintableDocumentToPdf(
  data: PrintableDocumentData,
  headerStyleOverride?: PdfHeaderStyle
): Promise<void> {
  const orientation = data.orientation || 'portrait';
  const headerStyle = headerStyleOverride || data.headerStyle || 'clean';
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const fonts = await registerPdfFonts(doc);
  const logoSrc = resolveCompanyLogoSrc(data.company.logoUrl);

  const [logoImg, qrDataUrl, epodImg] = await Promise.all([
    loadRasterImageForPdf(logoSrc, 420, 140, 'image/png'),
    generateQrDataUrl(data.qrVerification.payload),
    data.epodAttachment?.imageUrl
      ? loadRasterImageForPdf(data.epodAttachment.imageUrl, 480, 360, 'image/jpeg')
      : Promise.resolve(null),
  ]);

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  let curY = drawCorporateHeader(
    doc,
    fonts,
    data.company,
    logoImg,
    data.documentTitle,
    data.documentNumber,
    headerStyle
  );

  curY = drawAlignedMetadataGrid(doc, fonts, curY, data);

  if (data.summaryBadge) {
    curY = drawSummaryBadge(doc, fonts, curY, data.summaryBadge);
  }

  if (data.openingText) {
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    const lines = doc.splitTextToSize(pdfText(data.openingText, fonts), contentWidth) as string[];
    doc.text(lines, margin, curY + 2.2);
    curY += Math.max(1, lines.length) * 3.7 + 3.6;
  }

  if (data.chartBars) {
    curY = drawVectorChartBars(
      doc,
      fonts,
      curY,
      data.chartBars,
      data.company,
      data.documentTitle,
      data.documentNumber,
      headerStyle
    );
  }

  // Main Table
  const headRow: RowInput = data.columns.map((c) => ({
    content: pdfText(c.header, fonts),
    styles: { halign: c.align || 'left' },
  }));

  autoTable(doc, {
    startY: curY,
    margin: { left: margin, right: margin, bottom: 18, top: 20 },
    theme: data.columns.length <= 2 ? 'grid' : 'striped',
    head: [headRow],
    body: data.rows.map((row) => row.map((cell) => pdfText(cell, fonts))),
    styles: {
      font: fonts.sans,
      fontSize: data.columns.length >= 8 ? 7.2 : 7.8,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      overflow: 'linebreak',
    },
    headStyles: {
      font: fonts.sans,
      fillColor: [11, 27, 58],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: data.columns.length >= 8 ? 7.2 : 7.8,
    },
    alternateRowStyles: data.rowKinds ? undefined : { fillColor: [244, 247, 251] },
    columnStyles: buildColumnStyles(doc, data.columns, fonts),
    didParseCell: (hookData) => {
      if (hookData.section !== 'body' || !data.rowKinds) return;
      const kind = data.rowKinds[hookData.row.index];
      if (kind === 'section') {
        hookData.cell.styles.fillColor = [235, 243, 250];
        hookData.cell.styles.textColor = [11, 27, 58];
        hookData.cell.styles.fontStyle = 'bold';
      } else if (kind === 'subtotal') {
        hookData.cell.styles.fillColor = [248, 250, 252];
        hookData.cell.styles.textColor = [15, 23, 42];
        hookData.cell.styles.fontStyle = 'bold';
      } else if (kind === 'grand') {
        hookData.cell.styles.fillColor = [11, 27, 58];
        hookData.cell.styles.textColor = [255, 255, 255];
        hookData.cell.styles.fontStyle = 'bold';
      }
    },
    didDrawPage: (hookData) => {
      if (hookData.pageNumber > 1) {
        drawContinuationHeader(
          doc,
          fonts,
          data.company,
          data.documentTitle,
          data.documentNumber,
          headerStyle
        );
      }
    },
  });

  curY = getLastAutoTableFinalY(doc, curY) + 4.5;

  // Terbilang strip
  if (data.terbilangText) {
    const terbilangLines = doc.splitTextToSize(
      pdfText(`Terbilang: # ${data.terbilangText} #`, fonts),
      contentWidth - 7
    ) as string[];
    const tH = Math.max(7, terbilangLines.length * 3.6 + 3.4);
    curY = ensureSpaceForBlock(
      doc,
      fonts,
      curY,
      tH + 3,
      data.company,
      data.documentTitle,
      data.documentNumber,
      headerStyle
    );
    doc.setFillColor(244, 247, 251);
    doc.setDrawColor(216, 226, 239);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, curY, contentWidth, tH, 1, 1, 'FD');
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(11, 27, 58);
    doc.text(terbilangLines, margin + 3.5, curY + 4.5);
    curY += tH + 3.8;
  }

  // Terms / Bank / Notes + Totals grid
  const hasLeftBlock = Boolean(data.termsSection || data.bankInfo || data.notesText);
  const hasTotals = Boolean(data.totals && data.totals.length > 0);
  if (hasLeftBlock || hasTotals) {
    const leftW = hasTotals ? contentWidth * 0.54 : contentWidth;
    const rightW = hasLeftBlock ? contentWidth * 0.43 : Math.min(92, contentWidth);
    const rightX = pageWidth - margin - rightW;

    // Pre-calculate heights for left column cards and right totals box
    let leftTotalH = 0;

    let termsH = 0;
    let termsMeasured: {
      heading: string;
      meta: Array<{ label: string; lines: string[]; h: number }>;
      noticeLines: string[];
      noticeH: number;
      termsLines: string[];
      extraLines: string[];
    } | null = null;

    if (data.termsSection) {
      const ts = data.termsSection;
      const innerW = leftW - 7;
      const valW = leftW - 38;
      termsH = 6.5;
      doc.setFontSize(7);
      const meta = ts.metaRows.map((r) => {
        const lines = doc.splitTextToSize(pdfText((r.value || '-').trim() || '-', fonts), valW) as string[];
        const h = Math.max(1, lines.length) * 3.3 + 0.9;
        termsH += h;
        return { label: pdfText(r.label, fonts), lines, h };
      });
      termsH += 2;
      doc.setFontSize(6.8);
      const noticeLines = ts.mandatoryNotice
        ? (doc.splitTextToSize(pdfText(`Catatan Wajib: ${ts.mandatoryNotice}`, fonts), innerW - 4) as string[])
        : [];
      const noticeH = noticeLines.length > 0 ? noticeLines.length * 3.1 + 3.2 : 0;
      if (noticeH > 0) termsH += noticeH + 2.2;
      const termsLines = doc.splitTextToSize(pdfText(ts.termsText || '-', fonts), innerW) as string[];
      termsH += Math.max(1, termsLines.length) * 3.1 + 1.8;
      const extraLines = ts.additionalNotes
        ? (doc.splitTextToSize(pdfText(`Catatan Tambahan: ${ts.additionalNotes}`, fonts), innerW) as string[])
        : [];
      if (extraLines.length > 0) termsH += 2.2 + extraLines.length * 3.1;
      termsH += 2.6;
      leftTotalH += termsH;
      termsMeasured = {
        heading: pdfText((ts.heading || 'TERMS & CONDITIONS').toUpperCase(), fonts),
        meta,
        noticeLines,
        noticeH,
        termsLines,
        extraLines,
      };
    }

    let bankH = 0;
    if (data.bankInfo) {
      bankH = 14 + data.bankInfo.rows.length * 4.6;
      leftTotalH += (leftTotalH > 0 ? 3 : 0) + bankH;
    }

    let notesH = 0;
    let notesLines: string[] = [];
    if (data.notesText) {
      doc.setFontSize(7.4);
      notesLines = doc.splitTextToSize(pdfText(data.notesText, fonts), leftW - 7) as string[];
      notesH = (data.notesTitle ? 8 : 4.5) + notesLines.length * 3.4 + 2;
      leftTotalH += (leftTotalH > 0 ? 3 : 0) + notesH;
    }

    const totalsH = hasTotals && data.totals ? Math.max(20, data.totals.length * 5.4 + 6) : 0;
    const sectionH = Math.max(leftTotalH, totalsH);

    curY = ensureSpaceForBlock(
      doc,
      fonts,
      curY,
      sectionH + 4,
      data.company,
      data.documentTitle,
      data.documentNumber,
      headerStyle
    );

    let leftCurY = curY;

    if (termsMeasured) {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(216, 226, 239);
      doc.setLineWidth(0.3);
      doc.roundedRect(margin, leftCurY, leftW, termsH, 1.2, 1.2, 'FD');

      let ty = leftCurY + 4.8;
      doc.setFont(fonts.sans, 'bold');
      doc.setFontSize(7.3);
      doc.setTextColor(11, 27, 58);
      doc.text(termsMeasured.heading, margin + 3.5, ty);
      ty += 4.2;

      for (const m of termsMeasured.meta) {
        doc.setFont(fonts.sans, 'normal');
        doc.setFontSize(7);
        doc.setTextColor(71, 85, 105);
        doc.text(m.label, margin + 3.5, ty);
        doc.setFont(fonts.sans, 'bold');
        doc.text(':', margin + 27, ty);
        doc.setTextColor(15, 23, 42);
        doc.text(m.lines, margin + 29.5, ty);
        ty += m.h;
      }

      doc.setDrawColor(226, 232, 240);
      doc.line(margin + 3.5, ty - 0.3, margin + leftW - 3.5, ty - 0.3);
      ty += 2.5;

      if (termsMeasured.noticeLines.length > 0) {
        doc.setFillColor(254, 243, 199);
        doc.setDrawColor(245, 158, 11);
        doc.roundedRect(margin + 3.2, ty - 2.3, leftW - 6.4, termsMeasured.noticeH, 0.8, 0.8, 'FD');
        doc.setFont(fonts.sans, 'bold');
        doc.setFontSize(6.7);
        doc.setTextColor(120, 53, 15);
        doc.text(termsMeasured.noticeLines, margin + 4.8, ty + 0.8);
        ty += termsMeasured.noticeH + 1.5;
      }

      doc.setFont(fonts.sans, 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(30, 41, 59);
      doc.text(termsMeasured.termsLines, margin + 3.5, ty);
      ty += Math.max(1, termsMeasured.termsLines.length) * 3.1 + 1.5;

      if (termsMeasured.extraLines.length > 0) {
        doc.setDrawColor(203, 213, 225);
        doc.line(margin + 3.5, ty - 0.6, margin + leftW - 3.5, ty - 0.6);
        ty += 2.2;
        doc.setFont(fonts.sans, 'normal');
        doc.setFontSize(6.7);
        doc.setTextColor(51, 65, 85);
        doc.text(termsMeasured.extraLines, margin + 3.5, ty);
      }

      leftCurY += termsH + 3;
    }

    if (data.bankInfo) {
      doc.setFillColor(244, 247, 251);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.roundedRect(margin, leftCurY, leftW, bankH, 1.2, 1.2, 'FD');
      doc.setFont(fonts.sans, 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(11, 27, 58);
      doc.text(pdfText(data.bankInfo.heading, fonts), margin + 3.5, leftCurY + 4.8);
      doc.setFontSize(8);
      doc.text(pdfText(data.bankInfo.bankName, fonts), margin + 3.5, leftCurY + 10);

      let bRowY = leftCurY + 14.8;
      for (const bRow of data.bankInfo.rows) {
        doc.setFont(fonts.sans, 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(71, 85, 105);
        doc.text(pdfText(bRow.label, fonts), margin + 3.5, bRowY);
        doc.setFont(fonts.sans, 'bold');
        doc.text(':', margin + 18, bRowY);
        doc.setTextColor(15, 23, 42);
        doc.text(pdfText(bRow.value || '-', fonts), margin + 20.5, bRowY);
        bRowY += 4.6;
      }
      leftCurY += bankH + 3;
    }

    if (data.notesText) {
      doc.setFillColor(244, 247, 251);
      doc.setDrawColor(216, 226, 239);
      doc.setLineWidth(0.3);
      doc.roundedRect(margin, leftCurY, leftW, notesH, 1.2, 1.2, 'FD');
      let ny = leftCurY + 4.8;
      if (data.notesTitle) {
        doc.setFont(fonts.sans, 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(11, 27, 58);
        doc.text(pdfText(`${data.notesTitle}:`, fonts), margin + 3.5, ny);
        ny += 4;
      }
      doc.setFont(fonts.sans, 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(30, 41, 59);
      doc.text(notesLines, margin + 3.5, ny);
    }

    if (hasTotals && data.totals) {
      doc.setFillColor(244, 247, 251);
      doc.setDrawColor(216, 226, 239);
      doc.setLineWidth(0.3);
      doc.roundedRect(rightX, curY, rightW, totalsH, 1.2, 1.2, 'FD');

      let totY = curY + 5.2;
      data.totals.forEach((tRow, idx) => {
        const isGrand = Boolean(tRow.isGrandTotal || idx === (data.totals?.length || 1) - 1);
        if (isGrand && idx > 0) {
          doc.setDrawColor(203, 213, 225);
          doc.line(rightX + 3.5, totY - 2.2, rightX + rightW - 3.5, totY - 2.2);
          totY += 1.2;
        }
        doc.setFont(fonts.sans, isGrand ? 'bold' : 'normal');
        doc.setFontSize(isGrand ? 8.3 : 7.5);
        doc.setTextColor(isGrand ? 11 : 71, isGrand ? 27 : 85, isGrand ? 58 : 105);
        doc.text(pdfText(tRow.label, fonts), rightX + 3.5, totY);
        doc.text(':', rightX + 28, totY);

        const valRgb: [number, number, number] =
          tRow.tone === 'success'
            ? [21, 128, 61]
            : tRow.tone === 'accent'
            ? [27, 94, 153]
            : [11, 27, 58];
        doc.setFont(fonts.mono, 'bold');
        doc.setTextColor(...valRgb);
        doc.text(pdfText(tRow.value, fonts), rightX + rightW - 3.5, totY, { align: 'right' });
        totY += 5.2;
      });
    }

    curY += sectionH + 4;
  }

  // Invoice Payment History (Installments / Cicilan)
  if (data.paymentHistory && data.paymentHistory.rows.length > 0) {
    const phH = 12 + data.paymentHistory.rows.length * 5.2;
    curY = ensureSpaceForBlock(
      doc,
      fonts,
      curY,
      phH + 3,
      data.company,
      data.documentTitle,
      data.documentNumber,
      headerStyle
    );
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(11, 27, 58);
    doc.text(pdfText(data.paymentHistory.heading, fonts), margin, curY + 3.2);

    autoTable(doc, {
      startY: curY + 4.8,
      margin: { left: margin, right: margin, bottom: 18, top: 20 },
      theme: 'grid',
      head: [['Tanggal', 'Metode Bayar', 'Ref / Bukti', 'Dicatat Oleh', 'Nominal']],
      body: data.paymentHistory.rows.map((p) => [
        pdfText(p.date, fonts),
        pdfText(p.method, fonts),
        pdfText(p.reference, fonts),
        pdfText(p.recorder || '-', fonts),
        pdfText(p.amount, fonts),
      ]),
      styles: { font: fonts.sans, fontSize: 7.2, cellPadding: 1.8, textColor: [15, 23, 42] },
      headStyles: { fillColor: [241, 245, 249], textColor: [11, 27, 58], fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 22, font: fonts.mono },
        4: { halign: 'right', cellWidth: 32, font: fonts.mono, fontStyle: 'bold' },
      },
      didDrawPage: (hookData) => {
        if (hookData.pageNumber > 1) {
          drawContinuationHeader(
            doc,
            fonts,
            data.company,
            data.documentTitle,
            data.documentNumber,
            headerStyle
          );
        }
      },
    });
    curY = getLastAutoTableFinalY(doc, curY + 12) + 4;
  }

  // e-POD Visual Attachment Thumbnail (Surat Jalan)
  if (data.epodAttachment && epodImg) {
    const podBoxH = 34;
    curY = ensureSpaceForBlock(
      doc,
      fonts,
      curY,
      podBoxH + 3,
      data.company,
      data.documentTitle,
      data.documentNumber,
      headerStyle
    );
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(167, 243, 208);
    doc.setLineWidth(0.35);
    doc.roundedRect(margin, curY, contentWidth, podBoxH, 1.2, 1.2, 'FD');

    const thumbW = 40;
    const thumbH = 28;
    const ratio = Math.min(thumbW / epodImg.width, thumbH / epodImg.height);
    const dw = epodImg.width * ratio;
    const dh = epodImg.height * ratio;
    doc.setFillColor(255, 255, 255);
    doc.rect(margin + 3, curY + 3, thumbW, thumbH, 'F');
    doc.addImage(
      epodImg.dataUrl,
      epodImg.format,
      margin + 3 + (thumbW - dw) / 2,
      curY + 3 + (thumbH - dh) / 2,
      dw,
      dh
    );

    const tx = margin + thumbW + 7;
    doc.setFont(fonts.sans, 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(6, 95, 70);
    doc.text('LAMPIRAN BUKTI FOTO SERAH TERIMA (e-POD)', tx, curY + 8);
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.4);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfText(`Penerima: ${data.epodAttachment.receiverName || '-'}`, fonts), tx, curY + 14);
    doc.text(
      pdfText(
        `Waktu Unggah: ${(data.epodAttachment.timestamp || '').slice(0, 16).replace('T', ' ') || '-'}`,
        fonts
      ),
      tx,
      curY + 19.5
    );
    doc.setTextColor(100, 116, 139);
    doc.text(pdfText(`Berkas: ${data.epodAttachment.fileName || 'Bukti e-POD'}`, fonts), tx, curY + 25);

    curY += podBoxH + 4;
  }

  // Status Banner
  if (data.statusBanner) {
    const sbLines = doc.splitTextToSize(pdfText(data.statusBanner.text, fonts), contentWidth - 8) as string[];
    const sbH = (data.statusBanner.title ? 8.5 : 4.5) + sbLines.length * 3.6 + 2.5;
    curY = ensureSpaceForBlock(
      doc,
      fonts,
      curY,
      sbH + 3,
      data.company,
      data.documentTitle,
      data.documentNumber,
      headerStyle
    );
    if (data.statusBanner.tone === 'success') {
      doc.setFillColor(236, 253, 245);
      doc.setDrawColor(167, 243, 208);
    } else {
      doc.setFillColor(239, 246, 255);
      doc.setDrawColor(191, 219, 254);
    }
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, curY, contentWidth, sbH, 1.2, 1.2, 'FD');

    let by = curY + 5;
    if (data.statusBanner.title) {
      doc.setFont(fonts.sans, 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(data.statusBanner.tone === 'success' ? 6 : 30, data.statusBanner.tone === 'success' ? 95 : 58, data.statusBanner.tone === 'success' ? 70 : 138);
      doc.text(pdfText(data.statusBanner.title, fonts), margin + 4, by);
      by += 4.3;
    }
    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(data.statusBanner.tone === 'success' ? 6 : 30, data.statusBanner.tone === 'success' ? 95 : 58, data.statusBanner.tone === 'success' ? 70 : 138);
    doc.text(sbLines, margin + 4, by);
    curY += sbH + 4.5;
  }

  // Signatures Block
  if (data.signatures.length > 0) {
    const sigNeedH = 26;
    curY = ensureSpaceForBlock(
      doc,
      fonts,
      curY + 2,
      sigNeedH,
      data.company,
      data.documentTitle,
      data.documentNumber,
      headerStyle,
      40
    );

    const count = Math.min(3, data.signatures.length);
    if (count === 1) {
      const sx = pageWidth - margin - 54;
      doc.setFont(fonts.sans, 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(71, 85, 105);
      doc.text(pdfText(data.signatures[0].roleLabel, fonts), sx, curY);
      doc.setDrawColor(148, 163, 184);
      doc.line(sx, curY + 15.5, sx + 54, curY + 15.5);
      doc.setFont(fonts.sans, 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(pdfText(data.signatures[0].signerName, fonts), sx, curY + 19.8);
    } else {
      const slotW = (contentWidth - (count - 1) * 10) / count;
      data.signatures.slice(0, 3).forEach((sig, idx) => {
        const sx = margin + idx * (slotW + 10);
        doc.setFont(fonts.sans, 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(71, 85, 105);
        doc.text(pdfText(sig.roleLabel, fonts), sx, curY);
        doc.setDrawColor(148, 163, 184);
        doc.line(sx, curY + 15.5, sx + slotW - 4, curY + 15.5);
        doc.setFont(fonts.sans, 'bold');
        doc.setTextColor(15, 23, 42);
        const nameLines = doc.splitTextToSize(pdfText(sig.signerName, fonts), slotW - 4) as string[];
        doc.text(nameLines.slice(0, 2), sx, curY + 19.8);
      });
    }
    curY += 24;
  }

  // Bottom-anchored QR Verification Dock on final page
  const qrBoxH = 21;
  const footerLineY = pageHeight - 11.5;
  const qrBoxY = footerLineY - qrBoxH - 2.5;
  if (curY > qrBoxY - 3) {
    doc.addPage();
    drawContinuationHeader(
      doc,
      fonts,
      data.company,
      data.documentTitle,
      data.documentNumber,
      headerStyle
    );
  }

  const finalPage = doc.getNumberOfPages();
  doc.setPage(finalPage);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, qrBoxY, contentWidth, qrBoxH, 1.4, 1.4, 'FD');

  if (qrDataUrl) {
    doc.addImage(qrDataUrl, 'PNG', margin + 2.5, qrBoxY + 2, 17, 17);
  }

  const textStartX = qrDataUrl ? margin + 23 : margin + 4;
  doc.setFont(fonts.sans, 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(11, 27, 58);
  doc.text(pdfText(data.qrVerification.title, fonts), textStartX, qrBoxY + 6.2);

  doc.setFont(fonts.mono, 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(27, 94, 153);
  doc.text(pdfText(`Kode Validasi : ${data.qrVerification.code}`, fonts), textStartX, qrBoxY + 11.2);

  doc.setFont(fonts.sans, 'normal');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  const detailLines = doc.splitTextToSize(
    pdfText(data.qrVerification.detailLine, fonts),
    pageWidth - textStartX - margin - 4
  ) as string[];
  doc.text(detailLines.slice(0, 2), textStartX, qrBoxY + 15.8);

  // Diagonal Watermarks on every page (after content so subtle overlay is visible)
  if (data.statusWatermark) {
    drawStatusWatermarkAllPages(doc, fonts, data.statusWatermark);
  }

  // Standardized Footers across all pages
  const totalPages = doc.getNumberOfPages();
  const printedAt = new Date().toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(margin, footerLineY, pageWidth - margin, footerLineY);

    doc.setFont(fonts.sans, 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(100, 116, 139);
    doc.text(
      pdfText(`${data.company.companyName || 'PT Domestiq Hub Indonesia'}  |  NPWP: ${data.company.npwp || '-'}`, fonts),
      margin,
      footerLineY + 4.5
    );
    doc.text(pdfText(`Dicetak: ${printedAt}`, fonts), pageWidth / 2, footerLineY + 4.5, {
      align: 'center',
    });
    doc.setFont(fonts.sans, 'bold');
    doc.setTextColor(51, 65, 85);
    doc.text(`Halaman ${p} dari ${totalPages}`, pageWidth - margin, footerLineY + 4.5, {
      align: 'right',
    });
  }

  doc.save(sanitizePdfFilename(data.filenameBase));
}
