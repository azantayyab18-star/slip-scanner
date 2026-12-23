import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL = 'https://supabase.example.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
process.env.RECEIPTLY_CLIENT_TOKEN = '';

process.env.BREVO_API_KEY = 'test';
process.env.INVITE_FROM_EMAIL = 'test@example.test';
process.env.RECEIPTLY_INVITE_URL = 'receiptly://account';

const { renameOrganizationMember, deleteAccount, inviteOrganizationMember } = await import('./index.mjs');

function jsonResponse(status, data) {
  const body = data === null ? '' : JSON.stringify(data);
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() { return body; },
    async json() { return data; },
  };
}

function installFetch({ user = null, membership = null, target = null, updated = null, deleteStatus = 200 } = {}) {
  const calls = [];
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    calls.push({ url: url.toString(), method: options.method || 'GET', body: options.body });
    if (url.pathname === '/auth/v1/user') {
      return user ? jsonResponse(200, user) : jsonResponse(401, { error: 'invalid session' });
    }
    if (url.pathname.startsWith('/auth/v1/admin/users/')) {
      return deleteStatus >= 200 && deleteStatus < 300
        ? jsonResponse(deleteStatus, {})
        : jsonResponse(deleteStatus, { error: 'delete failed' });
    }
    if (url.pathname === '/rest/v1/organization_members') {
      if ((options.method || 'GET') === 'PATCH') {
        return jsonResponse(200, updated ? [updated] : []);
      }
      if (url.searchParams.get('select') === 'organization_id,role') {
        return jsonResponse(200, membership ? [membership] : []);
      }
      return jsonResponse(200, target ? [target] : []);
    }
    return jsonResponse(404, { error: 'not found' });
  };
  return calls;
}

function request(token = 'access-token') {
  return { headers: token ? { authorization: `Bearer ${token}` } : {} };
}

const admin = { id: 'admin-user', email: 'admin@example.test' };
const membership = { organization_id: 'org-a', role: 'admin' };
const target = { user_id: 'member-user', email: 'member@example.test', display_name: null };

test('admin renames a member of their team and trims whitespace', async () => {
  const calls = installFetch({
    user: admin,
    membership,
    target,
    updated: { ...target, display_name: 'Jane Doe' },
  });

  const result = await renameOrganizationMember(request(), 'member-user', { name: '  Jane   Doe  ' });

  assert.deepEqual(result, {
    member: { id: 'member-user', name: 'Jane Doe', email: 'member@example.test' },
  });
  const patch = calls.find((call) => call.method === 'PATCH');
  assert.ok(patch);
  assert.equal(
    patch.url,
    'https://supabase.example.test/rest/v1/organization_members?organization_id=eq.org-a&user_id=eq.member-user',
  );
  assert.deepEqual(JSON.parse(patch.body), { display_name: 'Jane Doe' });
});

test('a non-admin member cannot rename another member', async () => {
  const calls = installFetch({
    user: { id: 'member-admin', email: 'member@example.test' },
    membership: { organization_id: 'org-a', role: 'member' },
    target,
  });

  await assert.rejects(
    () => renameOrganizationMember(request(), 'member-user', { name: 'New Name' }),
    (error) => error.status === 403,
  );
  assert.equal(calls.some((call) => call.method === 'PATCH'), false);
});

test('an admin cannot rename a member of another team', async () => {
  const calls = installFetch({
    user: admin,
    membership,
    target: null,
  });

  await assert.rejects(
    () => renameOrganizationMember(request(), 'other-team-user', { name: 'New Name' }),
    (error) => error.status === 404,
  );
  assert.equal(calls.some((call) => call.method === 'PATCH'), false);
});

test('an admin can rename themselves', async () => {
  const calls = installFetch({
    user: admin,
    membership,
    target: { user_id: 'admin-user', email: admin.email, display_name: 'Old Name' },
    updated: { user_id: 'admin-user', email: admin.email, display_name: 'New Name' },
  });

  const result = await renameOrganizationMember(request(), 'admin-user', { name: 'New Name' });

  assert.equal(result.member.name, 'New Name');
  assert.equal(calls.filter((call) => call.method === 'PATCH').length, 1);
});

test('empty and whitespace-only names are rejected', async () => {
  installFetch({ user: admin, membership, target });
  for (const name of ['', '   ', '\t\n']) {
    await assert.rejects(
      () => renameOrganizationMember(request(), 'member-user', { name }),
      (error) => error.status === 400,
    );
  }
});

test('names longer than 80 characters are rejected', async () => {
  installFetch({ user: admin, membership, target });
  await assert.rejects(
    () => renameOrganizationMember(request(), 'member-user', { name: 'a'.repeat(81) }),
    (error) => error.status === 400,
  );
});

test('non-string names are rejected', async () => {
  installFetch({ user: admin, membership, target });
  for (const name of [null, 42, { value: 'Name' }, ['Name']]) {
    await assert.rejects(
      () => renameOrganizationMember(request(), 'member-user', { name }),
      (error) => error.status === 400,
    );
  }
});

test('an unauthenticated request is rejected', async () => {
  const calls = installFetch({ user: admin, membership, target });

  await assert.rejects(
    () => renameOrganizationMember(request(null), 'member-user', { name: 'New Name' }),
    (error) => error.status === 401,
  );
  assert.equal(calls.length, 0);
});

test('deleting an account removes the Supabase auth user', async () => {
  const calls = installFetch({ user: admin });

  assert.deepEqual(await deleteAccount(request()), { ok: true });

  const deletion = calls.find((call) => call.method === 'DELETE');
  assert.ok(deletion);
  assert.equal(deletion.url, 'https://supabase.example.test/auth/v1/admin/users/admin-user');
  assert.deepEqual(JSON.parse(deletion.body), { should_soft_delete: false });
});

test('account deletion requires a valid session', async () => {
  const calls = installFetch({ user: admin });

  await assert.rejects(
    () => deleteAccount(request(null)),
    (error) => error.status === 401,
  );
  assert.equal(calls.length, 0);
});

test('an expired session cannot delete an account', async () => {
  const calls = installFetch({ user: null });

  await assert.rejects(
    () => deleteAccount(request()),
    (error) => error.status === 401,
  );
  assert.equal(calls.some((call) => call.method === 'DELETE'), false);
});

test('a Supabase deletion failure is reported as 502', async () => {
  installFetch({ user: admin, deleteStatus: 500 });

  await assert.rejects(
    () => deleteAccount(request()),
    (error) => error.status === 502,
  );
});

test('an account that is already gone is treated as deleted', async () => {
  installFetch({ user: admin, deleteStatus: 404 });

  assert.deepEqual(await deleteAccount(request()), { ok: true });
});

for (const existing of [true, false]) {
  test(`invite email opens account with ${existing ? 'sign in' : 'a one-time credential'}`, async (t) => {
    const email = 'member+test@example.test';
    let message;
    t.mock.method(globalThis, 'fetch', async (input, options) => {
      const url = new URL(input);
      switch (url.pathname) {
        case '/auth/v1/user': return jsonResponse(200, admin);
        case '/rest/v1/organization_members': return jsonResponse(200, url.searchParams.has('user_id') ? [membership] : []);
        case '/rest/v1/organizations': return jsonResponse(200, [{ name: 'Shop' }]);
        case '/rest/v1/organization_invitations': return jsonResponse(200, options.method === 'POST' ? [{ id: 'id' }] : []);
        case '/auth/v1/admin/generate_link':
          assert.deepEqual(JSON.parse(options.body), { type: 'invite', email });
          return existing ? jsonResponse(422, { error_code: 'email_exists' })
            : jsonResponse(200, { hashed_token: 'once', verification_type: 'invite' });
        case '/v3/smtp/email':
          message = JSON.parse(options.body);
          return jsonResponse(201, {});
        default: throw Error(url.pathname);
      }
    });
    await inviteOrganizationMember(request(), { organizationId: '11111111-1111-4111-8111-111111111111', email, name: 'Test' });
    const link = new URL(message.textContent.match(/receiptly:\/\/account\?\S+/)[0]);
    assert.equal(link.searchParams.get('email'), email);
    assert.equal(link.searchParams.get('invite'), existing ? null : 'once');
    assert.ok(message.htmlContent.includes(link.href.replaceAll('&', '&amp;')));
  });
}
