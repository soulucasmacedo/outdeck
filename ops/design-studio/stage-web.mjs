// Loopback-only acceptance frontend. No credentials or model calls in this service.
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve, relative, extname, sep } from 'node:path';
const root=resolve('/srv/web'), upstream='outdeck-design-api-stage';
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.wasm':'application/wasm','.ttf':'font/ttf','.svg':'image/svg+xml','.png':'image/png'};
http.createServer(async(req,res)=>{
  try{
    const pathname=new URL(req.url,'http://localhost').pathname;
    if(pathname.startsWith('/api/')||pathname==='/health'){
      const proxy=http.request({hostname:upstream,port:8084,path:req.url,method:req.method,headers:{...req.headers,host:`${upstream}:8084`}},(response)=>{res.writeHead(response.statusCode,response.headers);response.pipe(res);});
      proxy.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end('Acceptance API unavailable');});
      req.on('aborted',()=>proxy.destroy());res.on('close',()=>{if(!res.writableEnded)proxy.destroy();});req.pipe(proxy);return;
    }
    const file=resolve(root,`.${decodeURIComponent(pathname==='/'?'/index.html':pathname)}`), child=relative(root,file);
    if(!child||child==='..'||child.startsWith(`..${sep}`)||child.includes('\0'))throw Error('path');
    const info=await stat(file);if(!info.isFile())throw Error('file');
    res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream','Content-Length':info.size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    if(req.method==='HEAD')res.end();else createReadStream(file).pipe(res);
  }catch{if(!res.headersSent)res.writeHead(404);res.end('Not found');}
}).listen(8080,'0.0.0.0');
