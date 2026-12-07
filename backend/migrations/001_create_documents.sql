-- Quest 2.2: documents table for anonymous device scope

create table if not exists public.documents (
    id uuid primary key default gen_random_uuid(),
    device_uuid text not null,
    title text not null,
    raw_content text not null,
    created_at timestamptz default now()
);

create index if not exists idx_documents_device_uuid_created_at
    on public.documents (device_uuid, created_at desc);
