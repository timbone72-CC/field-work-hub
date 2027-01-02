'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../../dashboard/client-release.js'),'utf8');
const helper=source.slice(source.indexOf('  function samePhotoIds('),source.indexOf('  function buttons()'));
const handler=source.slice(source.indexOf('  async function approveAndSend('),source.indexOf('  // Read only the in-flight'));
assert.ok(handler.includes('admin_queue_package'));
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,hash='a'.repeat(64);
const photo={photo_id:id(7),transfer_version:id(8),review_decision:'APPROVED'};
const names={save:'admin_save_package_draft',state:'admin_package_state',preview:'admin_preview_package',
 approve:'admin_approve_package',send:'admin_queue_package'};
function rig(options={}){
 const calls=[],messages=[],summary={hidden:true,textContent:''},panel={hidden:false},notes={value:'Ready'};
 const draft={id:id(2),status:'DRAFT',revision:id(3),notes:'Ready',photos:[photo],
  manifest_sha256:hash,ready_to_approve:true,can_send:false};
 const approved={...draft,status:'APPROVED',revision:id(4),ready_to_approve:false,can_send:true};
 let nonce=10,server=options.existing==='approved'?approved:options.existing==='draft'?draft:null;
 const context={loaded:true,busy:false,sendAttempt:null,paging:false,tooMany:false,destinationVerified:true,wo:id(1),seq:1,
  accessToken:'fixture-token',pkg:server,config:{client_company_id:id(6),review_required:true},
  chosen:new Set([photo.photo_id]),savedNotes:server?'Ready':'',savedPhotoIds:server?[photo.photo_id]:[],
  photoFacts:[{...photo,decision:'APPROVED'}],editSection:{open:true},
  el:name=>({'release-notes':notes,'job-delivery':panel,'release-exact-preview':summary}[name]),
  packageSummary:()=> 'Readable package',
  UUID:/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  dirty:()=>!!options.dirty,crypto:{randomUUID:()=>id(nonce++)},
  valid:(n,wo,token)=>context.seq===n&&context.wo===wo&&context.accessToken===token,
  setBusy:value=>{context.busy=value;},status:(_where,message)=>messages.push(message),
  load:async wo=>{calls.push({name:'load',wo});context.seq++;context.pkg=server;},
  rpc:async(name,body,token)=>{
   calls.push({name,body:structuredClone(body),token});assert.equal(context.busy,true);
   await options.beforeReply?.(name,context);
   if(options.fail===name)throw Error('Simulated lost response');
   if(name===names.save){server=draft;return options.save?.({id:draft.id,revision:draft.revision,status:'DRAFT'})||{id:draft.id,revision:draft.revision,status:'DRAFT'};}
   if(name===names.state){
    const state={work_order_id:id(1),destination:{verified:true},package:structuredClone(server)};
    return options.state?.(state)||state;
   }
   if(name===names.preview){
    const exact={package_id:draft.id,revision:draft.revision,manifest_sha256:hash,
     manifest:{client_company_id:id(6),client_notes:'Ready',review_required:true,selected_photos:[photo]}};
    return options.preview?.(structuredClone(exact))||exact;
   }
   if(name===names.approve){server=approved;const result={package_id:approved.id,status:'APPROVED',revision:approved.revision,manifest_sha256:hash};
    return options.approval?.(result)||result;}
   if(name===names.send){server={...approved,status:'QUEUED',revision:id(5),can_send:false};
    const result={package_id:server.id,status:'QUEUED',revision:server.revision,manifest_sha256:hash};
    return options.queue?.(result)||result;}
   throw Error('Unexpected RPC');
  }};
 vm.createContext(context);vm.runInContext(helper+'\n'+handler+'\nthis.run=approveAndSend;',context);
 return {context,calls,messages,summary,panel,run:(send=true)=>context.run(send)};
}
const sequence=x=>x.calls.map(c=>c.name);
test('one Send saves an unsaved selection, reads it back, previews, approves and queues the exact package',async()=>{
 const x=rig();await x.run();
 assert.deepEqual(sequence(x),[names.save,names.state,names.preview,names.approve,names.state,names.send,'load']);
 const [save,,preview,approve,,send]=x.calls;
 assert.equal(save.body.p_expected_revision,null);
 assert.deepEqual(save.body.p_photo_ids,[photo.photo_id]);assert.equal(save.body.p_notes,'Ready');
 assert.equal(preview.body.p_expected_revision,id(3));assert.equal(approve.body.p_expected_revision,id(3));
 assert.equal(send.body.p_expected_revision,id(4));
 for(const request of [approve,send]){
  assert.equal(request.body.p_wo,id(1));assert.equal(request.body.p_package,id(2));
  assert.equal(request.body.p_manifest_sha256,hash);assert.equal(request.token,'fixture-token');
 }
 assert.equal(new Set([save,approve,send].map(x=>x.body.p_action)).size,3);
 assert.equal(x.context.busy,false);assert.equal(x.summary.textContent,'Readable package');
});
test('saved draft is reused, edited draft is saved, and an already approved package only needs checked Send',async()=>{
 const saved=rig({existing:'draft'});await saved.run();
 assert.deepEqual(sequence(saved),[names.state,names.preview,names.approve,names.state,names.send,'load']);
 const edited=rig({existing:'draft',dirty:true});await edited.run();assert.equal(edited.calls[0].body.p_expected_revision,id(3));
 const approved=rig({existing:'approved'});await approved.run();
 assert.deepEqual(sequence(approved),[names.state,names.send,'load']);
});
test('ineligible, unverified, not loaded, busy and frozen selections cannot start a new Send',async()=>{
 for(const change of [x=>x.context.destinationVerified=false,x=>x.context.loaded=false,x=>x.context.busy=true,
  x=>x.context.paging=true,x=>x.context.tooMany=true,x=>x.context.pkg={status:'QUEUED'},
  x=>x.context.config.client_company_id=null,x=>x.panel.hidden=true]){
  const x=rig();change(x);await x.run();assert.equal(x.calls.length,0);
 }
 const x=rig({existing:'approved',dirty:true});await x.run();assert.equal(x.calls.length,0);
});
test('approval for later uses the same validation but never queues a Send',async()=>{
 const x=rig();await x.run(false);assert.deepEqual(sequence(x),[names.save,names.state,names.preview,names.approve,names.state,'load']);
 assert.equal(x.context.pkg.status,'APPROVED');
});
test('double click cannot overlap save, approval or queue a second request',async()=>{
 let resume;const pending=new Promise(resolve=>resume=resolve);
 const x=rig({beforeReply:async name=>{if(name===names.save)await pending;}});
 const first=x.run();await x.run();assert.equal(x.calls.length,1);resume();await first;
 assert.equal(x.calls.filter(c=>c.name===names.approve).length,1);
 assert.equal(x.calls.filter(c=>c.name===names.send).length,1);
});
test('a changed save or saved selection never reaches approval',async()=>{
 for(const options of [{save:s=>({...s,revision:'invalid'})},
  {state:s=>{s.package.photos=[];return s;}},{state:s=>{s.package.notes='different';return s;}},
  {state:s=>({...s,work_order_id:id(99)})}]){
  const x=rig(options);await x.run();assert.equal(sequence(x).includes(names.approve),false);assert.equal(x.context.loaded,false);
 }
 const missing=rig({state:s=>{s.package.ready_to_approve=false;return s;}});
 await missing.run();assert.equal(sequence(missing).includes(names.preview),false);assert.equal(missing.context.loaded,true);
});
test('changed exact preview content, review version, scope, hash or revision stops before approval',async()=>{
 for(const patch of [{package_id:id(9)},{manifest_sha256:'b'.repeat(64)},{revision:'invalid'},
  {manifest:{client_company_id:id(99)}},{manifest:{client_company_id:id(6),client_notes:'Ready',review_required:true,
   selected_photos:[{...photo,transfer_version:id(99)}]}}]){
  const x=rig({preview:a=>Object.assign(a,patch)});await x.run();assert.equal(sequence(x).includes(names.approve),false);
  assert.equal(x.context.loaded,false);
 }
});
test('wrong approval identity, hash, revision or status cannot lead to Send',async()=>{
 for(const patch of [{package_id:id(9)},{manifest_sha256:'b'.repeat(64)},{revision:'invalid'},{status:'DRAFT'}]){
  const x=rig({approval:a=>Object.assign(a,patch)});await x.run();assert.equal(sequence(x).includes(names.send),false);
  assert.equal(x.context.loaded,false);assert.match(x.messages.at(-1),/not confirmed/);
 }
});
test('fresh server authorization and exact approved readback are required before queuing',async()=>{
 for(const patch of [{id:id(9)},{revision:id(9)},{manifest_sha256:'b'.repeat(64)},
  {status:'QUEUED'},{can_send:false,send_blocked_reason:'Delivery paused'}]){
  const x=rig({state:s=>{if(s.package.status==='APPROVED')Object.assign(s.package,patch);return s;}});
  await x.run();assert.equal(sequence(x).includes(names.send),false);assert.equal(x.context.loaded,false);
  assert.match(x.messages.at(-1),/Approval saved; delivery not confirmed/);
 }
});
test('lost responses stop without automatic mutation retry and require reload',async()=>{
 for(const fail of Object.values(names)){
  const x=rig({fail});await x.run();const count=x.calls.length;await x.run();
  assert.equal(x.calls.length,count);assert.equal(x.context.loaded,false);assert.equal(x.context.busy,false);
  assert.match(x.messages.at(-1),/Reload the current job/);
  assert.equal(x.calls.filter(c=>c.name===names.send).length,fail===names.send?1:0);
 }
});
test('late responses after job, account, tab or generation changes never advance to Send',async()=>{
 for(const after of [names.save,names.preview,names.approve,names.state])for(const change of [
  ctx=>{ctx.wo=id(99);},ctx=>{ctx.accessToken='another-fixture-token';},ctx=>{ctx.seq++;},
  ctx=>{ctx.editSection.open=false;}]) {
  const x=rig({beforeReply:async(name,ctx)=>{if(name===after)change(ctx);}});
  await x.run();assert.equal(sequence(x).includes(names.send),false);
  assert.equal(x.messages.some(m=>m.includes('not confirmed')),false);
 }
});
test('an unconfirmed queue result never claims success or starts a retry',async()=>{
 const x=rig({queue:q=>({...q,package_id:id(99)})});await x.run();
 assert.equal(x.context.loaded,false);assert.match(x.messages.at(-1),/Send result could not be confirmed/);
 assert.equal(sequence(x).includes('load'),false);
});
test('the one package summary explains requirements, destination and selected visits without JSON identifiers',()=>{
 const start=source.indexOf('  function packageSummary(manifest)');
 const end=source.indexOf('  function packageStatusText(pkg)',start);
 assert.ok(start>0&&end>start);
 const ctx={config:{companies:[{id:id(6),name:'Disposable Client'}]},
  photoFacts:[{photo_id:id(7),run_sequence:2,decision:'APPROVED'}]};
 vm.createContext(ctx);vm.runInContext(source.slice(start,end)+'\nthis.summary=packageSummary;',ctx);
 const manifest={client_company_id:id(6),client_wo_number:'TEST-RETURN',destination_provider:'GOOGLE_DRIVE',
  destination_root:'OPAQUE-FOLDER-ID',client_notes:'Ready for client review',
  requirements:{items:[{id:id(8),label:'Front',enabled:true,minimum:1},
   {id:id(9),label:'Back',enabled:false,minimum:8}],total:{enabled:false,minimum:8}},
  correction_obligations:[{obligation_id:id(10)}],
  selected_photos:[{photo_id:id(7),release_item_id:id(8),review_decision:'APPROVED'}]};
 const text=ctx.summary(manifest);
 for(const value of ['Work order: TEST-RETURN','Client: Disposable Client','Google Drive',
  'Photos included: 1','1. Front · Visit 2 · Approved','Front: at least 1',
  'No additional total-photo minimum.','Follow-up photo requirements: Passed','Ready for client review'])assert.ok(text.includes(value),value);
 for(const hidden of [id(7),id(8),'OPAQUE-FOLDER-ID','"selected_photos"','Back: at least 8'])assert.equal(text.includes(hidden),false);
 manifest.requirements.total={enabled:true,minimum:8};assert.match(ctx.summary(manifest),/Minimum total photos: 8/);
 manifest.requirements.items=[];manifest.selected_photos=[];manifest.correction_obligations=[];
 assert.match(ctx.summary(manifest),/Required photos: None/);assert.match(ctx.summary(manifest),/Photos included: 0/);
 assert.equal(ctx.summary(manifest).includes('Follow-up photo requirements:'),false);
});
