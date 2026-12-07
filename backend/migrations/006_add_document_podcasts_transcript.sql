-- Quest 4.4: bind transcript chunks to source document paragraphs

alter table if exists public.document_podcasts
    add column if not exists transcript jsonb not null default '[]'::jsonb;

update public.document_podcasts
set transcript = '[]'::jsonb
where transcript is null;
