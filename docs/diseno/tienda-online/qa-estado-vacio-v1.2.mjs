import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('../../../node_modules/.pnpm/node_modules/playwright');
const root = resolve(import.meta.dirname, '../../..');
const catalog = JSON.parse(readFileSync(resolve(root, 'apps/tienda/public/catalog.json'), 'utf8'));
const areas = ['maquillaje', 'suplementos', 'fajas-tenis'];
const sample = areas.flatMap((area, areaIndex) => catalog.items
  .filter((product) => product.area === area && product.imageUrl && product.variants.some((v) => v.availability !== 'agotado'))
  .slice(0, areaIndex === 2 ? 6 : 7));
if (sample.length !== 20) throw new Error(`Expected 20 distinct catalog products, got ${sample.length}`);
const selectedIds = new Set(sample.map((p) => p.id));
const extra = catalog.items.find((p) => !selectedIds.has(p.id) && p.variants.some((v) => v.availability !== 'agotado'));
if (!extra) throw new Error('No 21st product in catalog');
const lineFor = (p) => {
  const v = p.variants.find((item) => item.availability !== 'agotado');
  return { variantId: v.id, productId: p.id, slug: p.slug, name: p.name, label: v.label, price: v.price, qty: 1 };
};
const selected = Object.fromEntries(areas.map((area) => [area, sample.filter((p) => p.area === area).map(lineFor)]));
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const themes = ['violeta', 'esmeralda', 'cobalto', 'ambar'];
const widths = [320, 390, 768, 1440];
const output = resolve(import.meta.dirname, 'qa-estado-vacio-v1.2');
mkdirSync(output, { recursive: true });
const results = [];
const assert = (condition, message) => { if (!condition) throw new Error(message); };
for (const theme of themes) for (const width of widths) for (const count of [0, 20]) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  await context.addInitScript(({ theme, selected, count }) => {
    localStorage.setItem('macgen-accent', theme);
    if (count) localStorage.setItem('tienda.carts.v1', JSON.stringify(selected));
    else localStorage.removeItem('tienda.carts.v1');
  }, { theme, selected, count });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:4221/', { waitUntil: 'networkidle' });
  await page.locator('#macgen-title').waitFor();
  assert(await page.locator('.selection-scene-head strong').innerText() === `${count} de 20`, `${theme}/${width}/${count}: stage count`);
  assert((await page.locator('.header-cart').getAttribute('aria-label'))?.includes(`${count} productos`), `${theme}/${width}/${count}: header count`);
  assert(await page.locator('html').getAttribute('data-accent') === theme, `${theme}/${width}/${count}: theme`);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme}/${width}/${count}: horizontal overflow home`);
  const homeControls = await page.locator('.macgen-explore, .theme-choice:visible, .mobile-bottom-nav a:visible').evaluateAll((elements) => elements.map((el) => ({ name: el.getAttribute('aria-label') || el.textContent?.trim(), height: el.getBoundingClientRect().height, width: el.getBoundingClientRect().width })));
  assert(homeControls.every((control) => control.height >= 44 && control.width >= 44), `${theme}/${width}/${count}: undersized home control ${JSON.stringify(homeControls)}`);
  const platformAnimation = await page.locator('.selection-platform').evaluate((el) => getComputedStyle(el).animationName);
  assert(platformAnimation === 'none', `${theme}/${width}/${count}: reduced motion`);
  if (count === 0) {
    assert(await page.locator('.selection-checkout--disabled:disabled').count() === 1, `${theme}/${width}: stage checkout enabled`);
    assert(await page.locator('.selection-product').count() === 0, `${theme}/${width}: fake product`);
    assert(await page.locator('.selection-scene img').count() === 0, `${theme}/${width}: fake image`);
    assert(await page.locator('.selection-empty-medallion').innerText() === '0\nseleccionados', `${theme}/${width}: empty medallion`);
    if (width === 390 || width === 1440) await page.screenshot({ path: resolve(output, `inicio-vacio-${theme}-${width * 2}.png`), fullPage: false });
    await page.locator(width < 768 ? '.header-cart' : '.header-panel nav a[href="/carrito"]').click();
    await page.locator('#cart-empty-title').waitFor();
    assert(await page.locator('.cart-empty-kicker strong').innerText() === '0 / 20', `${theme}/${width}: cart count`);
    assert(await page.locator('.cart-empty-summary li').count() === 3, `${theme}/${width}: cart areas`);
    assert(await page.locator('.cart-empty-checkout:disabled').count() === 1, `${theme}/${width}: cart checkout enabled`);
    const exploreSize = await page.locator('.cart-empty-explore').boundingBox();
    assert(exploreSize && exploreSize.height >= 44 && exploreSize.width >= 44, `${theme}/${width}: cart explore target`);
    await page.keyboard.press('Tab');
    await page.locator('.cart-empty-explore').focus();
    const focus = await page.locator('.cart-empty-explore').evaluate((el) => ({ width: getComputedStyle(el).outlineWidth, style: getComputedStyle(el).outlineStyle }));
    assert(parseFloat(focus.width) >= 3 && focus.style !== 'none', `${theme}/${width}: cart focus`);
    await page.locator('.cart-empty-explore').evaluate((el) => el.blur());
    assert(await page.locator('.cart-group').count() === 0, `${theme}/${width}: nonempty group`);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme}/${width}: horizontal overflow cart`);
    if (width === 390 || width === 1440) await page.screenshot({ path: resolve(output, `caja-vacia-${theme}-${width * 2}.png`), fullPage: true });
    await page.locator('.cart-empty-explore').click();
    await page.locator('#macgen-title').waitFor();
    assert(await page.locator('.selection-checkout--disabled:disabled').count() === 1, `${theme}/${width}: explore route`);
  } else {
    assert(await page.locator('.selection-product').count() === 20, `${theme}/${width}: 20 items`);
    assert(await page.locator('a.selection-checkout[href="/carrito"]').count() === 1, `${theme}/${width}: checkout route`);
    await page.goto(`http://127.0.0.1:4221/p/${extra.slug}`, { waitUntil: 'networkidle' });
    await page.locator('article h1').waitFor();
    if (extra.variants.length > 1) await page.locator(`input[name="variant"][value="${lineFor(extra).variantId}"]`).check();
    await page.locator('article button.buy').click();
    assert((await page.locator('article [role="status"]').innerText()).includes('20 productos distintos'), `${theme}/${width}: item 21 accepted`);
    await page.goto('http://127.0.0.1:4221/', { waitUntil: 'networkidle' });
    assert(await page.locator('.selection-scene-head strong').innerText() === '20 de 20', `${theme}/${width}: limit changed count`);
    const removed = sample[0];
    await page.locator('.selection-remove').first().focus();
    await page.keyboard.press('Enter');
    assert(await page.locator('.selection-scene-head strong').innerText() === '19 de 20', `${theme}/${width}: remove failed`);
    assert(await page.evaluate(() => document.activeElement !== document.body), `${theme}/${width}: focus lost`);
    await page.goto(`http://127.0.0.1:4221/p/${removed.slug}`, { waitUntil: 'networkidle' });
    if (removed.variants.length > 1) await page.locator(`input[name="variant"][value="${lineFor(removed).variantId}"]`).check();
    await page.locator('article button.buy').click();
    assert((await page.locator('article [role="status"]').innerText()).includes('Añadido'), `${theme}/${width}: reinsert failed`);
    await page.locator(width < 768 ? '.header-cart' : '.header-panel nav a[href="/carrito"]').click();
    assert(await page.locator('.cart-group').count() === 3, `${theme}/${width}: grouped carts`);
    assert(await page.locator('.cart-empty-layout').count() === 0, `${theme}/${width}: empty layout with items`);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme}/${width}: horizontal overflow 20`);
  }
  assert(errors.length === 0, `${theme}/${width}/${count}: JS errors ${errors.join('; ')}`);
  results.push({ theme, width, count, errors, passed: true });
  await context.close();
}
await browser.close();
writeFileSync(resolve(output, 'resultados.json'), JSON.stringify({ catalogItems: catalog.items.length, cases: results }, null, 2));
console.log(JSON.stringify({ cases: results.length, errors: 0 }));
