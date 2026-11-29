import {chromium} from '@playwright/test';
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:390,height:900}});
await context.addInitScript(()=>localStorage.setItem('tienda.carts.v1',JSON.stringify({maquillaje:[],suplementos:[{variantId:'x',productId:'x',slug:'x',name:'Test',label:'Único',price:1700,qty:1}], 'fajas-tenis':[]})));
const page=await context.newPage();await page.goto('http://127.0.0.1:4176/cotizacion/suplementos');await page.locator('.quote-review').waitFor();
for(const s of ['.quote-hero','.quote-hero-copy','.quote-hero-scene','.quote-state','.quote-heading','.quote-group','.quote-product']){const b=await page.locator(s).boundingBox();console.log(s,{y:Math.round(b.y),height:Math.round(b.height)})};await browser.close();
