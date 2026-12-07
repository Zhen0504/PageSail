-- Persist ReadVerse background task state across process restarts.

create table if not exists public.background_jobs (
    id uuid primary key default gen_random_uuid(),
    device_uuid text not null,
    job_type text not null
        check (job_type in ('document_parse', 'document_podcast', 'mind_sync')),
    resource_id text not null,
    status text not null default 'pending'
        check (status in ('pending', 'processing', 'ready', 'failed', 'cancelled')),
    metadata jsonb not null default '{}'::jsonb,
    error_code text,
    error_message text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    started_at timestamptz,
    completed_at timestamptz,
    heartbeat_at timestamptz
);

create index if not exists idx_background_jobs_device_status_created
    on public.background_jobs(device_uuid, status, created_at);

create index if not exists idx_background_jobs_device_type_resource_created
    on public.background_jobs(device_uuid, job_type, resource_id, created_at desc);

alter table if exists public.background_jobs enable row level security;

drop policy if exists background_jobs_device_select on public.background_jobs;
drop policy if exists background_jobs_device_insert on public.background_jobs;
drop policy if exists background_jobs_device_update on public.background_jobs;
drop policy if exists background_jobs_device_delete on public.background_jobs;

create policy background_jobs_device_select
    on public.background_jobs for select
    using (device_uuid = public.readverse_request_device_uuid());

create policy background_jobs_device_insert
    on public.background_jobs for insert
    with check (device_uuid = public.readverse_request_device_uuid());

create policy background_jobs_device_update
    on public.background_jobs for update
    using (device_uuid = public.readverse_request_device_uuid())
    with check (device_uuid = public.readverse_request_device_uuid());

create policy background_jobs_device_delete
    on public.background_jobs for delete
    using (device_uuid = public.readverse_request_device_uuid());
