-- v18: quarterly strategy reviews by phone are booked with the sessions, as session_number 10 to 13. Safe to run twice.
alter table public.client_sessions drop constraint if exists client_sessions_session_number_check;
alter table public.client_sessions add constraint client_sessions_session_number_check check (session_number between 0 and 13);
