-- Quest 3.4: expose user-friendly failed reason code

alter table if exists public.mind_sync_archives
    add column if not exists error_code text;

