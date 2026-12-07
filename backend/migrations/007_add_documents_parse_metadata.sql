-- Quest 7.3: parse metadata for MinerU document ingestion

alter table if exists public.documents
    add column if not exists updated_at timestamptz not null default now();

alter table if exists public.documents
    add column if not exists document_type text not null default 'text';

alter table if exists public.documents
    add column if not exists parse_status text not null default 'ready';

alter table if exists public.documents
    add column if not exists source_file_name text;

update public.documents
set updated_at = coalesce(updated_at, created_at, now()),
    document_type = coalesce(document_type, 'text'),
    parse_status = coalesce(parse_status, case when coalesce(raw_content, '') <> '' then 'ready' else 'pending' end)
where updated_at is null
   or document_type is null
   or parse_status is null;
