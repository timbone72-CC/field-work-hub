/* Phase 6E: one Admin session-scoped alert center. All work facts,
   permissions, snooze and configuration revisions are server owned.
   Browser never stores push keys, sessions, job details or alert contents. */
const NotificationCenter=(()=>{
  let seq=0,settings=null,issues=[],busy=false,owner='',organization='';
  let fetching=false,fetchingToken=null;
  let enrolling=false,pendingPermission=null;
  const el=id=>document.getElementById(id);
  const LABELS={
    READY_FOR_REVIEW:'Ready for photo review',
    FOLLOWUP_READY_FOR_REVIEW:'Corrective photos ready',
    ASSIGNMENT_NEEDS_ACCEPT:'Awaiting contractor Accept',
    ACCEPT_REMINDER:'Accept reminder (delayed)',
    OVERDUE:'Past due date',
    UPLOAD_PROBLEM:'No recent upload progress',
    APP_OR_SYNC_PROBLEM:'App or sync problem',
    DELIVERY_PROBLEM:'Client delivery problem',
    CLIENT_DELIVERED:'Client package delivered'
  };
  function clearDisplayed(){
    // A failed refresh must not leave old alerts or write controls looking current.
    el('notification-settings').replaceChildren();
    el('notification-list').replaceChildren();
    el('notification-count').textContent='Alerts not loaded';
    el('notification-push-enable').disabled=true;
    el('notification-push-disable').disabled=true;
    el('notification-org-timezone').value='';
    el('notification-timezone-save').disabled=true;
    if(el('notification-next')){el('notification-next').disabled=true;delete el('notification-next').dataset.cursor;delete el('notification-next').dataset.page;}
  }
  function reset(){
    cancelPendingPermission();enrolling=false;
    seq++;settings=null;issues=[];busy=false;owner='';organization='';
    fetching=false;fetchingToken=null;
    clearDisplayed();
    if(el('notification-unread-only'))el('notification-unread-only').checked=false;
    el('notification-status').textContent='';
    el('notification-push-result').textContent='';
    el('notification-org-timezone').value='America/Chicago';
    el('notification-push-status').textContent=
      'Phone and computer push has not passed provider activation. No device is enrolled by opening this page.';
  }
  function current(n,token){
    return seq===n&&accessToken===token&&currentUser?.id===owner
      &&currentUser?.app_metadata?.organization_id===organization;
  }
  function status(text){el('notification-status').textContent=text;}
  async function rpc(name,body,token){
    const res=await adminFetch(SUPABASE_URL+'/rest/v1/rpc/'+name,{
      method:'POST',headers:{'Content-Type':'application/json',
        apikey:SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+token},
      body:JSON.stringify(body)});
    if(!res.ok)throw Error(await readableError(res,'Notification operation not confirmed.'));
    return res.json();
  }
  function sectionHeading(label){
    const h=document.createElement('h3');h.textContent=label;return h;
  }
  function toggle(label,checked,disabled=false){
    const l=document.createElement('label');l.className='check';
    const input=document.createElement('input');input.type='checkbox';
    input.checked=checked;input.disabled=disabled;
    l.append(input,document.createTextNode(label));return [l,input];
  }
  function renderSettings(){
    const host=el('notification-settings');host.replaceChildren();
    host.append(sectionHeading('Choose your alerts'));
    for(const item of settings.types){
      // Quiet hours are stored per alert type. Sharing inputs across rows
      // could silently copy another type's hours when saving a toggle.
      const quietPanel=document.createElement('details');
      quietPanel.className='notification-quiet';
      const quietSummary=document.createElement('summary');
      quietSummary.textContent='Quiet hours for '+(LABELS[item.type]||item.type);
      quietPanel.append(quietSummary);
      const quiet=document.createElement('div');quiet.className='form-grid';
      const timezone=document.createElement('label');timezone.textContent='Time zone';
      const tzInput=document.createElement('input');
      tzInput.placeholder='America/Chicago';
      tzInput.value=item.quiet_timezone||'America/Chicago';
      timezone.append(tzInput);
      const start=document.createElement('label');start.textContent='Quiet start (optional)';
      const startInput=document.createElement('input');startInput.type='time';
      startInput.value=item.quiet_start?.slice(0,5)||'';
      start.append(startInput);
      const end=document.createElement('label');end.textContent='Quiet end (optional)';
      const endInput=document.createElement('input');endInput.type='time';
      endInput.value=item.quiet_end?.slice(0,5)||'';
      end.append(endInput);
      quiet.append(timezone,start,end);quietPanel.append(quiet);
      const row=document.createElement('div');row.className='notification-preference';
      const title=document.createElement('strong');title.textContent=LABELS[item.type]||item.type;
      const options=document.createElement('div');options.className='workspace-navigation';
      const [dashLabel,dash]=toggle('Dashboard',item.dashboard);
      const [phoneLabel,phone]=toggle('Phone',item.phone,!settings.push_ready);
      const [computerLabel,computer]=toggle('Computer',item.computer,!settings.push_ready);
      options.append(dashLabel,phoneLabel,computerLabel);
      const delay=document.createElement('input');delay.type='number';
      delay.min='1';delay.max='40320';delay.value=item.reminder_minutes;
      delay.setAttribute('aria-label','Delay minutes for '+item.type);
      if(item.type!=='ACCEPT_REMINDER')delay.hidden=true;
      const save=document.createElement('button');save.type='button';
      save.className='secondary';save.textContent='Save '+(LABELS[item.type]||item.type);
      save.addEventListener('click',async()=>{
        if(busy)return;
        const qstart=startInput.value||null,qend=endInput.value||null;
        const qzone=qstart&&qend?tzInput.value.trim():null;
        if((qstart&&!qend)||(!qstart&&qend)
          ||(qstart&&qend&&qstart===qend)
          ||(qstart&&qend&&!validIanaZone(qzone))){
          status('Quiet hours need a valid IANA time zone and different start/end times.');return;
        }
        const mins=Number(delay.value);
        if(!Number.isInteger(mins)||mins<1||mins>40320){
          status('Accept reminder delay must be between 1 and 40320 minutes.');return;
        }
        await mutate('admin_set_notification_preferences',{
          p_action:crypto.randomUUID(),p_type:item.type,
          p_expected_revision:item.revision,p_dashboard:dash.checked,
          p_phone:phone.checked,p_computer:computer.checked,
          p_reminder_minutes:mins,p_quiet_timezone:qzone,
          p_quiet_start:qstart,p_quiet_end:qend});
      });
      row.append(title,options,delay,save,quietPanel);host.append(row);
    }
  }
  function validIanaZone(s){
    // UTC is an IANA zone too; not every valid identifier contains a slash.
    if(s!=='UTC'&&!s.includes('/'))return false;
    try{new Intl.DateTimeFormat('en-US',{timeZone:s});return true;}catch{return false;}
  }
  function renderAlerts(){
    const host=el('notification-list');host.replaceChildren();
    el('notification-count').textContent=
      issues.filter(x=>x.current&&!x.acknowledged).length+
      ' current unread alerts in this bounded view';
    const unreadOnly=!!el('notification-unread-only')?.checked;
    const currentIssues=issues.filter(item=>item.current&&(!unreadOnly||!item.acknowledged));
    if(currentIssues.length===0){
      const p=document.createElement('p');p.className='muted';
      p.textContent=unreadOnly?'No current unread alerts on this page.':'No current alerts in the latest server-evaluated work orders.';
      host.append(p);return;
    }
    const list=document.createElement('ol');
    for(const item of currentIssues){
      const li=document.createElement('li');li.className='notification-item';
      const title=document.createElement('strong');
      title.textContent=LABELS[item.type]||item.type;
      const details=document.createElement('p');details.className='muted';
      details.textContent=(item.acknowledged?'Acknowledged · ':'')+
        (item.snoozed_until?'Snoozed until '+new Date(item.snoozed_until).toLocaleString()+' · ':'')+
        'Server-confirmed issue · '+new Date(item.first_at).toLocaleString();
      const actions=document.createElement('div');actions.className='workspace-navigation';
      const open=document.createElement('button');open.type='button';
      open.className='secondary';open.textContent='Open work order';
      open.addEventListener('click',()=>{document.querySelector('[data-fwh-go=work]')?.click();JobWorkspace.choose(item.work_order_id);});
      const acknowledge=document.createElement('button');acknowledge.type='button';
      acknowledge.className='secondary';acknowledge.textContent='Acknowledge';
      acknowledge.disabled=!!item.acknowledged;
      acknowledge.addEventListener('click',()=>mutate('admin_alert_receipt_action',{
        p_action:crypto.randomUUID(),p_issue:item.id,
        p_expected_revision:item.receipt_revision||null,
        p_mode:'ACKNOWLEDGE',p_snoozed_until:null}));
      const snooze=document.createElement('button');snooze.type='button';
      snooze.className='secondary';snooze.textContent='Snooze 4 hours';
      snooze.addEventListener('click',()=>mutate('admin_alert_receipt_action',{
        p_action:crypto.randomUUID(),p_issue:item.id,
        p_expected_revision:item.receipt_revision||null,
        p_mode:'SNOOZE',p_snoozed_until:new Date(Date.now()+4*3600000).toISOString()}));
      actions.append(open,acknowledge,snooze);li.append(title,details,actions);list.append(li);
    }
    host.append(list);
  }
  async function load(force=false,cursor=null){
    if(!accessToken||!currentUser)return;
    // Auto-refresh and opening Alerts may overlap. Coalesce simultaneous
    // reads for the SAME active session; a deliberate refresh or a saved
    // mutation uses force to supersede stale server evidence.
    const sameActor=owner===currentUser.id
      && organization===(currentUser.app_metadata?.organization_id||'');
    if(fetching&&!force&&fetchingToken===accessToken&&sameActor)return;
    if(!sameActor){cancelPendingPermission();el('notification-push-result').textContent='';}
    const page=cursor||(!force&&sameActor&&el('notification-next')?.dataset.page
      ?JSON.parse(el('notification-next').dataset.page):null);
    const n=++seq,token=accessToken;
    owner=currentUser.id;organization=currentUser.app_metadata?.organization_id||'';
    fetching=true;fetchingToken=token;
    // Clear potentially stale, still-clickable results *before* the first
    // network request. A denied/offline refresh leaves a truthful empty view.
    settings=null;issues=[];clearDisplayed();
    if(!organization){
      status('Notification scope unavailable.');
      // No network request will reach the try/finally below. Release the
      // same-session coalescing latch so later authorized scope can reload.
      fetching=false;fetchingToken=null;
      return;
    }
    status('Loading current, scoped notification settings and alert facts…');
    try{
      const nextSettings=await rpc('admin_notification_settings',{},token);
      if(!current(n,token))return;
      if(nextSettings.organization_id!==organization||
         !Array.isArray(nextSettings.types)||nextSettings.types.length!==9)
        throw Error('Settings scope mismatch.');
      settings=nextSettings;
      // A prior offline Sign Out may have persisted only a non-secret device
      // revoke marker. The SAME authenticated owner reconciles it here.
      await PushDevice.reconcilePending().catch(()=>{});
      if(!current(n,token))return;
      const list=await rpc('admin_alert_list',{
        p_limit:25,p_after_created:page?.at||null,p_after_issue:page?.issue_id||null},token);
      if(!current(n,token))return;
      if(list.organization_id!==organization||!Array.isArray(list.alerts)
        ||list.alerts.length>25)
        throw Error('Alert list scope mismatch.');
      issues=list.alerts;
      const localDeviceEnabled=await PushDevice.localEnabled(settings.devices).catch(()=>false);
      if(!current(n,token))return;
      el('notification-org-timezone').value=
        settings.organization_timezone||'America/Chicago';
      el('notification-timezone-save').disabled=false;
      el('notification-push-status').textContent=settings.push_ready
        ?'This device must be explicitly enrolled before receiving push. Browser/OS permission does not guarantee delivery.'
        :'Phone and computer push is not configured or verified. Settings remain Off; no push notifications are being sent.';
      el('notification-push-enable').disabled=
        !settings.push_ready||!PushDevice.supported();
      el('notification-push-disable').disabled=!localDeviceEnabled;
      if(!PushDevice.supported())
        el('notification-push-status').textContent+=
          ' This browser/device is not in the supported Chrome/Edge enrollment set.';
      if(el('notification-next')){
        if(page)el('notification-next').dataset.page=JSON.stringify(page);
        if(list.next_cursor){
          el('notification-next').dataset.cursor=JSON.stringify(list.next_cursor);
          el('notification-next').disabled=false;
        }
      }
      renderSettings();renderAlerts();
      status('Loaded current server facts. Unobserved offline phone state is not interpreted as an error.');
    }catch(error){if(current(n,token))status('Notification status unavailable: '+error.message);}
    finally{if(n===seq){fetching=false;fetchingToken=null;}}
  }
  async function mutate(name,body){
    if(busy||!accessToken||!currentUser)return;
    const n=seq,token=accessToken;busy=true;
    status('Saving a revision-controlled notification change…');
    try{
      await rpc(name,body,token);
      if(!current(n,token))return;
      await load(true);
    }catch(error){if(current(n,token))
      status('Save outcome unconfirmed. Reload before trying again. '+error.message);}
    finally{busy=false;}
  }
  function hasLinkedAlert(){
    return new URLSearchParams(location.search).has('alert');
  }
  async function openLinkedAlert(){
    if(!hasLinkedAlert()||!accessToken||!currentUser)return;
    const url=new URL(location.href),id=url.searchParams.get('alert');
    // Consume the opaque link once; do not keep it across account changes.
    url.searchParams.delete('alert');history.replaceState(null,'',url.href);
    const epoch=adminSessionEpoch,token=accessToken,actor=currentUser.id;
    const org=currentUser.app_metadata?.organization_id;
    const stillCurrent=()=>epoch===adminSessionEpoch&&token===accessToken
      &&actor===currentUser?.id&&org===currentUser?.app_metadata?.organization_id;
    try{
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
        throw Error('Invalid alert');
      const target=await rpc('admin_alert_target',{p_issue:id},token);
      if(!stillCurrent())return;
      if(target.organization_id!==org||!target.work_order_id)throw Error('Unavailable');
      document.querySelector('[data-fwh-go=work]')?.click();
      JobWorkspace.choose(target.work_order_id);
    }catch{
      if(stillCurrent()){
        document.querySelector('[data-fwh-go=work]')?.click();
        el('job-list-status').textContent='This alert is no longer available for your current work access.';
      }
    }
  }
  function cancelPendingPermission(){
    const intent=pendingPermission;pendingPermission=null;
    if(intent?.status&&intent.changed)
      intent.status.removeEventListener('change',intent.changed);
  }
  function init(){
    reset();
    el('notification-center').addEventListener('toggle',()=>{
      if(el('notification-center').open&&accessToken)load();
    });
    el('notification-refresh').addEventListener('click',()=>load(true));
    el('notification-unread-only').addEventListener('change',renderAlerts);
    el('notification-next').addEventListener('click',()=>{
      const cursor=el('notification-next').dataset.cursor;
      if(cursor)load(true,JSON.parse(cursor));
    });
    el('notification-push-enable').addEventListener('click',async()=>{
      if(busy||enrolling||!settings?.push_ready||!PushDevice.supported())return;
      cancelPendingPermission();
      const klass=el('notification-device-class').value;
      const epoch=adminSessionEpoch,actor=currentUser?.id;
      const org=currentUser?.app_metadata?.organization_id;
      const initialSettings=settings;
      const stillCurrent=()=>epoch===adminSessionEpoch
        &&actor===currentUser?.id&&org===currentUser?.app_metadata?.organization_id;
      const result=el('notification-push-result');
      async function run(resume=false){
        enrolling=true;result.textContent='Requesting permission for this device…';
        let waiting=false;
        try{
          const receipt=await PushDevice.enroll(klass,settings||initialSettings,resume);
          if(!stillCurrent())return;
          if(receipt?.permissionPending){
            waiting=true;
            result.textContent='Awaiting notification permission. Allow notifications in Chrome’s site controls.';
          }else{
            result.textContent='Enrollment confirmed by the server. Actual notification delivery still needs testing.';
            await load(true);
          }
        }catch(error){
          if(stillCurrent())result.textContent='Push enrollment not confirmed: '+error.message;
        }finally{if(stillCurrent())enrolling=false;}
        if(waiting&&stillCurrent())await watchPermission();
      }
      async function watchPermission(){
        const intent={status:null,changed:null};
        pendingPermission=intent;
        try{
          const status=await navigator.permissions.query({name:'notifications'});
          if(pendingPermission!==intent)return;
          if(!stillCurrent()){cancelPendingPermission();return;}
          intent.status=status;
          intent.changed=async()=>{
            if(pendingPermission!==intent)return;
            if(!stillCurrent()){cancelPendingPermission();return;}
            if(status.state==='prompt')return;
            cancelPendingPermission();
            if(status.state==='denied'){
              result.textContent='Notifications are blocked. Allow notifications for this site in Chrome before retrying.';
              return;
            }
            if(status.state==='granted'){
              if(el('notification-device-class').value!==klass){
                result.textContent='Device selection changed. Choose Enable to enroll the intended device.';
                return;
              }
              await run(true);
            }
          };
          status.addEventListener('change',intent.changed);
          // Permission may have changed between prompt expiry and listener setup.
          await intent.changed();
        }catch{
          if(pendingPermission!==intent)return;
          cancelPendingPermission();
          if(stillCurrent())result.textContent='Allow notifications in Chrome’s site controls, then choose Enable again.';
        }
      }
      await run();
    });
    el('notification-push-disable').addEventListener('click',async()=>{
      if(busy||enrolling)return;
      cancelPendingPermission();busy=true;
      el('notification-push-result').textContent='';
      try{await PushDevice.disable();status('Local push disabled. Server revocation attempted; reload to verify device state.');await load(true);}
      catch(error){status('Local push unsubscribed. Server revocation unconfirmed; device will need reconciliation. '+error.message);}
      finally{busy=false;}
    });
    el('notification-timezone-save').addEventListener('click',()=>{
      if(!settings)return;
      const timezone=el('notification-org-timezone').value.trim();
      if(!validIanaZone(timezone)){
        status('Enter a real IANA time zone, such as America/Chicago.');return;}
      mutate('admin_configure_alert_timezone',{
        p_action:crypto.randomUUID(),p_expected_revision:
          settings.organization_timezone_revision||null,p_timezone:timezone});
    });
  }
  return {init,reset,load,hasLinkedAlert,openLinkedAlert};
})();
document.addEventListener('DOMContentLoaded',NotificationCenter.init);
