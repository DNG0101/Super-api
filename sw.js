const CACHE='super-api-ucos-v31';
const PREVIOUS='super-api-ucos-v30';
const CORE=['./','./index.html','./app.js','./catalog.js','./peer-hook.js','./session-consent.js','./api-extensions.js','./deep-api-tests.js','./session-bootstrap.js','./runtime-surface.js','./emerging-apis.js','./realm-scanners.js','./mdn-live-index.js','./interface-harness.js','./latest-platform.js','./modules/realm-rpc.js','./modules/universal-core.js','./modules/universal-api.js','./modules/universal-api-v2.js','./modules/network-signal-core.js','./modules/network-signal.js','./modules/wireless-radio-core.js','./modules/wireless-radio.js','./modules/capability-os-core.js','./modules/capability-os.js','./modules/ucos-fabric-core.js','./modules/ucos-storage.js','./modules/ucos-fabric.js','./modules/ucos-lifecycle.js','./modules/ucos-security-core.js','./modules/ucos-security.js','./modules/ucos-vault.js','./modules/ucos-secure-peer.js','./modules/ucos-runtime-core.js','./modules/ucos-vfs.js','./modules/ucos-package-core.js','./modules/ucos-packages.js','./modules/ucos-workflow-core.js','./modules/ucos-workflows.js','./modules/ucos-runtime.js','./modules/ucos-shell.js','./modules/ucos-v4-integration.js','./modules/ucos-update.js','./modules/ucos-v5-integration.js','./modules/ucos-v6-integration.js','./modules/ucos-functional-ui.js','./modules/ucos-jobs.js','./modules/ucos-stability.js','./runtime/app-frame.html','./runtime/app-frame.js','./workers/realm-rpc-sw.js','./manifest.webmanifest','./icon.svg'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(c=>c.addAll(CORE.map(path => new Request(new URL(path, self.registration.scope), {cache:'reload'})))))});
self.addEventListener('activate',event=>{event.waitUntil((async()=>{for(const k of await caches.keys()){if(k.startsWith('super-api-peer-lab-'))await caches.delete(k);else if(k.startsWith('super-api-ucos-')&&k!==CACHE&&k!==PREVIOUS)await caches.delete(k)}await self.clients.claim()})())});
const JOB_DB='super-api-ucos-sw',JOB_STORE='jobs',SETTINGS_STORE='settings',SUPPORTED_JOB_TYPES=new Set(['notify-clients']),MAX_JOB_BYTES=64*1024,MAX_JOBS=256,JOB_TTL_MS=24*60*60*1000,JOB_LEASE_MS=30000;
let jobDbPromise=null;
function openJobDb(){if(jobDbPromise)return jobDbPromise;jobDbPromise=new Promise((resolve,reject)=>{const r=indexedDB.open(JOB_DB,2);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(JOB_STORE))r.result.createObjectStore(JOB_STORE,{keyPath:'id'});if(!r.result.objectStoreNames.contains(SETTINGS_STORE))r.result.createObjectStore(SETTINGS_STORE)};r.onsuccess=()=>resolve(r.result);r.onerror=()=>{jobDbPromise=null;reject(r.error||new Error('job-db-open-failed'))};r.onblocked=()=>{jobDbPromise=null;reject(new Error('job-db-open-blocked'))}});return jobDbPromise}
async function settingGet(key){const db=await openJobDb();return new Promise((resolve,reject)=>{const tx=db.transaction(SETTINGS_STORE,'readonly'),r=tx.objectStore(SETTINGS_STORE).get(key);r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error)})}
async function settingSet(key,value){const db=await openJobDb();return new Promise((resolve,reject)=>{const tx=db.transaction(SETTINGS_STORE,'readwrite');tx.objectStore(SETTINGS_STORE).put(value,key);tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error)})}
const scope = self.registration.scope;
const coreUrls = new Set(CORE.map(path => new URL(path, scope).href));
const indexUrl = new URL('./index.html', scope).href;

async function previousAvailable() {
  // The root document is the installation snapshot for this generation.
  return await caches.has(PREVIOUS) && !!await caches.match(scope, {cacheName: PREVIOUS});
}

async function selectedCache() {
  const mode = await settingGet('asset-generation').catch(() => null);
  return mode === 'previous' && await previousAvailable() ? PREVIOUS : CACHE;
}

async function safeCachePut(key, response) {
  try {
    const cache = await caches.open(CACHE);
    await cache.put(key, response.clone());
  } catch {
    // A storage failure must not discard a usable network response.
  }
}

async function serveAsset(request, key) {
  const active = await selectedCache();
  if (active === PREVIOUS) {
    const old = await caches.match(key === indexUrl ? scope : key, {cacheName: PREVIOUS});
    if (old) return old;
  }
  const cached = () => caches.match(key, {cacheName: CACHE}).catch(() => null);
  if (request.mode !== 'navigate' && !key.endsWith('.js')) {
    const hit = await cached();
    if (hit) return hit;
  }
  let response;
  try {
    // Revalidate even when the browser still considers the previous deployment fresh.
    response = await fetch(request, {cache:'no-cache'});
  } catch (error) {
    const hit = await cached();
    if (hit) return hit;
    throw error;
  }
  if (response.status >= 500) return await cached() || response;
  if (response.status === 200 && !response.redirected && !new URL(request.url).search) {
    await safeCachePut(key, response);
  }
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.hash = '';
  // Only app launches share the shell. Frames and other documents keep their own URLs.
  const path = url.origin + url.pathname;
  const shell = request.mode === 'navigate' && (path === scope || path === indexUrl);
  const key = shell ? indexUrl : url.href;
  if (coreUrls.has(key)) event.respondWith(serveAsset(request, key));
});
function validateJob(input){if(!input||typeof input!=='object'||Array.isArray(input))throw new Error('invalid-job');const type=String(input.type||'');if(!SUPPORTED_JOB_TYPES.has(type))throw new Error('unsupported-job-type');const id=String(input.id||`job-${Date.now()}-${Math.random().toString(36).slice(2)}`);if(!id||id.length>160)throw new Error('invalid-job-id');const now=Date.now(),job={...input,id,type,queuedAt:now,expiresAt:Math.min(Number(input.expiresAt)||now+JOB_TTL_MS,now+JOB_TTL_MS),status:'queued',attempts:0,leaseUntil:0};let bytes=Infinity;try{bytes=new TextEncoder().encode(JSON.stringify(job)).byteLength}catch{}if(bytes>MAX_JOB_BYTES)throw new Error('job-too-large');return job}
async function getJobs(){const db=await openJobDb();return new Promise((resolve,reject)=>{const tx=db.transaction(JOB_STORE,'readonly'),r=tx.objectStore(JOB_STORE).getAll();r.onsuccess=()=>resolve(r.result||[]);r.onerror=()=>reject(r.error)})}
async function putJob(job){const db=await openJobDb(),existing=(await getJobs()).find(x=>x.id===job.id),count=(await getJobs()).length;if(!existing&&count>=MAX_JOBS)throw new Error('job-queue-full');return new Promise((resolve,reject)=>{const tx=db.transaction(JOB_STORE,'readwrite');tx.objectStore(JOB_STORE).put(job);tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error)})}
async function updateJob(job){const db=await openJobDb();return new Promise((resolve,reject)=>{const tx=db.transaction(JOB_STORE,'readwrite');tx.objectStore(JOB_STORE).put(job);tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error)})}
async function deleteJob(id){const db=await openJobDb();return new Promise((resolve,reject)=>{const tx=db.transaction(JOB_STORE,'readwrite');tx.objectStore(JOB_STORE).delete(id);tx.oncomplete=()=>resolve(true);tx.onerror=()=>reject(tx.error)})}
async function drainJobs(){const jobs=(await getJobs()).sort((a,b)=>(a.queuedAt||0)-(b.queuedAt||0)),now=Date.now();let dispatched=0,cleaned=0;for(const job of jobs){if(!SUPPORTED_JOB_TYPES.has(job?.type)||Number(job.expiresAt||0)<=now){await deleteJob(job.id);cleaned++;continue}if(job.status==='dispatched'&&Number(job.leaseUntil||0)>now)continue;const windows=await clients.matchAll({type:'window',includeUncontrolled:true});if(!windows.length)continue;const target=windows.find(w=>w.visibilityState==='visible')||windows[0],next={...job,status:'dispatched',attempts:(Number(job.attempts)||0)+1,lastDispatchedAt:now,leaseUntil:now+JOB_LEASE_MS};await updateJob(next);try{target.postMessage({type:'ucos:background-job',job:next});dispatched++}catch{await updateJob({...next,status:'queued',leaseUntil:0})}}return{dispatched,cleaned,pending:(await getJobs()).length}}
self.addEventListener('sync',event=>{if(event.tag==='super-api-sync'||event.tag==='ucos-jobs')event.waitUntil(drainJobs())});
function realmMembers(obj,maxDepth=6){const seen=new Set(),out=[];let p=obj,depth=0;while(p&&depth++<maxDepth){let keys=[];try{keys=Reflect.ownKeys(p)}catch{break}for(const key of keys){const name=typeof key==='symbol'?key.toString():String(key);if(name==='constructor'||seen.has(name))continue;seen.add(name);let d;try{d=Object.getOwnPropertyDescriptor(p,key)}catch{}out.push({name,kind:typeof d?.value==='function'?'method':(d?.get||d?.set?'accessor':'property'),depth:depth-1})}try{p=Object.getPrototypeOf(p)}catch{break}}return out.sort((a,b)=>a.name.localeCompare(b.name))}
self.addEventListener('message',event=>{const port=event.ports?.[0],data=event.data||{};
 if(data.type==='ucos:activate-update'){self.skipWaiting();port?.postMessage({ok:true,activating:true,cache:CACHE});return}
 if(data.type==='ucos:rollback-assets'){event.waitUntil(previousAvailable().then(available => {
   if (!available) throw new Error('previous-assets-unavailable');
   return settingSet('asset-generation','previous');
 }).then(()=>port?.postMessage({ok:true,mode:'previous',cache:PREVIOUS})).catch(error=>port?.postMessage({ok:false,error:error?.message||String(error)})));return}
 if(data.type==='ucos:use-current-assets'){event.waitUntil(settingSet('asset-generation','current').then(()=>port?.postMessage({ok:true,mode:'current',cache:CACHE})).catch(error=>port?.postMessage({ok:false,error:error?.message||String(error)})));return}
 if(data.type==='ucos:cache-status'){event.waitUntil(Promise.all([caches.keys(),selectedCache()]).then(([keys,active])=>port?.postMessage({ok:true,current:CACHE,previous:PREVIOUS,active,caches:keys.filter(k=>k.startsWith('super-api-ucos-'))})));return}
 if(data.type==='super-api-ping'){port?.postMessage({type:'super-api-pong',received:data.time,responded:Date.now(),cache:CACHE});return}
 if(data.type==='super-api-realm-scan'){port?.postMessage({realm:'ServiceWorkerGlobalScope',constructor:self.constructor?.name||null,cache:CACHE,globals:Object.getOwnPropertyNames(self).sort(),members:realmMembers(self),registration:realmMembers(self.registration),clients:realmMembers(self.clients),navigator:realmMembers(self.navigator),caches:realmMembers(self.caches),crypto:realmMembers(self.crypto),performance:realmMembers(self.performance)});return}
 if(data.type==='ucos:queue-job'&&data.job){event.waitUntil((async()=>{try{const job=validateJob(data.job);await putJob(job);port?.postMessage({ok:true,id:job.id})}catch(error){port?.postMessage({ok:false,error:error?.message||String(error)})}})());return}
 if(data.type==='ucos:ack-job'&&data.id){event.waitUntil(deleteJob(String(data.id)).then(()=>port?.postMessage({ok:true,id:String(data.id)})).catch(error=>port?.postMessage({ok:false,error:error?.message||String(error)})));return}
 if(data.type==='ucos:job-status'){event.waitUntil(getJobs().then(jobs=>port?.postMessage({ok:true,pending:jobs.length,maxJobs:MAX_JOBS,ttlMs:JOB_TTL_MS,leaseMs:JOB_LEASE_MS})).catch(error=>port?.postMessage({ok:false,error:error?.message||String(error)})));return}
 if(data.type==='ucos:drain-jobs'){event.waitUntil(drainJobs().then(result=>port?.postMessage({ok:true,...result})).catch(error=>port?.postMessage({ok:false,error:error?.message||String(error)})))}
});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(ws=>ws[0]?.focus()||clients.openWindow('./')))});