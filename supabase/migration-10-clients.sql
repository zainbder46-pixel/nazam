-- =====================================================================
-- ١٠) العملاء والأقسام + تقييم يحتسب بعد الاعتماد
-- =====================================================================

-- ---------- العملاء ----------
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null,
  parent_id uuid references public.clients(id) on delete set null,   -- عميل تابع لعميل (الظاهري ← وثقى)
  color text not null default '#0f766e',
  position int not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists clients_ws_idx on public.clients (workspace_id, position);
alter table public.clients enable row level security;
drop policy if exists "clients read" on public.clients;
drop policy if exists "clients write" on public.clients;
create policy "clients read" on public.clients for select using (public.is_member(workspace_id));
create policy "clients write" on public.clients for all
  using (public.has_perm(workspace_id, 'clients.manage')) with check (public.has_perm(workspace_id, 'clients.manage'));
grant select, insert, update, delete on public.clients to authenticated;

alter table public.tasks add column if not exists client_id uuid references public.clients(id) on delete set null;
create index if not exists tasks_client_idx on public.tasks (client_id);

-- المهمة الفرعية تاخذ عميل وقسم أمها
create or replace function public.tg_task_inherit() returns trigger
language plpgsql security definer set search_path = public as $$
declare p tasks;
begin
  if new.parent_id is not null and (new.client_id is null or new.list_id is null) then
    select * into p from tasks where id = new.parent_id;
    new.client_id := coalesce(new.client_id, p.client_id);
    new.list_id := coalesce(new.list_id, p.list_id);
  end if;
  return new;
end $$;
drop trigger if exists task_inherit on public.tasks;
create trigger task_inherit before insert on public.tasks for each row execute function public.tg_task_inherit();

-- صلاحية إدارة العملاء: للمدير والمشرف
update public.workspace_roles set perms = perms || jsonb_build_object('clients.manage', name in ('مدير', 'مشرف'))
 where not perms ? 'clients.manage';
create or replace function public.tg_role_defaults() returns trigger
language plpgsql as $$
begin
  if not new.perms ? 'clients.manage' then
    new.perms := new.perms || jsonb_build_object('clients.manage', new.name in ('مدير', 'مشرف'));
  end if;
  return new;
end $$;
drop trigger if exists role_defaults on public.workspace_roles;
create trigger role_defaults before insert on public.workspace_roles for each row execute function public.tg_role_defaults();

-- ---------- التسليم والاعتماد ----------
alter table public.tasks add column if not exists delivered_at timestamptz;   -- متى سلّمها المسؤول
alter table public.tasks add column if not exists approved_by uuid;            -- مين اعتمدها وقفلها

-- الاسم يبدأ بـ zz عشان يشتغل بعد task_guard (اللي ممكن يحوّل «منجزة» إلى «تنتظر إقفال»)
create or replace function public.tg_task_delivery() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'review' then
      new.delivered_at := now(); new.approved_by := null;
    elsif new.status = 'done' then
      new.approved_by := auth.uid();
      new.delivered_at := case when old.status = 'review' then coalesce(old.delivered_at, now()) else now() end;
    else
      new.delivered_at := null; new.approved_by := null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists zz_task_delivery on public.tasks;
create trigger zz_task_delivery before update on public.tasks for each row execute function public.tg_task_delivery();

update public.tasks set delivered_at = completed_at where status = 'done' and delivered_at is null;

-- ---------- التقييم ----------
-- يبدأ من 100. الزيادة بس على مهمة اعتمدها شخص غير المسؤول نفسه وانسلّمت قبل مهلتها.
-- التأخير يحتسب بتاريخ التسليم (مو تاريخ الاعتماد)، والعاجل ينقص أكثر، والمتأخرة المفتوحة تنقص كل ما طالت.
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
      (t.completed_at at time zone 'Asia/Riyadh')::date as done_d,
      (coalesce(t.delivered_at, t.completed_at) at time zone 'Asia/Riyadh')::date as del_d,
      (t.approved_by is not null and t.approved_by <> m.user_id) as approved
    from workspace_members m
    join task_people p on p.user_id = m.user_id and p.kind = 'assignee' and p.workspace_id = p_ws
    join tasks t on t.id = p.task_id
    where m.workspace_id = p_ws and (all_ok or m.user_id = auth.uid())
  ), agg as (
    select uid,
      count(*) filter (where status <> 'done') as o,
      count(*) filter (where status = 'done' and done_d between p_from and p_to) as dn,
      count(*) filter (where status = 'done' and done_d between p_from and p_to and approved and (due_date is null or del_d <= due_date)) as ot,
      count(*) filter (where status = 'done' and done_d between p_from and p_to and due_date is not null and del_d > due_date) as lt,
      count(*) filter (where status not in ('done', 'review') and due_date < d) as ov,
      count(*) filter (where status not in ('done', 'review') and due_date < d - 10) as ex,
      coalesce(sum(case when status = 'done' and done_d between p_from and p_to and due_date is not null and del_d > due_date
                        then w * 2 + least(10, del_d - due_date) / 3 else 0 end), 0) as late_pen,
      coalesce(sum(case when status not in ('done', 'review') and due_date < d
                        then w * 2 + least(15, d - due_date) / 2 else 0 end), 0) as open_pen
    from mine group by uid
  )
  select m.user_id, coalesce(a.o, 0)::int, coalesce(a.dn, 0)::int, coalesce(a.ot, 0)::int, coalesce(a.lt, 0)::int,
    coalesce(a.ov, 0)::int, coalesce(a.ex, 0)::int,
    greatest(0, least(100, 100 - coalesce(a.late_pen, 0) - coalesce(a.open_pen, 0) + least(10, coalesce(a.ot, 0))))::int,
    concat_ws(' · ',
      case when coalesce(a.ot, 0) > 0 then a.ot || ' اعتُمدت في وقتها (+' || least(10, a.ot) || ')' end,
      case when coalesce(a.lt, 0) > 0 then a.lt || ' تسلّمت متأخرة (−' || a.late_pen || ')' end,
      case when coalesce(a.ov, 0) > 0 then a.ov || ' متأخرة مفتوحة (−' || a.open_pen || ')' end)
  from workspace_members m left join agg a on a.uid = m.user_id
  where m.workspace_id = p_ws and (all_ok or m.user_id = auth.uid());
end $$;
grant execute on function public.employee_scores(uuid, date, date) to authenticated;

-- ---------- تجهيز مساحة رفد: العملاء والأقسام ----------
do $$
declare w uuid; v uuid; b uuid; i int := 0; l record;
  depts text[][] := array[
    array['التراخيص والمنصات الحكومية', '#0f766e'],
    array['شؤون الموظفين والعقود والتأمين', '#2563eb'],
    array['التوظيف', '#7c3aed'],
    array['التسويق', '#db2777'],
    array['التطوير والأتمتة', '#ea580c'],
    array['المتابعات والإدارة', '#475569']];
begin
  select id into w from workspaces where name like 'رفد%تطوير' and not is_personal order by created_at limit 1;
  if w is null or exists (select 1 from clients where workspace_id = w) then return; end if;

  insert into clients (workspace_id, name, color, position) values (w, 'وثقى للاستشارات المهنية', '#0f766e', 0) returning id into v;
  insert into clients (workspace_id, name, parent_id, color, position) values (w, 'الظاهري', v, '#14b8a6', 1);
  insert into clients (workspace_id, name, color, position) values (w, 'وكالة براتك', '#7c3aed', 2) returning id into b;
  insert into clients (workspace_id, name, parent_id, color, position) values (w, 'درة الأخشاب', b, '#a855f7', 3);
  insert into clients (workspace_id, name, color, position) values (w, 'رياض الإبداع', '#ea580c', 4);
  insert into clients (workspace_id, name, color, position) values (w, 'رفد (داخلي)', '#475569', 5);

  -- القوائم الحالية تصير أول الأقسام، والباقي ينضاف
  for l in select id from task_lists where workspace_id = w order by position loop
    i := i + 1;
    exit when i > array_length(depts, 1);
    update task_lists set name = depts[i][1], color = depts[i][2], position = i - 1 where id = l.id;
  end loop;
  while i < array_length(depts, 1) loop
    i := i + 1;
    insert into task_lists (workspace_id, name, color, position) values (w, depts[i][1], depts[i][2], i - 1);
  end loop;
end $$;
