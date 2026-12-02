-- =====================================================================
-- ١١) التوظيف: طلبات توظيف للعملاء ← متقدمين يمشون على مراحل
-- =====================================================================

-- طلب توظيف (لعميل)
create table if not exists public.hire_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  title text not null,
  needed int not null default 1,
  deadline date,
  status text not null default 'open' check (status in ('open', 'paused', 'closed')),
  notes text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

-- المتقدم
create table if not exists public.hire_candidates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  job_id uuid references public.hire_jobs(id) on delete cascade,
  name text not null,
  phone text,
  email text,
  stage text not null default 'new'
    check (stage in ('new', 'screen_sent', 'screened', 'scheduling', 'interview', 'interviewed', 'onsite', 'offer', 'closed')),
  outcome text check (outcome in ('hired', 'rejected', 'withdrew', 'no_reply')),
  outcome_reason text,
  decision text check (decision in ('accepted', 'rejected', 'onsite')),   -- قرار الموارد البشرية بعد المقابلة
  cv_url text,          -- رابط السيفي
  screen_url text,      -- رابط تقرير الاستبيان المبدئي
  eval_url text,        -- رابط تقرير المقابلة
  interview_at timestamptz,
  interview_url text,
  onsite_at timestamptz,
  notes text,
  stage_at timestamptz not null default now(),   -- متى دخل المرحلة الحالية (للتذكيرات)
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists hire_cand_ws_idx on public.hire_candidates (workspace_id, stage);
create index if not exists hire_cand_job_idx on public.hire_candidates (job_id);

-- سجل تنقّل المتقدم بين المراحل
create table if not exists public.hire_events (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.hire_candidates(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null default auth.uid(),
  from_stage text, to_stage text, note text,
  created_at timestamptz not null default now()
);

-- روابط ملفات التوظيف (الاستبيانات والشيتات والتقارير) تفتح بضغطة
create table if not exists public.hire_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null,
  url text not null,
  kind text not null default 'other' check (kind in ('screen', 'eval', 'other')),  -- screen = يدخل في رسالة دعوة الاستبيان
  position int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.hire_jobs enable row level security;
alter table public.hire_candidates enable row level security;
alter table public.hire_events enable row level security;
alter table public.hire_links enable row level security;
do $$
declare t text;
begin
  foreach t in array array['hire_jobs', 'hire_candidates', 'hire_events', 'hire_links'] loop
    execute format('drop policy if exists "hiring" on public.%I', t);
    execute format('create policy "hiring" on public.%I for all using (public.has_perm(workspace_id, %L)) with check (public.has_perm(workspace_id, %L))', t, 'hiring.manage', 'hiring.manage');
  end loop;
end $$;
grant select, insert, update, delete on public.hire_jobs, public.hire_candidates, public.hire_events, public.hire_links to authenticated;

-- كل تغيير مرحلة: يحدّث وقت المرحلة ويسجّل في السجل
create or replace function public.tg_hire_stage() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into hire_events (candidate_id, workspace_id, user_id, to_stage) values (new.id, new.workspace_id, auth.uid(), new.stage);
  elsif new.stage is distinct from old.stage or new.outcome is distinct from old.outcome then
    new.stage_at := now();
    insert into hire_events (candidate_id, workspace_id, user_id, from_stage, to_stage, note)
    values (new.id, new.workspace_id, auth.uid(), old.stage, coalesce(new.outcome, new.stage), new.outcome_reason);
  end if;
  return new;
end $$;
drop trigger if exists hire_stage_ins on public.hire_candidates;
create trigger hire_stage_ins after insert on public.hire_candidates for each row execute function public.tg_hire_stage();
drop trigger if exists hire_stage_upd on public.hire_candidates;
create trigger hire_stage_upd before update on public.hire_candidates for each row execute function public.tg_hire_stage();

-- الصلاحية: للمالك والمدير
update public.workspace_roles set perms = perms || jsonb_build_object('hiring.manage', name = 'مدير')
 where not perms ? 'hiring.manage';
create or replace function public.tg_role_defaults() returns trigger
language plpgsql as $$
begin
  if not new.perms ? 'clients.manage' then
    new.perms := new.perms || jsonb_build_object('clients.manage', new.name in ('مدير', 'مشرف'));
  end if;
  if not new.perms ? 'hiring.manage' then
    new.perms := new.perms || jsonb_build_object('hiring.manage', new.name = 'مدير');
  end if;
  return new;
end $$;
