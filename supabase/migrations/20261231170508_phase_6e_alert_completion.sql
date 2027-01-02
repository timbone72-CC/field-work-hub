-- Complete Phase 6E using the existing alert issue, receipt and outbox owners.
-- Only reported confirmed upload progress is recorded; never a receipt.
alter table private.photo_transfers add column upload_progress_at timestamptz;
alter table private.photo_transfers add column reported_offset bigint;
alter table private.photo_transfers add constraint photo_transfer_reported_progress_check
 check ((upload_progress_at is null and reported_offset is null) or
 (upload_progress_at is not null and reported_offset is not null and reported_offset between 0 and prepared_size));

create function private.report_photo_transfer_progress(p_photo uuid,p_transfer_version uuid,p_offset bigint)
returns void language plpgsql security definer set search_path='' set lock_timeout='5s' as $progress$
begin
 if not private.photo_transfer_authorized_for_user(auth.uid(),(auth.jwt()->>'session_id')::uuid,p_photo)
 then raise exception 'Current photo transfer authorization required' using errcode='42501';end if;
 update private.photo_transfers t set upload_progress_at=clock_timestamp(),reported_offset=p_offset
 where t.photo_id=p_photo and t.version=p_transfer_version and t.captured_by=auth.uid()
   and t.state='WAITING' and p_offset between 0 and t.prepared_size
   and (t.reported_offset is null or p_offset>t.reported_offset);
end;$progress$;
create function public.report_photo_transfer_progress(p_photo uuid,p_transfer_version uuid,p_offset bigint)
returns void language sql security invoker set search_path='' as $$
 select private.report_photo_transfer_progress(p_photo,p_transfer_version,p_offset)
$$;
revoke all on function private.report_photo_transfer_progress(uuid,uuid,bigint),
 public.report_photo_transfer_progress(uuid,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function private.report_photo_transfer_progress(uuid,uuid,bigint),
 public.report_photo_transfer_progress(uuid,uuid,bigint) to authenticated;

create function private.admin_alert_reconcile_internal(p_wo uuid,p_org uuid)
returns void language plpgsql security definer set search_path='' as $reconcile$
declare w public.work_orders%rowtype; run public.work_order_runs%rowtype;
 assignment public.work_order_assignments%rowtype;
 org_timezone text; active_keys text[]:='{}'; k uuid;
 pending_photos int;received_photos int;pack_status text;
 package_row record; transfer_row record; is_ready boolean;
begin
 select * into w from public.work_orders where id=p_wo and organization_id=p_org;
 if w.id is null then raise exception 'Work outside alert organization' using errcode='42501';end if;
 select * into run from public.work_order_runs where id=w.current_run_id;
 select * into assignment from public.work_order_assignments
  where run_id=w.current_run_id and assignment_ended_at is null
  order by assignment_started_at desc limit 1;
 select timezone into org_timezone from private.admin_alert_organization_config
  where organization_id=p_org;
 if w.field_status='ASSIGNED' and assignment.id is not null
  and assignment.acknowledgment_received_at is null then
   k:=private.admin_alert_sync_fact(w.id,run.id,'ASSIGNMENT_NEEDS_ACCEPT',
      assignment.id::text,assignment.id::text);
   active_keys:=array_append(active_keys,k::text);
   k:=private.admin_alert_sync_fact(w.id,run.id,'ACCEPT_REMINDER',
      assignment.id::text,assignment.assignment_started_at::text);
   active_keys:=array_append(active_keys,k::text);
 end if;
 if org_timezone is not null and w.field_status in ('ASSIGNED','IN_PROGRESS')
   and (clock_timestamp() at time zone org_timezone)::date>w.due_date then
   k:=private.admin_alert_sync_fact(w.id,run.id,'OVERDUE',run.id::text,
      w.due_date::text||':'||org_timezone);
   active_keys:=array_append(active_keys,k::text);
 end if;
 if w.field_status='FIELD_COMPLETE' and run.field_completed_at is not null then
   select count(*) into pending_photos from public.photos ph where ph.run_id=run.id;
   select count(*) into received_photos from private.photo_transfers t
     join private.photo_transfer_receipts receipt on receipt.photo_id=t.photo_id
       and receipt.transfer_version=t.version
     where t.run_id=run.id and t.state='RECEIVED';
   select status into pack_status from private.client_packages p
     where p.run_id=run.id order by created_at desc limit 1;
   is_ready:=pending_photos=received_photos and
     coalesce(pack_status,'DRAFT')='DRAFT';
   if is_ready then
     k:=private.admin_alert_sync_fact(w.id,run.id,
       case when run.run_sequence>1 then 'FOLLOWUP_READY_FOR_REVIEW'
         else 'READY_FOR_REVIEW' end,run.id::text,
       run.field_completed_at::text||':'||received_photos::text);
     active_keys:=array_append(active_keys,k::text);
   end if;
 end if;
 -- Registered but never started transfers do not imply a failure.
 for transfer_row in select t.photo_id,t.version,t.run_id,t.upload_progress_at
   from private.photo_transfers t where t.work_order_id=w.id
    and t.state='WAITING' and t.upload_progress_at<=clock_timestamp()-interval '30 minutes'
 loop
   k:=private.admin_alert_sync_fact(w.id,transfer_row.run_id,'UPLOAD_PROBLEM',
     transfer_row.version::text,transfer_row.upload_progress_at::text);
   active_keys:=array_append(active_keys,k::text);
 end loop;
 if exists(select 1 from private.client_packages p
  where p.work_order_id=w.id and p.status in ('FAILED','UNCERTAIN')) then
   k:=private.admin_alert_sync_fact(w.id,run.id,'DELIVERY_PROBLEM',run.id::text,
      'FAILED_OR_UNCERTAIN');
   active_keys:=array_append(active_keys,k::text);
 end if;
 for package_row in select p.id,p.run_id,p.approved_sha256,r.confirmed_at
  from private.client_packages p
  join private.client_delivery_final_receipts r on r.package_id=p.id
  where p.work_order_id=w.id and p.status='DELIVERED'
 loop
   k:=private.admin_alert_sync_fact(w.id,package_row.run_id,
     'CLIENT_DELIVERED',package_row.id::text,package_row.approved_sha256);
   -- The immutable receipt, not the first evaluation, dates this event.
   update private.admin_alert_issues set version_at=least(version_at,package_row.confirmed_at) where id=k;
   active_keys:=array_append(active_keys,k::text);
 end loop;
 update private.admin_alert_issues i set resolved_at=clock_timestamp()
 where i.work_order_id=w.id and i.organization_id=p_org and i.resolved_at is null
   and not (i.id::text=any(active_keys))
   and i.alert_type<>'APP_OR_SYNC_PROBLEM';
end;$reconcile$;

revoke all on function private.admin_alert_reconcile_internal(uuid,uuid) from public,anon,authenticated,service_role;
create or replace function private.admin_alert_reconcile_wo(p_wo uuid,p_org uuid)
returns void language plpgsql security definer set search_path='' as $reconcile$
begin
 if p_org is null or p_wo is null or
   ((auth.jwt()->>'role') is distinct from 'service_role' and not private.can_work_order(p_wo))
 then raise exception 'Current scoped alert work required' using errcode='42501';end if;
 perform private.admin_alert_reconcile_internal(p_wo,p_org);
end;$reconcile$;

create or replace function private.admin_alert_list(p_limit integer default 25,
 p_after_created timestamptz default null,p_after_issue uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $list$
declare org uuid; rowrecord record; alerts jsonb; more boolean; has_next boolean;
begin
 if p_limit not in (25,50) or
  ((p_after_created is null) is distinct from (p_after_issue is null)) then
   raise exception 'Bounded alert page cursor required' using errcode='22023';end if;
 org:=private.admin_alert_current_org();
 for rowrecord in select w.id from public.work_orders w
   where w.organization_id=org and private.can_work_order(w.id)
   order by w.updated_at desc,w.id desc limit 50
 loop
   perform private.admin_alert_reconcile_wo(rowrecord.id,org);
 end loop;
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',i.id,'type',i.alert_type,'work_order_id',i.work_order_id,
   'run_id',i.run_id,'first_at',i.first_at,'last_at',i.last_at,
   'version_key',i.version_key,
   'receipt_revision',rec.revision,
   'acknowledged',coalesce(rec.acknowledged_at is not null and
      rec.version_key=i.version_key,false),
   'snoozed_until',case when rec.version_key=i.version_key
     then rec.snoozed_until else null end,
   'current',i.resolved_at is null)
   order by i.first_at desc,i.id desc)
     filter(where i.id is not null),'[]'::jsonb) into alerts
 from (select i.* from private.admin_alert_issues i
   left join private.admin_alert_receipts rec on rec.issue_id=i.id
     and rec.user_id=auth.uid() and rec.organization_id=org
   left join private.admin_alert_settings prefs on prefs.user_id=auth.uid()
     and prefs.organization_id=org and prefs.alert_type=i.alert_type
   where i.organization_id=org and private.can_work_order(i.work_order_id)
     and (p_after_created is null or i.first_at<p_after_created or
       (i.first_at=p_after_created and i.id<p_after_issue))
     and coalesce(prefs.dashboard_enabled,true) and i.resolved_at is null
     and (i.alert_type<>'ACCEPT_REMINDER' or exists(
       select 1 from public.work_order_assignments assign
       where assign.run_id=i.run_id and assign.assignment_ended_at is null
         and assign.acknowledgment_received_at is null
         and assign.assignment_started_at<=clock_timestamp()-
           make_interval(mins=>coalesce(prefs.reminder_minutes,1440))))
     and not (i.alert_type='CLIENT_DELIVERED'
       and rec.acknowledged_at is not null and rec.version_key=i.version_key)
   order by i.first_at desc,i.id desc limit (p_limit+1)) i
 left join private.admin_alert_receipts rec on rec.issue_id=i.id
   and rec.user_id=auth.uid() and rec.organization_id=org;
 has_next:=jsonb_array_length(alerts)>p_limit;
 if has_next then alerts:=alerts-p_limit;end if;
 select (count(*)>50) into more from public.work_orders w
    where w.organization_id=org and private.can_work_order(w.id);
 return jsonb_build_object('organization_id',org,'alerts',alerts,
   'bounded_evaluation_jobs',50,'has_more_unverified',more,
   'evaluation_scope','MOST_RECENT_50_SCOPED_WORK_ORDERS',
   'next_cursor',case when has_next then
       jsonb_build_object('at',alerts->(p_limit-1)->>'first_at',
       'issue_id',alerts->(p_limit-1)->>'id') else null end);
end;$list$;
-- The lock screen supplies only an opaque issue ID. Recheck live work
-- authorization here, then let the existing job workspace reauthorize the job.
create function private.admin_alert_target(p_issue uuid)
returns jsonb language plpgsql security definer set search_path='' as $target$
declare org uuid; wo uuid;
begin
 org:=private.admin_alert_current_org();
 select i.work_order_id into wo from private.admin_alert_issues i
  where i.id=p_issue and i.organization_id=org and private.can_work_order(i.work_order_id);
 if wo is null then return jsonb_build_object('organization_id',org);end if;
 perform private.admin_alert_reconcile_wo(wo,org);
 if not exists(select 1 from private.admin_alert_issues i
  where i.id=p_issue and i.organization_id=org and i.resolved_at is null
   and private.can_work_order(i.work_order_id))
 then return jsonb_build_object('organization_id',org);end if;
 return jsonb_build_object('organization_id',org,'work_order_id',wo);
end;$target$;
create function public.admin_alert_target(p_issue uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select private.admin_alert_target(p_issue)
$$;
revoke all on function private.admin_alert_target(uuid),public.admin_alert_target(uuid)
 from public,anon,authenticated,service_role;
grant execute on function private.admin_alert_target(uuid),public.admin_alert_target(uuid) to authenticated;

create function private.admin_alert_enqueue(p_work uuid,p_after uuid,p_until uuid)
returns integer language plpgsql security definer set search_path='' as $enqueue$
declare produced int;
begin
 insert into private.admin_notification_outbox(issue_id,user_id,organization_id,
   device_id,version_key)
 select distinct issue.id,sub.user_id,issue.organization_id,sub.device_id,issue.version_key
 from private.admin_alert_issues issue
 join private.admin_push_subscriptions sub
  on sub.organization_id=issue.organization_id and sub.enabled
    and sub.created_at<=issue.version_at
 join private.admin_push_runtime runtime
  on runtime.organization_id=issue.organization_id and runtime.worker_ready
    and runtime.operator_verified
 left join private.admin_alert_settings pref
  on pref.organization_id=sub.organization_id and pref.user_id=sub.user_id
   and pref.alert_type=issue.alert_type
 left join private.admin_alert_receipts rec
  on rec.issue_id=issue.id and rec.user_id=sub.user_id
 where issue.resolved_at is null
   and (p_work is null or issue.work_order_id=p_work)
   and (p_after is null or issue.work_order_id>p_after)
   and (p_until is null or issue.work_order_id<=p_until)
   and case sub.device_class when 'PHONE' then coalesce(pref.phone_enabled,false)
     else coalesce(pref.computer_enabled,false) end
   and (rec.issue_id is null or rec.version_key<>issue.version_key
     or (rec.acknowledged_at is null and
       (rec.snoozed_until is null or rec.snoozed_until<=clock_timestamp())))
   and (issue.alert_type<>'ACCEPT_REMINDER' or exists(
     select 1 from public.work_order_assignments assign
     where assign.run_id=issue.run_id and assign.assignment_ended_at is null
       and assign.acknowledgment_received_at is null
       and assign.assignment_started_at<=clock_timestamp()-
          make_interval(mins=>coalesce(pref.reminder_minutes,1440))))
   and private.service_admin_alert_user_scope(sub.user_id,issue.work_order_id)
 on conflict(issue_id,user_id,device_id,version_key) do nothing;
 get diagnostics produced=row_count;
 return produced;
end;$enqueue$;
revoke all on function private.admin_alert_enqueue(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create or replace function private.service_prepare_admin_push(p_after uuid,p_limit integer)
returns jsonb language plpgsql security definer set search_path=''
set lock_timeout='5s' as $prepare$
declare w record; next_cursor uuid; processed int:=0; produced int:=0;
begin
 if (auth.jwt()->>'role') is distinct from 'service_role' or p_limit not between 1 and 50
 then raise exception 'Trusted bounded evaluator required' using errcode='42501';end if;
 for w in select x.id,x.organization_id from public.work_orders x
   where p_after is null or x.id>p_after order by x.id limit p_limit
 loop
   next_cursor:=w.id;processed:=processed+1;
   perform private.admin_alert_reconcile_wo(w.id,w.organization_id);
 end loop;
 produced:=private.admin_alert_enqueue(null,p_after,next_cursor);
 return jsonb_build_object('processed_work_orders',processed,'new_jobs',produced,
    'next_cursor',case when processed=p_limit then next_cursor else null end);
end;$prepare$;

-- Preserve the action engines and immutable accepted-action ledger. Only a
-- server-returned, reviewable conflict for an exact actor-owned assignment is
-- an incident; client outages and rejected authentication are not incidents.
create function private.admin_alert_field_action_result(p_wo uuid,p_run uuid,p_instance uuid,
 p_kind text,p_result jsonb,p_replayed boolean)
returns void language plpgsql security definer set search_path='' as $result$
declare org uuid; discriminator text; v_issue_key text; k uuid;
begin
 if p_kind not in ('START','COMPLETE') then return;end if;
 select w.organization_id into org from public.work_orders w
 join public.work_order_runs r on r.work_order_id=w.id
 join public.work_order_assignments a on a.run_id=r.id
 where w.id=p_wo and r.id=p_run and a.id=p_instance
  and a.assigned_user_id=auth.uid() and a.organization_id=w.organization_id;
 if org is null then return;end if;
 discriminator:=p_instance::text||':'||p_kind;
 if p_result->>'outcome'='CONFLICT' and p_result->>'reason' in
   ('ASSIGNMENT_UNAVAILABLE','RUN_CHANGED','CANCELLED','ASSIGNMENT_CHANGED',
    'CLOCK_REVIEW','STATE_CHANGED','FINISH_BEFORE_START','REQUIREMENTS_CHANGED',
    'PHOTO_SET_REQUIRED','FINISH_BEFORE_PHOTO','UPDATE_REQUIRED') then
   k:=private.admin_alert_sync_fact(p_wo,p_run,'APP_OR_SYNC_PROBLEM',discriminator,(p_result->>'reason')||':'||(p_result->>'action_id'));
   perform private.admin_alert_enqueue(p_wo,null,null);
 elsif not p_replayed and p_result->>'outcome' in ('APPLIED','ALREADY_APPLIED') then
   v_issue_key:=encode(sha256(convert_to(org::text||':'||p_wo::text||':APP_OR_SYNC_PROBLEM:'||discriminator,'UTF8')),'hex');
   update private.admin_alert_issues i set resolved_at=clock_timestamp()
    where i.organization_id=org and i.issue_key=v_issue_key and i.resolved_at is null;
 end if;
 exception when others then
  -- An optional alert must never reject the authoritative field action.
  raise log 'Field action alert reconciliation deferred';
end;$result$;
revoke all on function private.admin_alert_field_action_result(uuid,uuid,uuid,text,jsonb,boolean)
 from public,anon,authenticated,service_role;

create or replace function private.accept_field_action(p_action_id uuid,p_work_order_id uuid,
 p_run_id uuid,p_assignment_instance_id uuid,p_action_kind text,p_event_time text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare result jsonb; replayed boolean;
begin
 perform private.guard_legacy_work_order(p_work_order_id,'CONTRACTOR');
 select exists(select 1 from public.field_actions where action_id=p_action_id) into replayed;
 result:=private.accept_field_action_phase4_engine(p_action_id,p_work_order_id,p_run_id,p_assignment_instance_id,p_action_kind,p_event_time);
 perform private.admin_alert_field_action_result(p_work_order_id,p_run_id,p_assignment_instance_id,p_action_kind,result,replayed);
 return result;
end;$$;

create or replace function private.accept_field_action_v4(p_action_id uuid,p_work_order_id uuid,
 p_run_id uuid,p_assignment_instance_id uuid,p_action_kind text,p_event_time text,
 p_requirement_revision uuid,p_finish_set_id uuid,p_finish_digest text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare result jsonb; replayed boolean;
begin
 perform private.guard_legacy_work_order(p_work_order_id,'CONTRACTOR');
 select exists(select 1 from public.field_actions where action_id=p_action_id) into replayed;
 result:=private.accept_field_action_v4_phase4_engine(p_action_id,p_work_order_id,p_run_id,p_assignment_instance_id,p_action_kind,p_event_time,p_requirement_revision,p_finish_set_id,p_finish_digest);
 perform private.admin_alert_field_action_result(p_work_order_id,p_run_id,p_assignment_instance_id,p_action_kind,result,replayed);
 return result;
end;$$;

-- End-of-transaction evaluation observes the authoritative related rows,
-- not intermediate dispatch/receipt states. Existing scheduled evaluation
-- remains the recovery path if notification processing fails.
create function private.admin_alert_work_fact_changed() returns trigger
language plpgsql security definer set search_path='' as $changed$
declare wo uuid; org uuid;
begin
 if tg_table_name='work_orders' then wo:=new.id;
 elsif tg_table_name='work_order_assignments' then
   select r.work_order_id into wo from public.work_order_runs r where r.id=new.run_id;
 elsif tg_table_name='client_delivery_final_receipts' then
   select p.work_order_id into wo from private.client_packages p where p.id=new.package_id;
 else wo:=new.work_order_id;
 end if;
 select w.organization_id into org from public.work_orders w where w.id=wo;
 if org is not null then
   perform private.admin_alert_reconcile_internal(wo,org);
   perform private.admin_alert_enqueue(wo,null,null);
 end if;
 return null;
 exception when others then raise log 'Notification evaluation deferred to scheduled worker';return null;
end;$changed$;
revoke all on function private.admin_alert_work_fact_changed() from public,anon,authenticated,service_role;
create constraint trigger phase_6e_work_event after insert or update on public.work_orders
 deferrable initially deferred for each row execute function private.admin_alert_work_fact_changed();
create constraint trigger phase_6e_assignment_event after insert or update on public.work_order_assignments
 deferrable initially deferred for each row execute function private.admin_alert_work_fact_changed();
create constraint trigger phase_6e_receipt_event after update on private.photo_transfers
 deferrable initially deferred for each row when (old.state is distinct from new.state or old.upload_progress_at is distinct from new.upload_progress_at)
 execute function private.admin_alert_work_fact_changed();
create constraint trigger phase_6e_package_event after insert or update on private.client_packages
 deferrable initially deferred for each row execute function private.admin_alert_work_fact_changed();
create constraint trigger phase_6e_delivery_event after insert on private.client_delivery_final_receipts
 deferrable initially deferred for each row execute function private.admin_alert_work_fact_changed();
