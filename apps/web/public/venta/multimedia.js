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
      var selected = tab.getAttribute("data-media-tab") === mode;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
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
    tab.addEventListener("keydown", function (event) {
      var current = Array.prototype.indexOf.call(tabs, tab);
      var next = current;
      if (event.key === "ArrowRight") next = (current + 1) % tabs.length;
      if (event.key === "ArrowLeft")
        next = (current - 1 + tabs.length) % tabs.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = tabs.length - 1;
      if (next === current) return;
      event.preventDefault();
      tabs[next].focus();
      selectMode(tabs[next].getAttribute("data-media-tab"));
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
