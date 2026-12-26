-- Issue #255 (007b follow-up, spec 004 amendment 1, spec 005 amendment 1): the five guest write functions are
-- callable by the service role only. Until now `anon` could execute them straight through PostgREST with the public
-- key, which skipped the rate limits that the Server Actions take first (ADR 0021). The Server Actions now call them
-- through `lib/guest/guest-rpc.ts`, after the limiter. Function bodies, arguments and error codes do not change.
--
-- The nine public reads (`reservation_availability`, `reservation_public_config`, `reservation_lookup`, `queue_status`,
-- `queue_areas`, `queue_eta_inputs`, `queue_live`, `queue_screen`, `public_page_menu_section`) stay executable by anon.
-- A pgTAP guard (031) fails if any other public SECURITY DEFINER function becomes executable by anon.
revoke execute on function public.reservation_create_guest(text, timestamptz, int, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.reservation_cancel_guest(text, text) from public, anon, authenticated;
revoke execute on function public.queue_join(text, text, int, text, uuid) from public, anon, authenticated;
revoke execute on function public.queue_leave(text, text) from public, anon, authenticated;
revoke execute on function public.queue_subscribe_push(text, text, text, text, text) from public, anon, authenticated;

grant execute on function public.reservation_create_guest(text, timestamptz, int, text, text, text, text, text) to service_role;
grant execute on function public.reservation_cancel_guest(text, text) to service_role;
grant execute on function public.queue_join(text, text, int, text, uuid) to service_role;
grant execute on function public.queue_leave(text, text) to service_role;
grant execute on function public.queue_subscribe_push(text, text, text, text, text) to service_role;
