-- This administrative state transition must not inherit PostgreSQL's default
-- PUBLIC EXECUTE. Keep the existing signed path and its administration/RLS
-- checks; change no agreement, request, provider, or trigger state.
revoke execute on function public.upt_cancel_artist_signature_preparation(uuid)
  from public, anon;
grant execute on function public.upt_cancel_artist_signature_preparation(uuid)
  to authenticated;
