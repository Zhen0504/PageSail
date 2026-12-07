-- Quest 4.2 patch: isolate single-document podcast from mind sync archive

create table if not exists public.document_podcasts (
    id uuid primary key default gen_random_uuid(),
    doc_id uuid not null references public.documents(id) on delete cascade,
    device_uuid text not null,
    theme text not null,
    script_text text not null default '',
    audio_url text not null default '',
    status text not null default 'pending',
    error_code text,
    error_message text,
    progress_sec integer not null default 0,
    duration_sec integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_document_podcasts_device_created
    on public.document_podcasts(device_uuid, created_at desc);

create index if not exists idx_document_podcasts_doc_created
    on public.document_podcasts(doc_id, created_at desc);
