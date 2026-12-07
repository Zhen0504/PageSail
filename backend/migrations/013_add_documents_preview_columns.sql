-- P2: keep document list responses lightweight without reading full raw_content.

alter table if exists public.documents
    add column if not exists content_preview text
    generated always as (left(raw_content, 1200)) stored;

alter table if exists public.documents
    add column if not exists raw_content_length integer
    generated always as (char_length(raw_content)) stored;
