const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(require.resolve('../../dashboard/session.js'), 'utf8');
const callback = 'https://timbone72-cc.github.io/field-work-hub/?recovery=email';
const hash = 'a'.repeat(64);
const user = {id:'verified-user', email:'verified@example.invalid', email_confirmed_at:'2026-01-01T00:00:00Z',
  app_metadata:{role:'ADMIN', organization_id:'test-org'}};
const response = (body, ok=true) => ({ok,json:async()=>body});
const frame = () => new Promise(resolve=>setImmediate(resolve));

function rig({link, verified=user, stored=false}={}) {
  const elements=new Map(), calls=[], messages=[], history=[], storage=new Map();
  let galleryReads=0, resets=0, workReads=0;
  const get = id => {
    if (!elements.has(id)) elements.set(id,{hidden:true, handlers:{},
      addEventListener(type, fn){this.handlers[type]=fn;}});
    return elements.get(id);
  };
  if(stored) storage.set('fppTeamAdmin.tabAuthSession',JSON.stringify({
    access_token:'old-office-token',refresh_token:'old-office-refresh',expires_at:9999999999}));
  const ctx=vm.createContext({
    URL,URLSearchParams,AbortSignal,
    window:{location:{href:link||callback.split('?')[0]}},
    history:{replaceState(_a,_b,path){history.push(path);}},
    document:{getElementById:get},loginForm:get('login'),
    signOutButton:get('sign-out'),sessionStorage:{
      getItem:key=>storage.get(key),setItem:(key,val)=>storage.set(key,val),removeItem:key=>storage.delete(key)},
    SUPABASE_URL:'https://example.invalid',SUPABASE_PUBLISHABLE_KEY:'public-key',
    accessToken:null,currentUser:null,signInWithPassword:async()=>{},
    renderSignedIn(){throw Error('Recovery must not render office work');},
    RecoveryGallery:{async show(){galleryReads++;},reset(){resets++;}},
    setLoginStatus:message=>messages.push(message),
    fetchCurrentUser:async()=>verified,
    fetchWorkOrders:async()=>{workReads++;throw Error('Recovery must not request work');},
    fetchAssignableUsers:async()=>{workReads++;throw Error('Recovery must not request staff');},
    fetch:async(url,opts)=>{calls.push({url,body:JSON.parse(opts.body)});
      return response({access_token:'new-recovery-token',refresh_token:'new-recovery-refresh',user:{id:user.id}});}
  });
  vm.runInContext(source,ctx);
  return {ctx,get,calls,messages,history,storage,run:code=>vm.runInContext(code,ctx),
    galleryReads:()=>galleryReads,resets:()=>resets,workReads:()=>workReads};
}

test('recovery link scrubs credential immediately, waits for explicit click and never restores office session',async()=>{
  const f=rig({link:callback+'#token_hash='+hash,stored:true});
  assert.deepEqual(f.history,['/field-work-hub/']);
  assert.equal(f.calls.length,0);assert.equal(f.workReads(),0);
  assert.equal(f.get('login').hidden,true);
  await f.get('confirm-recovery-email').handlers.click();
  assert.equal(f.calls.length,1);
  assert.deepEqual(f.calls[0],{url:'https://example.invalid/auth/v1/verify',body:{token_hash:hash,type:'email'}});
  assert.equal(f.galleryReads(),1);assert.equal(f.workReads(),0);
  assert.equal(f.storage.size,0);assert.equal(f.run('recoveryOnlySession'),true);
  await f.get('confirm-recovery-email').handlers.click();
  assert.equal(f.calls.length,1);
});

test('canceled, malformed, bearer-fragment or expired links do not open work or recovery',async()=>{
  for(const suffix of ['#token_hash=bad','#access_token='+hash,'#token_hash='+hash+'&token_hash='+hash]){
    const f=rig({link:callback+suffix,stored:true});
    assert.equal(f.calls.length,0);assert.equal(f.workReads(),0);
    assert.equal(f.galleryReads(),0);assert.equal(f.history.length,1);
    assert.match(f.messages.at(-1),/invalid or expired/);
  }
  let f=rig({link:callback+'#token_hash='+hash});
  f.get('cancel-recovery-email').handlers.click();
  await f.get('confirm-recovery-email').handlers.click();
  assert.equal(f.calls.length,0);
  f=rig({link:callback+'#token_hash='+hash});
  f.ctx.fetch=async()=>response({message:'PRIVATE ERROR'},false);
  await f.get('confirm-recovery-email').handlers.click();
  assert.equal(f.galleryReads(),0);assert.equal(f.workReads(),0);assert.equal(f.ctx.accessToken,null);
  assert.doesNotMatch(f.messages.at(-1),/PRIVATE/);
});

test('exchange cannot adopt unverified or mismatching identity, or bypass a denied gallery',async()=>{
  for(const verified of [{...user,email_confirmed_at:null},{...user,id:'another-user'}]){
    const f=rig({link:callback+'#token_hash='+hash,verified});
    await f.get('confirm-recovery-email').handlers.click();
    assert.equal(f.galleryReads(),0);assert.equal(f.ctx.accessToken,null);assert.equal(f.storage.size,0);
  }
  const f=rig({link:callback+'#token_hash='+hash});
  f.ctx.RecoveryGallery.show=async()=>{throw Error('server refused grant');};
  await f.get('confirm-recovery-email').handlers.click();
  assert.equal(f.ctx.accessToken,null);assert.equal(f.resets(),1);assert.equal(f.workReads(),0);
});

test('signed-in request only uses Auth-verified account email, no signup or alternate redirect',async()=>{
  const f=rig();
  f.ctx.currentUser=user;f.ctx.accessToken='existing-token';
  await f.run("requestPhotoRecoveryEmail('alternate@example.invalid')");
  assert.equal(f.calls.length,1);
  assert.equal(new URL(f.calls[0].url).searchParams.get('redirect_to'),callback);
  assert.deepEqual(f.calls[0].body,{email:user.email,create_user:false});
  f.ctx.fetchCurrentUser=async()=>({...user,email_confirmed_at:null});
  await assert.rejects(f.run('requestPhotoRecoveryEmail()'),/Sign in again/);
  assert.equal(f.calls.length,1);
});

test('a superseded recovery exchange or request cannot adopt or email a different session',async()=>{
  const f=rig({link:callback+'#token_hash='+hash});
  let release; f.ctx.fetchCurrentUser=()=>new Promise(r=>{release=r;});
  const flight=f.get('confirm-recovery-email').handlers.click();
  await frame();
  f.run('adminSessionEpoch++');f.ctx.accessToken='other-token';f.ctx.currentUser={id:'other'};
  release(user);await flight;
  assert.equal(f.ctx.currentUser.id,'other');assert.equal(f.ctx.accessToken,'other-token');assert.equal(f.galleryReads(),0);
  const g=rig();g.ctx.currentUser=user;g.ctx.accessToken='original';
  g.ctx.fetchCurrentUser=()=>new Promise(r=>{release=r;});
  const request=g.run('requestPhotoRecoveryEmail()');
  g.run('adminSessionEpoch++');g.ctx.accessToken='other';
  release(user);await assert.rejects(request,/Sign in again/);
  assert.equal(g.calls.length,0);
});
