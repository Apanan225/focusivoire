// "Partager sur WhatsApp": opens WhatsApp (app on phones, web on computers) with a ready message.

const SITE = "https://focusivoire.github.io/";

/** WhatsApp link with the message and the page address on its own line. */
export function whatsappLink(message, page) {
  const url = new URL(page, SITE).href;
  return `https://wa.me/?text=${encodeURIComponent(`${message}\n${url}`)}`;
}

/** Fills an empty <a> with the WhatsApp button and shows it. */
export function showShare(a, message, page) {
  a.href = whatsappLink(message, page);
  a.target = "_blank";
  a.rel = "noopener";
  a.className = "cta whatsapp";
  a.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"/></svg><span>Partager sur WhatsApp</span>`;
  a.hidden = false;
}
