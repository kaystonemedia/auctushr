-- Stops signed-in users from changing HR-controlled fields on their own profile.
--
-- The profiles_self_update policy (schema.sql) lets a user update their own row
-- with no column limits, so anyone could call Supabase from the browser and set
-- their own role to 'admin' or change their salary. Row policies cannot limit
-- columns, so this trigger rejects changes to the fields below unless the caller
-- is an admin or a server-side (service role / direct SQL) connection.
--
-- Users can still edit their own contact and payment details (name, phone,
-- address, emergency contact, bank account) from the profile page.
--
-- Run once in the Supabase SQL editor. Safe to re-run.

create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Server code uses the service role; migrations and the SQL editor have no JWT.
  if auth.uid() is null or auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.role is distinct from old.role
     or new.email is distinct from old.email
     or new.auth_user_id is distinct from old.auth_user_id
     or new.department is distinct from old.department
     or new.department_id is distinct from old.department_id
     or new.position is distinct from old.position
     or new.manager_id is distinct from old.manager_id
     or new.status is distinct from old.status
     or new.has_password is distinct from old.has_password
     or new.requires_password_change is distinct from old.requires_password_change
     or new.hire_date is distinct from old.hire_date
     or new.salary is distinct from old.salary
  then
    raise exception 'Only an administrator can change role, salary, manager, department, position, status or account fields'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_profile_columns on public.profiles;
create trigger protect_profile_columns
before update on public.profiles
for each row execute function public.protect_profile_columns();

-- After running, check for accounts that may have promoted themselves:
--   select id, email, role, updated_at from public.profiles
--   where role = 'admin' order by updated_at desc;
