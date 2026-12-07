-- WF-Q2: persist web-quality metadata so the documents list can return a structured
-- quality_reason_code instead of forcing the client to regex-parse the degraded
-- placeholder body. Older rows stay NULL and keep falling back to prose parsing.

alter table if exists public.documents
    add column if not exists quality_status text;

alter table if exists public.documents
    add column if not exists quality_reason text;

alter table if exists public.documents
    add column if not exists quality_reason_code text;
