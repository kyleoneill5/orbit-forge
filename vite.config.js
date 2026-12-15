import { defineConfig } from 'vite';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p, base));
    else out.push(p.slice(base.length + 1).replaceAll('\\', '/'));
  }
  return out;
}

function precachePlugin() {
  let outDir = 'dist';
  return {
    name: 'orbit-precache',
    apply: 'build',
    configResolved(cfg) { outDir = cfg.build.outDir; },
    closeBundle() {
      const dist = outDir.startsWith('/') ? outDir : join(process.cwd(), outDir);
      let files = [];
      try {
        files = walk(dist).filter((f) => !f.endsWith('sw.js'));
      } catch {
        return;
      }
      const body = `const CACHE='orbit-forge-${Date.now().toString(36)}';
const PRECACHE=${JSON.stringify(files.map((f) => './' + f))};
self.addEventListener('install',(e)=>{e.waitUntil(caches.open(CACHE).then((c)=>c.addAll(PRECACHE)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',(e)=>{e.waitUntil(caches.keys().then((keys)=>Promise.all(keys.filter((k)=>k!==CACHE).map((k)=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',(e)=>{
  const req=e.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin)return;
  e.respondWith(fetch(req).then((res)=>{const copy=res.clone();caches.open(CACHE).then((c)=>c.put(req,copy));return res;}).catch(()=>caches.match(req).then((hit)=>hit||caches.match('./index.html'))));
});
`;
      writeFileSync(join(dist, 'sw.js'), body);
    },
  };
}

export default defineConfig({
  base: process.env.CAP_BUILD ? './' : '/orbit-forge/',
  build: {
    outDir: 'dist',
    target: 'es2022',
    assetsDir: 'assets',
    sourcemap: false,
  },
  plugins: [precachePlugin()],
  server: { host: '127.0.0.1', port: 5173 },
});
