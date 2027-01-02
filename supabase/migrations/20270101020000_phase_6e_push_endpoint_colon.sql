-- Accept valid colon-bearing Web Push registration paths without changing host or transport guards.
create or replace function private.valid_admin_push_endpoint(p_endpoint text)
returns boolean language plpgsql immutable set search_path='' as $url$
declare hostname text;
begin
 if p_endpoint is null or length(p_endpoint) not between 20 and 2048
   or p_endpoint !~ '^https://[A-Za-z0-9.-]+(:443)?/[A-Za-z0-9_/?&=%.+~:-]+$'
   or p_endpoint~*'(localhost|127[.]|169[.]254[.]|[.]local|@|#|\\)'
 then return false;end if;
 hostname:=lower(substring(p_endpoint from '^https://([^/:]+)'));
 return hostname in ('fcm.googleapis.com','updates.push.services.mozilla.com',
   'updates-autopush.stage.mozaws.net')
   or hostname like '%.notify.windows.com'
   or hostname like '%.push.apple.com';
end;$url$;
