-- Persist best-effort OSS deletion failures so cloud object cleanup can retry.

create table if not exists public.pending_object_deletions (
    id uuid primary key default gen_random_uuid(),
    device_uuid text not null,
    object_url text not null default '',
    object_key text not null,
    allowed_prefix text not null default '',
    source_type text not null default '',
    source_id text,
    status text not null default 'pending'
        check (status in ('pending', 'done', 'skipped')),
    attempt_count integer not null default 0,
    last_error text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    completed_at timestamptz
);

create index if not exists idx_pending_object_deletions_device_status_created
    on public.pending_object_deletions(device_uuid, status, created_at);

create index if not exists idx_pending_object_deletions_source
    on public.pending_object_deletions(device_uuid, source_type, source_id);

alter table if exists public.pending_object_deletions enable row level security;

drop policy if exists pending_object_deletions_device_select on public.pending_object_deletions;
drop policy if exists pending_object_deletions_device_insert on public.pending_object_deletions;
drop policy if exists pending_object_deletions_device_update on public.pending_object_deletions;
drop policy if exists pending_object_deletions_device_delete on public.pending_object_deletions;

create policy pending_object_deletions_device_select
    on public.pending_object_deletions for select
    using (device_uuid = public.readverse_request_device_uuid());

create policy pending_object_deletions_device_insert
    on public.pending_object_deletions for insert
    with check (device_uuid = public.readverse_request_device_uuid());

create policy pending_object_deletions_device_update
    on public.pending_object_deletions for update
    using (device_uuid = public.readverse_request_device_uuid())
    with check (device_uuid = public.readverse_request_device_uuid());

create policy pending_object_deletions_device_delete
    on public.pending_object_deletions for delete
    using (device_uuid = public.readverse_request_device_uuid());
