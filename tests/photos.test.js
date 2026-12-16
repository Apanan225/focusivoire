// Photos → PDF: one page per photo, in order, page height following the photo's shape. No Supabase needed.
import { test } from "node:test";
import assert from "node:assert";
import { PDFDocument } from "pdf-lib";
import { pagesToPdf, isPdf, isPhoto } from "../js/photos.js";

// A real 8×4 JPEG, as the browser's canvas would give.
const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAEAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDkKKKK8U/TD//Z", "base64");

test("each photo becomes one page of a readable PDF, in order", async () => {
  const bytes = await pagesToPdf(PDFDocument, [
    { bytes: jpeg, width: 800, height: 1100 },
    { bytes: jpeg, width: 1100, height: 800 },
  ]);
  const pdf = await PDFDocument.load(bytes);
  assert.strictEqual(pdf.getPageCount(), 2);
  const [a, b] = pdf.getPages().map((p) => p.getSize());
  assert.deepStrictEqual([a.width, a.height], [595, 818]);
  assert.deepStrictEqual([b.width, b.height], [595, 433]);
});

test("files are sorted into PDF and photos by type or name", () => {
  assert.ok(isPdf({ type: "application/pdf", name: "x" }));
  assert.ok(isPdf({ type: "", name: "Sujet.PDF" }));
  assert.ok(isPhoto({ type: "image/jpeg", name: "IMG_1.jpg" }));
  assert.ok(isPhoto({ type: "", name: "IMG_2.HEIC" }));
  assert.ok(!isPhoto({ type: "application/pdf", name: "a.pdf" }));
  assert.ok(!isPdf({ type: "image/png", name: "a.png" }));
});
