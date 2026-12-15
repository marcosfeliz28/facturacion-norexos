import {preview} from 'vite';

await preview({configFile:false,preview:{host:'127.0.0.1',port:4379,strictPort:true,proxy:{}},plugins:[{name:'catalog-readonly',configurePreviewServer(server){server.middlewares.use(async(req,res,next)=>{if(req.headers.host!=='127.0.0.1:4379'){res.writeHead(403);
res.end();
return}if(req.url!='/api/public/catalog')return next();
if(req.method!=='GET'){res.writeHead(405);
res.end();
return}try{const r=await fetch('https://nexora-pos-web.onrender.com/api/public/catalog',{redirect:'error',signal:AbortSignal.timeout(3900)});
if(!r.ok)throw Error();
res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
res.end(await r.text())}catch{res.writeHead(503);
res.end()}})}}]});
console.log('http://127.0.0.1:4379/suplementos')