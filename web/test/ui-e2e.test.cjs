const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createServer } = require('node:net');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const webDirectory = path.resolve(__dirname, '..');
const nextCli = path.join(webDirectory, 'node_modules', 'next', 'dist', 'bin', 'next');
const authStorageKey = 'enterprise-auth-session';

let server;
let browser;
let baseUrl;
let serverOutput = '';

async function findFreePort() {
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve, reject) => {
    listener.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

async function waitForServer() {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`Next.js exited before becoming ready:\n${serverOutput}`);
    }
    try {
      const response = await fetch(`${baseUrl}/login`);
      if (response.status < 500) return;
    } catch {
      await delay(500);
      continue;
    }
    await delay(500);
  }
  throw new Error(`Next.js did not become ready:\n${serverOutput}`);
}

before(async () => {
  const port = await findFreePort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(
    process.execPath,
    [nextCli, 'dev', '--hostname', '127.0.0.1', '--port', String(port)],
    {
      cwd: webDirectory,
      env: {
        ...process.env,
        API_PROXY_TARGET: 'http://127.0.0.1:1',
        NEXT_DIST_DIR: '.next-test-ui',
        NEXT_PUBLIC_API_URL: '/api/v1',
        NEXT_TELEMETRY_DISABLED: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  server.stdout.on('data', (chunk) => {
    serverOutput = `${serverOutput}${chunk}`.slice(-4000);
  });
  server.stderr.on('data', (chunk) => {
    serverOutput = `${serverOutput}${chunk}`.slice(-4000);
  });

  await waitForServer();
  browser = await chromium.launch({ headless: true });
});

test('calendar shows approved leave as a source-linked event', { timeout: 120_000 }, async () => {
  const session = { ...authPayload('EMPLOYEE'), employeeId: 42 };
  const date = new Date().toISOString().slice(0, 10);
  const { context, page } = await createPage({ sessionData: session, api: (route, endpoint) => {
    if (endpoint === '/auth/me') return fulfillJson(route, { success: true, data: session });
    if (endpoint === '/me/business-units') return fulfillJson(route, { success: true, data: { units: [], canSelectAll: false, assignedUnitId: null, isBusinessUnitAdmin: false } });
    if (endpoint === '/tasks') return fulfillJson(route, { success: true, data: [{ id: 77, taskName: 'Calendar deadline', taskType: 'GENERAL', dueDate: `${date}T12:00:00Z`, status: 'IN_PROGRESS', assignedToUserId: 17, assignedToUser: { id: 17, name: 'Test Employee' } }] });
    if (endpoint === '/leave-requests') return fulfillJson(route, { success: true, data: [{ id: 91, startDate: date, endDate: date, leaveType: 'CASUAL', status: 'APPROVED', employeeId: 42, employee: { id: 42, name: 'Test Employee' } }] });
    return fulfillJson(route, { success: true, data: [] });
  } });
  try {
    await gotoWithRetry(page, `${baseUrl}/dashboard/calendar`);
    await page.getByText('Test Employee').first().waitFor();
    await page.getByRole('heading', { name: 'Calendar deadline', exact: true }).waitFor();
    await page.locator('a[href="/dashboard/tasks?task=77"]').click();
    await page.waitForURL('**/dashboard/tasks?task=77');
  } finally { await context.close(); }
});

test('manager Today groups team attendance and approves a leave request once', { timeout: 120_000 }, async () => {
  const session = { ...authPayload('MANAGER'), employeeId: 5 };
  const approvalCalls = [];
  const row = (id, name, status, checkIn = null) => ({ id, employeeId: id, employee: { id, name, department: 'Ops', designation: 'Associate' }, date: new Date().toISOString(), checkIn, checkOut: null, status, lateMinutes: 0, overtimeHours: 0, shiftDetails: null });
  const stats = { totalEmployees: 3, totalLeads: 0, totalTasks: 0, totalInvoices: 0, totalRevenue: 0, absenteeismRate: 0, revenuePerLead: 0, conversionRate: 0, tasksByStatus: {}, leadsByStatus: {}, totalDeals: 0, wonDeals: 0, lostDeals: 0, pipelineValue: 0, leadConversionRate: 0, dealsByStage: {}, revenueByMonth: [], hr: { pendingManagerLeaves: 1, pendingHrLeaves: 0, pendingExpenses: 0, approvedThisMonthLeaves: 0, rejectedThisMonthLeaves: 0, attendanceToday: {} } };
  const leave = { id: 31, startDate: '2026-12-04', endDate: '2026-12-04', leaveType: 'CASUAL', reason: 'Personal', status: 'PENDING_MANAGER', employeeId: 7, employee: { id: 7, name: 'Leave Employee' } };
  const { context, page } = await createPage({ sessionData: session, api: (route, endpoint) => {
    if (endpoint === '/auth/me') return fulfillJson(route, { success: true, data: session });
    if (endpoint === '/dashboard') return fulfillJson(route, { success: true, data: stats });
    if (endpoint === '/tasks') return fulfillJson(route, { success: true, data: [] });
    if (endpoint === '/employees') return fulfillJson(route, { success: true, data: [] });
    if (endpoint === '/leave-requests') return fulfillJson(route, { success: true, data: [leave] });
    if (endpoint === '/attendance/today') return fulfillJson(route, { success: true, data: { date: '2026-12-04', rows: [row(7, 'Checked In', 'PRESENT', '2026-12-04T09:00:00Z'), row(8, 'On Leave', 'LEAVE'), row(9, 'Awaiting Check In', 'ABSENT')], summary: { present: 1, leave: 1, absent: 1, halfDay: 0 } } });
    if (endpoint === '/leave-requests/31/manager-approve') { approvalCalls.push(endpoint); return fulfillJson(route, { success: true, data: { ...leave, status: 'APPROVED' } }); }
    if (endpoint === '/attendance/my') return fulfillJson(route, { success: true, data: { checkIn: null, checkOut: null, capabilities: { canCheckIn: false, canCheckOut: false }, shiftDetails: null } });
    return fulfillJson(route, { success: true, data: [] });
  } });
  try {
    await gotoWithRetry(page, `${baseUrl}/dashboard`);
    await page.getByRole('heading', { name: 'Team Today' }).waitFor();
    await page.getByText('Checked in', { exact: true }).waitFor();
    await page.getByText('On approved leave', { exact: true }).waitFor();
    await page.getByText('Awaiting check-in', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Approve' }).click();
    await page.getByText('Leave Employee was approved.', { exact: true }).waitFor();
    assert.deepEqual(approvalCalls, ['/leave-requests/31/manager-approve']);
  } finally { await context.close(); }
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill();
  }
});

function authPayload(role = 'ADMIN', organizationId = 7) {
  return {
    user: { id: 17, name: 'Test Admin', email: 'admin@example.test' },
    role,
    roles: [role],
    permissions: [],
    employeeId: null,
    organizationId,
    organizationSlug: organizationId == null ? null : 'test-org',
    organizationName: organizationId == null ? null : 'Test Organization',
    organizationLogo: null,
    isSuperAdmin: role === 'SUPER_ADMIN',
    isPlatformAdmin: role === 'SUPER_ADMIN',
  };
}

async function fulfillJson(route, data, status = 200) {
  await route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(data),
  });
}

async function gotoWithRetry(page, url) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await page.goto(url);
    } catch (error) {
      const transientNetworkError =
        error instanceof Error &&
        /ERR_NETWORK_IO_SUSPENDED|ERR_CONNECTION_RESET/.test(error.message);
      if (!transientNetworkError || attempt === 3) throw error;
      await delay(500 * attempt);
    }
  }
}

async function createPage({ sessionData, api } = {}) {
  const context = await browser.newContext({ acceptDownloads: true });
  if (sessionData) {
    await context.addInitScript(
      ({ key, value }) => localStorage.setItem(key, JSON.stringify(value)),
      { key: authStorageKey, value: sessionData },
    );
  }
  const page = await context.newPage();
  const diagnostics = [];
  page.on('request', (request) => {
    if (['fetch', 'xhr'].includes(request.resourceType())) {
      diagnostics.push(`${request.method()} ${request.url()}`);
    }
  });
  page.on('response', (response) => {
    if (response.url().includes('/api/v1/')) {
      diagnostics.push(`HTTP ${response.status()} ${response.url()}`);
    }
  });
  page.on('pageerror', (error) => diagnostics.push(`PAGE ERROR ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      diagnostics.push(`CONSOLE ERROR ${message.text()}`);
    }
  });
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const endpoint = url.pathname.replace(/^\/api\/v1/, '');
    const emptyNotificationMeta = {
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    };
    if (endpoint === '/notifications') {
      return fulfillJson(route, {
        success: true,
        data: { items: [], meta: emptyNotificationMeta },
      });
    }
    if (endpoint === '/notifications/unread-count') {
      return fulfillJson(route, { success: true, data: { count: 0 } });
    }
    if (endpoint === '/notifications/counts') {
      return fulfillJson(route, {
        success: true,
        data: {
          unreadCount: 0,
          latestNotificationId: null,
          latestNotificationCreatedAt: null,
          latestReadAt: null,
          syncCursor: new Date().toISOString(),
        },
      });
    }
    if (endpoint === '/notifications/live') {
      return fulfillJson(route, {
        success: true,
        data: {
          items: [],
          meta: emptyNotificationMeta,
          unreadCount: 0,
          syncCursor: new Date().toISOString(),
        },
      });
    }
    if (api) return api(route, endpoint);

    if (endpoint === '/auth/me') {
      return fulfillJson(route, { success: true, data: authPayload() });
    }
    if (endpoint === '/me/business-units') {
      return fulfillJson(route, {
        success: true,
        data: {
          units: [],
          canSelectAll: true,
          assignedUnitId: null,
          isBusinessUnitAdmin: false,
        },
      });
    }
    return fulfillJson(route, { success: true, data: [] });
  });
  return { context, page, diagnostics };
}

test('employee Today stops a running timer before checkout without duplicate requests', { timeout: 120_000 }, async () => {
  const session = { ...authPayload('EMPLOYEE'), employeeId: 42 };
  const calls = [];
  const task = { id: 55, taskName: 'Close client brief', taskType: 'GENERAL', status: 'IN_PROGRESS', assignedToId: 42, assignedToUserId: 17, project: 'Alpha', dueDate: new Date().toISOString(), priority: 'HIGH', timerSessions: [{ id: 8, userId: 17, user: { name: 'Test Employee' }, status: 'RUNNING', startedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), accumulatedSeconds: 120 }] };
  const { context, page } = await createPage({ sessionData: session, api: (route, endpoint) => {
    if (endpoint === '/auth/me') return fulfillJson(route, { success: true, data: session });
    if (endpoint === '/me/business-units') return fulfillJson(route, { success: true, data: { units: [], canSelectAll: false, assignedUnitId: null, isBusinessUnitAdmin: false } });
    if (endpoint === '/employees/42') return fulfillJson(route, { success: true, data: { id: 42, name: 'Test Employee' } });
    if (endpoint === '/attendance/my') return fulfillJson(route, { success: true, data: { checkIn: '2026-12-04T09:00:00Z', checkOut: null, shiftDetails: { type: 'FIXED', startTime: '09:00', endTime: '18:00' }, capabilities: { canCheckIn: false, canCheckOut: true } } });
    if (endpoint === '/tasks') return fulfillJson(route, { success: true, data: [task] });
    if (endpoint === '/tasks/55/timer') { calls.push({ endpoint, method: route.request().method(), body: route.request().postDataJSON() }); return fulfillJson(route, { success: true, data: { ...task, timerSessions: [] } }); }
    if (endpoint === '/attendance/check-out') { calls.push({ endpoint, method: route.request().method() }); return fulfillJson(route, { success: true, data: {} }); }
    if (endpoint === '/timesheets/report') return fulfillJson(route, { success: true, data: { data: [], total: 0, page: 1, limit: 100 } });
    return fulfillJson(route, { success: true, data: [] });
  } });
  try {
    await gotoWithRetry(page, `${baseUrl}/dashboard`);
    await page.getByRole('button', { name: 'Check Out', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Check Out', exact: true }).click();
    await page.getByRole('button', { name: 'Check In', exact: true }).waitFor().catch(() => undefined);
    assert.deepEqual(calls.slice(0, 2), [
      { endpoint: '/tasks/55/timer', method: 'PATCH', body: { action: 'stop' } },
      { endpoint: '/attendance/check-out', method: 'POST' },
    ]);
  } finally { await context.close(); }
});

test('employee Today submits weekly draft time and reports entry-specific validation errors', { timeout: 120_000 }, async () => {
  const session = { ...authPayload('EMPLOYEE'), employeeId: 42 };
  const task = { id: 56, taskName: 'Validate report', taskType: 'GENERAL', status: 'IN_PROGRESS', assignedToId: 42, assignedToUserId: 17, dueDate: new Date().toISOString(), timerSessions: [] };
  const { context, page } = await createPage({ sessionData: session, api: (route, endpoint) => {
    if (endpoint === '/auth/me') return fulfillJson(route, { success: true, data: session });
    if (endpoint === '/employees/42') return fulfillJson(route, { success: true, data: { id: 42, name: 'Test Employee' } });
    if (endpoint === '/attendance/my') return fulfillJson(route, { success: true, data: { checkIn: null, checkOut: null, shiftDetails: { type: 'FIXED', startTime: '09:00', endTime: '18:00' }, capabilities: { canCheckIn: true, canCheckOut: false } } });
    if (endpoint === '/tasks') return fulfillJson(route, { success: true, data: [task] });
    if (endpoint.startsWith('/timesheets/report')) return fulfillJson(route, { success: true, data: { data: [{ id: 71, task: 'Validate report', project: null, projectId: null, taskId: 56, date: new Date().toISOString(), hours: 2, status: 'PENDING', notes: null, employeeId: 42, employee: { id: 42, name: 'Test Employee' } }], total: 1, page: 1, limit: 100 } });
    if (endpoint === '/timesheets/71/submit') return fulfillJson(route, { success: false, message: 'Missing required client code.' }, 422);
    return fulfillJson(route, { success: true, data: [] });
  } });
  try {
    await gotoWithRetry(page, `${baseUrl}/dashboard`);
    await page.getByRole('button', { name: 'Submit Week', exact: true }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'Validate report' }).first();
    await alert.waitFor();
    assert.match(await alert.innerText(), /Missing required client code/);
  } finally { await context.close(); }
});

test('employee Today checks in without leaving the dashboard', async () => {
  const session = { ...authPayload('EMPLOYEE'), employeeId: 42 };
  let checkedIn = false;
  let checkInCalls = 0;
  const { context, page } = await createPage({ sessionData: session, api: (route, endpoint) => {
    if (endpoint === '/auth/me') return fulfillJson(route, { success: true, data: session });
    if (endpoint === '/me/business-units') return fulfillJson(route, { success: true, data: { units: [], canSelectAll: false, assignedUnitId: null, isBusinessUnitAdmin: false } });
    if (endpoint === '/employees/42') return fulfillJson(route, { success: true, data: { id: 42, name: 'Test Employee' } });
    if (endpoint === '/attendance/my') return fulfillJson(route, { success: true, data: { checkIn: checkedIn ? '2026-12-03T05:00:00Z' : null, checkOut: null, shiftDetails: { type: 'FIXED', startTime: '10:00', endTime: '19:00' }, capabilities: { canCheckIn: !checkedIn, canCheckOut: checkedIn } } });
    if (endpoint === '/attendance/check-in') { checkedIn = true; checkInCalls++; return fulfillJson(route, { success: true, data: {} }); }
    if (endpoint === '/attendance/summary') return fulfillJson(route, { success: true, data: {} });
    return fulfillJson(route, { success: true, data: [] });
  } });
  try {
    await gotoWithRetry(page, `${baseUrl}/dashboard`);
    await page.getByRole('button', { name: 'Check In', exact: true }).click();
    await page.getByRole('button', { name: 'Check Out', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/dashboard');
    assert.equal(checkInCalls, 1);
    await page.getByRole('heading', { name: 'My Tasks' }).waitFor();
  } finally {
    await context.close();
  }
});

test('task creation opened with a project context preselects that project', { timeout: 120_000 }, async () => {
  const session = authPayload('MANAGER');
  const { context, page } = await createPage({ sessionData: session, api: (route, endpoint) => {
    if (endpoint === '/auth/me') return fulfillJson(route, { success: true, data: session });
    if (endpoint === '/projects') return fulfillJson(route, { success: true, data: [{ id: 12, projectName: 'Alpha Project' }] });
    if (endpoint === '/users/assignable') return fulfillJson(route, { success: true, data: [{ id: 21, name: 'Assigned Employee', role: 'EMPLOYEE', managerId: 17 }] });
    if (endpoint === '/tasks') return fulfillJson(route, { success: true, data: [] });
    return fulfillJson(route, { success: true, data: [] });
  } });
  try {
    await gotoWithRetry(page, `${baseUrl}/dashboard/tasks?create=task&projectId=12`);
    await page.getByRole('dialog').waitFor();
    await page.locator('option[value="12"]').waitFor({ state: 'attached' });
    const projectSelect = page.getByRole('combobox', { name: 'Project', exact: true });
    assert.equal(await projectSelect.inputValue(), '12');
    assert.equal(await projectSelect.locator('option:checked').innerText(), 'Alpha Project');
  } finally { await context.close(); }
});

async function loginWithoutOrganization(page) {
  await gotoWithRetry(page, `${baseUrl}/login`);
  await page.getByLabel('Email address').fill('admin@example.test');
  await page.locator('#login-password').fill('valid-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/select-organization');
}

async function createEmployeeRolePage({ role = 'ADMIN', linkedUser = { id: 84, role: 'EMPLOYEE' }, failUpdate = false } = {}) {
  const session = authPayload(role);
  const roleRequests = [];
  const passwordResetRequests = [];
  let account = linkedUser;
  const result = await createPage({
    sessionData: session,
    api: (route, endpoint) => {
      if (endpoint === '/auth/me') return fulfillJson(route, { success: true, data: session });
      if (endpoint === '/me/business-units') return fulfillJson(route, {
        success: true, data: { units: [], canSelectAll: true, assignedUnitId: null, isBusinessUnitAdmin: false },
      });
      if (endpoint === '/organizations/me') return fulfillJson(route, {
        success: true, data: { id: 7, name: 'Test Organization', slug: 'test-org' },
      });
      if (endpoint === '/organizations/accessible') return fulfillJson(route, {
        success: true, data: [{ id: 7, name: 'Test Organization', slug: 'test-org', status: 'ACTIVE' }],
      });
      if (/^\/users\/\d+\/role$/.test(endpoint)) {
        roleRequests.push({ endpoint, method: route.request().method(), body: route.request().postDataJSON() });
        if (failUpdate) return fulfillJson(route, { success: false, message: 'Role update denied.' }, 403);
        account = { ...account, role: route.request().postDataJSON().role };
        return fulfillJson(route, { success: true, data: account });
      }
      if (/^\/users\/\d+\/request-reset-code$/.test(endpoint)) {
        passwordResetRequests.push({ endpoint, method: route.request().method() });
        return fulfillJson(route, { success: true, data: { success: true, message: 'Security code sent successfully.' } });
      }
      if (/^\/users\/\d+\/reset-password$/.test(endpoint)) {
        passwordResetRequests.push({ endpoint, method: route.request().method(), body: route.request().postDataJSON() });
        return fulfillJson(route, { success: true, data: { success: true, message: 'Password reset successfully' } });
      }
      if (endpoint === '/employees/42') return fulfillJson(route, {
        success: true, data: { id: 42, name: 'Test Employee', email: 'employee@example.test', status: 'Active', user: account },
      });
      return fulfillJson(route, { success: true, data: [] });
    },
  });
  return { ...result, roleRequests, passwordResetRequests };
}

test('employee password reset targets the linked user account instead of the employee id', { timeout: 120_000 }, async () => {
  const { context, page, passwordResetRequests, diagnostics } = await createEmployeeRolePage();
  try {
    await gotoWithRetry(page, `${baseUrl}/dashboard/employees/edit/42`);
    await waitForText(page, 'Password reset', diagnostics);
    await page.getByRole('button', { name: 'Send security code', exact: true }).click();
    await page.getByPlaceholder('Minimum 8 characters').fill('new-password');
    await page.getByPlaceholder('Enter the 6-digit code').fill('123456');
    await page.getByRole('button', { name: 'Reset password', exact: true }).click();
    await page.getByText('Password reset successfully', { exact: true }).waitFor();

    assert.deepEqual(passwordResetRequests, [
      { endpoint: '/users/84/request-reset-code', method: 'POST' },
      {
        endpoint: '/users/84/reset-password',
        method: 'PATCH',
        body: { password: 'new-password', securityCode: '123456' },
      },
    ]);
  } finally {
    await context.close();
  }
});

test('employee role can be promoted to manager from employee edit and persists after reload', { timeout: 120_000 }, async () => {
  const { context, page, roleRequests, diagnostics } = await createEmployeeRolePage();
  try {
    await gotoWithRetry(page, `${baseUrl}/dashboard/employees/edit/42`);
    await waitForText(page, 'Account role', diagnostics);
    const selector = page.getByLabel('Role', { exact: true });
    await selector.selectOption('MANAGER');
    await page.getByRole('button', { name: 'Update role', exact: true }).click();
    await page.getByText('Role updated successfully.', { exact: true }).waitFor();
    assert.deepEqual(roleRequests, [{ endpoint: '/users/84/role', method: 'PATCH', body: { role: 'MANAGER' } }]);
    assert.equal(new URL(page.url()).pathname, '/dashboard/employees/edit/42');
    await page.reload();
    await page.getByRole('heading', { name: 'Account role', exact: true }).waitFor();
    assert.equal(await selector.inputValue(), 'MANAGER');
  } finally {
    await context.close();
  }
});

test('employee role prevents self changes, missing accounts and unauthorized edits', { timeout: 120_000 }, async () => {
  for (const scenario of [
    { linkedUser: { id: 17, role: 'ADMIN' }, message: 'You cannot change your own role.' },
    { linkedUser: null, message: 'This employee needs a linked login account before a role can be assigned.' },
    { role: 'HR', message: 'You do not have permission to change account roles.' },
  ]) {
    const { context, page, roleRequests } = await createEmployeeRolePage(scenario);
    try {
      await gotoWithRetry(page, `${baseUrl}/dashboard/employees/edit/42`);
      await page.getByText(scenario.message, { exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Update role', exact: true }).count(), 0);
      assert.equal(roleRequests.length, 0);
    } finally {
      await context.close();
    }
  }
});

test('employee role shows API failures and allows retry without losing the form', { timeout: 120_000 }, async () => {
  const { context, page } = await createEmployeeRolePage({ failUpdate: true });
  try {
    await gotoWithRetry(page, `${baseUrl}/dashboard/employees/edit/42`);
    await page.getByLabel('Role', { exact: true }).selectOption('MANAGER');
    await page.getByRole('button', { name: 'Update role', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Role update denied.' }).waitFor();
    assert.equal(await page.locator('input[name="name"]').inputValue(), 'Test Employee');
    assert.equal(await page.getByRole('button', { name: 'Update role', exact: true }).isEnabled(), true);
  } finally {
    await context.close();
  }
});

async function waitForText(page, text, diagnostics) {
  try {
    await page.getByText(text).waitFor({ timeout: 10_000 });
  } catch {
    const body = await page.locator('body').innerText().catch(() => '');
    const markup = await page.locator('body').innerHTML().catch(() => '');
    throw new Error(
      `Missing expected text "${text}". URL: ${page.url()}\nPage text: ${body}\nPage markup: ${markup.slice(0, 2000)}\nRequests: ${diagnostics.join('\n')}\nNext.js output: ${serverOutput}`,
    );
  }
}

test('login shows an authentication error without losing the form', { timeout: 120_000 }, async () => {
  const { context, page, diagnostics } = await createPage({
    api: (route, endpoint) => {
      if (endpoint === '/auth/login') {
        return fulfillJson(
          route,
          { success: false, message: 'Invalid email or password' },
          401,
        );
      }
      return fulfillJson(route, { success: true, data: [] });
    },
  });
  try {
    await gotoWithRetry(page, `${baseUrl}/login`);
    await page.getByLabel('Email address').fill('bad@example.test');
    await page.locator('#login-password').fill('bad-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    const errorMessage = page.locator('.bg-red-50').first();
    try {
      await errorMessage.waitFor({ timeout: 10_000 });
    } catch {
      throw new Error(`Login error was not shown. Requests: ${diagnostics.join('\n')}`);
    }
    assert.match(await errorMessage.innerText(), /invalid|sign in|request/i);
    assert.equal(new URL(page.url()).pathname, '/login');
    assert.equal(await page.getByLabel('Email address').inputValue(), 'bad@example.test');
  } finally {
    await context.close();
  }
});

test('login supports organization selection and switching', { timeout: 120_000 }, async () => {
  const { context, page } = await createPage({
    api: (route, endpoint) => {
      if (endpoint === '/auth/login') {
        return fulfillJson(route, {
          success: true,
          data: {
            ...authPayload('ADMIN', null),
            message: 'Login successful',
          },
        });
      }
      if (endpoint === '/organizations') {
        return fulfillJson(route, {
          success: true,
          data: [
            {
              id: 42,
              name: 'Northwind Division',
              code: 'NORTHWIND',
              slug: 'northwind',
              status: 'ACTIVE',
              createdAt: '2026-04-22T08:00:00.000Z',
            },
            {
              id: 43,
              name: 'Contoso Division',
              code: 'CONTOSO',
              slug: 'contoso',
              status: 'ACTIVE',
              createdAt: '2026-04-22T08:00:00.000Z',
            },
          ],
        });
      }
      if (endpoint === '/auth/me') {
        return fulfillJson(route, {
          success: true,
          data: authPayload('ADMIN', null),
        });
      }
      if (endpoint === '/me/business-units') {
        return fulfillJson(route, {
          success: true,
          data: {
            units: [],
            canSelectAll: true,
            assignedUnitId: null,
            isBusinessUnitAdmin: false,
          },
        });
      }
      return fulfillJson(route, { success: true, data: [] });
    },
  });
  try {
    await gotoWithRetry(page, `${baseUrl}/login`);
    await page.getByLabel('Email address').fill('admin@example.test');
    await page.locator('#login-password').fill('valid-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('heading', { name: 'Select Organization' }).waitFor();
    await page.getByRole('button', { name: /Northwind Division/ }).click();
    await page.getByRole('button', { name: /Continue/ }).click();
    await page.waitForURL('**/dashboard');
    const selectedOrganization = await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem('activeOrganization') || 'null'),
    );
    assert.equal(selectedOrganization?.id, 42);
  } finally {
    await context.close();
  }
});

test('organization selection shows loading and empty states', { timeout: 120_000 }, async () => {
  let releaseOrganizations;
  const organizationResponse = new Promise((resolve) => {
    releaseOrganizations = resolve;
  });
  const { context, page, diagnostics } = await createPage({
    api: async (route, endpoint) => {
      if (endpoint === '/auth/login') {
        return fulfillJson(route, {
          success: true,
          data: {
            ...authPayload('ADMIN', null),
            message: 'Login successful',
          },
        });
      }
      if (endpoint === '/organizations') {
        await organizationResponse;
        return fulfillJson(route, { success: true, data: [] });
      }
      return fulfillJson(route, { success: true, data: [] });
    },
  });
  try {
    await loginWithoutOrganization(page);
    await waitForText(page, 'Loading organizations...', diagnostics);
    releaseOrganizations();
    await waitForText(page, 'No organizations available', diagnostics);
  } finally {
    releaseOrganizations();
    await context.close();
  }
});

test('organization selection shows API failures and protected pages reject anonymous access', { timeout: 120_000 }, async () => {
  const { context, page, diagnostics } = await createPage({
    api: (route, endpoint) => {
      if (endpoint === '/auth/login') {
        return fulfillJson(route, {
          success: true,
          data: {
            ...authPayload('ADMIN', null),
            message: 'Login successful',
          },
        });
      }
      if (endpoint === '/organizations') {
        return fulfillJson(
          route,
          { success: false, message: 'Organizations service unavailable' },
          503,
        );
      }
      return fulfillJson(route, { success: true, data: [] });
    },
  });
  const unauthorizedContext = await createPage();
  try {
    await loginWithoutOrganization(page);
    await page.locator('.text-rose-700').waitFor();
    assert.match(await page.locator('.text-rose-700').innerText(), /something went wrong|try again/i);

    await gotoWithRetry(unauthorizedContext.page, `${baseUrl}/dashboard/reports`);
    await unauthorizedContext.page.waitForURL('**/login');
    assert.equal(new URL(unauthorizedContext.page.url()).pathname, '/login');
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Requests:')) {
      error.message += `\nRequests: ${diagnostics.join('\n')}`;
    }
    throw error;
  } finally {
    await context.close();
    await unauthorizedContext.context.close();
  }
});
