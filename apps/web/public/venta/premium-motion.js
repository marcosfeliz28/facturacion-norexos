/* global document, window, IntersectionObserver */

(function () {
  var reduced =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var hero = document.querySelector(".hero");
  var whatsapp = document.querySelector(".whatsapp-float");

  function setWhatsappVisibility(heroVisible) {
    if (!whatsapp) return;
    whatsapp.classList.toggle("is-visible", !heroVisible);
  }

  if (hero && whatsapp && typeof IntersectionObserver !== "undefined") {
    var heroObserver = new IntersectionObserver(
      function (entries) {
        var entry = entries[0];
        if (!entry) return;
        whatsapp.classList.toggle("is-visible", !entry.isIntersecting);
      },
      { threshold: 0.08 },
    );
    heroObserver.observe(hero);
  } else if (whatsapp) {
    setWhatsappVisibility(window.scrollY < 120);
    window.addEventListener(
      "scroll",
      function () {
        setWhatsappVisibility(window.scrollY < 120);
      },
      { passive: true },
    );
  }

  if (reduced) return;
  var counters = document.querySelectorAll("[data-counter]");
  if (!counters.length || typeof IntersectionObserver === "undefined") return;

  var counterObserver = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var element = entry.target;
        var target = Number(element.getAttribute("data-counter"));
        var prefix = element.getAttribute("data-prefix") || "";
        var startedAt = 0;
        var duration = 700;

        function frame(timestamp) {
          if (!startedAt) startedAt = timestamp;
          var progress = Math.min(1, (timestamp - startedAt) / duration);
          var eased = 1 - Math.pow(1 - progress, 3);
          var value = Math.round(target * eased).toLocaleString("en-US");
          element.textContent = prefix + value;
          if (progress < 1) window.requestAnimationFrame(frame);
        }

        window.requestAnimationFrame(frame);
        counterObserver.unobserve(element);
      });
    },
    { threshold: 0.75 },
  );
  counters.forEach(function (counter) {
    counterObserver.observe(counter);
  });
})();
