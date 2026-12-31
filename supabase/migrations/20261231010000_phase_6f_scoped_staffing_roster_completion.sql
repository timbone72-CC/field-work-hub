-- 6F-T03: complete approved scoped staffing and reviewed roster/office handoff.
-- All authority remains server-owned; no existing work, photo, run or receipt is
-- rewritten by a roster change. Existing idle client signatures remain valid.
create function private.contractor_recruiter_org() returns uuid
language plpgsql stable security definer set search_path='' as $$
declare org uuid:=nullif(auth.jwt()->'app_metadata'->>'organization_id','')::uuid;
begin
 if org is null or not coalesce(private.current_operational_identity(org),false)
   or not exists(select 1 from public.admin_teams t
      where t.organization_id=org and t.active
        and private.has_team_capability(org,t.id,'INVITE_CONTRACTOR')) then
   raise exception 'Current Contractor recruitment authority required' using errcode='42501';
 end if;
 return org;
end;$$;
revoke all on function private.contractor_recruiter_org() from public,anon,authenticated;

create or replace function private.admin_reserve_contractor_invitation_legacy_engine(
  p_email text,
  p_display_name text
)
returns table (
  invitation_id uuid,
  email text,
  display_name text,
  status text,
  organization_id uuid,
  seat_limit integer,
  used_seats integer,
  available_seats integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := nullif(auth.jwt() -> 'app_metadata' ->> 'organization_id', '')::uuid;
  v_role text := auth.jwt() -> 'app_metadata' ->> 'role';
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := btrim(coalesce(p_display_name, ''));
  v_limit integer;
  v_active integer;
  v_pending integer;
  v_row public.contractor_invitations%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_role not in ('ADMIN','SUPERVISOR') or v_org is null then
    raise exception 'Admin permission required' using errcode = '42501';
  end if;

  if char_length(v_name) < 1 or char_length(v_name) > 200 then
    raise exception 'Contractor name is required and must be 200 characters or fewer' using errcode = '22023';
  end if;

  if char_length(v_email) < 3
     or char_length(v_email) > 320
     or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'A valid contractor email is required' using errcode = '22023';
  end if;

  select o.contractor_seat_limit
    into v_limit
  from public.organizations o
  where o.id = v_org
  for update;

  if v_limit is null then
    raise exception 'Organization not available' using errcode = '42501';
  end if;

  if exists (
    select 1
    from auth.users u
    where u.deleted_at is null
      and lower(u.email) = v_email
  ) then
    raise exception 'That email already belongs to a Team Auth user' using errcode = '23505';
  end if;

  if exists (
    select 1
    from public.contractor_invitations ci
    where ci.organization_id = v_org
      and ci.email = v_email
      and ci.status in ('RESERVED', 'SENT', 'PROBLEM', 'CANCELLING')
  ) then
    raise exception 'A live invitation already exists for that email' using errcode = '23505';
  end if;

  select count(*)::integer
    into v_active
  from auth.users u
  where private.is_assignable_contractor(u.id, v_org);

  select count(*)::integer
    into v_pending
  from public.contractor_invitations ci
  where ci.organization_id = v_org
    and ci.status in ('RESERVED', 'SENT', 'PROBLEM', 'CANCELLING');

  if v_active + v_pending >= v_limit then
    raise exception 'No Contractor seat is available' using errcode = '22023';
  end if;

  insert into public.contractor_invitations (
    organization_id,
    email,
    display_name,
    status,
    created_by
  ) values (
    v_org,
    v_email,
    v_name,
    'RESERVED',
    v_uid
  )
  returning * into v_row;

  return query
  select
    v_row.id,
    v_row.email,
    v_row.display_name,
    v_row.status,
    v_row.organization_id,
    v_limit,
    v_active + v_pending + 1,
    greatest(v_limit - v_active - v_pending - 1, 0);
exception
  when unique_violation then
    raise exception 'A live invitation already exists for that email' using errcode = '23505';
end;
$$;

create or replace function private.admin_get_contractor_seat_summary_legacy_engine()
returns table (
  seat_limit integer,
  active_contractors integer,
  pending_invitations integer,
  used_seats integer,
  available_seats integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := nullif(auth.jwt() -> 'app_metadata' ->> 'organization_id', '')::uuid;
  v_role text := auth.jwt() -> 'app_metadata' ->> 'role';
  v_limit integer;
  v_active integer;
  v_pending integer;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_role not in ('ADMIN','SUPERVISOR') or v_org is null then
    raise exception 'Admin permission required' using errcode = '42501';
  end if;

  select o.contractor_seat_limit
    into v_limit
  from public.organizations o
  where o.id = v_org;

  if v_limit is null then
    raise exception 'Organization not available' using errcode = '42501';
  end if;

  select count(*)::integer
    into v_active
  from auth.users u
  where private.is_assignable_contractor(u.id, v_org);

  select count(*)::integer
    into v_pending
  from public.contractor_invitations ci
  where ci.organization_id = v_org
    and ci.status in ('RESERVED', 'SENT', 'PROBLEM', 'CANCELLING');

  return query
  select
    v_limit,
    v_active,
    v_pending,
    v_active + v_pending,
    greatest(v_limit - v_active - v_pending, 0);
end;
$$;

create or replace function private.admin_list_pending_contractor_invitations_legacy_engine()
returns table (
  invitation_id uuid,
  email text,
  display_name text,
  status text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := nullif(auth.jwt() -> 'app_metadata' ->> 'organization_id', '')::uuid;
  v_role text := auth.jwt() -> 'app_metadata' ->> 'role';
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_role not in ('ADMIN','SUPERVISOR') or v_org is null then
    raise exception 'Admin permission required' using errcode = '42501';
  end if;

  return query
  select ci.id, ci.email, ci.display_name, ci.status, ci.created_at
  from public.contractor_invitations ci
  where ci.organization_id = v_org
    and ci.status in ('RESERVED', 'SENT', 'PROBLEM', 'CANCELLING')
  order by ci.created_at desc;
end;
$$;

create or replace function private.admin_begin_contractor_invitation_cancel_legacy_engine(
  p_invitation_id uuid
)
returns table (
  invitation_id uuid,
  email text,
  display_name text,
  status text,
  auth_user_id uuid,
  organization_id uuid
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := nullif(auth.jwt() -> 'app_metadata' ->> 'organization_id', '')::uuid;
  v_role text := auth.jwt() -> 'app_metadata' ->> 'role';
  v_row public.contractor_invitations%rowtype;
  v_user auth.users%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_role not in ('ADMIN','SUPERVISOR') or v_org is null then
    raise exception 'Admin permission required' using errcode = '42501';
  end if;

  select * into v_row
  from public.contractor_invitations ci
  where ci.id = p_invitation_id
  for update;

  if not found or v_row.organization_id is distinct from v_org then
    raise exception 'Invitation not available to this Admin' using errcode = '42501';
  end if;

  if v_row.status not in ('RESERVED', 'SENT', 'PROBLEM') then
    raise exception 'Only a pending unaccepted invitation can be cancelled' using errcode = '22023';
  end if;

  if v_row.auth_user_id is not null then
    select * into v_user
    from auth.users u
    where u.id = v_row.auth_user_id
      and u.deleted_at is null;

    if not found then
      raise exception 'Invitation Auth identity is missing and requires reconciliation' using errcode = '42501';
    end if;

    if lower(coalesce(v_user.email, '')) <> v_row.email
       or v_user.email_confirmed_at is not null
       or v_user.last_sign_in_at is not null
       or v_user.raw_app_meta_data ->> 'role' <> 'CONTRACTOR'
       or v_user.raw_app_meta_data ->> 'organization_id' <> v_org::text
       or v_user.raw_user_meta_data ->> 'team_invitation_id' <> v_row.id::text then
      raise exception 'This invitation can no longer be safely cancelled as an unused account' using errcode = '42501';
    end if;

    if exists (
      select 1
      from public.work_orders w
      where w.assigned_user_id = v_row.auth_user_id
         or w.pending_assignee_user_id = v_row.auth_user_id
    ) then
      raise exception 'This Contractor identity is referenced by a work order and cannot be deleted' using errcode = '42501';
    end if;
  end if;

  update public.contractor_invitations
     set status = 'CANCELLING',
         cancel_requested_by = v_uid,
         cancel_requested_at = now(),
         cancel_target_auth_user_id = v_row.auth_user_id,
         updated_at = now()
   where id = v_row.id
   returning * into v_row;

  return query
  select v_row.id, v_row.email, v_row.display_name, v_row.status, v_row.auth_user_id, v_row.organization_id;
end;
$$;

create or replace function private.admin_reserve_contractor_invitation_for_team(p_team uuid,p_email text,p_display_name text)
returns table(invitation_id uuid,email text,display_name text,status text,organization_id uuid,seat_limit integer,used_seats integer,available_seats integer)
language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare org uuid; result record;
begin
 perform private.lock_account_lifecycle();
 org:=private.contractor_recruiter_org();
 if not private.has_team_capability(org,p_team,'INVITE_CONTRACTOR') then
  raise exception 'Recruitment team unavailable' using errcode='42501';end if;
 select * into result from private.admin_reserve_contractor_invitation_legacy_engine(p_email,p_display_name);
 update public.contractor_invitations i set team_id=p_team
   where i.id=result.invitation_id and i.organization_id=org and i.team_id is null;
 if not found then raise exception 'Reserved invitation team binding failed' using errcode='40001';end if;
 return query select result.invitation_id::uuid,result.email::text,result.display_name::text,result.status::text,
  result.organization_id::uuid,result.seat_limit::integer,result.used_seats::integer,result.available_seats::integer;
end; $$;

create or replace function private.admin_get_contractor_seat_summary()
returns table(seat_limit integer,active_contractors integer,pending_invitations integer,used_seats integer,available_seats integer)
language plpgsql security definer set search_path='' as $$
declare org uuid;
begin
 org:=private.contractor_recruiter_org();
 if not exists(select 1 from public.admin_teams t where t.organization_id=org and private.has_team_capability(org,t.id,'INVITE_CONTRACTOR')) then
  raise exception 'Current recruitment authority required' using errcode='42501';end if;
 return query select * from private.admin_get_contractor_seat_summary_legacy_engine();
end; $$;

create or replace function private.admin_list_pending_contractor_invitations()
returns table(invitation_id uuid,email text,display_name text,status text,created_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare org uuid;
begin
 org:=private.contractor_recruiter_org();
 if not exists(select 1 from public.admin_teams t where t.organization_id=org and private.has_team_capability(org,t.id,'INVITE_CONTRACTOR')) then
  raise exception 'Current recruitment authority required' using errcode='42501';end if;
 return query select e.invitation_id,e.email,e.display_name,e.status,e.created_at
  from private.admin_list_pending_contractor_invitations_legacy_engine() e join public.contractor_invitations i on i.id=e.invitation_id
  where i.organization_id=org and private.has_team_capability(org,i.team_id,'INVITE_CONTRACTOR');
end; $$;

create or replace function private.admin_begin_contractor_invitation_cancel(p_invitation_id uuid)
returns table(invitation_id uuid,email text,display_name text,status text,auth_user_id uuid,organization_id uuid)
language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare org uuid; team uuid;
begin
 perform private.lock_account_lifecycle(); org:=private.contractor_recruiter_org();
 select i.team_id into team from public.contractor_invitations i where i.id=p_invitation_id and i.organization_id=org for update;
 if team is null or not private.has_team_capability(org,team,'INVITE_CONTRACTOR') then
  raise exception 'Invitation unavailable in current Admin scope' using errcode='42501';end if;
 return query select * from private.admin_begin_contractor_invitation_cancel_legacy_engine(p_invitation_id);
end; $$;

create function public.office_manageable_people_list(
 p_org uuid,p_environment text,p_after uuid default null,p_limit integer default 50)
returns table(user_id uuid,account_email text,work_role text,work_active boolean,
 access_revision uuid,identity_ready boolean,can_restore boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if p_org is null or not coalesce(p_environment in ('TEST','PRODUCTION'),false)
   or p_limit is null or p_limit not between 1 and 50
   or not coalesce(private.current_operational_identity(p_org),false)
   or private.current_work_role(p_org) not in ('ADMIN','SUPERVISOR')
   or not exists(select 1 from public.admin_teams t
     where t.organization_id=p_org and t.active
       and private.has_team_capability(p_org,t.id,'MANAGE_CONTRACTOR')) then
   raise exception 'Scoped account management required' using errcode='42501';
 end if;
 return query select a.user_id,u.email::text,a.work_role,
     (a.active and a.disabled_at is null),a.revision,
     private.account_identity_ready(a.organization_id,a.user_id,a.work_role),
     (a.suspension_authority is distinct from 'OWNER')
   from private.account_work_access a join auth.users u on u.id=a.user_id
   where a.organization_id=p_org and a.user_id<>auth.uid()
     and a.work_role in ('ADMIN','CONTRACTOR')
     and (p_after is null or a.user_id>p_after)
     and private.account_access_authority(p_org,a.user_id,a.work_role,p_environment)='MANAGER'
   order by a.user_id limit p_limit;
end;$$;
revoke all on function public.office_manageable_people_list(uuid,text,uuid,integer) from public,anon;
grant execute on function public.office_manageable_people_list(uuid,text,uuid,integer) to authenticated;

alter table private.contractor_roster_actions
 add column retained_assignment_ids uuid[] not null default '{}'::uuid[],
 add column review_fingerprint text;
alter table private.contractor_roster_actions add constraint roster_review_fingerprint
 check ((review_fingerprint is null and cardinality(retained_assignment_ids)=0)
   or (action_kind='TRANSFER' and review_fingerprint ~ '^[a-f0-9]{64}$'));

create function private.roster_retained_original_assignment(p_user uuid,p_work_order uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
   select 1 from public.work_orders w
   join public.work_order_assignments a on a.run_id=w.current_run_id
     and a.assigned_user_id=p_user
   join private.contractor_roster_actions h on h.organization_id=w.organization_id
     and h.user_id=p_user and h.old_team_id=w.responsible_team_id
     and a.id=any(h.retained_assignment_ids)
   where w.id=p_work_order and w.assigned_user_id=p_user
     and ((w.field_status in ('ASSIGNED','IN_PROGRESS') and a.assignment_ended_at is null)
       or (w.field_status='FIELD_COMPLETE' and a.end_reason='FIELD_COMPLETE')))
$$;
revoke all on function private.roster_retained_original_assignment(uuid,uuid) from public,anon,authenticated;

create or replace function private.active_team_handoff_original_assignment(p_user uuid,p_work_order uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select private.roster_retained_original_assignment(p_user,p_work_order) or exists(select 1 from public.work_orders w
   join private.work_order_team_handoff_actions h
     on h.work_order_id=w.id and h.organization_id=w.organization_id
   join public.work_order_assignments a on a.id=h.original_assignment_id
   where w.id=p_work_order and w.assigned_user_id=p_user
     and h.handoff_kind='IN_PROGRESS' and h.original_assignee_id=p_user
     and h.original_run_id=w.current_run_id and a.run_id=w.current_run_id
     and a.assigned_user_id=p_user
     and w.field_status in ('IN_PROGRESS','FIELD_COMPLETE')
     and (w.field_status='IN_PROGRESS' and a.assignment_ended_at is null
       or w.field_status='FIELD_COMPLETE' and a.end_reason='FIELD_COMPLETE'))
$$;

-- Reviewed roster-only transfer: retain only exact current assignments in
-- their existing responsible team. Pending/stale reassignment must reconcile
-- first. The preview hashes live work and photo facts under the existing lock.
create function public.review_contractor_roster_transfer(
 p_org uuid,p_user uuid,p_team uuid,p_expected_revision uuid,p_environment text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare m private.contractor_team_memberships%rowtype; a private.account_work_access%rowtype;
 source_team public.admin_teams%rowtype; target_team public.admin_teams%rowtype;
 retained uuid[]; facts jsonb; n bigint; photo_count bigint;
begin
 if p_org is null or p_user is null or p_team is null or
    not coalesce(p_environment in ('TEST','PRODUCTION'),false)
    or not private.current_identity_valid() or auth.uid()=p_user then
   raise exception 'Verified separate staffing manager required' using errcode='42501';
 end if;
 perform private.lock_account_lifecycle();
 select * into m from private.contractor_team_memberships
   where organization_id=p_org and user_id=p_user and active;
 if not found or m.revision is distinct from p_expected_revision or m.team_id=p_team then
   raise exception 'Roster revision changed; refresh before moving' using errcode='40001';
 end if;
 if not ((private.has_team_capability(p_org,m.team_id,'TRANSFER_CONTRACTOR')
       and private.has_team_capability(p_org,p_team,'TRANSFER_CONTRACTOR'))
   or (private.is_current_platform_owner(p_environment)
       and exists(select 1 from private.org_office_allowances o where o.organization_id=p_org))) then
   raise exception 'Tier 3 or Product Owner transfer authority required' using errcode='42501';
 end if;
 select * into a from private.account_work_access where organization_id=p_org and user_id=p_user;
 if not found or a.work_role<>'CONTRACTOR' or not a.active or a.disabled_at is not null
   or a.suspension_authority is not null or not private.account_identity_ready(p_org,p_user,'CONTRACTOR') then
   raise exception 'Active verified Contractor required' using errcode='42501';
 end if;
 select * into source_team from public.admin_teams where id=m.team_id and organization_id=p_org and active;
 select * into target_team from public.admin_teams where id=p_team and organization_id=p_org and active;
 if source_team.id is null or target_team.id is null then
   raise exception 'Active same-organization teams required' using errcode='42501';
 end if;
 lock table public.work_orders,public.work_order_runs,public.work_order_assignments,
   public.photos in share mode;
 if exists(select 1 from public.work_orders w where w.organization_id=p_org
    and w.field_status not in ('FIELD_COMPLETE','CANCELLED')
    and (w.pending_assignee_user_id=p_user or
      (w.assigned_user_id=p_user and w.pending_assignee_user_id is not null))) then
   raise exception 'Resolve the exact pending reassignment before roster transfer' using errcode='40001';
 end if;
 if exists(select 1 from public.work_orders w where w.organization_id=p_org
   and w.assigned_user_id=p_user and w.field_status in ('ASSIGNED','IN_PROGRESS')
   and (w.responsible_team_id is null
     or (w.responsible_team_id<>m.team_id and not private.active_team_handoff_original_assignment(p_user,w.id))
     or (select count(*) from public.work_order_assignments x where x.run_id=w.current_run_id
        and x.assigned_user_id=p_user and x.assignment_ended_at is null)<>1))
   or exists(select 1 from public.work_order_assignments x join public.work_orders w on w.current_run_id=x.run_id
     where w.organization_id=p_org and x.assigned_user_id=p_user and x.assignment_ended_at is null
       and w.field_status not in ('FIELD_COMPLETE','CANCELLED') and w.assigned_user_id is distinct from p_user) then
   raise exception 'Resolve inconsistent active assignment before roster transfer' using errcode='40001';
 end if;
 select coalesce(array_agg(x.id order by x.id) filter(where w.responsible_team_id=m.team_id),'{}'::uuid[]),
   count(*),coalesce(jsonb_agg(jsonb_build_array(to_jsonb(w),to_jsonb(x)) order by x.id),'[]'::jsonb)
 into retained,n,facts from public.work_orders w join public.work_order_assignments x
    on x.run_id=w.current_run_id and x.assigned_user_id=p_user and x.assignment_ended_at is null
 where w.organization_id=p_org and w.assigned_user_id=p_user and w.field_status in ('ASSIGNED','IN_PROGRESS');
 select count(*) into photo_count from public.photos p join public.work_orders w on w.id=p.work_order_id
   where w.organization_id=p_org and p.captured_by=p_user;
 return jsonb_build_object('organization_id',p_org,'user_id',p_user,'old_team_id',m.team_id,
   'new_team_id',p_team,'old_team_name',source_team.name,'new_team_name',target_team.name,
   'active_assignments',n,'protected_photo_count',photo_count,
   'retained_assignment_ids',retained,
   'review_fingerprint',encode(sha256(convert_to(jsonb_build_array(auth.uid(),p_environment,
     to_jsonb(m),to_jsonb(a),source_team.revision,target_team.revision,facts,photo_count)::text,'UTF8')),'hex'));
end;$$;
revoke all on function public.review_contractor_roster_transfer(uuid,uuid,uuid,uuid,text) from public,anon;
grant execute on function public.review_contractor_roster_transfer(uuid,uuid,uuid,uuid,text) to authenticated;

create or replace function private.manage_contractor_roster(
 p_action uuid,p_org uuid,p_user uuid,p_team uuid,p_expected_revision uuid,
 p_reason text,p_environment text,p_review_fingerprint text
) returns jsonb
language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare
 prior private.contractor_roster_actions%rowtype;
 membership private.contractor_team_memberships%rowtype;
 access_row private.account_work_access%rowtype;
 previous_team uuid;
 kind text;
 next_revision uuid:=gen_random_uuid();
 limit_value integer;
 used_count integer;
 pending_count integer;
 result jsonb; reviewed jsonb; retained uuid[]:='{}'::uuid[];
begin
 if p_action is null or p_org is null or p_user is null or p_team is null
  or p_environment is null or p_environment not in ('TEST','PRODUCTION')
  or p_reason is null or char_length(btrim(p_reason)) not between 1 and 1000
 then raise exception 'Explicit roster move inputs required' using errcode='22023';end if;
 if not private.current_identity_valid() or auth.uid()=p_user then
   raise exception 'Verified separate staffing manager required' using errcode='42501';end if;
 perform private.lock_account_lifecycle();
 if not private.current_identity_valid() then
   raise exception 'Staffing session changed' using errcode='42501';end if;
 select * into prior from private.contractor_roster_actions a where a.action_id=p_action;
 if found then
   if row(prior.organization_id,prior.user_id,prior.actor_id,prior.new_team_id,
        prior.expected_revision,prior.reason,prior.environment,prior.review_fingerprint)
     is distinct from row(p_org,p_user,auth.uid(),p_team,p_expected_revision,
        btrim(p_reason),p_environment,p_review_fingerprint)
   then raise exception 'Roster action UUID reused with changed inputs' using errcode='22023';end if;
   -- A replay returns the original immutable receipt, not renewed staffing
   -- authority. Do not disclose even that scoped receipt to a manager whose
   -- work entitlement, team grant or Owner capability was later removed.
   if prior.action_kind='PLACE' then
     if not (private.has_team_capability(p_org,p_team,'PLACE_UNASSIGNED_CONTRACTOR')
       or (private.is_current_platform_owner(p_environment)
         and exists(select 1 from private.org_office_allowances o
           where o.organization_id=p_org))) then
       raise exception 'Current placement authority required for roster replay'
         using errcode='42501';
     end if;
   elsif not ((private.has_team_capability(p_org,prior.old_team_id,'TRANSFER_CONTRACTOR')
       and private.has_team_capability(p_org,p_team,'TRANSFER_CONTRACTOR'))
     or (private.is_current_platform_owner(p_environment)
       and exists(select 1 from private.org_office_allowances o
         where o.organization_id=p_org))) then
     raise exception 'Current transfer authority required for roster replay'
       using errcode='42501';
   end if;
   return jsonb_build_object('action_id',p_action,'user_id',p_user,
     'old_team_id',prior.old_team_id,'new_team_id',prior.new_team_id,
     'revision',prior.result_revision,'action_kind',prior.action_kind);
 end if;
 select * into access_row from private.account_work_access a
    where a.organization_id=p_org and a.user_id=p_user for update;
 if not found or access_row.work_role<>'CONTRACTOR' or not access_row.active
    or access_row.disabled_at is not null or access_row.suspension_authority is not null
    or not private.account_identity_ready(p_org,p_user,'CONTRACTOR') then
   raise exception 'Active verified Contractor identity required' using errcode='42501';end if;
 if not exists(select 1 from public.admin_teams t
      where t.organization_id=p_org and t.id=p_team and t.active) then
   raise exception 'Active same-organization destination team required' using errcode='42501';end if;
 select * into membership from private.contractor_team_memberships m
    where m.organization_id=p_org and m.user_id=p_user for update;
 previous_team:=case when membership.active then membership.team_id else null end;
 if previous_team is not null and previous_team=p_team then
   raise exception 'Contractor already placed with destination team' using errcode='22023';end if;
 if membership.user_id is null and p_expected_revision is not null
   or membership.user_id is not null and membership.revision is distinct from p_expected_revision then
   raise exception 'Roster revision changed; refresh before moving' using errcode='40001';end if;
 if previous_team is null then
   kind:='PLACE';
   if not private.has_team_capability(p_org,p_team,'PLACE_UNASSIGNED_CONTRACTOR')
      and not (private.is_current_platform_owner(p_environment)
       and exists(select 1 from private.org_office_allowances o where o.organization_id=p_org)) then
     raise exception 'Tier 2 or 3 supervised placement authority required' using errcode='42501';end if;
   -- A Tier 2 manager places a Contractor UNDER an active team Admin,
   -- not into a freshly created but still unmanned placeholder team.
   if not private.has_team_capability(p_org,p_team,'TRANSFER_CONTRACTOR')
     and not private.is_current_platform_owner(p_environment)
     and not exists(select 1 from private.admin_team_memberships m
       join private.account_work_access a on a.organization_id=m.organization_id
         and a.user_id=m.user_id
       where m.organization_id=p_org and m.team_id=p_team and m.active
         and a.work_role='ADMIN' and a.active and a.disabled_at is null
         and a.suspension_authority is null
         and private.account_identity_ready(p_org,a.user_id,'ADMIN')) then
     raise exception 'A verified active team Admin is required for Tier 2 placement'
       using errcode='42501';end if;
 else
   kind:='TRANSFER';
   if not ((private.has_team_capability(p_org,previous_team,'TRANSFER_CONTRACTOR')
         and private.has_team_capability(p_org,p_team,'TRANSFER_CONTRACTOR'))
      or (private.is_current_platform_owner(p_environment)
       and exists(select 1 from private.org_office_allowances o where o.organization_id=p_org))) then
     raise exception 'Tier 3 or Product Owner transfer authority required' using errcode='42501';end if;
 end if;
 -- No unreviewed busy move, no busy Tier 2 placement. The reviewed
 -- transfer uses the same locked roster mutation and immutable receipt.
 if p_review_fingerprint is not null then
   if kind<>'TRANSFER' or p_review_fingerprint !~ '^[0-9a-f]{64}$' then
     raise exception 'Reviewed transfer inputs required' using errcode='22023';
   end if;
   reviewed:=public.review_contractor_roster_transfer(p_org,p_user,p_team,p_expected_revision,p_environment);
   if reviewed->>'review_fingerprint' is distinct from p_review_fingerprint then
     raise exception 'Reviewed assignments changed; refresh before moving' using errcode='40001';
   end if;
   select coalesce(array_agg(x::uuid),'{}') into retained
     from jsonb_array_elements_text(reviewed->'retained_assignment_ids') x;
 else
  lock table public.work_orders,public.work_order_assignments in share mode;
  if exists(select 1 from public.work_orders w
    where w.organization_id=p_org and w.field_status not in ('FIELD_COMPLETE','CANCELLED')
      and (w.assigned_user_id=p_user or w.pending_assignee_user_id=p_user))
   or exists(select 1 from public.work_order_assignments a
       join public.work_orders w on w.current_run_id=a.run_id
       where w.organization_id=p_org and w.field_status not in ('FIELD_COMPLETE','CANCELLED')
         and a.assigned_user_id=p_user and a.assignment_ended_at is null)
 then raise exception 'Contractor has open or pending assignments; reviewed WO handoff required'
   using errcode='42501';end if;
 end if;
 if kind='PLACE' then
   -- Placing an unassigned account consumes a real Contractor seat.
   select o.contractor_seat_limit into limit_value from public.organizations o
       where o.id=p_org for update;
   select count(*) into used_count from private.account_work_access a
       where a.organization_id=p_org and a.work_role='CONTRACTOR' and a.active
         and a.disabled_at is null and private.is_assignable_contractor(a.user_id,p_org);
   select count(*) into pending_count from public.contractor_invitations i
       where i.organization_id=p_org
         and i.status in ('RESERVED','SENT','PROBLEM','CANCELLING');
   if limit_value is null or used_count+pending_count>=limit_value then
      raise exception 'No Contractor seat is available for placement' using errcode='23514';end if;
 end if;
 if membership.user_id is null then
   insert into private.contractor_team_memberships(
     organization_id,user_id,team_id,active,revision)
   values(p_org,p_user,p_team,true,next_revision);
 else
   update private.contractor_team_memberships
     set team_id=p_team,active=true,revision=next_revision
     where organization_id=p_org and user_id=p_user;
 end if;
 -- The same authoritative assignment predicate must recognize the new
 -- roster identity; otherwise roll back placement/transfer without exposure.
 if not private.is_assignable_contractor(p_user,p_org) then
   raise exception 'Contractor cannot be assigned after roster change' using errcode='42501';end if;
 insert into private.contractor_roster_actions(
  action_id,organization_id,user_id,actor_id,old_team_id,new_team_id,
  expected_revision,result_revision,action_kind,reason,environment,retained_assignment_ids,review_fingerprint)
 values(p_action,p_org,p_user,auth.uid(),previous_team,p_team,
   p_expected_revision,next_revision,kind,btrim(p_reason),p_environment,retained,p_review_fingerprint);
 result:=jsonb_build_object('action_id',p_action,'user_id',p_user,
   'old_team_id',previous_team,'new_team_id',p_team,
   'revision',next_revision,'action_kind',kind);
 return result;
end;
$$;

revoke all on function private.manage_contractor_roster(uuid,uuid,uuid,uuid,uuid,text,text,text) from public,anon,authenticated;

create or replace function public.manage_idle_contractor_roster(
 p_action uuid,p_org uuid,p_user uuid,p_team uuid,p_expected_revision uuid,p_reason text,p_environment text)
returns jsonb language sql security definer set search_path='' as $$
 select private.manage_contractor_roster(p_action,p_org,p_user,p_team,p_expected_revision,p_reason,p_environment,null)
$$;

create function public.manage_reviewed_contractor_roster(
 p_action uuid,p_org uuid,p_user uuid,p_team uuid,p_expected_revision uuid,
 p_reason text,p_environment text,p_review_fingerprint text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_review_fingerprint is null then raise exception 'Exact review required' using errcode='22023';end if;
 return private.manage_contractor_roster(p_action,p_org,p_user,p_team,p_expected_revision,p_reason,p_environment,p_review_fingerprint);
end;$$;
revoke all on function public.manage_reviewed_contractor_roster(uuid,uuid,uuid,uuid,uuid,text,text,text) from public,anon;
grant execute on function public.manage_reviewed_contractor_roster(uuid,uuid,uuid,uuid,uuid,text,text,text) to authenticated;

create or replace function private.account_access_review_snapshot(p_target uuid,p_active boolean,p_environment text)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare
  a private.account_work_access%rowtype;
  teams uuid[];
  authority text;
  facts jsonb;
  fingerprint text;
  n bigint;
  assigned bigint;
  started bigint;
  finished bigint;
begin
  if p_target is null or p_active is null
    or not coalesce(p_environment in ('TEST','PRODUCTION'),false) then
    raise exception 'Explicit review inputs required' using errcode='22023';
  end if;
  perform private.lock_account_lifecycle();
  if not private.current_identity_valid() then
    raise exception 'Current verified session required' using errcode='42501';
  end if;
  select * into a from private.account_work_access where user_id=p_target;
  if not found then raise exception 'Account review unavailable' using errcode='42501';end if;
  authority:=private.account_access_authority(a.organization_id,p_target,a.work_role,p_environment);
  if authority is null then raise exception 'Account review unavailable' using errcode='42501';end if;
  if a.active=p_active then raise exception 'Requested work access is already current' using errcode='22023';end if;
  if a.work_role='CONTRACTOR' then
    teams:=array_remove(array[private.recorded_contractor_team(p_target,a.organization_id)],null);
  else
    teams:=private.account_removed_teams(p_target,a.organization_id,a.work_role);
  end if;
  if cardinality(teams)=0 then raise exception 'Account scope must be mapped before review' using errcode='42501';end if;
  -- The recovery lock is always first. SHARE prevents job phantoms/edits while
  -- hashing and confirming; no network request is made while these locks exist.
  lock table public.organizations,public.work_orders in share mode;
  select count(*),count(*) filter(where w.field_status='ASSIGNED'),
    count(*) filter(where w.field_status='IN_PROGRESS'),
    count(*) filter(where w.field_status='FIELD_COMPLETE')
    into n,assigned,started,finished
  from public.work_orders w where w.organization_id=a.organization_id
    and w.field_status<>'CANCELLED'
    and ((a.work_role='CONTRACTOR' and w.assigned_user_id=p_target)
      or (a.work_role<>'CONTRACTOR' and w.responsible_team_id=any(teams)));

  -- Conservative organization authority checksum; an unrelated staffing change
  -- may require another review, but can never widen a previously reviewed scope.
  select jsonb_build_object(
    'actor',auth.uid(),'session',auth.jwt()->>'session_id','target',to_jsonb(a),
    'requested_active',p_active,'environment',p_environment,'authority',authority,'teams',teams,
    'team_rows',(select coalesce(jsonb_agg(to_jsonb(t) order by t.id),'[]') from public.admin_teams t where t.organization_id=a.organization_id),
    'access',(select coalesce(jsonb_agg(to_jsonb(x) order by x.user_id),'[]') from private.account_work_access x where x.organization_id=a.organization_id),
    'admins',(select coalesce(jsonb_agg(to_jsonb(x) order by x.user_id,x.team_id),'[]') from private.admin_team_memberships x where x.organization_id=a.organization_id),
    'contractors',(select coalesce(jsonb_agg(to_jsonb(x) order by x.user_id),'[]') from private.contractor_team_memberships x where x.organization_id=a.organization_id),
    'supervisors',(select coalesce(jsonb_agg(to_jsonb(x) order by x.user_id),'[]') from private.supervisor_grants x where x.organization_id=a.organization_id),
    'scopes',(select coalesce(jsonb_agg(to_jsonb(x) order by x.user_id,x.team_id),'[]') from private.supervisor_team_scopes x where x.organization_id=a.organization_id),
    'readiness',(select to_jsonb(x) from private.org_work_settings x where x.organization_id=a.organization_id),
    'allowance',(select to_jsonb(x) from private.org_office_allowances x where x.organization_id=a.organization_id),
    'owner',(select to_jsonb(x) from private.platform_owner_capabilities x where x.user_id=auth.uid()),
    'seat_limit',(select contractor_seat_limit from public.organizations where id=a.organization_id),
    'pending_seats',(select coalesce(jsonb_agg(jsonb_build_array(i.id,i.status,i.team_id) order by i.id),'[]') from public.contractor_invitations i where i.organization_id=a.organization_id and i.status in ('RESERVED','SENT','PROBLEM','CANCELLING')),
    'identities',(select coalesce(jsonb_agg(jsonb_build_array(x.user_id,private.account_identity_ready(x.organization_id,x.user_id,x.work_role)) order by x.user_id),'[]') from private.account_work_access x where x.organization_id=a.organization_id),
    'jobs',(select md5(coalesce(string_agg(md5(to_jsonb(w)::text),'' order by w.id),'')) from public.work_orders w where w.organization_id=a.organization_id and ((a.work_role='CONTRACTOR' and w.assigned_user_id=p_target) or (a.work_role<>'CONTRACTOR' and w.responsible_team_id=any(teams))))
  ) into facts;
  fingerprint:=encode(sha256(convert_to(facts::text,'UTF8')),'hex');
  return jsonb_build_object('organization_id',a.organization_id,'target_user_id',p_target,
    'target_role',a.work_role,'active',a.active,'requested_active',p_active,
    'access_revision',a.revision,'review_fingerprint',fingerprint,'team_ids',teams,
    'affected_jobs',n,'assigned_jobs',assigned,'in_progress_jobs',started,'field_complete_jobs',finished);
end; $$;

create function private.can_review_team_handoff(p_org uuid,p_source uuid,p_target uuid,p_environment text)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(p_environment in ('TEST','PRODUCTION') and private.current_identity_valid() and (
   (private.current_work_role(p_org)='SUPERVISOR'
     and private.has_team_capability(p_org,p_source,'HANDOFF_TEAM')
     and private.has_team_capability(p_org,p_target,'HANDOFF_TEAM'))
   or (private.is_current_platform_owner(p_environment)
     and exists(select 1 from private.org_office_allowances o where o.organization_id=p_org))),false)
$$;
revoke all on function private.can_review_team_handoff(uuid,uuid,uuid,text) from public,anon,authenticated;

create or replace function private.work_order_team_handoff_review_pre_active(
  p_work_order uuid,p_destination uuid,p_environment text
) returns jsonb
language plpgsql security definer set search_path='' as $review$
declare
  w public.work_orders%rowtype;
  source_team public.admin_teams%rowtype;
  target_team public.admin_teams%rowtype;
  safe boolean;
  fp text; complete_safe boolean; recipients jsonb; photo_facts jsonb; run_facts jsonb;
  assignment_id uuid;
begin
  if p_work_order is null or p_destination is null
    or p_environment is null or p_environment not in ('TEST','PRODUCTION')
    or not private.current_identity_valid() then
    raise exception 'Verified handoff inputs/session required' using errcode='42501';
  end if;
  select * into w from public.work_orders where id=p_work_order;
  if not found or w.responsible_team_id is null
    or w.responsible_team_id=p_destination
    or not private.can_review_team_handoff(w.organization_id,w.responsible_team_id,p_destination,p_environment) then
    raise exception 'Current Tier 3 authority over both active teams required'
      using errcode='42501';
  end if;
  select * into source_team from public.admin_teams t
    where t.id=w.responsible_team_id and t.organization_id=w.organization_id and t.active;
  select * into target_team from public.admin_teams t
    where t.id=p_destination and t.organization_id=w.organization_id and t.active;
  if source_team.id is null or target_team.id is null then
    raise exception 'Active same-organization handoff teams required'
      using errcode='42501';
  end if;
  -- No active person, accepted field fact, historical assignment, photograph,
  -- accepted Finish or corrective run may be moved in this narrow path.
  -- Photo-bearing moves require exact cutoff recovery for prior office scope.
  safe:=w.assigned_user_id is null and w.pending_assignee_user_id is null
    and w.field_status='ASSIGNED' and w.started_at is null
    and w.field_completed_at is null and w.current_run_sequence=1
    and not exists(select 1 from public.work_order_runs r
      where r.work_order_id=w.id and
        (r.field_status<>'ASSIGNED' or r.current_assignee_user_id is not null
          or r.started_at is not null or r.field_completed_at is not null))
    and not exists(select 1 from public.work_order_assignments a
      join public.work_order_runs r on r.id=a.run_id
      where r.work_order_id=w.id)
    and not exists(select 1 from public.photos p where p.work_order_id=w.id)
    and not exists(select 1 from public.field_actions f where f.work_order_id=w.id)
    and not exists(select 1 from public.photo_finish_sets f where f.work_order_id=w.id);
  select a.id into assignment_id from public.work_order_assignments a
    where a.run_id=w.current_run_id and a.assigned_user_id=w.assigned_user_id
      and a.end_reason='FIELD_COMPLETE' order by a.assignment_started_at desc,a.created_at desc,a.id desc limit 1;
  complete_safe:=w.field_status='FIELD_COMPLETE' and w.pending_assignee_user_id is null
    and w.assigned_user_id is not null and assignment_id is not null
    and exists(select 1 from public.work_order_runs r where r.id=w.current_run_id
      and r.work_order_id=w.id and r.field_status='FIELD_COMPLETE'
      and r.current_assignee_user_id=w.assigned_user_id)
    and exists(select 1 from public.field_actions f where f.work_order_id=w.id
      and f.run_id=w.current_run_id and f.assignment_instance_id=assignment_id
      and f.action_kind='COMPLETE' and f.result->>'outcome' in ('APPLIED','ALREADY_APPLIED'))
    and not exists(select 1 from public.work_order_runs r where r.work_order_id=w.id
      and r.field_status in ('ASSIGNED','IN_PROGRESS'))
    and not exists(select 1 from public.photos p where p.work_order_id=w.id
      and not private.photo_has_accepted_finish(p.id))
    and not exists(select 1 from private.client_packages k where k.work_order_id=w.id
      and k.status in ('QUEUED','DELIVERING','UNCERTAIN','FAILED'));
  select coalesce(jsonb_agg(to_jsonb(r) order by r.user_id),'[]'::jsonb) into recipients
    from private.handoff_recovery_recipients(w.organization_id,source_team.id,target_team.id) r;
  select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]'::jsonb) into photo_facts
    from public.photos p where p.work_order_id=w.id;
  select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) into run_facts
    from public.work_order_runs r where r.work_order_id=w.id;
  fp:=md5(to_jsonb(w)::text || ':' || source_team.revision::text
    || ':' || target_team.revision::text || ':' || safe::text || ':' || complete_safe::text
    || ':' || recipients::text || ':' || photo_facts::text || ':' || run_facts::text);
  return jsonb_build_object(
    'work_order_id',w.id,'organization_id',w.organization_id,
    'old_team_id',source_team.id,'old_team_name',source_team.name,
    'new_team_id',target_team.id,'new_team_name',target_team.name,
    'field_status',w.field_status,'eligible',safe or complete_safe,
    'handoff_kind',case when complete_safe then 'FIELD_COMPLETE' else 'UNDISPATCHED' end,
    'recovery_recipient_count',case when complete_safe then jsonb_array_length(recipients) else 0 end,
    'protected_photo_count',case when complete_safe then jsonb_array_length(photo_facts) else 0 end,
    'original_run_id',case when complete_safe then w.current_run_id else null end,
    'original_assignment_id',case when complete_safe then assignment_id else null end,
    'original_assignee_id',case when complete_safe then w.assigned_user_id else null end,
    'block_reason',case when safe or complete_safe then null
      else 'Active assignments need consent; incomplete evidence or unresolved delivery must be reconciled' end,
    'review_fingerprint',fp);
end;
$review$;

create or replace function public.handoff_work_order_team(
  p_action uuid,p_work_order uuid,p_destination uuid,p_expected_fingerprint text,
  p_reason text,p_environment text
) returns jsonb
language plpgsql security definer set search_path='' set lock_timeout='5s' as $handoff$
declare
  previous private.work_order_team_handoff_actions%rowtype;
  reviewed jsonb;
  source_team uuid;
  org uuid; recipient record; grant_id uuid;
begin
  if p_action is null or p_work_order is null or p_destination is null
    or p_expected_fingerprint is null or p_expected_fingerprint !~ '^[0-9a-f]{32}$'
    or coalesce(char_length(btrim(p_reason)) between 1 and 1000,false)=false
    or p_environment is null or p_environment not in ('TEST','PRODUCTION') then
    raise exception 'Exact reviewed handoff inputs required' using errcode='22023';
  end if;
  -- Match cutoff/lifecycle ordering before upgrading grant/work locks.
  lock table private.photo_recovery_grants in share row exclusive mode;
  perform private.lock_legacy_work_authority();
  -- Replays remain bound to the original actor, inputs and *current* tier.
  select * into previous from private.work_order_team_handoff_actions a
    where a.action_id=p_action;
  if found then
    if row(previous.work_order_id,previous.actor_id,previous.new_team_id,
      previous.expected_fingerprint,previous.reason,previous.environment)
       is distinct from
       row(p_work_order,auth.uid(),p_destination,
         p_expected_fingerprint,btrim(p_reason),p_environment) then
      raise exception 'Handoff action UUID reused with different inputs' using errcode='22023';
    end if;
    if not private.can_review_team_handoff(previous.organization_id,previous.old_team_id,previous.new_team_id,p_environment) then
      raise exception 'Current authority required for historical handoff receipt'
        using errcode='42501';
    end if;
    return jsonb_build_object('action_id',p_action,
      'work_order_id',previous.work_order_id,'old_team_id',previous.old_team_id,
      'new_team_id',previous.new_team_id,'status','HANDED_OFF');
  end if;
  -- Short locks exclude racing edits, newly accepted actions/photos and
  -- reviewed account/scope changes between validation and commit.
  lock table public.work_orders,public.work_order_runs,public.work_order_assignments,
    public.photos,public.field_actions,public.photo_finish_sets in share row exclusive mode;
  lock table private.client_packages in share mode;
  perform 1 from public.work_orders w where w.id=p_work_order for update;
  reviewed:=private.work_order_team_handoff_review(p_work_order,p_destination,p_environment);
  if (reviewed->>'review_fingerprint') is distinct from p_expected_fingerprint then
    raise exception 'Work order/team review changed; refresh before handoff' using errcode='40001';
  end if;
  if (reviewed->>'eligible')::boolean is not true then
    raise exception 'Active or protected work requires separate consent/recovery handoff'
      using errcode='42501';
  end if;
  source_team:=(reviewed->>'old_team_id')::uuid;
  org:=(reviewed->>'organization_id')::uuid;
  if reviewed->>'handoff_kind'='IN_PROGRESS' then
    update private.work_order_team_handoff_consent_requests c
      set decision='CONSUMED',consumed_action_id=p_action
      where c.work_order_id=p_work_order and c.organization_id=org
        and c.source_team_id=source_team and c.target_team_id=p_destination
        and c.contractor_id=(reviewed->>'original_assignee_id')::uuid
        and c.run_id=(reviewed->>'original_run_id')::uuid
        and c.assignment_id=(reviewed->>'original_assignment_id')::uuid
        and c.expected_fingerprint=p_expected_fingerprint
        and c.reason=btrim(p_reason) and c.environment=p_environment
        and c.decision='APPROVED';
    if not found then
      raise exception 'Exact approved original Contractor consent required' using errcode='40001';
    end if;
  end if;
  insert into private.work_order_team_handoff_actions(
    action_id,organization_id,work_order_id,actor_id,old_team_id,new_team_id,
    environment,expected_fingerprint,reason,source_transaction,original_run_id,original_assignment_id,original_assignee_id,handoff_kind
  ) values(p_action,org,p_work_order,auth.uid(),source_team,p_destination,
    p_environment,p_expected_fingerprint,btrim(p_reason),txid_current(),
    (reviewed->>'original_run_id')::uuid,(reviewed->>'original_assignment_id')::uuid,
    (reviewed->>'original_assignee_id')::uuid,reviewed->>'handoff_kind');
  if reviewed->>'handoff_kind' in ('FIELD_COMPLETE','IN_PROGRESS') then
    for recipient in select * from private.handoff_recovery_recipients(org,source_team,p_destination) loop
      grant_id:=private.freeze_photo_recovery_scope(gen_random_uuid(),org,recipient.user_id,
        recipient.access_revision,array[source_team],btrim(p_reason),p_work_order);
      perform private.complete_photo_recovery_grant(grant_id);
    end loop;
  end if;
  update public.work_orders set responsible_team_id=p_destination where id=p_work_order;
  return jsonb_build_object('action_id',p_action,'work_order_id',p_work_order,
    'old_team_id',source_team,'new_team_id',p_destination,'status','HANDED_OFF');
end;
$handoff$;

create or replace function private.work_order_team_handoff_review(
 p_work_order uuid,p_destination uuid,p_environment text
) returns jsonb language plpgsql security definer set search_path='' as $active_review$
declare reviewed jsonb; v public.work_orders%rowtype;
  a public.work_order_assignments%rowtype; c private.work_order_team_handoff_consent_requests%rowtype;
  recipient_count bigint; photo_count bigint;
begin
 reviewed:=private.work_order_team_handoff_review_pre_active(p_work_order,p_destination,p_environment);
 if (reviewed->>'eligible')::boolean then return reviewed;end if;
 select * into v from public.work_orders where id=p_work_order;
 if v.field_status<>'IN_PROGRESS' or v.started_at is null or v.field_completed_at is not null
   or v.pending_assignee_user_id is not null or v.assigned_user_id is null
   or v.current_run_id is null or (private.contractor_current_team(v.assigned_user_id,v.organization_id)
     is distinct from v.responsible_team_id and not private.roster_retained_original_assignment(v.assigned_user_id,v.id))
   or exists(select 1 from public.work_order_runs r where r.work_order_id=v.id
       and r.id<>v.current_run_id and r.field_status in ('ASSIGNED','IN_PROGRESS'))
   or exists(select 1 from private.client_packages k where k.work_order_id=v.id
       and k.status in ('QUEUED','DELIVERING','UNCERTAIN','FAILED')) then
   return reviewed;end if;
 select * into a from public.work_order_assignments
   where run_id=v.current_run_id and assigned_user_id=v.assigned_user_id
     and assignment_ended_at is null order by assignment_started_at desc limit 1;
 if not found then return reviewed;end if;
 select * into c from private.work_order_team_handoff_consent_requests
   where work_order_id=v.id and organization_id=v.organization_id
     and source_team_id=v.responsible_team_id and target_team_id=p_destination
     and contractor_id=v.assigned_user_id and run_id=v.current_run_id and assignment_id=a.id
     and expected_fingerprint=reviewed->>'review_fingerprint'
     and environment=p_environment and decision='APPROVED';
 if not found then return reviewed;end if;
 select count(*) into recipient_count from private.handoff_recovery_recipients(
   v.organization_id,v.responsible_team_id,p_destination);
 select count(*) into photo_count from public.photos where work_order_id=v.id;
 return reviewed || jsonb_build_object('eligible',true,'handoff_kind','IN_PROGRESS',
   'block_reason',null,'original_run_id',v.current_run_id,'original_assignment_id',a.id,
   'original_assignee_id',v.assigned_user_id,
   'recovery_recipient_count',recipient_count,'protected_photo_count',photo_count);
end;$active_review$;

create or replace function public.request_work_order_team_handoff_consent(
 p_request uuid,p_work_order uuid,p_destination uuid,p_expected_fingerprint text,
 p_reason text,p_environment text
) returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $consent$
declare v public.work_orders%rowtype; a public.work_order_assignments%rowtype;
  r private.work_order_team_handoff_consent_requests%rowtype; reviewed jsonb;
begin
 if p_request is null or p_work_order is null or p_destination is null
   or p_expected_fingerprint !~ '^[0-9a-f]{32}$'
   or coalesce(char_length(btrim(p_reason)) between 1 and 1000,false)=false
   or p_environment not in ('TEST','PRODUCTION') then
   raise exception 'Exact active handoff request required' using errcode='22023';end if;
 perform private.lock_legacy_work_authority();
 select * into v from public.work_orders where id=p_work_order for update;
 reviewed:=private.work_order_team_handoff_review(p_work_order,p_destination,p_environment);
 if (reviewed->>'review_fingerprint') is distinct from p_expected_fingerprint then
   raise exception 'Active handoff review changed' using errcode='40001';end if;
 select * into r from private.work_order_team_handoff_consent_requests where request_id=p_request;
 if found then
   if row(r.work_order_id,r.source_team_id,r.target_team_id,r.requested_by,r.expected_fingerprint,r.reason,r.environment)
     is distinct from row(p_work_order,v.responsible_team_id,p_destination,auth.uid(),p_expected_fingerprint,btrim(p_reason),p_environment)
     then raise exception 'Consent request ID reused with changed inputs' using errcode='22023';end if;
   return jsonb_build_object('request_id',p_request,'status',r.decision,'work_order_id',p_work_order);
 end if;
 if v.field_status<>'IN_PROGRESS' or v.assigned_user_id is null
   or v.pending_assignee_user_id is not null or v.current_run_id is null
   or v.started_at is null or v.field_completed_at is not null
   or (private.contractor_current_team(v.assigned_user_id,v.organization_id)
       is distinct from v.responsible_team_id and not private.roster_retained_original_assignment(v.assigned_user_id,v.id))
   or exists(select 1 from public.work_order_runs x where x.work_order_id=v.id
       and x.id<>v.current_run_id and x.field_status in ('ASSIGNED','IN_PROGRESS'))
   or exists(select 1 from private.client_packages k where k.work_order_id=v.id
       and k.status in ('QUEUED','DELIVERING','UNCERTAIN','FAILED')) then
   raise exception 'Only current in-progress original assignments can request team consent'
     using errcode='42501';end if;
 select * into a from public.work_order_assignments
   where run_id=v.current_run_id and assigned_user_id=v.assigned_user_id
     and assignment_ended_at is null order by assignment_started_at desc limit 1;
 if not found then raise exception 'Original active assignment missing' using errcode='42501';end if;
 -- An outdated approval may not authorize a new request. A fresh reviewed
 -- fingerprint supersedes it atomically; the old UUID can never be approved.
 update private.work_order_team_handoff_consent_requests c
   set decision='SUPERSEDED'
   where c.work_order_id=p_work_order and c.decision in ('PENDING','APPROVED')
     and c.expected_fingerprint is distinct from p_expected_fingerprint;
 if exists(select 1 from private.work_order_team_handoff_consent_requests c
   where c.work_order_id=p_work_order and c.decision in ('PENDING','APPROVED')) then
   raise exception 'Existing consent request must be resolved before another'
     using errcode='40001';end if;
 insert into private.work_order_team_handoff_consent_requests(
   request_id,organization_id,work_order_id,source_team_id,target_team_id,requested_by,
   contractor_id,run_id,assignment_id,expected_fingerprint,reason,environment)
 values(p_request,v.organization_id,p_work_order,v.responsible_team_id,p_destination,auth.uid(),
   v.assigned_user_id,v.current_run_id,a.id,p_expected_fingerprint,btrim(p_reason),p_environment);
 return jsonb_build_object('request_id',p_request,'status','PENDING',
   'work_order_id',p_work_order);
end;$consent$;

create or replace function public.pending_work_order_team_handoff_consents()
returns setof jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('request_id',c.request_id,'work_order_id',c.work_order_id)
 from private.work_order_team_handoff_consent_requests c
 join public.work_orders w on w.id=c.work_order_id and w.organization_id=c.organization_id
 where c.contractor_id=auth.uid() and c.decision='PENDING'
   and w.current_run_id=c.run_id and w.assigned_user_id=c.contractor_id
   and w.responsible_team_id=c.source_team_id and w.field_status='IN_PROGRESS'
   and w.pending_assignee_user_id is null
   and private.current_operational_identity(c.organization_id)
   and private.current_work_role(c.organization_id)='CONTRACTOR'
   and (private.contractor_current_team(auth.uid(),c.organization_id)=c.source_team_id
     or private.roster_retained_original_assignment(auth.uid(),w.id))
 order by c.requested_at,c.request_id
$$;

create or replace function public.respond_work_order_team_handoff_consent(p_request uuid,p_accept boolean)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $respond$
declare c private.work_order_team_handoff_consent_requests%rowtype;
  v public.work_orders%rowtype; reviewed jsonb; a public.work_order_assignments%rowtype;
begin
 if p_request is null or p_accept is null then
   raise exception 'Exact consent response required' using errcode='22023';end if;
 perform private.lock_legacy_work_authority();
 select * into c from private.work_order_team_handoff_consent_requests where request_id=p_request;
 if not found or c.contractor_id is distinct from auth.uid()
    or not private.current_operational_identity(c.organization_id)
    or private.current_work_role(c.organization_id)<>'CONTRACTOR' then
   raise exception 'Current original Contractor required' using errcode='42501';end if;
 select * into v from public.work_orders where id=c.work_order_id for update;
 select * into c from private.work_order_team_handoff_consent_requests where request_id=p_request for update;
 if c.decision in ('APPROVED','DECLINED','CONSUMED') then
   if (c.decision in ('APPROVED','CONSUMED')) is distinct from p_accept
     or (c.decision='CONSUMED' and c.decided_by is distinct from auth.uid()) then
     raise exception 'Consent response cannot be changed' using errcode='22023';end if;
   return jsonb_build_object('request_id',p_request,
     'status',case when c.decision='CONSUMED' then 'APPROVED' else c.decision end,
     'work_order_id',c.work_order_id);
 end if;
 if c.decision<>'PENDING' then raise exception 'Consent request is no longer pending' using errcode='40001';end if;
 if v.organization_id is distinct from c.organization_id
   or v.responsible_team_id is distinct from c.source_team_id
   or v.current_run_id is distinct from c.run_id or v.assigned_user_id is distinct from c.contractor_id
   or (private.contractor_current_team(auth.uid(),c.organization_id) is distinct from c.source_team_id
      and not private.roster_retained_original_assignment(auth.uid(),v.id))
   or v.field_status<>'IN_PROGRESS' or v.pending_assignee_user_id is not null then
   raise exception 'Original assignment or authority changed' using errcode='40001';end if;
 select * into a from public.work_order_assignments where id=c.assignment_id;
 if not found or a.run_id<>c.run_id or a.assigned_user_id<>c.contractor_id or a.assignment_ended_at is not null then
   raise exception 'Original assignment instance changed' using errcode='40001';end if;
 if p_accept then
   -- Requires current manager scope and unchanged reviewed work/photo facts;
   -- the caller cannot approve an arbitrary destination or stale request.
   -- An actual move still needs a separate fresh Tier-3 confirmation.
   if private.in_progress_team_handoff_fingerprint(c.work_order_id,c.target_team_id)
      is distinct from c.expected_fingerprint then
     raise exception 'Reviewed handoff facts changed; office must request again' using errcode='40001';end if;
 end if;
 update private.work_order_team_handoff_consent_requests set
   decision=case when p_accept then 'APPROVED' else 'DECLINED' end,
   decided_by=auth.uid(),decided_at=clock_timestamp()
 where request_id=p_request;
 return jsonb_build_object('request_id',p_request,'status',
   case when p_accept then 'APPROVED' else 'DECLINED' end,'work_order_id',c.work_order_id);
end;$respond$;
