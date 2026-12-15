import PDFDocument from "pdfkit";
import path from "node:path";
import { existsSync } from "node:fs";

// The office letterhead (same as the Word "Estimate" template): logo top left,
// big title top right, To / Date / Project No / Project, address footer on every page.
export const LETTERHEAD_FOOTER = [
  "102 Crockford Blvd, Toronto, Ontario, M1R 3C3",
  "Tel. 416.757.8658    Fax 416.757.7744    Email info@intervoltelectric.com",
];

export type LetterLine = { description: string; qty?: number | null; unit?: string; unitPrice?: number | null; amount: number };

export type LetterDoc = {
  title: string; // "Change Order", "Estimate", ...
  number?: string; // shown as "No:" under Date
  to: string; // may be several lines
  date: string; // already formatted
  projectNo?: string;
  project?: string;
  subject?: string;
  body?: string;
  lines?: LetterLine[];
  hstPercent?: number | null; // null / 0 = no tax line
  notes?: string;
};

const NAVY = "#000000";
const money = (n: number) => (n < 0 ? "-" : "") + "$" + Math.abs(n).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function letterTotals(lines: LetterLine[], hstPercent?: number | null) {
  const subtotal = Math.round(lines.reduce((a, l) => a + (Number(l.amount) || 0), 0) * 100) / 100;
  const tax = hstPercent ? Math.round(subtotal * hstPercent) / 100 : 0;
  return { subtotal, tax, total: Math.round((subtotal + tax) * 100) / 100 };
}

export async function letterheadPdf(d: LetterDoc): Promise<Buffer> {
  const doc = new PDFDocument({ size: "LETTER", margins: { top: 40, bottom: 80, left: 54, right: 54 }, bufferPages: true, info: { Title: `${d.title}${d.number ? ` ${d.number}` : ""}`, Author: "Intervolt Electric Ltd." } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((res) => doc.on("end", () => res(Buffer.concat(chunks))));
  const L = 54;
  const R = doc.page.width - 54;
  const W = R - L;
  const bottom = doc.page.height - 80;
  const rule = (y: number, w = 0.8) => doc.moveTo(L, y).lineTo(R, y).lineWidth(w).strokeColor("#000").stroke();

  // Pages after the first: a small "continued" line at the top.
  doc.on("pageAdded", () => {
    const label = [`${d.title}${d.number ? ` ${d.number}` : ""}`, d.projectNo, d.project].filter(Boolean).join("  ·  ");
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#000").text(`${label} (continued)`, L, 36, { width: W, lineBreak: false, ellipsis: true });
    doc.moveTo(L, 50).lineTo(R, 50).lineWidth(0.6).strokeColor("#000").stroke();
    doc.font("Helvetica").fontSize(10);
    doc.x = L;
    doc.y = 62;
  });

  // Header
  const logo = path.join(process.cwd(), "public", "brand", "logo.png");
  if (existsSync(logo)) doc.image(logo, L + 6, 30, { height: 58 });
  else doc.font("Helvetica-Bold").fontSize(20).fillColor("#1e3962").text("intervolt electric ltd.", L, 40);
  doc.font("Times-Bold").fontSize(26).fillColor("#000").text(d.title, L, 62, { width: W - 6, align: "right" });
  rule(98, 0.6);

  // To / Date
  doc.font("Helvetica-Bold").fontSize(9.5).fillColor(NAVY);
  const toY = 103;
  doc.text("TO:", L, toY);
  doc.font("Helvetica").text(d.to || "", L + 34, toY, { width: W * 0.6 });
  let y = doc.y;
  const dx = L + W * 0.7;
  doc.font("Helvetica-Bold").text("Date:", dx, toY, { width: 40 });
  doc.font("Helvetica").text(d.date, dx + 40, toY, { width: W * 0.3 - 40 });
  if (d.number) {
    const ny = doc.y + 2;
    doc.font("Helvetica-Bold").text("No:", dx, ny, { width: 40 });
    doc.font("Helvetica").text(d.number, dx + 40, ny, { width: W * 0.3 - 40 });
  }
  y = Math.max(y, doc.y, toY + 36) + 6;
  rule(y, 1.4);

  // Project
  y += 8;
  doc.font("Helvetica-Bold").fontSize(9.5).text("Project No:", L, y);
  doc.font("Helvetica").text(d.projectNo || "", L + 62, y, { width: W - 62 });
  y = doc.y + 3;
  doc.font("Helvetica-Bold").text("Project:", L, y);
  doc.font("Helvetica").text(d.project || "", L + 62, y, { width: W - 62 });
  y = doc.y + 8;
  rule(y, 1.4);
  doc.y = y + 16;

  const ensure = (h: number) => {
    if (doc.y + h > bottom) {
      doc.addPage();
    }
  };

  if (d.subject) {
    doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#000").text(`Re: ${d.subject}`, L, doc.y, { width: W });
    doc.moveDown(0.8);
  }
  if (d.body?.trim()) {
    doc.font("Helvetica").fontSize(10).fillColor("#000").text(d.body.trim(), L, doc.y, { width: W, lineGap: 2 });
    doc.moveDown(1);
  }

  // Notes and the price section sit together at the bottom of the last page, just above the footer.
  const notes = d.notes?.trim() ?? "";
  doc.font("Helvetica").fontSize(9.5);
  const notesH = notes ? 16 + doc.heightOfString(notes, { width: W, lineGap: 1.5 }) + 12 : 0;
  const drawNotes = () => {
    if (!notes) return;
    const ny = doc.y;
    doc.font("Helvetica-Bold").fontSize(10).fillColor("#000").text("Notes", L, ny);
    doc.font("Helvetica").fontSize(9.5).text(notes, L, ny + 16, { width: W, lineGap: 1.5 });
    doc.y = ny + notesH;
  };
  const pinBottom = (h: number) => {
    if (h > bottom - 70) return;
    if (doc.y + h > bottom) doc.addPage();
    doc.y = Math.max(doc.y, bottom - h);
  };

  const lines = (d.lines ?? []).filter((l) => l.description.trim() || l.amount);
  if (lines.length) {
    const showQty = lines.some((l) => l.qty != null && l.unitPrice != null);
    const cols = showQty
      ? [{ label: "Description", w: W - 230, right: false }, { label: "Qty", w: 60, right: true }, { label: "Unit price", w: 80, right: true }, { label: "Amount", w: 90, right: true }]
      : [{ label: "Description", w: W - 110, right: false }, { label: "Amount", w: 110, right: true }];
    const head = () => {
      ensure(40);
      const hy = doc.y;
      doc.rect(L, hy, W, 16).fill("#eef1f6");
      let x = L;
      for (const c of cols) {
        doc.font("Helvetica-Bold").fontSize(9).fillColor("#000").text(c.label, x + 5, hy + 4, { width: c.w - 10, align: c.right ? "right" : "left" });
        x += c.w;
      }
      doc.y = hy + 20;
    };
    const cellsOf = (l: LetterLine) => showQty
      ? [l.description, l.qty != null ? `${l.qty}${l.unit ? ` ${l.unit}` : ""}` : "", l.unitPrice != null ? money(l.unitPrice) : "", money(l.amount)]
      : [l.description, money(l.amount)];
    const heightOf = (cells: string[]) => {
      doc.font("Helvetica").fontSize(9.5);
      return Math.max(...cells.map((t, i) => doc.heightOfString(t || " ", { width: cols[i].w - 10 }))) + 6;
    };
    const t = letterTotals(lines, d.hstPercent);
    const rows: [string, string, boolean][] = d.hstPercent
      ? [["Subtotal", money(t.subtotal), false], [`HST (${d.hstPercent}%)`, money(t.tax), false], ["Total", money(t.total), true]]
      : [["Total (plus HST)", money(t.subtotal), true]];
    // The price section sits at the bottom of the last page, just above the footer.
    const blockH = 20 + lines.reduce((a, l) => a + heightOf(cellsOf(l)) + 2, 0) + 6 + rows.reduce((a, r) => a + (r[2] ? 17 : 14), 0) + 6;
    pinBottom(blockH + notesH);
    drawNotes();
    head();
    for (const l of lines) {
      const cells = cellsOf(l);
      const h = heightOf(cells);
      if (doc.y + h > bottom) {
        doc.addPage();
        head();
      }
      const ry = doc.y;
      let x = L;
      cells.forEach((t, i) => {
        doc.font("Helvetica").fontSize(9.5).fillColor("#000").text(t, x + 5, ry + 2, { width: cols[i].w - 10, align: cols[i].right ? "right" : "left" });
        x += cols[i].w;
      });
      doc.moveTo(L, ry + h).lineTo(R, ry + h).lineWidth(0.3).strokeColor("#cbd5e1").stroke();
      doc.y = ry + h + 2;
    }
    doc.y += 6;
    for (const [k, v, strong] of rows) {
      ensure(18);
      const ty = doc.y;
      doc.font(strong ? "Helvetica-Bold" : "Helvetica").fontSize(strong ? 11 : 10).fillColor("#000");
      doc.text(k, R - 250, ty, { width: 140, align: "right" });
      doc.text(v, R - 105, ty, { width: 100, align: "right" });
      if (strong) doc.moveTo(R - 105, ty - 3).lineTo(R, ty - 3).lineWidth(0.8).strokeColor("#000").stroke();
      doc.y = ty + (strong ? 17 : 14);
    }
  }

  if (!lines.length && notes) {
    pinBottom(notesH);
    drawNotes();
  }

  // Footer on every page
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // writing below the margin must not start a new page
    const fy = doc.page.height - 66;
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#000");
    LETTERHEAD_FOOTER.forEach((t, j) => doc.text(t, L - 20, fy + j * 16, { width: W + 40, align: "center", lineBreak: false }));
    if (range.count > 1) doc.font("Helvetica").fontSize(7).fillColor("#64748b").text(`Page ${i + 1} of ${range.count}`, L, fy + 34, { width: W, align: "right", lineBreak: false });
  }
  doc.end();
  return done;
}
