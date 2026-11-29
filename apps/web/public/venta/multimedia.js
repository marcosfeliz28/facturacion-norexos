/* global document */
// Abre la pieza 3D solo si la persona la pide, para que su archivo de alta
// resolución no compita con la carga inicial de la portada.
(function () {
  var opener = document.querySelector("[data-media-open]");
  var dialog = document.querySelector("[data-media-dialog]");
  var closer = document.querySelector("[data-media-close]");
  if (!opener || !dialog || !closer || typeof dialog.showModal !== "function")
    return;

  opener.addEventListener("click", function () {
    dialog.showModal();
  });
  closer.addEventListener("click", function () {
    dialog.close();
    opener.focus();
  });
  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) dialog.close();
  });
})();
