-- Quest 8.5: persist image asset metadata from MinerU result package

alter table if exists public.documents
    add column if not exists image_assets jsonb not null default '[]'::jsonb;

update public.documents
set image_assets = '[]'::jsonb
where image_assets is null;

alter table if exists public.documents
    add column if not exists source_url text;
