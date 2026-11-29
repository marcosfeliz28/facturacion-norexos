/* global document */
// Abre la pieza 3D solo si la persona la pide, para que su archivo de alta
// resolución no compita con la carga inicial de la portada.
(function () {
  var openers = document.querySelectorAll("[data-media-open]");
  var dialog = document.querySelector("[data-media-dialog]");
  var closer = document.querySelector("[data-media-close]");
  var tabs = document.querySelectorAll("[data-media-tab]");
  var panels = document.querySelectorAll("[data-media-panel]");
  var lastOpener;
  if (
    !openers.length ||
    !dialog ||
    !closer ||
    typeof dialog.showModal !== "function"
  )
    return;

  function loadPanel(panel) {
    panel.querySelectorAll("[data-src]").forEach(function (asset) {
      if (!asset.getAttribute("src"))
        asset.setAttribute("src", asset.getAttribute("data-src"));
    });
  }

  function selectMode(mode) {
    panels.forEach(function (panel) {
      var selected = panel.getAttribute("data-media-panel") === mode;
      panel.hidden = !selected;
      if (selected) loadPanel(panel);
    });
    tabs.forEach(function (tab) {
      tab.setAttribute(
        "aria-selected",
        String(tab.getAttribute("data-media-tab") === mode),
      );
    });
  }

  openers.forEach(function (opener) {
    opener.addEventListener("click", function () {
      lastOpener = opener;
      selectMode(opener.getAttribute("data-media-mode") || "3d");
      opener.setAttribute("aria-expanded", "true");
      dialog.showModal();
    });
  });
  tabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      selectMode(tab.getAttribute("data-media-tab"));
    });
  });
  function closeDialog() {
    dialog.close();
    openers.forEach(function (opener) {
      opener.setAttribute("aria-expanded", "false");
    });
    if (lastOpener) lastOpener.focus();
  }
  closer.addEventListener("click", closeDialog);
  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) closeDialog();
  });
})();
