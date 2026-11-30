create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (organization_id, user_id),
  unique (user_id)
);

create table public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (length(email) <= 320),
  invited_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz
);

create unique index organization_invitations_pending_email
  on public.organization_invitations (organization_id, lower(email))
  where accepted_at is null;

create table public.receipt_records (
  id text primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  owner_email text not null,
  organization_id uuid references public.organizations(id) on delete set null,
  payload jsonb not null
    check (
      jsonb_typeof(payload) = 'object'
      and payload ? 'total'
      and payload ? 'items'
      and payload ? 'vatLines'
      and jsonb_typeof(payload -> 'total') = 'number'
      and jsonb_typeof(payload -> 'items') = 'array'
      and jsonb_typeof(payload -> 'vatLines') = 'array'
      and not (payload ? 'imageUri' or payload ? 'rawText' or payload ? 'image_uri' or payload ? 'raw_text')
    ),
  created_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create index receipt_records_owner_updated on public.receipt_records (owner_id, updated_at desc);
create index receipt_records_org_updated on public.receipt_records (organization_id, updated_at desc);

create or replace function public.is_org_member(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = target_org
      and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_org_admin(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = target_org
      and m.user_id = (select auth.uid())
      and m.role = 'admin'
  );
$$;

create or replace function public.create_organization(org_name text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_org_id uuid;
  clean_name text := trim(org_name);
  user_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in before creating an organization';
  end if;
  if not exists (
    select 1 from auth.users u
     where u.id = (select auth.uid())
       and u.email_confirmed_at is not null
  ) then
    raise exception 'Confirm your email before creating an organization';
  end if;
  if length(clean_name) < 2 or length(clean_name) > 120 then
    raise exception 'Organization name must be between 2 and 120 characters';
  end if;
  if exists (select 1 from public.organization_members where user_id = (select auth.uid())) then
    raise exception 'This account already belongs to an organization';
  end if;

  insert into public.organizations (name, created_by)
  values (clean_name, (select auth.uid()))
  returning id into new_org_id;

  if user_email = '' then
    raise exception 'A verified email is required to create an organization';
  end if;

  insert into public.organization_members (organization_id, user_id, email, role)
  values (new_org_id, (select auth.uid()), user_email, 'admin');

  return new_org_id;
end;
$$;

create or replace function public.accept_pending_organization_invitation()
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := (select auth.uid());
  user_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  invitation public.organization_invitations%rowtype;
begin
  if current_user_id is null or user_email = '' then
    raise exception 'A verified signed-in email is required to accept an invitation';
  end if;
  if not exists (
    select 1 from auth.users u
     where u.id = current_user_id
       and u.email_confirmed_at is not null
  ) then
    raise exception 'Confirm your email before accepting an invitation';
  end if;

  select *
    into invitation
    from public.organization_invitations
   where lower(email) = user_email
     and accepted_at is null
     and expires_at > now()
   order by created_at desc
   limit 1
   for update;

  if not found then
    return null;
  end if;

  if exists (
    select 1
      from public.organization_members m
     where m.user_id = current_user_id
       and m.organization_id <> invitation.organization_id
  ) then
    raise exception 'This account already belongs to another organization';
  end if;

  insert into public.organization_members (organization_id, user_id, email, role)
  values (invitation.organization_id, current_user_id, user_email, 'member')
  on conflict (organization_id, user_id) do nothing;

  update public.organization_invitations
     set accepted_at = now()
   where id = invitation.id;

  return invitation.organization_id;
end;
$$;

create or replace function public.remove_organization_member(target_org uuid, target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_org_admin(target_org) then
    raise exception 'Only an organization admin can remove members';
  end if;
  if target_user_id = (select auth.uid()) then
    raise exception 'Admins cannot remove themselves';
  end if;

  delete from public.organization_members
   where organization_id = target_org
     and user_id = target_user_id
     and role = 'member';
  if not found then
    raise exception 'Member not found or cannot be removed';
  end if;
end;
$$;

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.organization_invitations enable row level security;
alter table public.receipt_records enable row level security;

revoke all on public.organizations, public.organization_members, public.organization_invitations, public.receipt_records from anon, authenticated;
grant select on public.organizations, public.organization_members, public.organization_invitations to authenticated;
grant select, insert, update, delete on public.receipt_records to authenticated;

create policy organizations_read_member
  on public.organizations for select to authenticated
  using (public.is_org_member(id));

create policy organization_members_read_self_or_admin
  on public.organization_members for select to authenticated
  using (user_id = (select auth.uid()) or public.is_org_admin(organization_id));

create policy organization_invitations_read_invitee_or_admin
  on public.organization_invitations for select to authenticated
  using (
    lower(email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
    or public.is_org_admin(organization_id)
  );

create policy receipt_records_read_owner_or_org_admin
  on public.receipt_records for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (organization_id is not null and public.is_org_admin(organization_id))
  );

create policy receipt_records_insert_owner
  on public.receipt_records for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and lower(owner_email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
    and (organization_id is null or public.is_org_member(organization_id))
  );

create policy receipt_records_update_owner
  on public.receipt_records for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (
    owner_id = (select auth.uid())
    and lower(owner_email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
    and (organization_id is null or public.is_org_member(organization_id))
  );

create policy receipt_records_delete_owner
  on public.receipt_records for delete to authenticated
  using (owner_id = (select auth.uid()));

revoke all on function public.is_org_member(uuid) from public, anon;
revoke all on function public.is_org_admin(uuid) from public, anon;
revoke all on function public.create_organization(text) from public, anon;
revoke all on function public.accept_pending_organization_invitation() from public, anon;
revoke all on function public.remove_organization_member(uuid, uuid) from public, anon;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.is_org_admin(uuid) to authenticated;
grant execute on function public.create_organization(text) to authenticated;
grant execute on function public.accept_pending_organization_invitation() to authenticated;
grant execute on function public.remove_organization_member(uuid, uuid) to authenticated;
