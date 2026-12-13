const targetUrl=process.argv[2]||'http://127.0.0.1:8767/index.html';
const port=Number(process.argv[3]||9224),sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function target(){for(let i=0;i<200;i++){try{const rows=await fetch(`http://127.0.0.1:${port}/json/list`).then(r=>r.json()),page=rows.find(x=>x.type==='page');if(page?.webSocketDebuggerUrl)return page}catch{}await sleep(100)}throw new Error('CDP target unavailable')}
const t=await target(),ws=new WebSocket(t.webSocketDebuggerUrl),pending=new Map(),exceptions=[],passwordWarnings=[];let seq=0;
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result);return}if(m.method==='Runtime.exceptionThrown'){const x=m.params?.exceptionDetails;exceptions.push(x?.exception?.description||x?.text||'runtime-exception')}if(m.method==='Log.entryAdded'&&/Password field is not contained in a form/i.test(m.params?.entry?.text||''))passwordWarnings.push(m.params.entry.text)});
await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('CDP websocket timeout')),10000);ws.addEventListener('open',()=>{clearTimeout(timer);resolve()},{once:true})});
function send(method,params={},timeout=10000){const id=++seq;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(new Error(`${method} timeout`))},timeout);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}))})}
async function evalJs(expression,{awaitPromise=false,timeout=10000,userGesture=false}={}){const r=await send('Runtime.evaluate',{expression,awaitPromise,returnByValue:true,userGesture},timeout);if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text||'evaluation failed');return r.result?.value}
try{
 await send('Runtime.enable');await send('Log.enable');await send('Page.enable');await send('Page.navigate',{url:targetUrl});let ready=false;for(let i=0;i<200;i++){try{ready=await evalJs(`Boolean(window.SuperApiLegacyActions&&window.SuperApiUCOS&&window.SuperApiUCOSFunctional&&window.SuperApiUCOSRuntime&&document.querySelector('#ucosOS'))`)}catch{}if(ready)break;await sleep(100)}if(!ready)throw new Error('UCOS functional runtime did not initialize');
 const authForm=await evalJs(`(async()=>{const wait=async fn=>{for(let i=0;i<120;i++){const value=fn();if(value)return value;await new Promise(r=>setTimeout(r,25))}throw new Error('password form initialization timeout')};const world=await wait(()=>document.querySelector('#worldAuth'));if(!world.form||world.autocomplete!=='off')throw new Error('world API password field is not safely contained');const panel=document.createElement('section');panel.innerHTML='<label>Modal authorization<input id="modalAuth" type="password"></label>';document.body.append(panel);const modal=await wait(()=>document.querySelector('#modalAuth'));if(!modal.form||modal.autocomplete!=='off')throw new Error('dynamic modal password field is not safely contained');const submit=new Event('submit',{bubbles:true,cancelable:true});modal.form.dispatchEvent(submit);if(!submit.defaultPrevented)throw new Error('password form submission was not prevented');panel.remove();return{worldAuth:true,dynamicModalAuth:true,submitPrevented:true}})()`,{awaitPromise:true,timeout:10000});
 console.log('Password form gate',JSON.stringify(authForm));
 await sleep(100);if(passwordWarnings.length)throw new Error('Uncontained password field warning: '+passwordWarnings.join('; '));
 const result=await evalJs(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)),wait=async(fn,label,ms=6000)=>{const start=Date.now();while(Date.now()-start<ms){const v=fn();if(v)return v;await sleep(25)}throw new Error('timeout:'+label)};const Legacy=SuperApiLegacyActions,UCOS=SuperApiUCOS,Functional=SuperApiUCOSFunctional;UCOS.refresh();const primary=Legacy.list();if(primary.length<70)throw new Error('primary-action-count-too-low:'+primary.length);const supported=primary.filter(x=>x.supported!==false),missing=[];for(const x of supported){const cap=UCOS.capabilities.get('action:'+x.id);if(!cap){missing.push(x.id+':catalog');continue}const ps=UCOS.providers.resolve(cap,'execute',{local:true});if(!ps.length)missing.push(x.id+':provider')}if(missing.length)throw new Error('supported-primary-actions-without-provider:'+missing.slice(0,15).join(','));const samples=['encoding','url','file-api','crypto','streams','message-channel','worker','web-storage','dom','geometry'];const executions=[];for(const id of samples){const cap=UCOS.capabilities.get('action:'+id);if(!cap)throw new Error('sample-capability-missing:'+id);const env=await UCOS.execute({capabilityId:cap.id,operation:'execute',args:{},mode:'local'});if(!env.ok||!env.providerId)throw new Error('sample-execution-failed:'+id);executions.push({id,provider:env.providerId})}
 const opener=[...document.querySelectorAll('#ucosOS [data-open-app]')].find(x=>x.dataset.openApp==='capabilities'&&x.isConnected);if(!opener)throw new Error('capability-center-opener-missing');opener.click();const win=await wait(()=>document.querySelector('#ucosOS .ucos-window[data-app-id="capabilities"]'),'capability-window'),select=win.querySelector('#capExec'),op=win.querySelector('#capOp'),mode=win.querySelector('#capMode'),args=win.querySelector('#capArgs'),run=win.querySelector('#capRun'),out=win.querySelector('#capOut');select.value='action:encoding';select.dispatchEvent(new Event('change',{bubbles:true}));mode.value='local';mode.dispatchEvent(new Event('change',{bubbles:true}));await sleep(80);const cap=UCOS.capabilities.get('action:encoding'),expected=cap.operations.length?cap.operations:['execute'],actual=[...op.options].map(x=>x.value);if(JSON.stringify(actual)!==JSON.stringify(expected))throw new Error('capability-operation-ui-mismatch:'+actual.join('|')+' expected '+expected.join('|'));if(run.disabled)throw new Error('supported-capability-run-disabled');args.value='{}';run.click();await wait(()=>out.textContent?.includes('providerId'),'capability-result');if(!out.textContent.includes('legacy-main-local'))throw new Error('capability-center-did-not-use-primary-provider');win.querySelector('[data-close]')?.click();
 const legacySelect=document.querySelector('#capabilityOsCapability'),legacyMode=document.querySelector('#capabilityOsMode'),legacyArgs=document.querySelector('#capabilityOsArgs'),legacyRun=document.querySelector('#capabilityOsRun'),legacyOut=document.querySelector('#capabilityOsOut');if(!legacySelect||!legacyRun)throw new Error('legacy-capability-panel-missing');legacySelect.value='action:encoding';legacyMode.value='local';legacyArgs.value='{}';legacyRun.click();await wait(()=>legacyOut.textContent?.includes('legacy-main-local'),'legacy-local-bridge');const health=Functional.health();if(health.primaryProviderCovered<supported.length)throw new Error('functional-health-coverage-mismatch');return{pass:true,primaryActions:primary.length,supportedPrimary:supported.length,providerCoverage:health.primaryProviderCovered,samples:executions,operationContract:actual}})()`,{awaitPromise:true,timeout:45000,userGesture:true});
 const matrix=await evalJs(`(async()=>{
   const ids='broadcast canvas compression css-highlight css-property css-typed-om cssom cssom-view dom drag-drop encoding fetch file-api font-loading geometry html-dom idle-callback indexeddb intersection media-capabilities media-source message-channel performance pointer-events popover resize-observer scheduler storage-estimate streams svg ui-events url url-pattern user-preferences visibility web-animations web-components web-locks web-storage webvtt worker xhr'.split(' ');
   const passed=[],failed=[],skipped=[];
   for(const id of ids){
     if(!SuperApiLegacyActions.has(id))throw new Error('Unknown primary action '+id);
     if(!SuperApiLegacyActions.support(id).supported){skipped.push(id);continue}
     let timer;
     try{
       const value=await Promise.race([
         SuperApiLegacyActions.execute(id),
         new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('No result within 4s')),4000)})
       ]);
       if(value==null||value.ok===false||value.roundTrip===false)throw new Error('No successful result');
       if(id==='streams'&&value.text!=='SUPER API')throw new Error('Wrong streams output');
       passed.push(id);
     }catch(error){failed.push(id+' '+error.message)}
     finally{clearTimeout(timer)}
   }
   return {passed,failed,skipped};
 })()`,{awaitPromise:true,timeout:55000,userGesture:true});
 console.log('Browser actions',JSON.stringify(matrix));
 if(matrix.failed.length||matrix.passed.length<30)throw new Error('Browser action failures '+JSON.stringify(matrix));
 await evalJs(`(async()=>{
  const q=s=>document.querySelector(s);
  const assert=(ok,label)=>{if(!ok)throw new Error('Developer Lab '+label)};
  const fire=(el,type,value)=>{el.value=value;el.dispatchEvent(new Event(type,{bubbles:true}))};
  const until=async fn=>{for(let i=0;i<120;i++){if(fn())return;await new Promise(r=>setTimeout(r,25))}throw new Error('Missing UI result')};
  q('#ucosRail [data-open-app="capabilities"]').click();
  if(!navigator.getVRDisplays){
   fire(q('#capSearch'),'input','action:ext:webvr');
   await until(()=>q('#capRun').disabled&&q('.ucos-functional-status').textContent.includes('getVRDisplays'));
   assert(q('#extActions [data-test-action="ext:webvr"]').disabled,'unsupported browser status');
  }
  fire(q('#capSearch'),'input','action:ext:sse-live');
  await until(()=>!q('#capConfigure').hidden);
  q('#capConfigure').click();
  assert(document.activeElement===q('#sseUrl'),'endpoint focus');
  const count=q('#apiRunnable').textContent;
  fire(q('#supportFilter'),'change','runnable');
  assert([...document.querySelectorAll('#catalog .cap')].every(c=>c.querySelector('button:enabled')),'disabled runnable');
  fire(q('#filter'),'input','ext:sse-live');
  assert(q('#catalog [data-ext-call="ext:sse-live"]'),'filtered extension');
  q('#auditCoverage').click();
  assert(q('#coverageStatus').textContent.includes('Missing rendered cards: 0'),'filtered audit');
  assert(q('#apiRunnable').textContent===count,'runnable total changed');
  q('#catalog button').click();
  await until(()=>q('#catalog .test-result[data-state="error"]'));
  assert(q('#catalog .test-result').textContent.includes('SSE endpoint'),'configuration message');
  fire(q('#filter'),'input','Streams API');
  q('#catalog [data-test-action="streams"]').click();
  await until(()=>q('#catalog .test-result')?.textContent.includes('SUPER API'));
  const cache=q('#extActions [data-test-action="ext:cache-storage"]');
  cache.click();
  await until(()=>cache.closest('.cap').querySelector('.test-result[data-state="success"]'));
  fire(q('#devSearch'),'input','deep-webcodecs');
  q('#devGo').click();
  assert(q('.dev-target [data-test-action="ext:deep-webcodecs"]'),'deep test finder');
  const latePanel=document.createElement('section');
  latePanel.className='panel';
  latePanel.innerHTML='<h2>Late-loaded diagnostic panel</h2><label>Late-loaded diagnostic option<input id="lateDevOption"></label>';
  q('main').append(latePanel);
  fire(q('#devSearch'),'input','lateDevOption');
  await until(()=>[...q('#devOptions').options].some(o=>o.textContent.includes('Late-loaded diagnostic option')));
  q('#devGo').click();
  assert(document.activeElement===q('#lateDevOption'),'dynamically-added setting finder');
  latePanel.remove();
  fire(q('#devSearch'),'input','zz-no-such-test');
  assert(q('#devGo').disabled,'finder empty state');
  fire(q('#devSearch'),'input','digitalCredentialIssueData');
  await until(()=>[...q('#devOptions').options].some(o=>o.textContent.includes('Digital Credential issuance data JSON')));
  q('#devGo').click();
  assert(document.activeElement===q('#digitalCredentialIssueData'),'late-loaded setting finder');
  q('#extActions [data-test-action="ext:sse-live"]').nextElementSibling.click();
  assert(document.activeElement===q('#sseUrl'),'inline endpoint setup');
  const checks=[];
  for(const id of 'houdini viewport-segments cache-storage opfs shared-worker deep-media-source deep-webcodecs deep-service-worker-message emerging-highlights-from-point latest-capability-elements latest-fetch-abort-reason latest-renewed-html latest-window-management-latest latest-css-pseudo-element'.split(' ')){
    const button=q('main [data-test-action="ext:'+id+'"]:not([data-ext-call])');
    assert(button,'missing '+id);
    if(button.disabled){assert(button.title,id+' missing reason');continue}
    const card=button.closest('.cap');
    await button.onclick();
    const output=card.querySelector('.test-result');
    assert(output?.dataset.state==='success',id+' '+output?.textContent);
    checks.push(id);
  }
  assert(checks.length>=9,'extension coverage '+checks);
  const worker=q('#realmResults button');
  worker.click();
  await until(()=>q('#realmResults .status.ok'));
  assert(!q('#exportRealms').disabled,'realm export');
  fire(q('#runtimeFilter'),'input','StorageManager estimate');
  q('#runtimeRescan').click();
  assert(!q('#runtimeExport').disabled&&q('#runtimeResults .cap'),'runtime search');
  fire(q('#runtimeFilter'),'input','xyz-no-such-member');
  assert(q('#runtimeResults').textContent.includes('No matching'),'runtime empty state');
  const originalFetch=window.fetch;
  try{
    const json=data=>new Response(JSON.stringify(data));
    let finish;
    window.fetch=async(url,...args)=>{
      const path=String(url);
      if(path.endsWith('/idlnames.json'))return json({URL:{type:'interface',parsed:'slow.json'},URLSearchParams:{type:'interface',parsed:'offline.json'}});
      if(path.endsWith('/slow.json'))return new Promise(resolve=>{finish=()=>resolve(json({name:'URL'}))});
      if(path.endsWith('/offline.json'))return new Response('',{status:503});
      if(path.endsWith('/web/api?ref=main'))return json(Array(1000).fill({type:'dir',name:'first'}));
      if(path.endsWith('/web?ref=main'))return json([{type:'dir',name:'api',sha:'test',path:'files/en-us/web/api'}]);
      if(path.endsWith('/git/trees/test'))return json({tree:[{type:'tree',path:'urlsearchparams'}]});
      return originalFetch(url,...args);
    };
    await q('#mdnLiveLoad').onclick();
    assert(q('#mdnLiveResults h3')?.textContent==='urlsearchparams','full MDN tree');
    await q('#ifaceLoad').onclick();
    const inspect=[...document.querySelectorAll('#ifaceResults button')];
    assert(inspect.length===2,'WebIDL fixtures '+q('#ifaceStatus').textContent);
    const old=inspect[0].onclick();
    await inspect[1].onclick();
    finish();await old;
    assert(q('#ifaceGlobal').value==='URLSearchParams'&&q('#ifaceSelected').textContent.includes('503'),'stale WebIDL response');
    q('#ifaceArgs').value=JSON.stringify(['q=ready']);
    q('#ifaceConstruct').click();
    q('#ifaceArgs').value='["q"]';
    q('#ifaceMethod').value='instance:get';
    await q('#ifaceCall').onclick();
    assert(q('#ifaceCallResult').textContent.includes('ready'),'constructed instance method');
    q('#ifaceProperty').value='instance:size';
    q('#ifaceRead').click();
    assert(JSON.parse(q('#ifaceCallResult').textContent).value===1,'instance property');
  }finally{window.fetch=originalFetch}
  fire(q('#filter'),'input','');
  fire(q('#supportFilter'),'change','');
  q('#ucosReturnToOS').click();
  fire(q('#capSearch'),'input','action:encoding');
  await until(()=>!q('#capRun').disabled);
  q('#capArgs').value='{bad';
  q('#capRun').click();
  assert(q('#capOut').textContent.includes('Invalid JSON'),'invalid arguments');
  q('#capArgs').value='{}';
  q('#capRun').click();
  q('#capCancel').click();
  await until(()=>!q('#capRun').disabled);
  q('#capRun').click();
  await until(()=>q('#capOut').textContent.includes('legacy-main-local'));
  q('.ucos-window[data-app-id="capabilities"] [data-close]').click();
 })()`,{awaitPromise:true,timeout:60000,userGesture:true});
 // Exercise the shell through the same controls used by a returning user.
 await evalJs(`(async()=>{
  const q=s=>document.querySelector('#ucosOS '+s);
  const assert=(ok,label)=>{if(!ok)throw new Error('workspace:'+label)};
  const fire=(el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))};
  const tick=()=>new Promise(r=>setTimeout(r,30));
  q('#ucosRail [data-open-app="capabilities"]').click();
  const win=q('.ucos-window[data-app-id="capabilities"]');
  await tick();
  fire(q('#capSearch'),'no-such-capability-zzzz');
  await tick();
  assert(!q('#capExec').value&&q('#capRun').disabled,'empty search');
  fire(q('#capSearch'),'action:encoding');
  await tick();
  assert(q('#capExec').value==='action:encoding'&&!q('#capRun').disabled,'search recovery');
  q('#ucosHomeBtn').click();
  assert(!q('.ucos-window:not(.minimized)'),'Home');
  q('#ucosLauncherBtn').click();
  fire(q('#ucosLauncherSearch'),'action:streams');
  q('#ucosLauncherBody [data-cap="action:streams"]').click();
  await tick();
  assert(q('#ucosLauncherOverlay').classList.contains('hidden'),'launcher stuck');
  assert(win===q('.ucos-window[data-app-id="capabilities"]')&&!win.classList.contains('minimized'),'window restore');
  assert(q('#capExec').value==='action:streams','restored selection');
  q('#capRun').click();
  for(let i=0;i<100&&q('#capRun').dataset.busy;i++)await tick();
  assert(q('#capOut').textContent.includes('SUPER API'),'run restored selection');
  win.querySelector('[data-close]').click();
  q('#ucosQuickTray').click();
  q('#qSecure').click();
  const settings=q('.ucos-window[data-app-id="settings"]');
  assert(settings&&q('#ucosQuickPanel').classList.contains('hidden'),'secure context details');
  settings.querySelector('[data-close]').click();
  // Hold permission resolution until after Stop and Close. No hardware is used.
  const media=navigator.mediaDevices,original=media.getUserMedia;
  let pending,stopped=0;
  try{
   media.getUserMedia=()=>new Promise(resolve=>{pending=()=>resolve({getTracks:()=>[{stop(){stopped++}}]})});
   q('#ucosDock [data-open-app="camera"]').click();
   const camera=q('.ucos-window[data-app-id="camera"]');
   q('#camStop').click();
   pending();await tick();
   assert(stopped===1&&q('#camStop').textContent==='Start','camera stop');
   pending=null;
   q('#camStop').click();
   assert(pending,'camera restart');
   camera.querySelector('[data-close]').click();
   pending();await tick();
   assert(stopped===2,'camera close');
  }finally{media.getUserMedia=original}
 })()`,{awaitPromise:true,timeout:15000});
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 try{
  await evalJs(`(()=>{
   const q=s=>document.querySelector('#ucosOS '+s);
   q('#ucosDock [data-open-app="files"]').click();
   const home=q('#ucosDockHome'),rect=home.getBoundingClientRect();
   if(!rect.width||document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)!==home)
    throw new Error('Mobile Home control is unreachable');
   home.click();
   if(q('.ucos-window:not(.minimized)'))throw new Error('Mobile Home did not minimize windows');
   q('#ucosDock [data-open-app="files"]').click();
   const files=q('.ucos-window[data-app-id="files"]:not(.minimized)');
   if(!files)throw new Error('Mobile Files restore failed');
   files.querySelector('[data-close]').click();
  })()`);
 }finally{await send('Emulation.clearDeviceMetricsOverride')}
 if(!result?.pass)throw new Error('functional result missing');if(exceptions.length)throw new Error('uncaught runtime exception(s): '+exceptions.slice(0,3).join(' | '));console.log(JSON.stringify({status:'UCOS_FUNCTIONAL_PASS',...result},null,2));
}finally{try{ws.close()}catch{}}
