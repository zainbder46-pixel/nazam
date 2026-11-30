-- =====================================================================
-- ٩) نظام مغلق: الموظف المدعو يدخل على المساحة اللي انعزم لها بس
--    - الحساب الجديد ما ينعطى مساحات شخصية
--    - دعواته تنقبل تلقائيًا أول ما يسجّل
--    - إنشاء المساحات لأصحاب النظام فقط
-- =====================================================================

alter table public.profiles add column if not exists can_create_spaces boolean not null default false;
update public.profiles set can_create_spaces = true
 where lower(email) in ('zainbder46@gmail.com', 'khaledfadhl24@outlook.com');

-- ما أحد يقدر يعطي نفسه الصلاحية من التطبيق (تتغير من لوحة قاعدة البيانات بس)
create or replace function public.tg_profile_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.can_create_spaces is distinct from old.can_create_spaces then
    new.can_create_spaces := old.can_create_spaces;
  end if;
  return new;
end $$;
drop trigger if exists profile_guard on public.profiles;
create trigger profile_guard before update on public.profiles for each row execute function public.tg_profile_guard();

create or replace function public.can_create_spaces() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select can_create_spaces from profiles where id = auth.uid()), false);
$$;

drop policy if exists "ws insert" on public.workspaces;
create policy "ws insert" on public.workspaces for insert with check (owner_id = auth.uid() and public.can_create_spaces());

-- الحساب الجديد: ملف فقط + قبول دعواته تلقائيًا
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare inv record;
begin
  insert into profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;

  for inv in select * from workspace_invites where lower(email) = lower(new.email) and status = 'pending' loop
    insert into workspace_members (workspace_id, user_id, role, role_id)
    values (inv.workspace_id, new.id, inv.role,
      coalesce(inv.role_id, (select id from workspace_roles where workspace_id = inv.workspace_id and is_default limit 1)))
    on conflict do nothing;
    update workspace_invites set status = 'accepted' where id = inv.id;
  end loop;
  return new;
end $$;
