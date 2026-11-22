/* global document, window, IntersectionObserver */

// Profundidad ligera del tablero. Se limita a variables CSS y se desactiva
// por completo cuando el sistema pide reducir movimiento.
(function () {
  var reduced =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduced) return;
  var device = document.querySelector("[data-device-3d]");
  if (!device) return;
  var deviceVisible = true;
  if (typeof IntersectionObserver !== "undefined") {
    var visibilityObserver = new IntersectionObserver(function (entries) {
      deviceVisible = Boolean(entries[0] && entries[0].isIntersecting);
    });
    visibilityObserver.observe(device);
  }

  function setTilt(clientX, clientY) {
    var bounds = device.getBoundingClientRect();
    var x = Math.max(
      -1,
      Math.min(1, ((clientX - bounds.left) / bounds.width) * 2 - 1),
    );
    var y = Math.max(
      -1,
      Math.min(1, ((clientY - bounds.top) / bounds.height) * 2 - 1),
    );
    device.style.setProperty("--device-rotate-y", String(x * 5 - 4) + "deg");
    device.style.setProperty("--device-rotate-x", String(y * -3 + 1) + "deg");
  }
  device.addEventListener("pointermove", function (event) {
    if (event.pointerType === "touch" || !deviceVisible) return;
    setTilt(event.clientX, event.clientY);
  });
  device.addEventListener("pointerleave", function () {
    device.style.removeProperty("--device-rotate-x");
    device.style.removeProperty("--device-rotate-y");
  });

  var scheduled = false;
  window.addEventListener(
    "scroll",
    function () {
      if (scheduled || !deviceVisible) return;
      scheduled = true;
      window.requestAnimationFrame(function () {
        var shift = Math.max(-12, Math.min(12, window.scrollY * -0.018));
        device.style.setProperty("--device-shift-y", shift + "px");
        scheduled = false;
      });
    },
    { passive: true },
  );
})();
