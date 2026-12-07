-- Quest 3.4 step 1: mind sync archive storage

create table if not exists public.mind_sync_archives (
    id uuid primary key default gen_random_uuid(),
    device_uuid text not null,
    theme text not null,
    script_text text not null,
    audio_url text not null,
    status text not null default 'ready',
    progress_sec int not null default 0,
    duration_sec int not null default 0,
    source_doc_ids jsonb not null default '[]'::jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_mind_sync_archives_device_created_at
    on public.mind_sync_archives (device_uuid, created_at desc);
