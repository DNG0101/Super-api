const targetUrl=process.argv[2]||'http://127.0.0.1:8765/index.html',port=Number(process.argv[3]||9222),deadline=ms=>new Promise((_,reject)=>setTimeout(()=>reject(new Error(`Timed out after ${ms}ms`)),ms));
async function getTarget(){for(let i=0;i<40;i++){try{const rows=await fetch(`http://127.0.0.1:${port}/json/list`).then(r=>r.json()),page=rows.find(x=>x.type==='page');if(page?.webSocketDebuggerUrl)return page}catch{}await new Promise(r=>setTimeout(r,100))}throw new Error('Chrome DevTools target was not available')}
const target=await getTarget(),ws=new WebSocket(target.webSocketDebuggerUrl),pending=new Map(),exceptions=[],network=new Map();let seq=0;
function failPending(error){for(const{reject,timer}of pending.values()){clearTimeout(timer);reject(error)}pending.clear()}ws.addEventListener('close',()=>failPending(new Error('CDP socket closed')));ws.addEventListener('error',()=>failPending(new Error('CDP socket error')));ws.addEventListener('message',event=>{const msg=JSON.parse(event.data);if(msg.id&&pending.has(msg.id)){const item=pending.get(msg.id);pending.delete(msg.id);clearTimeout(item.timer);if(msg.error)item.reject(new Error(msg.error.message||JSON.stringify(msg.error)));else item.resolve(msg.result);return}if(msg.method==='Runtime.exceptionThrown'){const d=msg.params?.exceptionDetails;exceptions.push({text:d?.text||'Runtime exception',url:d?.url||'',line:d?.lineNumber??null,column:d?.columnNumber??null,description:d?.exception?.description||d?.exception?.value||''});return}if(msg.method==='Network.requestWillBeSent'){const p=msg.params;network.set(p.requestId,{url:p.request?.url||'',type:p.type||'',started:true,finished:false,failed:false});return}if(msg.method==='Network.loadingFinished'){const item=network.get(msg.params?.requestId);if(item)item.finished=true;return}if(msg.method==='Network.loadingFailed'){const item=network.get(msg.params?.requestId);if(item){item.finished=true;item.failed=true;item.errorText=msg.params?.errorText||''}}});
await Promise.race([new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',()=>reject(new Error('Could not open CDP socket')),{once:true})}),deadline(5000)]);
function send(method,params={},timeout=5000){const id=++seq;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(new Error(`${method} did not respond within ${timeout}ms`))},timeout);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}))})}
async function evaluate(expression,{awaitPromise=false,timeout=5000}={}){const response=await send('Runtime.evaluate',{expression,awaitPromise,returnByValue:true,userGesture:false},timeout);if(response.exceptionDetails)throw new Error(response.exceptionDetails.exception?.description||response.exceptionDetails.text||'Evaluation failed');return response.result?.value}
try{
 await send('Runtime.enable');await send('Page.enable');await send('Network.enable');network.clear();await send('Page.navigate',{url:targetUrl});
 let state=null;const started=Date.now(),requiredKeys=['allowRequests','catalog','extensionPanel','sessionBootstrap','runtimeSurface','emergingApis','realmScanner','mdnLive','interfaceHarness','latestPlatform','capabilityOs','ucosShell','ucosDesktop','ucosDock','ucosLauncher','runtimeV4','vfs','workflows','packages','integrationV4','runtimeTray','security','vault','securePeer','lifecycle','update','integrationV5','securityTray','integrationV6','appsTray'];
 while(Date.now()-started<20000){try{state=await evaluate(`(()=>({readyState:document.readyState,title:document.title,bodyChildren:document.body?.children?.length||0,allowRequests:!!document.querySelector('#allowRequests'),catalog:!!document.querySelector('#catalog'),extensionPanel:!!document.querySelector('#extPanel'),sessionBootstrap:!!document.querySelector('#sessionBootstrapPanel'),runtimeSurface:!!document.querySelector('#runtimeSurfacePanel'),emergingApis:!!document.querySelector('#emergingApisPanel'),realmScanner:!!document.querySelector('#realmScannerPanel'),mdnLive:!!document.querySelector('#mdnLivePanel'),interfaceHarness:!!document.querySelector('#interfaceHarnessPanel'),latestPlatform:!!document.querySelector('#latestPlatformPanel'),capabilityOs:!!document.querySelector('#capabilityOsPanel'),ucosShell:!!document.querySelector('#ucosOS'),ucosDesktop:!!document.querySelector('#ucosDesktop'),ucosDock:!!document.querySelector('#ucosDock'),ucosLauncher:!!document.querySelector('#ucosLauncherOverlay'),runtimeV4:!!window.SuperApiUCOSRuntime,vfs:!!window.SuperApiUCOSVFS,workflows:!!window.SuperApiUCOSWorkflows,packages:!!window.SuperApiUCOSPackages,integrationV4:!!window.SuperApiUCOSV4,runtimeTray:!!document.querySelector('#ucosRuntimeTray'),security:!!window.SuperApiUCOSSecurity,vault:!!window.SuperApiUCOSVault,securePeer:!!window.SuperApiUCOSSecurePeer,lifecycle:!!window.SuperApiUCOSLifecycle,update:!!window.SuperApiUCOSUpdate,integrationV5:!!window.SuperApiUCOSV5,securityTray:!!document.querySelector('#ucosSecurityTray'),integrationV6:!!window.SuperApiUCOSV6,appsTray:!!document.querySelector('#ucosAppsTray'),hostCsp:!!document.querySelector('meta[data-ucos-host-csp]'),activityLog:document.querySelector('#log')?.textContent?.slice(0,120)||'',scripts:document.scripts.length}))()`,{timeout:2000});if(state&&requiredKeys.every(k=>state[k])&&['interactive','complete'].includes(state.readyState))break}catch{}await new Promise(r=>setTimeout(r,200))}
 if(!state)throw new Error('Production page never became queryable');for(const key of requiredKeys)if(!state[key])throw new Error(`Required production UI/runtime missing: ${key}; state=${JSON.stringify(state)}`);if(!state.hostCsp)throw new Error('Privileged UCOS host CSP missing');if(!['interactive','complete'].includes(state.readyState))throw new Error(`Document did not become usable: ${state.readyState}`);
 const pong=await evaluate(`new Promise(resolve=>setTimeout(()=>resolve({pong:true,now:performance.now(),hidden:document.hidden}),50))`,{awaitPromise:true,timeout:3000});if(!pong?.pong)throw new Error('Main thread responsiveness probe failed');
 const capability=await evaluate(`(()=>({os:!!window.SuperApiCapabilityOS,health:window.SuperApiCapabilityOS?.health?.()||null,remoteActions:document.querySelector('#remoteAction')?.options?.length||0,catalogCards:document.querySelectorAll('#catalog .cap').length,runtimeAutoScanned:document.querySelector('#runtimeSummary')?.textContent?.includes('Not scanned')===false}))()`,{timeout:3000});if(!capability?.os)throw new Error('Capability OS global did not initialize');if(!capability.health?.eventDriven)throw new Error('Capability OS is not using the event-driven runtime');if(capability.runtimeAutoScanned)throw new Error('Exhaustive runtime reflection still ran automatically during startup');
 const v63=await evaluate(`(async()=>{await window.SuperApiUCOSV5.ready;await window.SuperApiUCOSRuntime.ready;await window.SuperApiUCOSVFS.init();await window.SuperApiUCOSVFS.writeAtomic('/tmp/production-smoke.txt','ok',{type:'text/plain'});await window.SuperApiUCOSVFS.writeAtomic('/tmp/production-smoke.txt','ok2',{type:'text/plain'});const read=await window.SuperApiUCOSVFS.readText('/tmp/production-smoke.txt');await window.SuperApiUCOSVFS.writeJSON('/tmp/production-smoke.json',{v:63});const json=await window.SuperApiUCOSVFS.readJSON('/tmp/production-smoke.json');await window.SuperApiUCOSVFS.remove('/tmp/production-smoke.txt');await window.SuperApiUCOSVFS.remove('/tmp/production-smoke.json');let traversalBlocked=false;try{window.SuperApiUCOSVFS.normalize('/../../system')}catch{traversalBlocked=true}await window.SuperApiUCOSVault.set('production.smoke',{ok:true,n:7});const vaultRead=await window.SuperApiUCOSVault.get('production.smoke');const beforeRotate=await window.SuperApiUCOSVault.health();const rotated=await window.SuperApiUCOSVault.rotate();const afterRotate=await window.SuperApiUCOSVault.get('production.smoke');const vaultHealth=await window.SuperApiUCOSVault.health();await window.SuperApiUCOSVault.remove('production.smoke');const identity=await window.SuperApiUCOSSecurity.identity();const packageHealth=await window.SuperApiUCOSPackages.health();const integration6=await window.SuperApiUCOSV6.health();const update=await window.SuperApiUCOSUpdate.inspect();const jobs=await window.SuperApiUCOSV4.health().then(x=>x.jobs).catch(()=>null);return{runtime:window.SuperApiUCOSRuntime.health(),vfs:window.SuperApiUCOSVFS.health(),storage:window.SuperApiUCOSStorage.health(),workflows:window.SuperApiUCOSWorkflows.health(),packages:packageHealth,fabric:window.SuperApiUCOS.health(),security:window.SuperApiUCOSSecurity.health(),vault:vaultHealth,vaultRoundTrip:vaultRead?.ok===true&&vaultRead?.n===7&&afterRotate?.n===7,rotated,beforeRotate,securePeer:window.SuperApiUCOSSecurePeer.health(),lifecycle:window.SuperApiUCOSLifecycle.health(),integration:await window.SuperApiUCOSV5.health(),integration6,update,jobs,identity,read,json,manifestCount:window.SuperApiUCOSRuntime.manifests.size(),v6Version:window.SuperApiUCOSV6.version,traversalBlocked}})()`,{awaitPromise:true,timeout:12000});
 if(v63?.read!=='ok2'||v63?.json?.v!==63)throw new Error('Production VFS v6.3 probe failed');if(!v63?.vaultRoundTrip||v63?.vault?.algorithm!=='AES-GCM'||v63?.vault?.keyExtractable!==false||v63?.vault?.transactionalRotation!==true||v63?.rotated?.transactional!==true)throw new Error('Production transactional encrypted vault probe failed');if((v63?.manifestCount||0)<10)throw new Error('Production runtime system manifests missing');if(!v63?.fabric?.version)throw new Error('Production fabric health missing');if(!v63?.identity?.deviceId?.startsWith('dev-'))throw new Error('Production cryptographic identity missing');
 if(v63?.runtime?.version!==6.3||v63?.runtime?.operationScopedGrants!==true||v63?.runtime?.singletonEnforced!==true||v63?.runtime?.autoRestartBounded!==true||v63?.integration?.version!==5||v63?.v6Version!=='6.3'||v63?.packages?.version!=='6.3.0'||v63?.security?.version!==6)throw new Error(`Production UCOS v6.3 health missing: ${JSON.stringify({runtime:v63?.runtime,integration:v63?.integration?.version,v6:v63?.v6Version,packages:v63?.packages})}`);
 if(v63?.lifecycle?.version!==6.3||v63?.lifecycle?.ready!==true||v63?.lifecycle?.bootScope!=='tab-session'||v63?.lifecycle?.errorDomains!==true)throw new Error('Production lifecycle/error-domain recovery missing');if(v63?.workflows?.eventDriven!==true||v63?.workflows?.maxTriggerConcurrency!==4)throw new Error('Production workflow recursion/concurrency guard missing');if(v63?.vfs?.descendantTransferGuard!==true||v63?.vfs?.rootTraversalGuard!==true||v63?.vfs?.collisionSafeTrash!==true||v63?.vfs?.atomicWrites!==true||v63?.vfs?.persistentMountRegistry!==true||!v63?.traversalBlocked)throw new Error('Production VFS hardening missing');if(v63?.storage?.revisionConsistent!==true||v63?.storage?.tombstones!==true||v63?.storage?.readRepair!==true||v63?.storage?.opfsCollisionSafeNames!==true)throw new Error('Production storage revision consistency hardening missing');if(v63?.packages?.transactionalInstall!==true||v63?.packages?.transactionalUninstall!==true||v63?.packages?.publisherSignatures!==true)throw new Error('Production package lifecycle hardening missing');if(v63?.securePeer?.legacyDowngradeRequiresOptIn!==true||v63?.securePeer?.notifications!==true||v63?.securePeer?.cancellableRequests!==true||v63?.securePeer?.asyncIngressIsolated!==true)throw new Error('Production signed-peer transport hardening missing');if(v63?.fabric?.providerAccurateStatus!==true||v63?.fabric?.cancellationPropagation!==true)throw new Error('Production capability fabric status/cancellation hardening missing');if(v63?.update?.cache?.current!=='super-api-ucos-v30'||v63?.update?.cache?.previous!=='super-api-ucos-v29')throw new Error('Production staged asset generations missing');
 const modules=await evaluate(`(async()=>{
   const assert=(ok,label)=>{if(!ok)throw new Error('Module check failed: '+label)};
   const fabric=window.SuperApiUCOS,local=window.SuperApiLocalExtensions;
   const session=document.querySelector('#allowRequests');
   assert(!session.checked,'expected a fresh session');
   fabric.refresh();
   const extensions=fabric.capabilities.list().map(c=>c.metadata?.action).filter(id=>id?.startsWith('ext:'));
   const missing=extensions.filter(id=>!local.has(id));
   assert(extensions.length>=50&&!missing.length,'missing local handlers '+missing.join(','));
   const samples=['cache-storage','opfs','permissions-policy','deep-webcodecs','latest-fetch-abort-reason','network-capabilities','network-timing','wireless-radio'];
   for(const name of samples){
     const env=await fabric.execute({capabilityId:'action:ext:'+name,operation:'execute',mode:'local',args:{}});
     assert(env.ok&&env.result!=null,name);
   }
   assert(!session.checked,'local execution changed peer consent');
   document.querySelector('#hostBtn').click();
   assert(!session.checked,'role selection changed consent');
   const denied=await new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>reject(new Error('Peer denial timeout')),3000);
     const channel={readyState:'open',send(data){clearTimeout(timer);resolve(typeof data==='string'?JSON.parse(data):data)}};
     window.SUPER_API_EXT_HANDLE(channel,{id:'consent-check',action:'ext:cache-storage',type:'request'});
   });
   assert(denied.type==='error'&&/authoriz|session/i.test(denied.error),'peer authorization');
   const fs=window.SuperApiUCOSVFS;
   const name='smoke-'+crypto.randomUUID(),path='/home/'+name;
   await fs.createEntry('/home',name,'file','keep me');
   const blocked=async fn=>{try{await fn();return false}catch{return true}};
   assert(await blocked(()=>fs.createEntry('/home',name)),'duplicate creation');
   assert(await blocked(()=>fs.createEntry('/home','../outside')),'invalid entry name');
   await fs.createEntry('/home',name+'-other','file','other');
   assert(await blocked(()=>fs.rename(path,name+'-other')),'rename collision');
   assert(await fs.readText(path)==='keep me'&&await fs.readText(path+'-other')==='other','original files retained');
   await fs.remove(path+'-other');
   await fs.trash(path);
   const entry=(await fs.list('/home/.Trash')).find(item=>item.name.endsWith('-'+name));
   assert(entry&&!await fs.exists(path),'trash');
   await fs.restoreToHome(entry.path);
   assert(await fs.readText(path)==='keep me','restore');
   await fs.remove(path);
   const root=await navigator.storage.getDirectory();
   const folder=await root.getDirectoryHandle(name,{create:true});
   await fs.mountDirectory(name,folder);
   assert((await fs.list('/mounts')).some(item=>item.mountRoot&&item.name===name),'mount listing');
   await fs.unmount(name);
   await root.removeEntry(name);
   const jobs=window.SuperApiUCOSJobs,flows=window.SuperApiUCOSWorkflows;
   const id='job-'+crypto.randomUUID();
   let delivered=0;
   const off=jobs.on('job',e=>{if(e.detail.id===id)delivered++});
   await jobs.queue({id,type:'notify-clients'});
   await jobs.drain();
   for(let n=0;n<60&&(!delivered||(await jobs.health()).pending);n++)await new Promise(r=>setTimeout(r,30));
   off();
   assert(delivered===1&&(await jobs.health()).pending===0,'job delivery and acknowledgement');
   const flow={id:'flow-'+crypto.randomUUID(),steps:[{id:'test',type:'capability',request:{capabilityId:'action:encoding',mode:'local',args:{}}}]};
   await flows.save(flow);
   const run=await flows.run(flow.id);
   assert(run.state==='success'&&(await flows.history(10)).some(r=>r.runId===run.runId),'workflow execution and history');
   await flows.remove(flow.id);
   assert(!(await flows.get(flow.id)),'workflow removal');
   const centers=['showApps','showTasks','showPermissions','showWorkflows','showUpdates'];
   for(const key of centers){
     await window.SuperApiUCOSV6[key]();
     const panel=document.querySelector('.ucos-v6-modal');
     assert(panel?.querySelector('h2')&&panel.textContent.length>15,key);
     const close=[...panel.querySelectorAll('button')].find(b=>b.textContent==='Close');
     close.click();await Promise.resolve();
     assert(!panel.isConnected,key+' close');
   }
   for(const [version,key] of [[4,'showRuntimeCenter'],[5,'showSecurityCenter']]){
     await window['SuperApiUCOSV'+version][key]();
     const panel=document.querySelector('.ucos-v'+version+'-modal');
     assert(panel?.querySelector('h2')&&panel.textContent.length>100,key);
     [...panel.querySelectorAll('button')].find(b=>b.textContent==='Close').click();
     await Promise.resolve();
     assert(!panel.isConnected,key+' close');
   }
   const pause=()=>new Promise(r=>setTimeout(r,25));
   const until=async(fn,label)=>{
     for(let n=0;n<80;n++){const item=fn();if(item)return item;await pause()}
     throw new Error('Missing '+label);
   };
   document.querySelector('#ucosDock [data-open-app="terminal"]').click();
   const terminal=document.querySelector('.ucos-window[data-app-id="terminal"]');
   await until(()=>window.SuperApiUCOSRuntime.listProcesses().some(p=>p.appId==='terminal'),'terminal process');
   await window.SuperApiUCOSV6.showTasks();
   const tasks=document.querySelector('.ucos-v6-modal');
   for(const label of ['Suspend','Resume','Terminate']){
     const button=await until(()=>[...tasks.querySelectorAll('.ucos-v6-row button')].find(b=>b.textContent===label&&b.closest('.ucos-v6-row').textContent.includes('terminal')),label);
     button.click();
     await until(()=>label==='Terminate'?!terminal.isConnected:terminal.classList.contains('minimized')===(label==='Suspend'),label+' terminal');
   }
   [...tasks.querySelectorAll('button')].find(b=>b.textContent==='Close').click();
   return {extensions:extensions.length,samples,centers,files:true,peerDenied:true};
 })()`,{awaitPromise:true,timeout:30000});
 const systemApps=await evaluate(`(async()=>{for(const id of ['files','devices','settings']){const trigger=document.querySelector('[data-open-app="'+id+'"]');if(!trigger)return{error:'missing-trigger-'+id};trigger.click();await new Promise(r=>setTimeout(r,120))}return{files:!!document.querySelector('.ucos-window[data-app-id="files"] [data-ucos-v5-files]'),devices:!!document.querySelector('.ucos-window[data-app-id="devices"] [data-ucos-v5-devices]'),settings:!!document.querySelector('.ucos-window[data-app-id="settings"] [data-ucos-v5-settings]'),appsTray:!!document.querySelector('#ucosAppsTray')}})()`,{awaitPromise:true,timeout:5000});if(systemApps?.error||!systemApps?.files||!systemApps?.devices||!systemApps?.settings||!systemApps?.appsTray)throw new Error(`Production UCOS system app integration missing: ${JSON.stringify(systemApps)}`);
 const offlineAssets = await evaluate(`(async () => {
   if (!navigator.serviceWorker.controller) throw new Error('Page is not controlled');
   const {cache} = await SuperApiUCOSUpdate.inspect();
   const store = await caches.open(cache.current);
   const checkShell = async () => {
     const response = await store.match('./modules/ucos-shell.js');
     return response && (await response.text()).includes('function showHome()');
   };
   if (!await checkShell()) throw new Error('Offline shell is from an earlier deployment');
   await store.put('./modules/ucos-shell.js',new Response('stale shell'));
   const fresh = await fetch('./modules/ucos-shell.js');
   if (!(await fresh.text()).includes('function showHome()') || !await checkShell())
     throw new Error('Shell refresh failed to repair the offline copy');
   const read = async path => (await store.match(path))?.text();
   const shell = await read('./index.html');
   const frame = await read('./runtime/app-frame.html');
   if (!shell?.includes('src="./app.js"') || !frame || frame === shell)
     throw new Error('Missing or invalid offline documents');
   if (!await read('./modules/ucos-stability.js')) throw new Error('Missing offline stability module');
   const iframe = document.createElement('iframe');
   iframe.hidden = true;
   iframe.src = './runtime/app-frame.html#cache-test';
   try {
     await new Promise(resolve => { iframe.onload = resolve; document.body.append(iframe); });
     if (iframe.contentDocument?.querySelector('script[src="./app.js"]') ||
         await read('./index.html') !== shell || await read('./runtime/app-frame.html') !== frame)
       throw new Error('Frame navigation replaced an offline document');
   } finally { iframe.remove(); }
   return {frameIsolation:true, stabilityCached:true};
 })()`, {awaitPromise:true, timeout:10000});
 if(exceptions.length)throw new Error(`Uncaught runtime exception(s): ${JSON.stringify(exceptions.slice(0,5))}`);const pendingNetwork=[...network.values()].filter(x=>!x.finished).map(({url,type})=>({url,type})),failedNetwork=[...network.values()].filter(x=>x.failed).map(({url,type,errorText})=>({url,type,errorText}));console.log(JSON.stringify({status:'PRODUCTION_BROWSER_PASS',targetUrl,state,offlineAssets,modules,responsiveness:pong,capability,v63,systemApps,exceptions:exceptions.length,pendingNetwork,failedNetwork},null,2));
}finally{try{ws.close()}catch{}}