-- Stops employees from approving their own leave, topping up their own leave
-- balance, or rewriting their own attendance, KPI scores and performance
-- reviews by calling Supabase directly from the browser (audit SEC-POLY-002).
--
-- The old policies were "for all" with an owner branch and no column limits, so
-- the row owner could write every column. This file:
--   * splits those policies into read / insert / update / delete rules;
--   * limits HR decisions (approvals, balances, scores, ratings) to admins and to
--     managers acting on someone other than themselves;
--   * adds triggers so an employee editing their own row can only touch the few
--     fields the app lets them edit (attendance notes and new flags, their review
--     self-assessment, their KPI comments and evidence).
--
-- Server routes use the service role and are not affected. Leave requests and
-- balances are only written by /api/leave/*, so the browser gets no write access
-- to them except for admins and the employee's own manager.
--
-- Run once in the Supabase SQL editor, after schema.sql. Safe to re-run.

-- =====================================================
-- Helpers
-- =====================================================
create or replace function public.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.profiles where auth_user_id = auth.uid() limit 1;
$$;

-- True for admins, and for a manager acting on a member of their own team (the
-- row's manager_id or the employee's profile manager_id), never on themselves.
create or replace function public.can_manage_employee(target uuid, row_manager uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    public.is_admin()
    or (
      public.current_profile_role() = 'manager'
      and target is not null
      and target <> public.current_profile_id()
      and (
        row_manager = public.current_profile_id()
        or exists (
          select 1 from public.profiles p
          where p.id = target and p.manager_id = public.current_profile_id()
        )
      )
    ),
    false
  );
$$;

-- True for server-side callers: service role, migrations and the SQL editor.
create or replace function public.is_server_caller()
returns boolean
language sql
stable
as $$
  select auth.uid() is null or coalesce(auth.role() = 'service_role', false);
$$;

-- =====================================================
-- leave_requests: written only by /api/leave/* (service role)
-- =====================================================
drop policy if exists "leave_owner_manager_admin" on public.leave_requests;
drop policy if exists "leave_read_owner_manager_admin" on public.leave_requests;
drop policy if exists "leave_write_manager_admin" on public.leave_requests;
drop policy if exists "leave_insert_manager_admin" on public.leave_requests;
drop policy if exists "leave_update_manager_admin" on public.leave_requests;
drop policy if exists "leave_delete_manager_admin" on public.leave_requests;

create policy "leave_read_owner_manager_admin" on public.leave_requests
for select using (
  employee_id = public.current_profile_id()
  or public.can_manage_employee(employee_id, manager_id)
);
create policy "leave_insert_manager_admin" on public.leave_requests
for insert with check (public.can_manage_employee(employee_id, manager_id));
create policy "leave_update_manager_admin" on public.leave_requests
for update using (public.can_manage_employee(employee_id, manager_id))
with check (public.can_manage_employee(employee_id, manager_id));
create policy "leave_delete_manager_admin" on public.leave_requests
for delete using (public.can_manage_employee(employee_id, manager_id));

-- =====================================================
-- leave_balances: employees and managers read, only admins write
-- =====================================================
drop policy if exists "leave_balances_owner_read" on public.leave_balances;
drop policy if exists "leave_balances_owner_write" on public.leave_balances;
drop policy if exists "leave_balances_admin_write" on public.leave_balances;

create policy "leave_balances_owner_read" on public.leave_balances
for select using (
  employee_id = public.current_profile_id()
  or public.can_manage_employee(employee_id)
);
create policy "leave_balances_admin_write" on public.leave_balances
for all using (public.is_admin()) with check (public.is_admin());

-- =====================================================
-- attendance_records: check-in/out runs on the server; the browser only adds
-- notes and flags (idle and location services) to the employee's own record
-- =====================================================
drop policy if exists "attendance_owner_manager_admin" on public.attendance_records;
drop policy if exists "attendance_write_owner_manager_admin" on public.attendance_records;
drop policy if exists "attendance_insert_manager_admin" on public.attendance_records;
drop policy if exists "attendance_update_owner_manager_admin" on public.attendance_records;
drop policy if exists "attendance_delete_manager_admin" on public.attendance_records;

create policy "attendance_owner_manager_admin" on public.attendance_records
for select using (
  employee_id = public.current_profile_id()
  or public.can_manage_employee(employee_id, manager_id)
);
create policy "attendance_insert_manager_admin" on public.attendance_records
for insert with check (public.can_manage_employee(employee_id, manager_id));
create policy "attendance_update_owner_manager_admin" on public.attendance_records
for update using (
  employee_id = public.current_profile_id()
  or public.can_manage_employee(employee_id, manager_id)
) with check (
  employee_id = public.current_profile_id()
  or public.can_manage_employee(employee_id, manager_id)
);
create policy "attendance_delete_manager_admin" on public.attendance_records
for delete using (public.can_manage_employee(employee_id, manager_id));

-- Location points recorded while an employee is checked in (written by the
-- attendance page's location tracking; before, they were silently dropped)
alter table if exists public.attendance_records
  add column if not exists location_history jsonb not null default '[]'::jsonb;

create or replace function public.protect_attendance_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_server_caller() or public.can_manage_employee(old.employee_id, old.manager_id) then
    return new;
  end if;

  -- Flags record location and idle problems; employees may add them, not remove them.
  if not (coalesce(new.flags, '[]'::jsonb) @> coalesce(old.flags, '[]'::jsonb)) then
    raise exception 'Attendance flags can only be cleared by a manager or an administrator'
      using errcode = '42501';
  end if;

  -- Location tracking during the day only ever adds points.
  if not (coalesce(new.location_history, '[]'::jsonb) @> coalesce(old.location_history, '[]'::jsonb)) then
    raise exception 'Attendance location history can only be added to'
      using errcode = '42501';
  end if;

  if (to_jsonb(new) - 'notes' - 'flags' - 'location_history' - 'updated_at')
     is distinct from (to_jsonb(old) - 'notes' - 'flags' - 'location_history' - 'updated_at') then
    raise exception 'Only a manager or an administrator can change attendance times, status or approval'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_attendance_columns on public.attendance_records;
create trigger protect_attendance_columns
before update on public.attendance_records
for each row execute function public.protect_attendance_columns();

-- =====================================================
-- performance_reviews: the reviewer (not reviewing themselves) or an admin
-- writes; the employee may only fill in their self-assessment
-- =====================================================
drop policy if exists "performance_reviews_participants" on public.performance_reviews;
drop policy if exists "performance_reviews_write_reviewer_admin" on public.performance_reviews;
drop policy if exists "performance_reviews_read_participants" on public.performance_reviews;
drop policy if exists "performance_reviews_insert_reviewer_admin" on public.performance_reviews;
drop policy if exists "performance_reviews_update_participants" on public.performance_reviews;
drop policy if exists "performance_reviews_delete_reviewer_admin" on public.performance_reviews;

create policy "performance_reviews_read_participants" on public.performance_reviews
for select using (
  employee_id = public.current_profile_id()
  or reviewer_id = public.current_profile_id()
  or public.is_admin()
);
create policy "performance_reviews_insert_reviewer_admin" on public.performance_reviews
for insert with check (
  public.is_admin()
  or (
    public.is_manager_or_admin()
    and reviewer_id = public.current_profile_id()
    and employee_id <> public.current_profile_id()
  )
);
create policy "performance_reviews_update_participants" on public.performance_reviews
for update using (
  employee_id = public.current_profile_id()
  or reviewer_id = public.current_profile_id()
  or public.is_admin()
) with check (
  employee_id = public.current_profile_id()
  or reviewer_id = public.current_profile_id()
  or public.is_admin()
);
create policy "performance_reviews_delete_reviewer_admin" on public.performance_reviews
for delete using (
  public.is_admin()
  or (reviewer_id = public.current_profile_id() and employee_id <> public.current_profile_id())
);

create or replace function public.protect_performance_review_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.current_profile_id();
begin
  if public.is_server_caller() or public.is_admin() then
    return new;
  end if;

  -- HR sign-off is for administrators only.
  if new.hr_comments is distinct from old.hr_comments
     or new.hr_approval is distinct from old.hr_approval
     or new.hr_approved_by is distinct from old.hr_approved_by
     or new.hr_approved_at is distinct from old.hr_approved_at then
    raise exception 'Only an administrator can record HR approval'
      using errcode = '42501';
  end if;

  -- The reviewer may edit the review, but not move it onto themselves.
  if old.reviewer_id = me and old.employee_id <> me
     and new.reviewer_id = me and new.employee_id <> me then
    return new;
  end if;

  if (to_jsonb(new) - 'self_assessment' - 'updated_at')
     is distinct from (to_jsonb(old) - 'self_assessment' - 'updated_at') then
    raise exception 'Employees can only edit their own self-assessment on a review'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_performance_review_columns on public.performance_reviews;
create trigger protect_performance_review_columns
before update on public.performance_reviews
for each row execute function public.protect_performance_review_columns();

-- =====================================================
-- kpi_scores: managers (not for themselves) and admins score; the employee may
-- only add comments and evidence
-- =====================================================
drop policy if exists "kpi_scores_participants" on public.kpi_scores;
drop policy if exists "kpi_scores_write_manager_admin" on public.kpi_scores;
drop policy if exists "kpi_scores_read_participants" on public.kpi_scores;
drop policy if exists "kpi_scores_insert_manager_admin" on public.kpi_scores;
drop policy if exists "kpi_scores_update_participants" on public.kpi_scores;
drop policy if exists "kpi_scores_delete_manager_admin" on public.kpi_scores;

-- Managers only see and score their own team (before: every employee's scores)
create policy "kpi_scores_read_participants" on public.kpi_scores
for select using (
  employee_id = public.current_profile_id()
  or public.can_manage_employee(employee_id)
);
create policy "kpi_scores_insert_manager_admin" on public.kpi_scores
for insert with check (public.can_manage_employee(employee_id));
create policy "kpi_scores_update_participants" on public.kpi_scores
for update using (
  employee_id = public.current_profile_id()
  or public.can_manage_employee(employee_id)
) with check (
  employee_id = public.current_profile_id()
  or public.can_manage_employee(employee_id)
);
create policy "kpi_scores_delete_manager_admin" on public.kpi_scores
for delete using (public.can_manage_employee(employee_id));

create or replace function public.protect_kpi_score_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public.current_profile_id();
begin
  if public.is_server_caller() or public.is_admin() then
    return new;
  end if;

  if public.is_manager_or_admin() and old.employee_id <> me and new.employee_id <> me then
    return new;
  end if;

  if (to_jsonb(new) - 'employee_comments' - 'evidence' - 'updated_at')
     is distinct from (to_jsonb(old) - 'employee_comments' - 'evidence' - 'updated_at') then
    raise exception 'Employees can only add comments and evidence to their own KPI scores'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_kpi_score_columns on public.kpi_scores;
create trigger protect_kpi_score_columns
before update on public.kpi_scores
for each row execute function public.protect_kpi_score_columns();

-- =====================================================
-- monitoring_events (screenshots, work sessions, activity)
-- =====================================================
-- Everyone can read their own events; admins and the employee's own manager can read
-- theirs. Only admins and that manager can add, change or delete events, so an
-- employee cannot delete or edit their own screenshots. The app writes these rows
-- from server routes, which are not affected.
drop policy if exists "monitoring_events_owner_manager_admin" on public.monitoring_events;
drop policy if exists "monitoring_events_read" on public.monitoring_events;
drop policy if exists "monitoring_events_staff_write" on public.monitoring_events;
drop policy if exists "monitoring_events_staff_update" on public.monitoring_events;
drop policy if exists "monitoring_events_staff_delete" on public.monitoring_events;

create policy "monitoring_events_read" on public.monitoring_events
for select using (
  employee_id = public.current_profile_id()
  or public.can_manage_employee(employee_id)
);

create policy "monitoring_events_staff_write" on public.monitoring_events
for insert with check (public.can_manage_employee(employee_id));

create policy "monitoring_events_staff_update" on public.monitoring_events
for update using (public.can_manage_employee(employee_id))
with check (public.can_manage_employee(employee_id));

create policy "monitoring_events_staff_delete" on public.monitoring_events
for delete using (public.can_manage_employee(employee_id));

-- =====================================================
-- documents (file records; the files themselves are in the private bucket)
-- =====================================================
-- Same rule as the API (lib/document-files.ts): the owner, the person the document
-- is about, people it is shared with, admins and those people's own manager can
-- read it. Only the owner and admins can change or delete it. Before, every
-- manager could read and change every document record.
drop policy if exists "documents_owner_manager_admin" on public.documents;
drop policy if exists "documents_read" on public.documents;
drop policy if exists "documents_insert_own" on public.documents;
drop policy if exists "documents_update_owner_admin" on public.documents;
drop policy if exists "documents_delete_owner_admin" on public.documents;

create policy "documents_read" on public.documents
for select using (
  owner_id = public.current_profile_id()
  or employee_id = public.current_profile_id()
  or coalesce(metadata->'sharedWith', '[]'::jsonb) ? public.current_profile_id()::text
  or coalesce(metadata->'sharedWith', '[]'::jsonb) ? auth.uid()::text
  or public.can_manage_employee(owner_id)
  or public.can_manage_employee(employee_id)
);

create policy "documents_insert_own" on public.documents
for insert with check (owner_id = public.current_profile_id() or public.is_admin());

create policy "documents_update_owner_admin" on public.documents
for update using (owner_id = public.current_profile_id() or public.is_admin())
with check (owner_id = public.current_profile_id() or public.is_admin());

create policy "documents_delete_owner_admin" on public.documents
for delete using (owner_id = public.current_profile_id() or public.is_admin());

-- After running, look for rows that may have been changed by their own employee:
--   select id, employee_id, status, approved_by, updated_at from public.leave_requests
--   where status = 'approved' and (approved_by is null or approved_by = employee_id)
--   order by updated_at desc;
