const test = require("node:test");
const assert = require("node:assert");
const { PDFDocument, StandardFonts } = require("pdf-lib");
const { stampPdf, inspectPdf } = require("../stamp");

async function samplePdf(pages = 2) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i++) {
    const p = pdf.addPage([595, 842]);
    p.drawText(`Sujet page ${i + 1}`, { x: 50, y: 780, size: 18, font });
  }
  return pdf.save();
}

test("stamps every page and tags the reader", async () => {
  const clean = await samplePdf(3);
  const out = await stampPdf(clean, { name: "Aya Koné", date: "14/12/2026", readerTag: "abc123" });
  const doc = await PDFDocument.load(out);
  assert.strictEqual(doc.getPageCount(), 3);
  assert.strictEqual(doc.getSubject(), "FocusIvoire - lecteur abc123");
  assert.ok(out.length > clean.length);
});

test("names outside the font's range do not break the stamp", async () => {
  const out = await stampPdf(await samplePdf(1), { name: "李雷 Ouattara", date: "14/12/2026", readerTag: "x" });
  assert.strictEqual((await PDFDocument.load(out)).getPageCount(), 1);
});

test("inspectPdf counts pages and rejects junk", async () => {
  assert.strictEqual(await inspectPdf(await samplePdf(4)), 4);
  await assert.rejects(inspectPdf(Buffer.from("not a pdf")));
});
