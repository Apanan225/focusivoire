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

// One large, very light name across the centre of each page (so any crop still shows
// it, while the text stays readable), plus small straight lines in the top and bottom
// margins with the date and the reader tag. The old version repeated a long sentence
// three times on the diagonal, and the copies ran into each other.
export async function stampPdf(
  bytes: Uint8Array,
  reader: { name: string; date: string; readerTag: string },
): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(bytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const name = encodable(bold, reader.name);
  const header = encodable(font, `Copie personnelle de ${reader.name} · ${reader.date}`);
  const footer = encodable(font, `FocusIvoire · lecteur ${reader.readerTag} · ne pas diffuser`);
  const grey = rgb(0.4, 0.4, 0.4);

  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize();
    const angle = Math.atan2(height, width);
    let size = Math.min(72, width / 9);
    const maxLength = Math.hypot(width, height) * 0.7;
    while (bold.widthOfTextAtSize(name, size) > maxLength && size > 18) size -= 2;
    const textWidth = bold.widthOfTextAtSize(name, size);
    const capHeight = size * 0.7;
    page.drawText(name, {
      x: width / 2 - (Math.cos(angle) * textWidth - Math.sin(angle) * capHeight) / 2,
      y: height / 2 - (Math.sin(angle) * textWidth + Math.cos(angle) * capHeight) / 2,
      size,
      font: bold,
      color: grey,
      opacity: 0.07,
      rotate: degrees((angle * 180) / Math.PI),
    });
    page.drawText(header, {
      x: Math.max(12, width - 24 - font.widthOfTextAtSize(header, 8)),
      y: height - 20,
      size: 8,
      font,
      color: grey,
      opacity: 0.8,
    });
    page.drawText(footer, {
      x: Math.max(12, (width - font.widthOfTextAtSize(footer, 7)) / 2),
      y: 12,
      size: 7,
      font,
      color: grey,
      opacity: 0.8,
    });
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
