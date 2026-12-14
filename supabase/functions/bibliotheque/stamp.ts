// Stamps every page of a PDF with the reader's name, so a leaked copy can be traced.
import { degrees, PDFDocument, type PDFFont, rgb, StandardFonts } from "npm:pdf-lib@1.17.1";

// Helvetica only covers WinAnsi (French accents included). Any other character
// is replaced so a name in another script never breaks the stamp.
function encodable(font: PDFFont, text: string): string {
  let out = "";
  for (const ch of text) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      out += "?";
    }
  }
  return out;
}

export async function stampPdf(
  bytes: Uint8Array,
  reader: { name: string; date: string; readerTag: string },
): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(bytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const diagonal = encodable(font, `Lu par ${reader.name} · ${reader.date}`);
  const footer = encodable(
    font,
    `FocusIvoire · lecteur ${reader.readerTag} · copie personnelle, ne pas diffuser`,
  );

  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize();
    const size = Math.max(12, Math.min(28, width / 22));
    const textWidth = font.widthOfTextAtSize(diagonal, size);
    const angle = Math.atan2(height, width);
    for (const t of [0.25, 0.5, 0.75]) {
      page.drawText(diagonal, {
        x: width * t - (Math.cos(angle) * textWidth) / 2,
        y: height * t - (Math.sin(angle) * textWidth) / 2,
        size,
        font,
        color: rgb(0.45, 0.45, 0.45),
        opacity: 0.18,
        rotate: degrees((angle * 180) / Math.PI),
      });
    }
    page.drawText(footer, { x: 18, y: 10, size: 7, font, color: rgb(0.35, 0.35, 0.35), opacity: 0.7 });
  }
  pdf.setSubject(`FocusIvoire - lecteur ${reader.readerTag}`);
  pdf.setProducer("FocusIvoire");
  return await pdf.save();
}

/** Throws if the bytes are not a readable, unencrypted PDF; returns the page count. */
export async function inspectPdf(bytes: Uint8Array): Promise<number> {
  const pdf = await PDFDocument.load(bytes); // throws on encrypted or broken files
  const pages = pdf.getPageCount();
  if (pages < 1) throw new Error("empty PDF");
  return pages;
}
