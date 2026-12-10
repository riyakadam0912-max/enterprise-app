const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createServer } = require('node:net');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright');

const webDirectory = path.resolve(__dirname, '..');
const nextCli = path.join(webDirectory, 'node_modules', 'next', 'dist', 'bin', 'next');
let server;
let browser;
let baseUrl;
let serverOutput = '';

async function freePort() {
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const port = listener.address().port;
  await new Promise((resolve, reject) => listener.close((error) => (error ? reject(error) : resolve())));
  return port;
}

async function json(route, data, status = 200) {
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
}

async function waitForServer() {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`Next.js exited:\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/login`);
      if (response.status < 500) return;
    } catch {}
    await delay(500);
  }
  throw new Error(`Next.js did not become ready:\n${serverOutput}`);
}

before(async () => {
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [nextCli, 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd: webDirectory,
    env: {
      ...process.env,
      API_PROXY_TARGET: 'http://127.0.0.1:1',
      NEXT_PUBLIC_API_URL: '/api/v1',
      NEXT_PUBLIC_NOTIFICATION_WS_URL: '',
      NEXT_PUBLIC_POLLING_ENABLED: 'false',
      NEXT_TELEMETRY_DISABLED: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (chunk) => { serverOutput = `${serverOutput}${chunk}`.slice(-4000); });
  server.stderr.on('data', (chunk) => { serverOutput = `${serverOutput}${chunk}`.slice(-4000); });
  await waitForServer();
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null) server.kill();
});

test('invoice send dialog shows approval-aware sender and requests approval', { timeout: 120000 }, async () => {
  let approvalRequest;
  const session = {
    user: { id: 17, name: 'Unit Admin', email: 'admin@example.test' },
    role: 'ADMIN', roles: ['ADMIN'], permissions: [], employeeId: 17,
    organizationId: 7, organizationSlug: 'test-org', organizationName: 'Test Organization',
    organizationLogo: null, avatarFileId: null, employeeOrganizationId: null,
    availableBusinessUnits: [], activeBusinessUnitId: null, canSelectAllBusinessUnits: true,
    isBusinessUnitAdmin: true, isSuperAdmin: false, isPlatformAdmin: false,
  };
  const context = await browser.newContext();
  await context.addInitScript(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), {
    key: 'enterprise-auth-session', value: session,
  });
  const page = await context.newPage();
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const endpoint = url.pathname.replace(/^\/api\/v1/, '').replace(/\/+$/, '') || '/';
    if (endpoint === '/auth/me') return json(route, { success: true, data: session });
    if (endpoint === '/organizations/accessible') return json(route, { success: true, data: [{ id: 7, name: 'Test Organization', slug: 'test-org', logoUrl: null }] });
    if (endpoint === '/me/business-units') return json(route, { success: true, data: { units: [], canSelectAll: false, assignedUnitId: 1, isBusinessUnitAdmin: true } });
    if (endpoint === '/notifications') return json(route, { success: true, data: { items: [], meta: { page: 1, limit: 20, total: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false } } });
    if (endpoint === '/notifications/unread-count') return json(route, { success: true, data: { count: 0 } });
    if (endpoint === '/notifications/counts') return json(route, { success: true, data: { unreadCount: 0, latestNotificationId: null, latestNotificationCreatedAt: null, latestReadAt: null, syncCursor: new Date().toISOString() } });
    if (endpoint === '/notifications/live') return json(route, { success: true, data: { items: [], meta: { page: 1, limit: 20, total: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false }, unreadCount: 0, syncCursor: new Date().toISOString() } });
    if (endpoint === '/invoices/22') return json(route, { success: true, data: {
      id: 22, invoiceNo: 'INV-22', name: 'Dispatch test invoice', issueDate: '2026-12-01', dueDate: '2026-12-31', status: 'DRAFT',
      customer: 'Test Client', customerRecord: { id: 3, customerName: 'Test Client', email: 'client@example.test', phoneNumber: null, addressLine1: null, addressLine2: null, city: null, state: null, country: null, zipCode: null },
      clientEmail: 'client@example.test', totalAmount: 1000, subtotal: 1000, taxAmount: 0, discount: 0, paymentMethod: null, notes: null, userId: 17, createdAt: '2026-12-01', updatedAt: '2026-12-01', items: [], payments: [],
    } });
    if (endpoint.startsWith('/dispatch/preview')) return json(route, { success: true, data: { from: 'edadmin@ekdrishti.com', needsApproval: true, reason: 'Super admin sender requires approval', recipients: ['client@example.test'] } });
    if (endpoint === '/dispatch/request') {
      approvalRequest = JSON.parse(route.request().postData() || '{}');
      return json(route, { success: true, data: { id: 301, status: 'PENDING_APPROVAL', toEmails: [approvalRequest.to], createdAt: '2026-12-10' } });
    }
    return json(route, { success: true, data: [] });
  });
  try {
    await page.goto(`${baseUrl}/dashboard/invoices/22`);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await page.getByRole('dialog', { name: 'Send document' }).waitFor();
    await page.getByText('From edadmin@ekdrishti.com — needs approval').waitFor();
    await page.getByRole('button', { name: 'Request approval' }).click();
    await page.getByText('Approval requested.').waitFor();
    assert.equal(approvalRequest.type, 'INVOICE');
    assert.equal(approvalRequest.id, 22);
    assert.equal(approvalRequest.to, 'client@example.test');
  } finally {
    await context.close();
  }
});
