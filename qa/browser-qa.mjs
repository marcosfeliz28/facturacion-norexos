import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
const base='http://127.0.0.1:4175';
const catalog=readFileSync(resolve('apps/tienda/public/catalog.json'),'utf8');
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const results=[];
const themes=['violeta','esmeralda','cobalto','ambar'];
const widths=[320,390,768,1440];
const ensure=(value,message)=>{if(!value)throw new Error(message)};
async function setup(width,theme,path='/',sequence=[500,200],delay=0){
 const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
 await context.addInitScript((t)=>{localStorage.setItem('macgen-accent',t);localStorage.setItem('tienda.carts.v1',JSON.stringify({maquillaje:[{variantId:'x',productId:'x',slug:'x',name:'Test',label:'Test',price:1,qty:1}],suplementos:[], 'fajas-tenis':[]}));},theme);
 let count=0;
 await context.route('**/catalog.json',async route=>{const status=sequence[Math.min(count++,sequence.length-1)]; if(status===200 && delay) await new Promise(r=>setTimeout(r,delay)); if(status===200) await route.fulfill({status,contentType:'application/json',body:catalog}); else await route.fulfill({status,contentType:'application/json',body:'{}'});});
 const page=await context.newPage();
 const logs=[];page.on('pageerror',e=>logs.push(e.message));
 await page.goto(base+path,{waitUntil:'domcontentloaded'});
 return {context,page,logs,count:()=>count};
}
try{
 for(const theme of themes)for(const width of widths){
  const {context,page,logs,count}=await setup(width,theme);
  const retry=page.getByRole('button',{name:'Intentar de nuevo'});
  await retry.waitFor();
  ensure(await page.evaluate(()=>document.activeElement?.tagName!=='BUTTON'),`${theme}/${width} initial focus stolen`);
  ensure(await retry.count()===1,`${theme}/${width} retry count`);
  ensure(await page.locator('.catalog-error').count()===1,`${theme}/${width} error panel`);
  ensure(await page.locator('main').evaluate(el=>el.scrollWidth<=innerWidth+1),`${theme}/${width} overflow`);
  const box=await retry.boundingBox(); ensure(box.width>=44&&box.height>=44,`${theme}/${width} tap target`);
  await retry.focus();ensure(await retry.evaluate(el=>el.matches(':focus-visible')),`${theme}/${width} focus`);
  const center=await page.locator('.catalog-error').evaluate(el=>{const r=el.getBoundingClientRect();return {height:r.height,width:r.width}});
  await page.screenshot({path:`qa/error-${theme}-${width}.png`,fullPage:true});
  await retry.click();
  await page.getByText('Potencia tu mejor versión').waitFor({timeout:10000});
  ensure(count()===2,`${theme}/${width} GET count ${count()}`);
  ensure(await page.evaluate(()=>localStorage.getItem('macgen-accent'))===theme,`${theme}/${width} theme lost`);
  ensure((await page.evaluate(()=>localStorage.getItem('tienda.carts.v1'))).includes('"productId":"x"'),`${theme}/${width} cart lost`);
  ensure(logs.length===0,`${theme}/${width} page errors: ${logs}`);
  results.push({theme,width,path:'/',gets:count(),errorHeight:center.height,button:box,pass:true});
  await context.close();
 }
 for(const path of ['/maquillaje','/buscar?q=test']){
  const {context,page,count}=await setup(390,'violeta',path,[500,500,200]);
  await page.getByRole('button',{name:'Intentar de nuevo'}).waitFor();
  await page.getByRole('button',{name:'Intentar de nuevo'}).evaluate(el=>{el.click();el.click()});
  await page.getByRole('button',{name:'Intentar de nuevo'}).waitFor();
  ensure(await page.getByRole('button',{name:'Intentar de nuevo'}).evaluate(el=>document.activeElement===el),`${path} retry focus not restored`);
  ensure(count()===2,`${path} double click count ${count()}`);
  await page.getByRole('button',{name:'Intentar de nuevo'}).click();
  await page.locator('.catalog-error').waitFor({state:'detached'});
  ensure(count()===3,`${path} triple GET count ${count()}`);
  results.push({path,sequence:'500-500-200',gets:count(),pass:true});await context.close();
 }
 const keyboard=await setup(390,'violeta','/',[500,200]);
 await keyboard.page.getByRole('button',{name:'Intentar de nuevo'}).waitFor();
 await keyboard.page.getByRole('button',{name:'Intentar de nuevo'}).focus();
 await keyboard.page.keyboard.press('Enter');
 await keyboard.page.getByText('Potencia tu mejor versión').waitFor();
 ensure(keyboard.count()===2,'keyboard retry count');
 ensure(await keyboard.page.locator('.catalog-error-disc').count()===0,'error gone after keyboard retry');
 results.push({path:'/',sequence:'500-200 keyboard Enter',gets:keyboard.count(),pass:true});await keyboard.context.close();
 const {context,page,count}=await setup(390,'violeta','/suplementos',[200],800);
 await page.locator('.catalog-loading').waitFor();ensure(await page.locator('.catalog-loading-card').count()===6,'six abstract cards');
 await page.locator('.catalog-loading').waitFor({state:'detached'});ensure(count()===1,'loading GET count');
 results.push({path:'/suplementos',sequence:'delayed 200',pass:true});await context.close();
 writeFileSync('qa/browser-results.json',JSON.stringify(results,null,2));
 console.log(`PASS ${results.length} scenarios; screenshots: 16 error states`);
}catch(e){console.error(e);writeFileSync('qa/browser-results.json',JSON.stringify({results,error:String(e)},null,2));process.exitCode=1;}finally{await browser.close();}
