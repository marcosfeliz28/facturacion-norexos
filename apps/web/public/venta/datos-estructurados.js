/* global document */

(() => {
  const application = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Norexos",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    description:
      "Punto de venta para organizar ventas, inventario y operación del negocio.",
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "DOP",
      lowPrice: "1,250",
      highPrice: "7,000",
      offerCount: 4,
    },
  };

  const data = document.createElement("script");
  data.type = "application/ld+json";
  data.textContent = JSON.stringify(application);
  document.head.append(data);
})();
