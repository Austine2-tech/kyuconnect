-- Payment confirmation was rejected for every caller: the function read the legacy
-- request.jwt.claim.role setting, which the API server no longer sets. auth.role()
-- reads the current claims format. Execution stays limited to the service role.
do $$
declare v_def text;
begin
  select pg_get_functiondef('public.confirm_paylor_payment(text,text,integer,text)'::regprocedure) into v_def;
  if position('current_setting(''request.jwt.claim.role'', true)' in v_def) > 0 then
    execute replace(v_def, 'current_setting(''request.jwt.claim.role'', true)', 'auth.role()');
  end if;
end $$;

revoke all on function public.confirm_paylor_payment(text, text, integer, text) from public, anon, authenticated;
grant execute on function public.confirm_paylor_payment(text, text, integer, text) to service_role;
