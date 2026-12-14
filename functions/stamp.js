// Stamps every page of a PDF with the reader's name, so a leaked copy can be traced.
const { PDFDocument, StandardFonts, rgb, degrees } = require("pdf-lib");

// Helvetica only covers WinAnsi (French accents included). Any other character
// is replaced so a name in another script never breaks the stamp.
function encodable(font, text) {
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

/**
 * @param {Uint8Array|Buffer} bytes clean PDF
 * @param {{name: string, date: string, readerTag: string}} reader
 * @returns {Promise<Uint8Array>} stamped PDF
 */
async function stampPdf(bytes, { name, date, readerTag }) {
  const pdf = await PDFDocument.load(bytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const diagonal = encodable(font, `Lu par ${name} · ${date}`);
  const footer = encodable(font, `FocusIvoire · lecteur ${readerTag} · copie personnelle, ne pas diffuser`);

  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize();
    const size = Math.max(12, Math.min(28, width / 22));
    const textWidth = font.widthOfTextAtSize(diagonal, size);
    const angle = Math.atan2(height, width);
    // Three diagonal lines spread over the page, centred on the diagonal.
    for (const t of [0.25, 0.5, 0.75]) {
      const cx = width * t;
      const cy = height * t;
      page.drawText(diagonal, {
        x: cx - (Math.cos(angle) * textWidth) / 2,
        y: cy - (Math.sin(angle) * textWidth) / 2,
        size,
        font,
        color: rgb(0.45, 0.45, 0.45),
        opacity: 0.18,
        rotate: degrees((angle * 180) / Math.PI),
      });
    }
    page.drawText(footer, {
      x: 18,
      y: 10,
      size: 7,
      font,
      color: rgb(0.35, 0.35, 0.35),
      opacity: 0.7,
    });
  }

  pdf.setSubject(`FocusIvoire - lecteur ${readerTag}`);
  pdf.setProducer("FocusIvoire");
  return pdf.save();
}

/** Throws if the bytes are not a readable, unencrypted PDF; returns the page count. */
async function inspectPdf(bytes) {
  const pdf = await PDFDocument.load(bytes); // throws on encrypted or broken files
  const pageCount = pdf.getPageCount();
  if (pageCount < 1) throw new Error("empty PDF");
  return pageCount;
}

module.exports = { stampPdf, inspectPdf };
