import PDFDocument from 'pdfkit';

export const eat = (d: Date | string) => new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Nairobi' }).format(new Date(d));
export const eatDate = (d: Date | string) => new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeZone: 'Africa/Nairobi' }).format(new Date(d));

const NAVY = '#0A1A3F'; const GREY = '#5B6B8C'; const LINE = '#DCE3EF';

/** Collects a PDFKit document into a Buffer. */
export function render(build: (doc: PDFKit.PDFDocument) => void, opts: { landscape?: boolean } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: opts.landscape ? 'landscape' : 'portrait', margin: 40, info: { Creator: 'A-IOT Technologies Limited' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    try { build(doc); doc.end(); } catch (e) { reject(e); }
  });
}

export function letterhead(doc: PDFKit.PDFDocument, company: { legalName: string; kraPin?: string; address?: string; phone?: string; email?: string }, title: string, meta: [string, string][]) {
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(18).text(company.legalName);
  doc.font('Helvetica').fontSize(9).fillColor(GREY);
  for (const line of [company.address, company.phone, company.email, company.kraPin ? `KRA PIN: ${company.kraPin}` : undefined]) if (line) doc.text(line);
  doc.moveDown(1);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(22).text(title);
  doc.font('Helvetica').fontSize(10).fillColor('#000');
  for (const [k, v] of meta) doc.text(`${k}: `, { continued: true }).font('Helvetica-Bold').text(v).font('Helvetica');
  doc.moveDown(1);
}

/** Simple paginated table. `widths` are fractions of the usable width; `right` lists columns to right-align. */
export function table(doc: PDFKit.PDFDocument, columns: string[], rows: string[][], opts: { widths?: number[]; right?: number[]; fontSize?: number } = {}) {
  const usable = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const widths = (opts.widths ?? columns.map(() => 1 / columns.length)).map((w) => w * usable);
  const fs = opts.fontSize ?? 9; const pad = 4;
  const drawRow = (cells: string[], bold: boolean, shade: boolean) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fs);
    const h = Math.max(...cells.map((c, i) => doc.heightOfString(c ?? '', { width: widths[i] - pad * 2 }))) + pad * 2;
    if (doc.y + h > doc.page.height - doc.page.margins.bottom) { doc.addPage(); drawRow(columns, true, true); }
    const y = doc.y; let x = doc.page.margins.left;
    if (shade) doc.rect(x, y, usable, h).fill('#F3F6FB');
    doc.fillColor(NAVY);
    cells.forEach((c, i) => { doc.text(c ?? '', x + pad, y + pad, { width: widths[i] - pad * 2, align: opts.right?.includes(i) ? 'right' : 'left' }); x += widths[i]; });
    doc.moveTo(doc.page.margins.left, y + h).lineTo(doc.page.margins.left + usable, y + h).strokeColor(LINE).lineWidth(0.5).stroke();
    doc.y = y + h;
  };
  drawRow(columns, true, true);
  rows.forEach((r) => drawRow(r, false, false));
  doc.fillColor('#000');
}
