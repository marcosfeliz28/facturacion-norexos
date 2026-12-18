import {it,expect,vi} from "vitest";
import {isBackup,loadCatalog,refreshCatalog} from "./catalog-live";
import {readSiteQuery} from "./router";
const old = {updatedAt:"2026-01-01",items:[{id:"p",slug:"p",name:"A",area:"maquillaje" as const,category:"A",brand:"",description:"",imageUrl:"/a.webp",variants:[{id:"v",label:"T",price:20,availability:"disponible" as const,attributes:{}}]}]};
it("reads the current search with a limit",()=>{
 expect(readSiteQuery("/buscar","?q=Colageno+500")).toBe("Colageno 500");
 expect(readSiteQuery("/","?q=a")).toBe("");
 expect(readSiteQuery("/buscar","?q="+"a".repeat(130))).toHaveLength(120);
});
it("updates prices and stock, keeps photos and never fetches a second snapshot",async()=>{
 const fresh=JSON.parse(JSON.stringify(old));fresh.updatedAt="2026-02-01";fresh.items[0].imageUrl=null;
 Object.assign(fresh.items[0].variants[0],{price:30,quantity:3,cost:7});
 const request=vi.fn(async()=>Response.json(fresh));
 const result=await refreshCatalog(old,"/api/public/catalog",request);
 expect(result?.items[0]?.variants[0]).toMatchObject({price:30,quantity:3});
 expect(result?.items[0]?.variants[0]).not.toHaveProperty("cost");
 expect(result?.items[0]?.imageUrl).toBe("/a.webp");
 expect(request).toHaveBeenCalledTimes(1);
 expect(request).toHaveBeenCalledWith("/api/public/catalog",expect.objectContaining({credentials:"omit",method:"GET"}));
});
it("reuses the previous live catalog when only the API timestamp changes",async()=>{
 const same=JSON.parse(JSON.stringify(old));same.updatedAt="2026-02-01";
 const calls:RequestInit[]=[];
 const request=async(_url:string|URL|Request,init:RequestInit={})=>{calls.push(init);return Response.json(same)};
 const result=await refreshCatalog(old,"https://api.test/public/catalog",request as typeof fetch);
 expect(result).toBe(old);
 expect(calls[0]).toEqual(expect.objectContaining({
  cache:"default",
  credentials:"omit",
  headers:{accept:"application/json"},
  method:"GET",
 }));
 expect(calls[0]?.headers).not.toHaveProperty("if-none-match");
});
it("does not hide a real change behind timestamp churn",async()=>{
 const changed=JSON.parse(JSON.stringify(old));changed.updatedAt="2026-02-01";changed.items[0].variants[0].price=21;
 const result=await refreshCatalog(old,"/api/public/catalog",async()=>Response.json(changed));
 expect(result).not.toBe(old);
 expect(result?.items[0]?.variants[0]?.price).toBe(21);
});
it("keeps the first successful backup-to-API transition even with identical content",async()=>{
 const backup=await loadCatalog({
  apiUrl:"/live",
  staticUrl:"/catalog.json",
  fetchImpl:async url=>String(url)==="/live"?Response.json(null):Response.json(old),
 });
 expect(isBackup(backup)).toBe(true);
 const live={...old,updatedAt:"2026-02-01"};
 const result=await refreshCatalog(backup,"/live",async()=>Response.json(live));
 expect(result).not.toBe(backup);
 expect(isBackup(result!)).toBe(false);
 expect(result?.updatedAt).toBe("2026-02-01");
});
it("rejects offline, empty and older catalog updates",async()=>{
 for(const value of [null,{items:[]},{...old,updatedAt:"2025-12-31"}])
 expect(await refreshCatalog(old,"/api/public/catalog",async()=>Response.json(value))).toBeNull();
 expect(await refreshCatalog(old,"/api/public/catalog",async()=>{throw Error()})).toBeNull();
});
it("flags a backup only when the live feed fails",async()=>{
 const opts={staticUrl:"/catalog.json",fetchImpl:async (url:RequestInfo|URL)=> Response.json(url==="/live"?null:old)};
 expect(isBackup(await loadCatalog(opts))).toBe(false);
 expect(isBackup(await loadCatalog({...opts,apiUrl:"/live"}))).toBe(true);
});
