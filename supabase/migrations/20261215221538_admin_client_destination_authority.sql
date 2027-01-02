-- Preserve the existing Admin authority contract and return a definite decision.
create or replace function private.phase_5_admin_can_configure_folder_layout(p_org uuid)
returns boolean language sql stable security definer set search_path='' as $auth$
 select coalesce(private.current_work_role(p_org)='ADMIN',false) and exists(
   select 1 from private.admin_team_memberships m
    join public.admin_teams t on t.id=m.team_id and t.organization_id=m.organization_id
   where m.organization_id=p_org and m.user_id=auth.uid()
     and m.active and t.active);
$auth$;
