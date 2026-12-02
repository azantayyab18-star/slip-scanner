alter table public.organization_invitations
  add column display_name text
  check (display_name is null or length(trim(display_name)) between 1 and 80);

alter table public.organization_members
  add column display_name text
  check (display_name is null or length(trim(display_name)) between 1 and 80);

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

  insert into public.organization_members (organization_id, user_id, email, role, display_name)
  values (invitation.organization_id, current_user_id, user_email, 'member', invitation.display_name)
  on conflict (organization_id, user_id) do nothing;

  update public.organization_invitations
     set accepted_at = now()
   where id = invitation.id;

  return invitation.organization_id;
end;
$$;

revoke all on function public.accept_pending_organization_invitation() from public, anon;
grant execute on function public.accept_pending_organization_invitation() to authenticated;
