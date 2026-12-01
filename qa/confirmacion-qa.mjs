import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
const catalog=JSON.parse(readFileSync('apps/tienda/public/catalog.json','utf8'));
const areas=['maquillaje','suplementos','fajas-tenis'];
const themes=['violeta','esmeralda','cobalto','ambar'];
const widths=[320,390,768,1440];
const picks=Object.fromEntries(areas.map(area=>[area,catalog.items.find(p=>p.area===area&&p.imageUrl&&p.variants.some(v=>v.availability!=='agotado'))]));
const carts=Object.fromEntries(areas.map(area=>{const p=picks[area];const v=p.variants.find(v=>v.availability!=='agotado');return [area,[{variantId:v.id,productId:p.id,slug:p.slug,name:p.name,label:v.label,price:v.price,qty:area==='maquillaje'?2:1}]]}));
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const results=[];
const ensure=(v,m)=>{if(!v)throw Error(m)};
try{
 for(const theme of themes)for(const width of widths)for(const area of areas){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
  await context.addInitScript(({theme,carts})=>{localStorage.setItem('macgen-accent',theme);localStorage.setItem('tienda.carts.v1',JSON.stringify(carts));},{theme,carts});
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:4176/cotizacion/${area}`,{waitUntil:'domcontentloaded'});
  await page.locator('.quote-review').waitFor();
  const p=picks[area];const line=carts[area][0];
  ensure(await page.locator('.quote-product').count()===1,`${theme}/${width}/${area} line count`);
  ensure((await page.locator('.quote-product-copy').innerText()).includes(p.name),`${theme}/${width}/${area} product name`);
  ensure((await page.locator('.quote-product-copy').innerText()).includes(line.label),`${theme}/${width}/${area} variant`);
  ensure((await page.locator('.quote-product-image img').count())===1,`${theme}/${width}/${area} photo absent`);
  await page.locator('.quote-product-image img').evaluate(img=>img.decode());
  ensure(await page.locator('.quote-product-image img').evaluate(img=>img.naturalWidth>0),`${theme}/${width}/${area} photo decode`);
  const expected='RD$ '+(line.price*line.qty).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  ensure((await page.locator('.quote-product-price').innerText()).trim()===expected,`${theme}/${width}/${area} line price`);
  ensure((await page.locator('.quote-group-total strong').innerText()).trim()===expected,`${theme}/${width}/${area} total`);
  if(width===320){ensure((await page.locator('.quote-group-total strong').boundingBox()).height<35,`${theme}/${area} group total wraps at 320`);ensure((await page.locator('.quote-stat-total strong').boundingBox()).height<35,`${theme}/${area} sidebar total wraps at 320`);}
  for(const other of areas.filter(x=>x!==area))ensure(!(await page.locator('.quote-product-copy').innerText()).includes(picks[other].name),`${theme}/${width}/${area} cross area leakage`);
  ensure((await page.locator('.quote-product-copy').innerText()).includes(`Cantidad: ${line.qty}`),`${theme}/${width}/${area} quantity`);
  ensure(await page.getByText('Pendiente de enviar').count()===1,`${theme}/${width}/${area} state`);
  ensure(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${theme}/${width}/${area} overflow`);
  const cta=page.getByRole('button',{name:'Enviar a la vendedora por WhatsApp'});const box=await cta.boundingBox();ensure(box.width>=44&&box.height>=44,`${theme}/${width}/${area} touch`);
  await cta.focus();ensure(await cta.evaluate(el=>el.matches(':focus-visible')),`${theme}/${width}/${area} focus`);
  ensure(errors.length===0,`${theme}/${width}/${area} JS error ${errors}`);
  if((width===390||width===1440)){await page.evaluate(()=>scrollTo(0,0));await page.waitForTimeout(80);await page.screenshot({path:`qa/confirmacion-${theme}-${area}-${width}.png`,fullPage:true});}
  results.push({theme,width,area,productId:p.id,variantId:line.variantId,photo:p.imageUrl,total:line.price*line.qty,ctaHeight:box.height,pass:true});
  await context.close();
 }
 const context=await browser.newContext({viewport:{width:390,height:900}});
 await context.addInitScript(carts=>localStorage.setItem('tienda.carts.v1',JSON.stringify(carts)),carts);
 const page=await context.newPage();let opened=0;page.on('popup',()=>opened++);
 await page.goto('http://127.0.0.1:4176/cotizacion/suplementos');
 await page.getByLabel('Nombre').fill('Marcos Prueba');await page.getByLabel('Teléfono').fill('8095550101');
 await page.getByRole('button',{name:'Enviar a la vendedora por WhatsApp'}).click();
 await page.getByText('Configuración pendiente:').waitFor();ensure(opened===0,'WhatsApp opened with placeholder');
 results.push({flow:'placeholder prevented send',pass:true});await context.close();
 for(const width of [320,390]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
  await context.addInitScript(carts=>localStorage.setItem('tienda.carts.v1',JSON.stringify(carts)),carts);
  const page=await context.newPage();await page.goto('http://127.0.0.1:4176/cotizacion/suplementos');await page.locator('.quote-product').waitFor();
  const link=page.getByRole('link',{name:/Ver detalle/});await link.focus();await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  ensure(await page.evaluate(()=>location.hash)==='#quote-detail',`${width} anchor target`);
  const productBox=await page.locator('.quote-product').boundingBox();ensure(productBox.y>=75&&productBox.y<400,`${width} anchor misses product: ${productBox.y}`);
  ensure(await page.evaluate(()=>Boolean(document.querySelector('.quote-product').compareDocumentPosition(document.querySelector('.quote-send')) & Node.DOCUMENT_POSITION_FOLLOWING)),`${width} submit before summary in DOM`);
  results.push({width,flow:'keyboard detail to first product; submit after summary',productY:productBox.y,pass:true});await context.close();
 }
 writeFileSync('qa/qa-results.json',JSON.stringify(results,null,2));console.log('PASS',results.length,'cases');
}catch(e){console.error(e);writeFileSync('qa/qa-results.json',JSON.stringify({results,error:String(e)},null,2));process.exitCode=1;}finally{await browser.close();}
