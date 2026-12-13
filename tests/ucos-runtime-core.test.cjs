'use strict';
const assert=require('node:assert/strict');
const Core=require('../modules/ucos-runtime-core.js');

const v=Core.validateManifest({id:'demo.app',name:'Demo',version:'1.2.3',runtime:'sandbox',entry:'./demo.js',capabilities:['media.camera','media.camera'],lifecycle:{autoRestart:true}});
assert.equal(v.valid,true);assert.deepEqual(v.manifest.capabilities,['media.camera']);assert.equal(v.manifest.schemaVersion,3);assert.equal(v.manifest.lifecycle.autoRestart,true);assert.equal(v.manifest.singleton,true);
assert.equal(Core.validateManifest({id:'x',runtime:'sandbox'}).valid,false);assert.equal(Core.validateManifest({id:'bad.version',version:'x',runtime:'sandbox',entry:'./x.js'}).valid,false);
console.log('UCOS manifest validation passed');

const manifests=Core.createManifestRegistry();
manifests.register({id:'system.files',name:'Files',runtime:'system',system:true,capabilities:['storage.read']});
manifests.register({id:'third.demo',name:'Third',runtime:'sandbox',entry:'./third.js',capabilities:['media.camera']});
assert.equal(manifests.size(),2);
console.log('UCOS manifest registry passed');

const grants=Core.createGrantStore();
(async()=>{
 await grants.set('third.demo','media.camera',{state:'granted',scope:'once',operation:'read',nodeId:'node-a',resourceScope:'/camera/0'});
 assert.equal((await grants.check('third.demo','media.camera',{operation:'read',nodeId:'node-a',resourceScope:'/camera/0'})).state,'granted');
 assert.equal((await grants.check('third.demo','media.camera',{operation:'write',nodeId:'node-a',resourceScope:'/camera/0'})).state,'prompt');
 assert.equal((await grants.check('third.demo','media.camera',{operation:'read',nodeId:'node-b',resourceScope:'/camera/0'})).state,'prompt');
 assert.equal((await grants.check('third.demo','media.camera',{operation:'read',nodeId:'node-a',resourceScope:'/camera/1'})).state,'prompt');
 await grants.revoke('third.demo','media.camera');
 const resources=Core.createResourceManager();let cleaned=0;const rid=resources.own('p1',{x:1},{type:'test',cleanup:()=>cleaned++});assert.equal(resources.list('p1')[0].id,rid);resources.touch('p1',rid,{active:true});assert.equal(resources.list('p1')[0].metadata.active,true);await resources.releaseOwner('p1');assert.equal(cleaned,1);assert.equal(resources.summary().total,0);
 console.log('UCOS resource ownership passed');

 const processes=Core.createProcessManager(resources);const p=processes.spawn('system.files',{state:'starting',restartCount:2});assert.equal(processes.get(p.pid).state,'starting');assert.equal(processes.get(p.pid).restartCount,2);assert.equal(processes.suspend(p.pid,'test').state,'suspended');assert.equal(processes.resume(p.pid).state,'running');assert.equal(processes.crash(p.pid,'boom').state,'crashed');assert.equal(processes.resume(p.pid),null);assert.equal(processes.suspend(p.pid),null);assert.equal(processes.setState(p.pid,'running'),null);assert.equal(processes.setState(p.pid,'starting'),null);assert.equal(processes.setState(p.pid,'crashed').state,'crashed');processes.heartbeat(p.pid,{tick:1});assert.equal(processes.get(p.pid).metadata.tick,1);await processes.terminate(p.pid);assert.equal(processes.size(),0);assert.equal(processes.history().length,1);assert.equal(processes.resume(p.pid),null);
 console.log('UCOS process lifecycle transition guard graph and crash history passed');

 let calls=0,issued=0,finalized=0,audited=0,promptMeta=null,promptOperation=null;const broker=Core.createCapabilityBroker({manifests,grants,execute:async(c,ctx)=>{calls++;assert.equal(ctx.signal,null);return c},prompt:async req=>{promptMeta=req.meta;promptOperation=req.operation;return{state:'granted',scope:'once'}},authorize:async()=>{issued++;return{id:'lease-1'}},finalize:async()=>{finalized++},audit:()=>audited++});
 const r=await broker.request({appId:'third.demo',capabilityId:'media.camera',operation:'execute',args:{x:1},meta:{pid:'proc-1',resourceScope:'/camera/0'}});assert.equal(r.capabilityId,'media.camera');assert.equal(r.meta.capabilityLeaseId,'lease-1');assert.equal(calls,1);assert.equal(issued,1);assert.equal(finalized,1);assert(audited>=1);assert.equal((await grants.check('third.demo','media.camera',{operation:'execute',resourceScope:'/camera/0'})).state,'prompt');
 assert.equal(promptMeta.pid,'proc-1');assert.equal(promptOperation,'execute');
 await assert.rejects(()=>broker.request({appId:'third.demo',capabilityId:'storage.read'}),/capability-not-declared/);
 const sys=await broker.request({appId:'system.files',capabilityId:'storage.read',operation:'read'});assert.equal(sys.capabilityId,'storage.read');
 const ctl=new AbortController();ctl.abort(new DOMException('cancelled','AbortError'));await assert.rejects(()=>broker.request({appId:'third.demo',capabilityId:'media.camera',signal:ctl.signal}),e=>e.name==='AbortError');
 await grants.set('third.demo','media.camera',{state:'granted',scope:'once',operation:'connect'});
 const authFailure=Core.createCapabilityBroker({manifests,grants,execute:async()=>{throw new Error('execution-should-not-run')},authorize:async()=>{throw new Error('authorization-failed')}});
 await assert.rejects(()=>authFailure.request({appId:'third.demo',capabilityId:'media.camera',operation:'connect'}),/authorization-failed/);
 assert.equal((await grants.check('third.demo','media.camera',{operation:'connect'})).state,'prompt');
 console.log('UCOS one-time grant cleanup on authorization failure passed');
 await grants.set('third.demo','media.camera',{state:'granted',scope:'persistent',expiresAt:0,operation:'expired'});
 assert.equal((await grants.check('third.demo','media.camera',{operation:'expired'})).state,'prompt');
 await assert.rejects(()=>grants.set('third.demo','media.camera',{expiresAt:NaN}),/invalid-grant-expiry/);
 console.log('UCOS explicit grant expiry validation passed');
 console.log('UCOS operation/node/resource scoped capability broker security hooks passed');
 console.log(JSON.stringify({status:'UCOS_RUNTIME_CORE_PASS',apps:manifests.size(),calls,scopedGrants:true},null,2));
})().catch(e=>{console.error(e);process.exitCode=1});