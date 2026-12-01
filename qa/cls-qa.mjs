import { chromium } from '@playwright/test';
import { readFileSync,writeFileSync } from 'node:fs';
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const catalog=readFileSync('apps/tienda/public/catalog.json','utf8');
const results=[];
try {
 for(const width of [320,390,768,1440]) for(const status of [200,500]) {
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
  await context.addInitScript(()=>{window.__shifts=[];new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput)window.__shifts.push(e.value)}).observe({type:'layout-shift',buffered:true});});
  await context.route('**/catalog.json',async route=>{await new Promise(r=>setTimeout(r,800));await route.fulfill({status,contentType:'application/json',body:status===200?catalog:'{}'});});
  const page=await context.newPage();await page.goto('http://127.0.0.1:4175/',{waitUntil:'domcontentloaded'});
  await page.locator('.home-loading').waitFor();
  if(status===200)await page.getByText('Potencia tu mejor versión').waitFor();else await page.locator('.catalog-error').waitFor();
  await page.waitForTimeout(200);
  const cls=await page.evaluate(()=>window.__shifts.reduce((a,b)=>a+b,0));
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
  results.push({width,status,cls,overflow});
  if(cls>0.05||overflow)throw new Error(`CLS/overflow ${width}/${status}: ${cls}/${overflow}`);
  await context.close();
 }
 writeFileSync('qa/cls-results.json',JSON.stringify(results,null,2));console.log('PASS CLS',JSON.stringify(results));
}catch(e){console.error(e);writeFileSync('qa/cls-results.json',JSON.stringify({results,error:String(e)},null,2));process.exitCode=1;}finally{await browser.close();}
