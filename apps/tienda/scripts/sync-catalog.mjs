import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "vite";

// Actualizar únicamente el artefacto de Render. Las pruebas locales normales son sin red.
if (process.env.RENDER === "true" || process.env.MACGEN_SYNC === "1" ||
    ["macgen-tienda", "macgen-validacion"].includes(process.env.RENDER_SERVICE_NAME)) {
  const server = await createServer({configFile:false, server:{middlewareMode:true, watch:null, hmr:false},
    appType:"custom", optimizeDeps:{noDiscovery:true}});
  try {
    const {sanitizeCatalog, mergeImages} = await server.ssrLoadModule("/src/catalog-live.ts");
    const source = JSON.parse(await readFile("public/catalog.json", "utf8"));
    const reply = await fetch("https://nexora-pos-web.onrender.com/api/public/catalog", {
      credentials:"omit", redirect:"error", signal:AbortSignal.timeout(45000)
    });
    if (!reply.ok) throw Error("Catálogo público no disponible " + reply.status);
    const raw = await reply.json();
    const live = sanitizeCatalog(raw);
    if (!live || live.items.length !== raw.items.length || live.items.some((p,i)=>p.variants.length !== raw.items[i].variants.length)
      || Date.parse(live.updatedAt) < Date.parse(source.updatedAt))
      throw Error("Catálogo incompleto o anterior al respaldo. Se cancela la compilación.");
    const catalog = mergeImages(live, source);
    const approved = new Map(source.items.map(p=>[p.id,p.imageUrl]));
    for (const item of catalog.items) item.imageUrl = approved.get(item.id) ?? null;
    await writeFile("dist/catalog.json", JSON.stringify(catalog));
    console.log("Catálogo público", catalog.updatedAt, catalog.items.length, "productos");
  } finally { await server.close(); }
}
