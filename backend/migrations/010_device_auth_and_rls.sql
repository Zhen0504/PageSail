-- P0: bind anonymous device UUIDs to a per-install secret and add DB-level
-- tenant isolation policies for future non-service-role access.

create table if not exists public.device_auth (
    device_uuid uuid primary key,
    secret_hash text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create or replace function public.readverse_request_device_uuid()
returns text
language sql
stable
as $$
    select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'device_uuid'
$$;

alter table if exists public.documents enable row level security;
alter table if exists public.mind_sync_archives enable row level security;
alter table if exists public.document_podcasts enable row level security;
alter table if exists public.device_auth enable row level security;

drop policy if exists documents_device_select on public.documents;
drop policy if exists documents_device_insert on public.documents;
drop policy if exists documents_device_update on public.documents;
drop policy if exists documents_device_delete on public.documents;

create policy documents_device_select
    on public.documents for select
    using (device_uuid = public.readverse_request_device_uuid());

create policy documents_device_insert
    on public.documents for insert
    with check (device_uuid = public.readverse_request_device_uuid());

create policy documents_device_update
    on public.documents for update
    using (device_uuid = public.readverse_request_device_uuid())
    with check (device_uuid = public.readverse_request_device_uuid());

create policy documents_device_delete
    on public.documents for delete
    using (device_uuid = public.readverse_request_device_uuid());

drop policy if exists mind_sync_archives_device_select on public.mind_sync_archives;
drop policy if exists mind_sync_archives_device_insert on public.mind_sync_archives;
drop policy if exists mind_sync_archives_device_update on public.mind_sync_archives;
drop policy if exists mind_sync_archives_device_delete on public.mind_sync_archives;

create policy mind_sync_archives_device_select
    on public.mind_sync_archives for select
    using (device_uuid = public.readverse_request_device_uuid());

create policy mind_sync_archives_device_insert
    on public.mind_sync_archives for insert
    with check (device_uuid = public.readverse_request_device_uuid());

create policy mind_sync_archives_device_update
    on public.mind_sync_archives for update
    using (device_uuid = public.readverse_request_device_uuid())
    with check (device_uuid = public.readverse_request_device_uuid());

create policy mind_sync_archives_device_delete
    on public.mind_sync_archives for delete
    using (device_uuid = public.readverse_request_device_uuid());

drop policy if exists document_podcasts_device_select on public.document_podcasts;
drop policy if exists document_podcasts_device_insert on public.document_podcasts;
drop policy if exists document_podcasts_device_update on public.document_podcasts;
drop policy if exists document_podcasts_device_delete on public.document_podcasts;

create policy document_podcasts_device_select
    on public.document_podcasts for select
    using (device_uuid = public.readverse_request_device_uuid());

create policy document_podcasts_device_insert
    on public.document_podcasts for insert
    with check (device_uuid = public.readverse_request_device_uuid());

create policy document_podcasts_device_update
    on public.document_podcasts for update
    using (device_uuid = public.readverse_request_device_uuid())
    with check (device_uuid = public.readverse_request_device_uuid());

create policy document_podcasts_device_delete
    on public.document_podcasts for delete
    using (device_uuid = public.readverse_request_device_uuid());

drop policy if exists device_auth_self_select on public.device_auth;
drop policy if exists device_auth_self_insert on public.device_auth;
drop policy if exists device_auth_self_update on public.device_auth;

create policy device_auth_self_select
    on public.device_auth for select
    using (device_uuid::text = public.readverse_request_device_uuid());

create policy device_auth_self_insert
    on public.device_auth for insert
    with check (device_uuid::text = public.readverse_request_device_uuid());

create policy device_auth_self_update
    on public.device_auth for update
    using (device_uuid::text = public.readverse_request_device_uuid())
    with check (device_uuid::text = public.readverse_request_device_uuid());
