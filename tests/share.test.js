// WhatsApp share link: message and page address, safely encoded. No Supabase needed.
import { test } from "node:test";
import assert from "node:assert";
import { whatsappLink } from "../js/share.js";

test("the link opens WhatsApp with the message and the full page address", () => {
  const link = whatsappLink("🧩 « Les chapeaux » & co ?", "probleme.html");
  assert.ok(link.startsWith("https://wa.me/?text="));
  const text = decodeURIComponent(link.slice("https://wa.me/?text=".length));
  assert.strictEqual(text, "🧩 « Les chapeaux » & co ?\nhttps://focusivoire.github.io/probleme.html");
});

test("a subject keeps its id in the shared address", () => {
  const id = "0b7a2c1e-1111-4222-8333-444455556666";
  const text = decodeURIComponent(whatsappLink("Sujet", `lire.html?doc=${id}`).split("text=")[1]);
  assert.ok(text.endsWith(`https://focusivoire.github.io/lire.html?doc=${id}`));
});
