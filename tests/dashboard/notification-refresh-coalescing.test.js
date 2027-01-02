const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source=fs.readFileSync(require.resolve('../../dashboard/notifications.js'),'utf8');
const clearStart=source.indexOf('  function clearDisplayed(){');
const clearEnd=source.indexOf('  function reset(){',clearStart);
const loadStart=source.indexOf('  async function load(');
const loadEnd=source.indexOf('  async function mutate(',loadStart);
assert.ok(clearStart>=0&&clearEnd>clearStart&&loadStart>clearEnd&&loadEnd>loadStart,
  'Reuse the existing scoped notification loading and clearing owner');

function rig(){
  const calls=[],els={},renders=[];
  for(const id of ['notification-settings','notification-list','notification-count',
    'notification-push-enable','notification-push-disable','notification-org-timezone',
    'notification-timezone-save','notification-push-status','notification-push-result']){
    els[id]={children:['previous'],textContent:'previous',disabled:false,value:'',
      replaceChildren(...items){this.children=items;}};
  }
  let releaseFirst=null,firstStarted=false;
  const expectedTypes=Array.from({length:9},(_,i)=>({type:'TYPE'+i}));
  const ctx={
    pendingPermission:null,cancelPendingPermission(){this.pendingPermission=null;},
    seq:0,settings:null,issues:[{id:'stale'}],busy:false,fetching:false,fetchingToken:null,
    owner:'',organization:'',accessToken:'token-a',
    currentUser:{id:'user-a',app_metadata:{organization_id:'org-a'}},
    el:id=>els[id],
    status:msg=>{els.status=msg;},
    current:(n,token)=>n===ctx.seq&&token===ctx.accessToken
      &&ctx.currentUser?.id===ctx.owner
      &&ctx.currentUser?.app_metadata?.organization_id===ctx.organization,
    rpc:async (name,_payload,token)=>{
      const org=token==='token-a'?'org-a':'org-b';
      calls.push(name+':'+token);
      if(name==='admin_notification_settings'){
        if(!firstStarted){
          firstStarted=true;
          return await new Promise(resolve=>{releaseFirst=()=>resolve({
            organization_id:org,organization_timezone:'UTC',types:expectedTypes,
            push_ready:false,devices:[]});});
        }
        return {organization_id:org,organization_timezone:'UTC',types:expectedTypes,
          push_ready:false,devices:[]};
      }
      return {organization_id:org,alerts:[{id:'fresh-'+org}]};
    },
    PushDevice:{reconcilePending:async()=>{},localEnabled:async()=>false,supported:()=>false},
    renderSettings:()=>{renders.push('settings');els['notification-settings'].children=['new'];},
    renderAlerts:()=>{renders.push('alerts');els['notification-list'].children=['new'];}
  };
  vm.runInNewContext(source.slice(clearStart,clearEnd)+'\n'+
    source.slice(loadStart,loadEnd)+'\nthis.testLoad=load;',ctx);
  return {ctx,calls,els,renders,releaseFirst:()=>releaseFirst()};
}

test('simultaneous same-session automatic refreshes coalesce instead of clearing twice',async()=>{
  const x=rig(),first=x.ctx.testLoad();
  assert.equal(x.ctx.fetching,true);
  assert.deepEqual(x.calls,['admin_notification_settings:token-a']);
  const second=x.ctx.testLoad();
  await second;
  assert.deepEqual(x.calls,['admin_notification_settings:token-a']);
  x.releaseFirst();await first;
  assert.deepEqual(x.calls,[
    'admin_notification_settings:token-a','admin_alert_list:token-a']);
  assert.deepEqual(x.renders,['settings','alerts']);
  assert.equal(x.ctx.fetching,false);
  assert.equal(x.els['notification-count'].textContent,'Alerts not loaded',
    'Synthetic rig does not manufacture a rendered count');
});

test('explicit refresh supersedes an earlier incomplete read without letting old facts paint',async()=>{
  const x=rig(),first=x.ctx.testLoad();
  const forced=x.ctx.testLoad(true);
  await forced;
  assert.deepEqual(x.renders,['settings','alerts']);
  assert.equal(x.ctx.fetching,false);
  x.releaseFirst();await first;
  assert.deepEqual(x.renders,['settings','alerts']);
  assert.deepEqual(x.calls,[
    'admin_notification_settings:token-a','admin_notification_settings:token-a',
    'admin_alert_list:token-a']);
});

test('a new office session can load without waiting for stale previous actor response',async()=>{
  const x=rig(),old=x.ctx.testLoad();
  x.ctx.accessToken='token-b';
  x.ctx.currentUser={id:'user-b',app_metadata:{organization_id:'org-b'}};
  await x.ctx.testLoad();
  assert.equal(x.ctx.organization,'org-b');
  assert.equal(x.ctx.settings.organization_id,'org-b');
  assert.equal(x.ctx.issues[0].id,'fresh-org-b');
  x.releaseFirst();await old;
  assert.equal(x.ctx.organization,'org-b');
  assert.deepEqual(x.renders,['settings','alerts']);
});

test('missing organization clears the refresh latch and a newly scoped session can load',async()=>{
  const x=rig();
  x.ctx.currentUser={id:'user-a',app_metadata:{}};
  await x.ctx.testLoad();
  assert.equal(x.els.status,'Notification scope unavailable.');
  assert.equal(x.ctx.fetching,false);
  assert.equal(x.ctx.fetchingToken,null);
  assert.deepEqual(x.calls,[],'No request may start without organization authority');
  assert.deepEqual(x.els['notification-settings'].children,[]);
  assert.deepEqual(x.els['notification-list'].children,[]);

  // A later real organization claim for the same login must not be suppressed
  // by the abandoned previous load.
  x.ctx.currentUser={id:'user-a',app_metadata:{organization_id:'org-a'}};
  const refreshed=x.ctx.testLoad();
  assert.deepEqual(x.calls,['admin_notification_settings:token-a']);
  x.releaseFirst();
  await refreshed;
  assert.equal(x.ctx.fetching,false);
  assert.equal(x.ctx.settings.organization_id,'org-a');
  assert.equal(x.ctx.issues[0].id,'fresh-org-a');
  assert.deepEqual(x.renders,['settings','alerts']);
});

test('same-account alert refresh preserves the last enrollment result beside Enable',async()=>{
  const x=rig(),first=x.ctx.testLoad();
  x.releaseFirst();await first;
  x.els['notification-push-result'].textContent='Push enrollment not confirmed: permission denied';
  await x.ctx.testLoad(true);
  assert.match(x.els['notification-push-result'].textContent,/permission denied/);
  x.ctx.accessToken='token-b';
  x.ctx.currentUser={id:'user-b',app_metadata:{organization_id:'org-b'}};
  await x.ctx.testLoad(true);
  assert.equal(x.els['notification-push-result'].textContent,'');
});

function enrollmentClickRig(enroll,initialPermission='prompt'){
  const start=source.indexOf("    el('notification-push-enable').addEventListener('click'");
  const end=source.indexOf("    el('notification-push-disable').addEventListener",start);
  assert.ok(start>=0&&end>start);
  const result={textContent:''};
  const elements={
    'notification-push-result':result,
    'notification-device-class':{value:'PHONE'},
    'notification-push-enable':{addEventListener(_name,fn){this.click=fn;}}
  };
  let loads=0,listener=null;
  const permission={state:initialPermission,addEventListener(name,fn){assert.equal(name,'change');listener=fn;},
    removeEventListener(name,fn){if(listener===fn)listener=null;}};
  const ctx={
    el:id=>elements[id],busy:false,enrolling:false,pendingPermission:null,settings:{push_ready:true},
    navigator:{permissions:{query:async()=>permission}},
    adminSessionEpoch:1,currentUser:{id:'user-a',app_metadata:{organization_id:'org-a'}},
    PushDevice:{supported:()=>true,enroll},load:async()=>{loads++;}
  };
  const cancelStart=source.indexOf('  function cancelPendingPermission(){');
  const cancelEnd=source.indexOf('  function init(){',cancelStart);
  vm.runInNewContext(source.slice(cancelStart,cancelEnd)+'\n'+source.slice(start,end),ctx);
  return {ctx,result,click:elements['notification-push-enable'].click,loads:()=>loads,
    hasListener:()=>!!listener,change:async state=>{permission.state=state;await listener?.();},
    select:klass=>elements['notification-device-class'].value=klass};
}

test('enable shows immediate feedback and a permission failure next to the device control',async()=>{
  let reject;
  const x=enrollmentClickRig(()=>new Promise((_resolve,fail)=>{reject=fail;}));
  const click=x.click();
  assert.match(x.result.textContent,/Requesting permission/);
  reject(Error('permission denied'));await click;
  assert.match(x.result.textContent,/Push enrollment not confirmed: permission denied/);
  assert.equal(x.loads(),0);
  assert.equal(x.ctx.busy,false);
});

test('successful enrollment displays confirmation without claiming OS delivery',async()=>{
  const x=enrollmentClickRig(async()=>{});
  await x.click();
  assert.match(x.result.textContent,/Enrollment confirmed by the server/);
  assert.match(x.result.textContent,/delivery still needs testing/);
  assert.equal(x.loads(),1);
});

test('late enrollment response cannot paint over a new session or release its busy latch',async()=>{
  let resolve;
  const x=enrollmentClickRig(()=>new Promise(done=>{resolve=done;}));
  const click=x.click();
  x.ctx.adminSessionEpoch++;
  x.ctx.currentUser={id:'user-b',app_metadata:{organization_id:'org-b'}};
  x.result.textContent='New session';
  resolve();await click;
  assert.equal(x.result.textContent,'New session');
  assert.equal(x.ctx.enrolling,true);
  assert.equal(x.loads(),0);
});

test('unanswered prompt waits without blocking other alert controls, then enrolls once on late grant',async()=>{
  const calls=[];
  const x=enrollmentClickRig(async(_klass,_settings,resume)=>{
    calls.push(resume);
    return resume?{revision:'confirmed'}:{permissionPending:true};
  });
  await x.click();
  assert.match(x.result.textContent,/Awaiting notification permission/);
  assert.equal(x.ctx.busy,false);
  assert.equal(x.ctx.enrolling,false);
  assert.equal(x.loads(),0);
  assert.equal(x.hasListener(),true);
  await x.change('granted');
  await x.change('granted');
  assert.deepEqual(calls,[false,true]);
  assert.equal(x.hasListener(),false);
  assert.equal(x.loads(),1);
  assert.match(x.result.textContent,/Enrollment confirmed by the server/);
});

test('permission granted before watcher setup still continues the explicit request once',async()=>{
  const calls=[];
  const x=enrollmentClickRig(async(_klass,_settings,resume)=>{
    calls.push(resume);return resume?{}:{permissionPending:true};
  },'granted');
  await x.click();
  assert.deepEqual(calls,[false,true]);
  assert.equal(x.hasListener(),false);
  assert.equal(x.loads(),1);
});

test('late denied permission releases listener without enrolling',async()=>{
  const x=enrollmentClickRig(async()=>({permissionPending:true}));
  await x.click();
  await x.change('denied');
  assert.equal(x.hasListener(),false);
  assert.equal(x.loads(),0);
  assert.match(x.result.textContent,/Notifications are blocked/);
});

test('late grant cannot act across an office session change or cancelled intent',async()=>{
  for(const cancel of [false,true]){
    let calls=0;
    const x=enrollmentClickRig(async()=>{calls++;return {permissionPending:true};});
    await x.click();
    if(cancel)x.ctx.cancelPendingPermission();
    else {
      x.ctx.adminSessionEpoch++;
      x.ctx.currentUser={id:'user-b',app_metadata:{organization_id:'org-b'}};
    }
    x.result.textContent='New session';
    await x.change('granted');
    assert.equal(calls,1);
    assert.equal(x.loads(),0);
    assert.equal(x.hasListener(),false);
    assert.equal(x.result.textContent,'New session');
  }
});

test('unsupported permission observer leaves a deliberate retry path without enrollment',async()=>{
  const x=enrollmentClickRig(async()=>({permissionPending:true}));
  x.ctx.navigator.permissions.query=async()=>{throw Error('Unsupported');};
  await x.click();
  assert.equal(x.loads(),0);
  assert.equal(x.hasListener(),false);
  assert.match(x.result.textContent,/choose Enable again/);
});
