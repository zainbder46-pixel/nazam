-- =====================================================================
-- ٨) نظام الفريق: صلاحيات مفصّلة، مسؤولين ومتابع، محادثة ومرفقات للمهمة،
--    سجل تغييرات بالسبب، خصوصية المهام، تقييم الموظفين، تذكير بالإيميل
-- =====================================================================

-- ---------- الأدوار والصلاحيات ----------
create table if not exists public.workspace_roles (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  color text not null default '#64748b',
  perms jsonb not null default '{}'::jsonb,
  is_default boolean not null default false,       -- الدور الافتراضي للمدعوين الجدد
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists workspace_roles_ws_idx on public.workspace_roles (workspace_id);

alter table public.workspace_members add column if not exists role_id uuid references public.workspace_roles(id) on delete set null;
alter table public.workspace_members add column if not exists perms jsonb not null default '{}'::jsonb;   -- استثناءات لكل شخص
alter table public.workspace_members add column if not exists title text;                                -- المسمى الوظيفي
alter table public.workspace_invites add column if not exists role_id uuid references public.workspace_roles(id) on delete set null;
alter table public.profiles add column if not exists notify_email boolean not null default true;

-- الصلاحيات: مالك المساحة والمساحة الشخصية = كل شي. غيرهم: استثناء الشخص ثم صلاحيات دوره
create or replace function public.has_perm(ws uuid, k text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when w.is_personal or m.role = 'owner' then true
      when m.perms ? k then (m.perms->>k)::boolean
      when r.id is not null then coalesce((r.perms->>k)::boolean, false)
      when m.role = 'editor' then k not in ('members.manage', 'permissions.manage')
      else k in ('pages.view', 'chat.use', 'finance.view', 'tasks.comment')
    end
    from workspace_members m join workspaces w on w.id = m.workspace_id
    left join workspace_roles r on r.id = m.role_id
    where m.workspace_id = ws and m.user_id = auth.uid()
  ), false);
$$;
grant execute on function public.has_perm(uuid, text) to authenticated;

-- أدوار افتراضية لكل مساحة مو شخصية
create or replace function public.seed_roles(ws uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from workspace_roles where workspace_id = ws) then return; end if;
  insert into workspace_roles (workspace_id, name, color, position, is_default, perms) values
  (ws, 'مدير', '#0f766e', 0, false, '{"tasks.view_all":true,"tasks.create":true,"tasks.assign":true,"tasks.edit_title":true,"tasks.edit_deadline":true,"tasks.edit_priority":true,"tasks.edit_people":true,"tasks.edit_status":true,"tasks.close":true,"tasks.delete":true,"tasks.edit_any":true,"tasks.comment":true,"tasks.attach":true,"tasks.delete_files":true,"reports.view":true,"lists.manage":true,"pages.view":true,"pages.edit":true,"chat.use":true,"finance.view":true,"finance.edit":true,"members.invite":true,"members.manage":true,"permissions.manage":true}'),
  (ws, 'مشرف', '#2563eb', 1, false, '{"tasks.view_all":true,"tasks.create":true,"tasks.assign":true,"tasks.edit_title":true,"tasks.edit_deadline":true,"tasks.edit_priority":true,"tasks.edit_people":true,"tasks.edit_status":true,"tasks.close":true,"tasks.delete":false,"tasks.edit_any":true,"tasks.comment":true,"tasks.attach":true,"tasks.delete_files":false,"reports.view":true,"lists.manage":true,"pages.view":true,"pages.edit":true,"chat.use":true,"finance.view":false,"finance.edit":false,"members.invite":true,"members.manage":false,"permissions.manage":false}'),
  (ws, 'موظف', '#7c3aed', 2, true, '{"tasks.view_all":false,"tasks.create":true,"tasks.assign":false,"tasks.edit_title":false,"tasks.edit_deadline":false,"tasks.edit_priority":false,"tasks.edit_people":false,"tasks.edit_status":true,"tasks.close":false,"tasks.delete":false,"tasks.edit_any":false,"tasks.comment":true,"tasks.attach":true,"tasks.delete_files":false,"reports.view":false,"lists.manage":false,"pages.view":true,"pages.edit":true,"chat.use":true,"finance.view":false,"finance.edit":false,"members.invite":false,"members.manage":false,"permissions.manage":false}'),
  (ws, 'متدرب', '#b45309', 3, false, '{"tasks.view_all":false,"tasks.create":false,"tasks.assign":false,"tasks.edit_title":false,"tasks.edit_deadline":false,"tasks.edit_priority":false,"tasks.edit_people":false,"tasks.edit_status":true,"tasks.close":false,"tasks.delete":false,"tasks.edit_any":false,"tasks.comment":true,"tasks.attach":true,"tasks.delete_files":false,"reports.view":false,"lists.manage":false,"pages.view":true,"pages.edit":false,"chat.use":true,"finance.view":false,"finance.edit":false,"members.invite":false,"members.manage":false,"permissions.manage":false}');
end $$;

create or replace function public.handle_new_workspace()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into workspace_members (workspace_id, user_id, role) values (new.id, new.owner_id, 'owner') on conflict do nothing;
  perform seed_workspace(new.id, new.owner_id, new.kind);
  if not new.is_personal then perform seed_roles(new.id); end if;
  return new;
end $$;

-- المساحات الحالية: أدوار + أعضاء حاليين (المحرر = مشرف، المشاهد = متدرب)
do $$
declare r record;
begin
  for r in select id from workspaces where not is_personal loop
    perform seed_roles(r.id);
  end loop;
  update workspace_members m set role_id = (select id from workspace_roles where workspace_id = m.workspace_id and name = 'مشرف')
    where m.role = 'editor' and m.role_id is null;
  update workspace_members m set role_id = (select id from workspace_roles where workspace_id = m.workspace_id and name = 'متدرب')
    where m.role = 'viewer' and m.role_id is null;
end $$;

alter table public.workspace_roles enable row level security;
drop policy if exists "roles read" on public.workspace_roles;
drop policy if exists "roles write" on public.workspace_roles;
create policy "roles read" on public.workspace_roles for select using (public.is_member(workspace_id));
create policy "roles write" on public.workspace_roles for all
  using (public.has_perm(workspace_id, 'permissions.manage')) with check (public.has_perm(workspace_id, 'permissions.manage'));
grant select, insert, update, delete on public.workspace_roles to authenticated;

-- الأعضاء: اللي عنده صلاحية إدارة الصلاحيات يعدّل الأدوار والاستثناءات، بس مو لنفسه ولا للمالك
drop policy if exists "members manage" on public.workspace_members;
create policy "members manage" on public.workspace_members for update
  using (role <> 'owner' and user_id <> auth.uid()
         and (public.has_perm(workspace_id, 'permissions.manage') or public.has_perm(workspace_id, 'members.manage')))
  with check (role in ('editor', 'viewer'));
drop policy if exists "members delete" on public.workspace_members;
create policy "members delete" on public.workspace_members for delete
  using ((public.has_perm(workspace_id, 'members.manage') and role <> 'owner') or (user_id = auth.uid() and role <> 'owner'));

drop policy if exists "invites insert" on public.workspace_invites;
create policy "invites insert" on public.workspace_invites for insert with check (public.has_perm(workspace_id, 'members.invite'));
drop policy if exists "invites delete" on public.workspace_invites;
create policy "invites delete" on public.workspace_invites for delete using (public.has_perm(workspace_id, 'members.invite'));

create or replace function public.respond_invite(invite uuid, accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare inv workspace_invites; rid uuid;
begin
  select * into inv from workspace_invites
   where id = invite and lower(email) = lower(auth.jwt()->>'email') and status = 'pending';
  if not found then raise exception 'الدعوة غير موجودة'; end if;
  if accept then
    rid := coalesce(inv.role_id, (select id from workspace_roles where workspace_id = inv.workspace_id and is_default limit 1));
    insert into workspace_members (workspace_id, user_id, role, role_id)
    values (inv.workspace_id, auth.uid(), inv.role, rid) on conflict do nothing;
    update workspace_invites set status = 'accepted' where id = invite;
  else
    update workspace_invites set status = 'declined' where id = invite;
  end if;
end $$;

-- ---------- المهام: مسؤولين ومتابعين ----------
alter table public.tasks drop constraint if exists tasks_status_check;
alter table public.tasks add constraint tasks_status_check check (status in ('todo', 'doing', 'review', 'done'));
alter table public.tasks add column if not exists change_reason text;          -- يُرسل مع التعديل ويُمسح بعد ما ينسجل
alter table public.tasks add column if not exists parent_title text;
alter table public.tasks add column if not exists comment_count int not null default 0;
alter table public.tasks add column if not exists file_count int not null default 0;
alter table public.tasks add column if not exists last_comment_at timestamptz;
alter table public.tasks add column if not exists replied_at timestamptz;      -- أول تفاعل من المسؤول
alter table public.tasks add column if not exists needs_follower boolean not null default false;  -- المسؤول يحتاج شي من المتابع

create table if not exists public.task_people (
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('assignee', 'follower')),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  added_by uuid references auth.users(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (task_id, user_id, kind)
);
create index if not exists task_people_user_idx on public.task_people (user_id);
create index if not exists task_people_ws_idx on public.task_people (workspace_id);

-- المسؤول القديم يصير أول مسؤول
insert into public.task_people (task_id, user_id, kind, workspace_id)
select id, assignee_id, 'assignee', workspace_id from public.tasks where assignee_id is not null
on conflict do nothing;

-- مين يشوف المهمة: المعنيين فيها (المنشئ، المسؤولين، المتابعين، المدعوين)، ومن يشوف الكل،
-- والمهمة غير المسندة يشوفها كل الأعضاء، والفرعية يشوفها المعنيين بالمهمة الأم
create or replace function public.task_visible(p_ws uuid, p_id uuid, p_created_by uuid, p_parent uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_member(p_ws) and (
    public.has_perm(p_ws, 'tasks.view_all')
    or p_created_by = auth.uid()
    or exists (select 1 from task_people where task_id = p_id and user_id = auth.uid())
    or exists (select 1 from task_attendees where task_id = p_id and user_id = auth.uid())
    or (p_parent is null and not exists (select 1 from task_people where task_id = p_id and kind = 'assignee'))
    or (p_parent is not null and exists (
          select 1 from tasks pt where pt.id = p_parent and (pt.created_by = auth.uid()
            or exists (select 1 from task_people where task_id = p_parent and user_id = auth.uid()))))
  );
$$;
create or replace function public.can_see_task(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select task_visible(workspace_id, id, created_by, parent_id) from tasks where id = p_id), false);
$$;
grant execute on function public.task_visible(uuid, uuid, uuid, uuid), public.can_see_task(uuid) to authenticated;

drop policy if exists "tasks read" on public.tasks;
drop policy if exists "tasks write" on public.tasks;
drop policy if exists "tasks insert" on public.tasks;
drop policy if exists "tasks update" on public.tasks;
drop policy if exists "tasks delete" on public.tasks;
create policy "tasks read" on public.tasks for select using (public.task_visible(workspace_id, id, created_by, parent_id));
create policy "tasks insert" on public.tasks for insert with check (public.has_perm(workspace_id, 'tasks.create'));
create policy "tasks update" on public.tasks for update
  using (public.task_visible(workspace_id, id, created_by, parent_id) and public.is_member(workspace_id))
  with check (public.is_member(workspace_id));
create policy "tasks delete" on public.tasks for delete
  using (public.task_visible(workspace_id, id, created_by, parent_id)
         and (created_by = auth.uid() or public.has_perm(workspace_id, 'tasks.delete')));

alter table public.task_people enable row level security;
drop policy if exists "people read" on public.task_people;
create policy "people read" on public.task_people for select using (public.can_see_task(task_id));
grant select on public.task_people to authenticated;

-- سجل التغييرات
create table if not exists public.task_events (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  field text not null,
  old_value text,
  new_value text,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists task_events_task_idx on public.task_events (task_id, created_at);
alter table public.task_events enable row level security;
drop policy if exists "events read" on public.task_events;
create policy "events read" on public.task_events for select using (public.can_see_task(task_id));
grant select on public.task_events to authenticated;

create or replace function public.person_name(u uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(full_name, ''), split_part(email, '@', 1), 'عضو') from profiles where id = u;
$$;

-- حارس التعديل: كل حقل له صلاحيته، وتغيير المهلة أو الأولوية لمهمة مسندة لغيرك يحتاج سبب
create or replace function public.tg_task_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); w workspaces; fol boolean; inv boolean; boss boolean; others boolean;
  r text := nullif(trim(new.change_reason), ''); recurring_done boolean;
begin
  new.change_reason := null;
  if tg_op = 'INSERT' then
    if new.parent_id is not null then select title into new.parent_title from tasks where id = new.parent_id; end if;
    return new;
  end if;
  if new.parent_id is distinct from old.parent_id then
    new.parent_title := (select title from tasks where id = new.parent_id);
  end if;
  if uid is null then return new; end if;
  select * into w from workspaces where id = new.workspace_id;
  if w.is_personal then return new; end if;

  fol := old.created_by = uid or exists (select 1 from task_people where task_id = old.id and user_id = uid and kind = 'follower');
  inv := fol or exists (select 1 from task_people where task_id = old.id and user_id = uid);
  boss := has_perm(new.workspace_id, 'tasks.edit_any');
  others := exists (select 1 from task_people where task_id = old.id and kind = 'assignee' and user_id <> uid);
  recurring_done := new.recurrence <> 'none' and new.recurrence = old.recurrence
    and new.due_date is distinct from old.due_date and new.due_date > old.due_date
    and new.title = old.title and new.priority = old.priority;

  if (new.title, new.notes, new.list_id, new.area, new.kind, new.location, new.end_time, new.recurrence, new.remind_before)
     is distinct from (old.title, old.notes, old.list_id, old.area, old.kind, old.location, old.end_time, old.recurrence, old.remind_before)
     and not (fol or (has_perm(new.workspace_id, 'tasks.edit_title') and (inv or boss))) then
    raise exception 'perm:tasks.edit_title';
  end if;
  if (new.due_date, new.due_time) is distinct from (old.due_date, old.due_time) and not recurring_done
     and not (fol or (has_perm(new.workspace_id, 'tasks.edit_deadline') and (inv or boss))) then
    raise exception 'perm:tasks.edit_deadline';
  end if;
  if new.priority <> old.priority and not (fol or (has_perm(new.workspace_id, 'tasks.edit_priority') and (inv or boss))) then
    raise exception 'perm:tasks.edit_priority';
  end if;
  if new.assignee_id is distinct from old.assignee_id and coalesce(current_setting('nz.people', true), '') <> '1' then
    raise exception 'perm:tasks.edit_people';
  end if;
  if new.status <> old.status then
    if new.status = 'done' and not (fol or (has_perm(new.workspace_id, 'tasks.close') and (inv or boss))) then
      if inv and has_perm(new.workspace_id, 'tasks.edit_status') then
        new.status := 'review'; new.completed_at := null;            -- المسؤول يخلّص، والمتابع يقفل
      else
        raise exception 'perm:tasks.close';
      end if;
    elsif new.status <> 'done' and not (fol or ((has_perm(new.workspace_id, 'tasks.edit_status') or has_perm(new.workspace_id, 'tasks.close')) and (inv or boss))) then
      raise exception 'perm:tasks.edit_status';
    end if;
  end if;

  -- السبب إجباري لما تغيّر مهلة أو أولوية مهمة مسندة لغيرك
  if others and r is null and not recurring_done and (
       (old.due_date is not null and new.due_date is distinct from old.due_date)
    or (old.due_time is not null and new.due_time is distinct from old.due_time)
    or new.priority <> old.priority) then
    raise exception 'reason_required';
  end if;

  if new.status <> old.status and exists (select 1 from task_people where task_id = old.id and user_id = uid and kind = 'assignee') then
    new.replied_at := coalesce(old.replied_at, now());
    if new.status in ('review', 'done') then new.needs_follower := false; end if;
  end if;

  -- السجل
  if (new.due_date, new.due_time) is distinct from (old.due_date, old.due_time) and not recurring_done then
    insert into task_events (task_id, workspace_id, user_id, field, old_value, new_value, reason)
    values (old.id, old.workspace_id, uid, 'deadline',
      nullif(trim(coalesce(old.due_date::text, '') || ' ' || coalesce(to_char(old.due_time, 'HH24:MI'), '')), ''),
      nullif(trim(coalesce(new.due_date::text, '') || ' ' || coalesce(to_char(new.due_time, 'HH24:MI'), '')), ''), r);
  end if;
  if new.priority <> old.priority then
    insert into task_events (task_id, workspace_id, user_id, field, old_value, new_value, reason)
    values (old.id, old.workspace_id, uid, 'priority', old.priority::text, new.priority::text, r);
  end if;
  if new.status <> old.status then
    insert into task_events (task_id, workspace_id, user_id, field, old_value, new_value, reason)
    values (old.id, old.workspace_id, uid, 'status', old.status, new.status, r);
  end if;
  if new.title <> old.title then
    insert into task_events (task_id, workspace_id, user_id, field, old_value, new_value, reason)
    values (old.id, old.workspace_id, uid, 'title', old.title, new.title, r);
  end if;
  return new;
end $$;
drop trigger if exists task_guard on public.tasks;
create trigger task_guard before insert or update on public.tasks for each row execute function public.tg_task_guard();

-- اسم المهمة الأم يتحدّث في الفرعيات
create or replace function public.tg_parent_title() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.title is distinct from old.title then
    update tasks set parent_title = new.title where parent_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists parent_title on public.tasks;
create trigger parent_title after update of title on public.tasks for each row execute function public.tg_parent_title();
update public.tasks c set parent_title = p.title from public.tasks p where c.parent_id = p.id and c.parent_title is null;

-- تحديد المسؤولين والمتابعين (الطريقة الوحيدة لتغييرهم)
create table if not exists public.email_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  task_id uuid references public.tasks(id) on delete cascade,
  actor uuid,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.email_queue enable row level security;

create or replace function public.set_task_people(p_task uuid, p_assignees uuid[], p_followers uuid[], p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); t tasks; w workspaces; fol boolean; inv boolean;
  old_a uuid[]; old_f uuid[]; new_a uuid[]; new_f uuid[]; u uuid; r text := nullif(trim(p_reason), '');
begin
  select * into t from tasks where id = p_task;
  if t is null or not task_visible(t.workspace_id, t.id, t.created_by, t.parent_id) then raise exception 'forbidden'; end if;
  select * into w from workspaces where id = t.workspace_id;
  new_a := array(select distinct x from unnest(coalesce(p_assignees, '{}')) x where x is not null);
  new_f := array(select distinct x from unnest(coalesce(p_followers, '{}')) x where x is not null);
  old_a := array(select user_id from task_people where task_id = p_task and kind = 'assignee');
  old_f := array(select user_id from task_people where task_id = p_task and kind = 'follower');

  if not w.is_personal then
    fol := t.created_by = uid or uid = any(old_f);
    inv := fol or uid = any(old_a);
    if not (fol or (has_perm(w.id, 'tasks.edit_people') and (inv or has_perm(w.id, 'tasks.edit_any')))) then
      raise exception 'perm:tasks.edit_people';
    end if;
    if exists (select 1 from unnest(new_a) x where x <> uid and not (x = any(old_a))) and not has_perm(w.id, 'tasks.assign') then
      raise exception 'perm:tasks.assign';
    end if;
    if exists (select 1 from unnest(new_a || new_f) x where not exists (select 1 from workspace_members m where m.workspace_id = w.id and m.user_id = x)) then
      raise exception 'not_member';
    end if;
    -- تغيير مسؤول موجود (مو أول إسناد) يحتاج سبب
    if r is null and exists (select 1 from unnest(old_a) x where x <> uid and not (x = any(new_a))) then
      raise exception 'reason_required';
    end if;
  end if;

  delete from task_people where task_id = p_task and ((kind = 'assignee' and not (user_id = any(new_a))) or (kind = 'follower' and not (user_id = any(new_f))));
  insert into task_people (task_id, user_id, kind, workspace_id, added_by)
  select p_task, x, 'assignee', t.workspace_id, uid from unnest(new_a) x on conflict do nothing;
  insert into task_people (task_id, user_id, kind, workspace_id, added_by)
  select p_task, x, 'follower', t.workspace_id, uid from unnest(new_f) x on conflict do nothing;

  perform set_config('nz.people', '1', true);
  update tasks set assignee_id = new_a[1] where id = p_task and assignee_id is distinct from new_a[1];
  perform set_config('nz.people', '', true);

  if old_a is distinct from new_a and not (coalesce(array_length(old_a, 1), 0) = 0 and coalesce(array_length(new_a, 1), 0) = 0) then
    insert into task_events (task_id, workspace_id, user_id, field, old_value, new_value, reason)
    values (p_task, t.workspace_id, uid, 'assignees',
      (select string_agg(person_name(x), '، ') from unnest(old_a) x),
      (select string_agg(person_name(x), '، ') from unnest(new_a) x), r);
  end if;
  if old_f is distinct from new_f and not (coalesce(array_length(old_f, 1), 0) = 0 and coalesce(array_length(new_f, 1), 0) = 0) then
    insert into task_events (task_id, workspace_id, user_id, field, old_value, new_value, reason)
    values (p_task, t.workspace_id, uid, 'followers',
      (select string_agg(person_name(x), '، ') from unnest(old_f) x),
      (select string_agg(person_name(x), '، ') from unnest(new_f) x), r);
  end if;

  -- إشعار + إيميل للمسؤولين الجدد، وإشعار للمتابعين الجدد
  foreach u in array new_a loop
    if u <> uid and not (u = any(old_a)) then
      perform queue_shared(t.workspace_id, uid, u, 'أسند لك: ' || t.title, '/tasks?open=' || p_task);
      insert into email_queue (user_id, kind, task_id, actor) values (u, 'assigned', p_task, uid);
    end if;
  end loop;
  foreach u in array new_f loop
    if u <> uid and not (u = any(old_f)) then
      perform queue_shared(t.workspace_id, uid, u, 'أضافك متابع على: ' || t.title, '/tasks?open=' || p_task);
    end if;
  end loop;
end $$;
grant execute on function public.set_task_people(uuid, uuid[], uuid[], text) to authenticated;

-- الإشعارات: الإسناد صار من set_task_people، وتحديثات الحالة توصل للمعنيين بس (خصوصية)
create or replace function public.tg_task_events() returns trigger
language plpgsql security definer set search_path = public as $$
declare actor uuid := auth.uid(); u uuid;
begin
  if actor is null or tg_op = 'INSERT' then return new; end if;
  if new.status is distinct from old.status and new.status in ('review', 'done') then
    for u in select distinct x from (
        select new.created_by as x union select user_id from task_people where task_id = new.id
      ) s where x is not null and x <> actor loop
      perform queue_shared(new.workspace_id, actor, u,
        case when new.status = 'review' then 'خلّص وينتظر إقفالك: ' else 'أقفل ✅ ' end || new.title, '/tasks?open=' || new.id);
    end loop;
  end if;
  return new;
end $$;
create or replace function public.tg_completion_events() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  return new;  -- إشعار الإنجاز صار من tg_task_events للمعنيين فقط
end $$;

-- التذكير على الجوال: يوصل لكل المسؤولين والمتابعين
create or replace function public.push_candidates(p_secret text) returns json
language plpgsql stable security definer set search_path = public as $$
declare loc timestamp := (now() at time zone 'Asia/Riyadh');
begin
  if not push_ok(p_secret) then raise exception 'forbidden'; end if;
  return json_build_object(
    'vapid_public', (select value from push_config where key = 'vapid_public'),
    'vapid_private', (select value from push_config where key = 'vapid_private'),
    'subs', coalesce((select json_agg(json_build_object('user_id', s.user_id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth,
        'city', p.city, 'tasks', p.notify_tasks, 'prayers', p.notify_prayers))
      from push_subscriptions s join profiles p on p.id = s.user_id), '[]'::json),
    'tasks', coalesce((select json_agg(x) from (
      select t.id, t.title, t.kind, t.location, coalesce(t.remind_before, 0) as before, w.icon || ' ' || w.name as ws,
        to_char(t.due_date, 'YYYY-MM-DD') || ' ' || to_char(t.due_time, 'HH24:MI') as due,
        to_char(t.due_time, 'HH24:MI') as at,
        array(select distinct u from unnest(
          coalesce((select array_agg(p.user_id) from task_people p where p.task_id = t.id), '{}')
          || case when not exists (select 1 from task_people p where p.task_id = t.id and p.kind = 'assignee')
               then array[case when w.is_personal then w.owner_id else t.created_by end] else '{}'::uuid[] end
          || coalesce((select array_agg(a.user_id) from task_attendees a where a.task_id = t.id and a.response <> 'no'), '{}')
          || case when t.kind = 'meeting' then array[t.created_by] else '{}'::uuid[] end
        ) u where u is not null) as users
      from tasks t join workspaces w on w.id = t.workspace_id
      where t.status not in ('done', 'review') and t.due_date is not null and t.due_time is not null
        and (t.due_date + t.due_time - make_interval(mins => coalesce(t.remind_before, 0))) > loc - interval '15 minutes'
        and (t.due_date + t.due_time - make_interval(mins => coalesce(t.remind_before, 0))) <= loc
    ) x), '[]'::json)
  );
end $$;

-- ---------- محادثة المهمة ومرفقاتها ----------
create table if not exists public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  body text not null default '',
  files jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index if not exists task_comments_task_idx on public.task_comments (task_id, created_at);

create table if not exists public.task_files (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  comment_id uuid references public.task_comments(id) on delete set null,
  path text not null unique,
  name text not null,
  size bigint not null default 0,
  mime text,
  uploaded_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists task_files_task_idx on public.task_files (task_id);

create table if not exists public.task_reads (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (user_id, task_id)
);

alter table public.task_comments enable row level security;
alter table public.task_files enable row level security;
alter table public.task_reads enable row level security;
drop policy if exists "comments read" on public.task_comments;
drop policy if exists "comments insert" on public.task_comments;
drop policy if exists "comments update" on public.task_comments;
drop policy if exists "comments delete" on public.task_comments;
create policy "comments read" on public.task_comments for select using (public.can_see_task(task_id));
create policy "comments insert" on public.task_comments for insert
  with check (user_id = auth.uid() and public.can_see_task(task_id) and public.has_perm(workspace_id, 'tasks.comment'));
create policy "comments update" on public.task_comments for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "comments delete" on public.task_comments for delete using (user_id = auth.uid());
drop policy if exists "files read" on public.task_files;
drop policy if exists "files insert" on public.task_files;
drop policy if exists "files delete" on public.task_files;
create policy "files read" on public.task_files for select using (public.can_see_task(task_id));
create policy "files insert" on public.task_files for insert
  with check (uploaded_by = auth.uid() and public.can_see_task(task_id) and public.has_perm(workspace_id, 'tasks.attach'));
create policy "files delete" on public.task_files for delete
  using (public.can_see_task(task_id) and (uploaded_by = auth.uid() or public.has_perm(workspace_id, 'tasks.delete_files')));
drop policy if exists "own reads" on public.task_reads;
create policy "own reads" on public.task_reads for all using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.task_comments, public.task_files, public.task_reads to authenticated;

create or replace function public.tg_comment_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare t tasks; u uuid; is_assignee boolean; is_fol boolean; preview text;
begin
  select * into t from tasks where id = new.task_id;
  is_assignee := exists (select 1 from task_people where task_id = t.id and user_id = new.user_id and kind = 'assignee');
  is_fol := t.created_by = new.user_id or exists (select 1 from task_people where task_id = t.id and user_id = new.user_id and kind = 'follower');
  perform set_config('nz.people', '', true);
  update tasks set comment_count = comment_count + 1, last_comment_at = new.created_at,
    replied_at = case when is_assignee then coalesce(replied_at, new.created_at) else replied_at end,
    needs_follower = case when is_fol and not is_assignee then false else needs_follower end
  where id = t.id;
  preview := left(case when new.body <> '' then new.body else '📎 مرفق' end, 80);
  for u in select distinct x from (
      select t.created_by as x union select user_id from task_people where task_id = t.id
      union select pt.created_by from tasks pt where pt.id = t.parent_id
      union select user_id from task_people where task_id = t.parent_id and kind = 'follower'
    ) s where x is not null and x <> new.user_id loop
    perform queue_shared(t.workspace_id, new.user_id, u, '💬 على «' || t.title || '»: ' || preview, '/tasks?open=' || t.id);
  end loop;
  return new;
end $$;
drop trigger if exists comment_after on public.task_comments;
create trigger comment_after after insert on public.task_comments for each row execute function public.tg_comment_after();

create or replace function public.tg_comment_deleted() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update tasks set comment_count = greatest(0, comment_count - 1) where id = old.task_id;
  return old;
end $$;
drop trigger if exists comment_deleted on public.task_comments;
create trigger comment_deleted after delete on public.task_comments for each row execute function public.tg_comment_deleted();

create or replace function public.tg_file_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update tasks set file_count = file_count + 1 where id = new.task_id; return new;
  else
    update tasks set file_count = greatest(0, file_count - 1) where id = old.task_id; return old;
  end if;
end $$;
drop trigger if exists file_count on public.task_files;
create trigger file_count after insert or delete on public.task_files for each row execute function public.tg_file_count();

-- المسؤول يطلب شي من المتابع (بدون صلاحية تعديل)
create or replace function public.set_needs_follower(p_task uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from task_people where task_id = p_task and user_id = auth.uid()) then raise exception 'forbidden'; end if;
  update tasks set needs_follower = p_on, replied_at = coalesce(replied_at, now()) where id = p_task;
  if p_on then
    insert into task_events (task_id, workspace_id, user_id, field, new_value)
    select id, workspace_id, auth.uid(), 'needs', 'يحتاج رد المتابع' from tasks where id = p_task;
  end if;
end $$;
grant execute on function public.set_needs_follower(uuid, boolean) to authenticated;

-- تخزين المرفقات: المسار = مساحة/مهمة/ملف
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit) values ('task-files', 'task-files', false, 52428800)
      on conflict (id) do nothing;
    execute 'drop policy if exists "task files read" on storage.objects';
    execute 'drop policy if exists "task files upload" on storage.objects';
    execute 'drop policy if exists "task files delete" on storage.objects';
    execute $p$create policy "task files read" on storage.objects for select to authenticated
      using (bucket_id = 'task-files' and public.can_see_task((storage.foldername(name))[2]::uuid))$p$;
    execute $p$create policy "task files upload" on storage.objects for insert to authenticated
      with check (bucket_id = 'task-files' and public.can_see_task((storage.foldername(name))[2]::uuid)
        and public.has_perm((storage.foldername(name))[1]::uuid, 'tasks.attach'))$p$;
    execute $p$create policy "task files delete" on storage.objects for delete to authenticated
      using (bucket_id = 'task-files' and (owner = auth.uid() or public.has_perm((storage.foldername(name))[1]::uuid, 'tasks.delete_files')))$p$;
  end if;
end $$;

-- ---------- باقي الأقسام تتبع الصلاحيات ----------
drop policy if exists "pages read" on public.pages;
drop policy if exists "pages write" on public.pages;
create policy "pages read" on public.pages for select using (public.is_member(workspace_id) and public.has_perm(workspace_id, 'pages.view'));
create policy "pages write" on public.pages for all using (public.has_perm(workspace_id, 'pages.edit')) with check (public.has_perm(workspace_id, 'pages.edit'));
drop policy if exists "lists write" on public.task_lists;
create policy "lists write" on public.task_lists for all using (public.has_perm(workspace_id, 'lists.manage')) with check (public.has_perm(workspace_id, 'lists.manage'));
drop policy if exists "members read" on public.messages;
drop policy if exists "members send" on public.messages;
create policy "members read" on public.messages for select using (public.is_member(workspace_id) and public.has_perm(workspace_id, 'chat.use'));
create policy "members send" on public.messages for insert with check (public.is_member(workspace_id) and user_id = auth.uid() and public.has_perm(workspace_id, 'chat.use'));
do $$
declare t text;
begin
  foreach t in array array['fin_categories','transactions','obligations','savings_goals','fin_wallets','fin_accounts','fin_incomes'] loop
    execute format('drop policy if exists "ws read" on public.%I', t);
    execute format('drop policy if exists "ws write" on public.%I', t);
    execute format('create policy "ws read" on public.%I for select using (public.is_member(workspace_id) and public.has_perm(workspace_id, %L))', t, 'finance.view');
    execute format('create policy "ws write" on public.%I for all using (public.has_perm(workspace_id, %L)) with check (public.has_perm(workspace_id, %L))', t, 'finance.edit', 'finance.edit');
  end loop;
end $$;

-- ---------- تقييم الموظفين ----------
-- 100 نقطة: ينقص على التأخير (العاجل أكثر)، ويزيد شوي على الإنجاز في الوقت
create or replace function public.employee_scores(p_ws uuid, p_from date, p_to date)
returns table (user_id uuid, open_count int, done_count int, on_time int, late int, overdue int, exceeded int, score int, notes text)
language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Riyadh')::date; all_ok boolean;
begin
  if not is_member(p_ws) then raise exception 'forbidden'; end if;
  all_ok := has_perm(p_ws, 'reports.view');
  return query
  with mine as (
    select m.user_id as uid, t.*,
      case t.priority when 3 then 3 when 2 then 2 else 1 end as w,
      (t.completed_at at time zone 'Asia/Riyadh')::date as done_d
    from workspace_members m
    join task_people p on p.user_id = m.user_id and p.kind = 'assignee' and p.workspace_id = p_ws
    join tasks t on t.id = p.task_id
    where m.workspace_id = p_ws and (all_ok or m.user_id = auth.uid())
  ), agg as (
    select uid,
      count(*) filter (where status not in ('done')) as o,
      count(*) filter (where status = 'done' and done_d between p_from and p_to) as dn,
      count(*) filter (where status = 'done' and done_d between p_from and p_to and (due_date is null or done_d <= due_date)) as ot,
      count(*) filter (where status = 'done' and done_d between p_from and p_to and due_date is not null and done_d > due_date) as lt,
      count(*) filter (where status not in ('done', 'review') and due_date < d) as ov,
      count(*) filter (where status not in ('done', 'review') and due_date < d - 10) as ex,
      coalesce(sum(case when status = 'done' and done_d between p_from and p_to and due_date is not null and done_d > due_date
                        then w * 2 + least(10, done_d - due_date) / 3 else 0 end), 0) as late_pen,
      coalesce(sum(case when status not in ('done', 'review') and due_date < d
                        then w * 2 + least(15, d - due_date) / 2 else 0 end), 0) as open_pen
    from mine group by uid
  )
  select m.user_id, coalesce(a.o, 0)::int, coalesce(a.dn, 0)::int, coalesce(a.ot, 0)::int, coalesce(a.lt, 0)::int,
    coalesce(a.ov, 0)::int, coalesce(a.ex, 0)::int,
    greatest(0, least(100, 100 - coalesce(a.late_pen, 0) - coalesce(a.open_pen, 0) + least(10, coalesce(a.ot, 0))))::int,
    concat_ws(' · ',
      case when coalesce(a.ot, 0) > 0 then a.ot || ' في وقتها (+' || least(10, a.ot) || ')' end,
      case when coalesce(a.lt, 0) > 0 then a.lt || ' تأخر تسليمها (−' || a.late_pen || ')' end,
      case when coalesce(a.ov, 0) > 0 then a.ov || ' متأخرة مفتوحة (−' || a.open_pen || ')' end)
  from workspace_members m left join agg a on a.uid = m.user_id
  where m.workspace_id = p_ws and (all_ok or m.user_id = auth.uid());
end $$;
grant execute on function public.employee_scores(uuid, date, date) to authenticated;

-- ---------- الإيميلات ----------
create or replace function public.email_take(p_secret text) returns json
language plpgsql security definer set search_path = public as $$
declare res json;
begin
  if not push_ok(p_secret) then raise exception 'forbidden'; end if;
  with picked as (
    update email_queue set sent_at = now()
    where id in (select id from email_queue where sent_at is null order by created_at limit 50)
    returning *
  )
  select coalesce(json_agg(json_build_object(
    'kind', q.kind, 'to', p.email, 'name', person_name(q.user_id), 'actor', person_name(q.actor),
    'task_id', t.id, 'title', t.title, 'ws', w.icon || ' ' || w.name, 'due', t.due_date, 'time', to_char(t.due_time, 'HH24:MI'),
    'priority', t.priority, 'notes', left(coalesce(t.notes, ''), 300),
    'followers', (select string_agg(person_name(x.user_id), '، ') from task_people x where x.task_id = t.id and x.kind = 'follower')
  )), '[]'::json) into res
  from picked q join profiles p on p.id = q.user_id join tasks t on t.id = q.task_id join workspaces w on w.id = t.workspace_id
  where p.notify_email and p.email is not null and t.status <> 'done';
  return res;
end $$;

create or replace function public.email_digest(p_secret text) returns json
language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Riyadh')::date;
begin
  if not push_ok(p_secret) then raise exception 'forbidden'; end if;
  return coalesce((select json_agg(x) from (
    select p.email as "to", person_name(p.id) as name,
      json_agg(json_build_object('id', t.id, 'title', t.title, 'ws', w.icon || ' ' || w.name, 'due', t.due_date,
        'priority', t.priority, 'late', case when t.due_date < d then d - t.due_date else 0 end,
        'new', tp.added_at > now() - interval '1 day', 'status', t.status)
        order by (t.due_date < d) desc, t.priority desc, t.due_date nulls last) as tasks
    from task_people tp
    join tasks t on t.id = tp.task_id and t.status not in ('done', 'review')
    join workspaces w on w.id = t.workspace_id and not w.is_personal
    join profiles p on p.id = tp.user_id and p.notify_email and p.email is not null
    where tp.kind = 'assignee'
      and (tp.added_at > now() - interval '1 day' or t.due_date < d or t.due_date between d and d + 1)
    group by p.id, p.email
  ) x), '[]'::json);
end $$;
revoke execute on function public.email_take(text), public.email_digest(text) from public;
grant execute on function public.email_take(text), public.email_digest(text) to anon, authenticated;

-- ---------- تحديث لحظي ----------
do $$ begin alter publication supabase_realtime add table public.task_comments; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.task_people; exception when others then null; end $$;

-- الملخص اليومي 7 الصبح بتوقيت الرياض
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('nz-email-daily') where exists (select 1 from cron.job where jobname = 'nz-email-daily');
    perform cron.schedule('nz-email-daily', '0 4 * * *',
      $c$ select net.http_get('https://nazam-lyart.vercel.app/api/email/daily?s=' || (select value from public.push_config where key = 'cron_secret')) $c$);
  end if;
end $$;
