-- Quest 3.4: expose failed reason to frontend

alter table if exists public.mind_sync_archives
    add column if not exists error_message text;

