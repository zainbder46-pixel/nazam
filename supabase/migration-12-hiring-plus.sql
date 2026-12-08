-- =====================================================================
-- ١٢) تطوير التوظيف — إضافات فقط (ما يحذف ولا يغيّر أي بيانات موجودة)
--   - يصلّح عدم التطابق: الواجهة تستخدم «مقابلة الشريك» و«الاحتياط» والقاعدة ما كانت تقبلها
--   - صندوق الأفكار التطويرية
--   - إعدادات التوظيف (المدد والقوالب) من داخل النظام
--   - صلاحيات أدق: القرار، الحذف، الإعدادات
-- آمن للتشغيل أكثر من مرة
-- =====================================================================

-- ---------- ١) أعمدة جديدة على المتقدم ----------
alter table public.hire_candidates add column if not exists partner_at timestamptz;   -- موعد مقابلة الشريك
alter table public.hire_candidates add column if not exists source text;              -- مصدر المتقدم (تمهير، جامعة، لينكدإن…)
alter table public.hire_candidates add column if not exists city text;                -- المدينة
alter table public.hire_candidates add column if not exists decision_at timestamptz;  -- متى انسجل قرار الموارد البشرية (لمهلة الاعتذار)

-- ---------- ٢) توسيع القيم المسموحة (القيم القديمة كلها تبقى مسموحة) ----------
alter table public.hire_candidates drop constraint if exists hire_candidates_stage_check;
alter table public.hire_candidates add constraint hire_candidates_stage_check
  check (stage in ('new', 'screen_sent', 'screened', 'scheduling', 'interview', 'interviewed', 'onsite', 'partner', 'offer', 'closed'));
alter table public.hire_candidates drop constraint if exists hire_candidates_outcome_check;
alter table public.hire_candidates add constraint hire_candidates_outcome_check
  check (outcome in ('hired', 'reserve', 'rejected', 'withdrew', 'no_reply'));
alter table public.hire_candidates drop constraint if exists hire_candidates_decision_check;
alter table public.hire_candidates add constraint hire_candidates_decision_check
  check (decision in ('accepted', 'partner', 'onsite', 'reserve', 'rejected'));

-- ---------- ٣) صندوق الأفكار التطويرية ----------
create table if not exists public.hire_ideas (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title text not null,
  body text,
  status text not null default 'new' check (status in ('new', 'planned', 'done', 'dropped')),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists hire_ideas_ws_idx on public.hire_ideas (workspace_id, created_at desc);

-- ---------- ٤) إعدادات التوظيف لكل مساحة ----------
create table if not exists public.hire_settings (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  updated_by uuid references auth.users(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);

alter table public.hire_ideas enable row level security;
alter table public.hire_settings enable row level security;
drop policy if exists "hiring" on public.hire_ideas;
create policy "hiring" on public.hire_ideas for all
  using (public.has_perm(workspace_id, 'hiring.manage')) with check (public.has_perm(workspace_id, 'hiring.manage'));
drop policy if exists "hiring read" on public.hire_settings;
create policy "hiring read" on public.hire_settings for select using (public.has_perm(workspace_id, 'hiring.manage'));
drop policy if exists "hiring write" on public.hire_settings;
create policy "hiring write" on public.hire_settings for all
  using (public.has_perm(workspace_id, 'hiring.settings')) with check (public.has_perm(workspace_id, 'hiring.settings'));
grant select, insert, update, delete on public.hire_ideas, public.hire_settings to authenticated;

-- ---------- ٥) صلاحيات أدق ----------
-- الأدوار الحالية: اللي عنده إدارة التوظيف ياخذ الجديدة بنفس القيمة (ما يتغير شي على أحد)
update public.workspace_roles set perms = perms
  || case when perms ? 'hiring.decide' then '{}'::jsonb else jsonb_build_object('hiring.decide', coalesce((perms->>'hiring.manage')::boolean, false)) end
  || case when perms ? 'hiring.delete' then '{}'::jsonb else jsonb_build_object('hiring.delete', coalesce((perms->>'hiring.manage')::boolean, false)) end
  || case when perms ? 'hiring.settings' then '{}'::jsonb else jsonb_build_object('hiring.settings', coalesce((perms->>'hiring.manage')::boolean, false)) end;
update public.workspace_members set perms = perms
  || case when perms ? 'hiring.decide' then '{}'::jsonb else jsonb_build_object('hiring.decide', (perms->>'hiring.manage')::boolean) end
  || case when perms ? 'hiring.delete' then '{}'::jsonb else jsonb_build_object('hiring.delete', (perms->>'hiring.manage')::boolean) end
  || case when perms ? 'hiring.settings' then '{}'::jsonb else jsonb_build_object('hiring.settings', (perms->>'hiring.manage')::boolean) end
 where perms ? 'hiring.manage';

create or replace function public.tg_role_defaults() returns trigger
language plpgsql as $$
begin
  if not new.perms ? 'clients.manage' then
    new.perms := new.perms || jsonb_build_object('clients.manage', new.name in ('مدير', 'مشرف'));
  end if;
  if not new.perms ? 'hiring.manage' then
    new.perms := new.perms || jsonb_build_object('hiring.manage', new.name = 'مدير');
  end if;
  if not new.perms ? 'hiring.decide' then
    new.perms := new.perms || jsonb_build_object('hiring.decide', new.name = 'مدير');
  end if;
  if not new.perms ? 'hiring.delete' then
    new.perms := new.perms || jsonb_build_object('hiring.delete', new.name = 'مدير');
  end if;
  if not new.perms ? 'hiring.settings' then
    new.perms := new.perms || jsonb_build_object('hiring.settings', new.name = 'مدير');
  end if;
  return new;
end $$;

-- حذف المتقدم يحتاج صلاحية الحذف (فوق صلاحية الإدارة)
drop policy if exists "hiring delete" on public.hire_candidates;
create policy "hiring delete" on public.hire_candidates as restrictive for delete
  using (public.has_perm(workspace_id, 'hiring.delete'));

-- تسجيل قرار ما بعد المقابلة يحتاج صلاحية القرار
create or replace function public.tg_hire_decision_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.decision is distinct from old.decision
     and not public.has_perm(new.workspace_id, 'hiring.decide') then
    raise exception 'perm:hiring.decide';
  end if;
  if new.decision is distinct from old.decision then
    new.decision_at := case when new.decision is null then null else now() end;
  end if;
  return new;
end $$;
drop trigger if exists hire_decision_guard on public.hire_candidates;
create trigger hire_decision_guard before update on public.hire_candidates for each row execute function public.tg_hire_decision_guard();

-- سجل القرار: يسجّل تغيير قرار الموارد البشرية في سجل المتقدم
create or replace function public.tg_hire_decision_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.decision is distinct from old.decision then
    insert into hire_events (candidate_id, workspace_id, user_id, from_stage, to_stage, note)
    values (new.id, new.workspace_id, auth.uid(), new.stage, new.stage, 'القرار: ' || case new.decision
      when 'accepted' then 'مقبول' when 'partner' then 'يوصى بمقابلة الشريك' when 'onsite' then 'يحتاج حضورية'
      when 'reserve' then 'يرشح للاحتياط' when 'rejected' then 'مرفوض' else 'بدون قرار' end);
  end if;
  return new;
end $$;
drop trigger if exists hire_decision_log on public.hire_candidates;
create trigger hire_decision_log after update on public.hire_candidates for each row execute function public.tg_hire_decision_log();

-- القرارات المسجلة قبل هالتحديث: نعتبر وقتها وقت دخول المرحلة (العمود جديد، ما يتغير شي ثاني)
update public.hire_candidates set decision_at = stage_at where decision is not null and decision_at is null;

-- تحديث كاش واجهة البرمجة عشان تشوف الأعمدة الجديدة فورًا
notify pgrst, 'reload schema';
