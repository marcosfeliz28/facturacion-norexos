/* global document, window, IntersectionObserver */
// Movimiento decorativo pequeño, sin dependencias. Se apaga por completo si la
// persona pidió menos movimiento: en ese caso la captura permanece fija.
(function () {
  var reduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
  var object = document.querySelector("[data-hero-object]");
  var hero = document.querySelector(".hero");
  var whatsapp = document.querySelector(".whatsapp-float");
  if (hero && whatsapp && "IntersectionObserver" in window) {
    new IntersectionObserver(
      function (entries) {
        whatsapp.classList.toggle("is-hero-visible", entries[0].isIntersecting);
      },
      { threshold: 0.25 },
    ).observe(hero);
  }
  if (!object || (reduced && reduced.matches)) return;

  var frame = 0;
  var pointerX = 0;
  var pointerY = 0;
  var scrollY = 0;
  function draw() {
    frame = 0;
    object.style.setProperty("--hero-rx", 2 - pointerY * 1.5 + "deg");
    object.style.setProperty("--hero-ry", -5 + pointerX * 2.5 + "deg");
    object.style.setProperty("--hero-y", Math.min(scrollY * -0.035, 18) + "px");
  }
  function queue() {
    if (!frame) frame = window.requestAnimationFrame(draw);
  }
  object.addEventListener("pointermove", function (event) {
    var box = object.getBoundingClientRect();
    pointerX = ((event.clientX - box.left) / box.width - 0.5) * 2;
    pointerY = ((event.clientY - box.top) / box.height - 0.5) * 2;
    queue();
  });
  object.addEventListener("pointerleave", function () {
    pointerX = 0;
    pointerY = 0;
    queue();
  });
  window.addEventListener(
    "scroll",
    function () {
      scrollY = window.scrollY || 0;
      queue();
    },
    { passive: true },
  );
})();
