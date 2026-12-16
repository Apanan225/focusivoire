// Turns phone photos of a subject into one PDF, in the browser, before sending.
// The server only ever receives a PDF, so checking, watermarking and reading stay the same.
// Each photo becomes one page, in the order chosen, shrunk so the whole file stays small.

export const MAX_PHOTOS = 20;
const A4_WIDTH = 595; // points; the page height follows the photo's shape

export const isPdf = (file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
export const isPhoto = (file) => file.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name);

/** Builds the PDF from JPEG pages: [{ bytes, width, height }]. Works in the browser and in Node. */
export async function pagesToPdf(PDFDocument, pages) {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Sujet FocusIvoire");
  for (const p of pages) {
    const img = await pdf.embedJpg(p.bytes);
    const w = A4_WIDTH;
    const h = Math.round((A4_WIDTH * p.height) / p.width);
    pdf.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
  }
  return pdf.save();
}

// Opens a photo the right way up (phones store the rotation apart from the pixels).
async function decode(file) {
  if ("createImageBitmap" in window) {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { /* try <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function toJpeg(image, maxSide, quality) {
  const iw = image.width, ih = image.height;
  const scale = Math.min(1, maxSide / Math.max(iw, ih));
  const width = Math.round(iw * scale), height = Math.round(ih * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; // a PNG with transparency would turn black in a JPEG
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  const blob = await new Promise((ok) => canvas.toBlob(ok, "image/jpeg", quality));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
}

/**
 * Photos → PDF File under maxBytes. Throws an Error with a French message the page can show.
 * onStep(text) reports progress.
 */
export async function photosToPdf(files, maxBytes, onStep = () => {}) {
  if (files.length > MAX_PHOTOS) throw new Error(`${MAX_PHOTOS} photos maximum par document.`);
  const { PDFDocument } = await import("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm");
  const images = [];
  for (const [i, file] of files.entries()) {
    onStep(`Préparation de la photo ${i + 1} sur ${files.length}…`);
    try {
      images.push(await decode(file));
    } catch {
      throw new Error(`La photo « ${file.name} » ne s'ouvre pas. Envoyez-la en JPG ou PNG.`);
    }
  }
  // Sharp enough to read small handwriting; smaller again only if the file is too big.
  for (const [maxSide, quality] of [[2200, 0.85], [1800, 0.75], [1400, 0.65]]) {
    const pages = [];
    for (const image of images) pages.push(await toJpeg(image, maxSide, quality));
    const bytes = await pagesToPdf(PDFDocument, pages);
    if (bytes.length <= maxBytes) return new File([bytes], "sujet.pdf", { type: "application/pdf" });
  }
  throw new Error("Trop de photos pour un seul document (plus de 10 Mo). Envoyez-les en deux fois.");
}
