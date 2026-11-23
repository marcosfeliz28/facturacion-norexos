/* global document */
// Número de WhatsApp de ventas decidido por Marcos (22-nov), código de país y solo dígitos.
const WHATSAPP_NUMERO = "18296101655";
if (/^\d{8,15}$/.test(WHATSAPP_NUMERO)) {
  for (const link of document.querySelectorAll('a[href^="https://wa.me/?"]')) {
    link.href = link.href.replace(
      "https://wa.me/?",
      `https://wa.me/${WHATSAPP_NUMERO}?`,
    );
  }
}
