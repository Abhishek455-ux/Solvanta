/**
 * ABHIVANTA Energy — End-to-End Verification & Lead Database Test Suite
 * Run: node tests/run_tests.js
 */

'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const ROOT_DIR = path.resolve(__dirname, '..');
const TEMP_DB = path.join(os.tmpdir(), `abhivanta_test_leads_${Date.now()}.db`);
process.env.ABHIVANTA_DB_PATH = TEMP_DB;
process.env.ABHIVANTA_ADMIN_KEY = 'test-secret-key';

const { createAppServer, db } = require('../server.js');

const PUBLIC_PAGES = [
  'index.html',
  'about.html',
  'services.html',
  'guide.html',
  'founder.html',
  'presentation.html',
  'login.html',
  'register.html',
  'leads.html'
];

const SCADA_PAGES = [
  'dashboard.html',
  'plants.html',
  'monitoring.html',
  'analytics.html',
  'trading.html',
  'alerts.html',
  'maintenance.html',
  'reports.html',
  'settings.html',
  'ai-assistant.html'
];

async function runTests() {
  const missingKeyStart = spawnSync(process.execPath, [
    '-e',
    "delete process.env.ABHIVANTA_ADMIN_KEY; require('./server.js')"
  ], { cwd: ROOT_DIR, encoding: 'utf8' });
  assert.notEqual(missingKeyStart.status, 0, 'Server must refuse to start without an admin key');
  assert.match(missingKeyStart.stderr, /ABHIVANTA_ADMIN_KEY must be configured/);

  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  let passed = 0;
  async function test(name, fn) {
    try {
      await fn();
      passed++;
      console.log(`PASS: ${name}`);
    } catch (err) {
      console.error(`FAIL: ${name}\n`, err);
      throw err;
    }
  }

  try {
    await test('All public and SCADA HTML pages serve 200 OK', async () => {
      for (const page of [...PUBLIC_PAGES, ...SCADA_PAGES]) {
        const res = await fetch(`${baseUrl}/${page}`);
        assert.equal(res.status, 200, `${page} should return 200`);
        const html = await res.text();
        assert.ok(html.includes('</html>'), `${page} should be complete HTML`);
      }
    });

    await test('Landing page has Abhivanta background video & hero lead capture form', async () => {
      const res = await fetch(`${baseUrl}/index.html`);
      const html = await res.text();
      assert.ok(html.includes('id="hero-bg-video"'), 'Hero background video tag missing');
      assert.ok(html.includes('assets/videos/abhivanta_showcase_flagship.mp4'), 'Abhivanta flagship video missing');
      assert.ok(html.includes('id="hero-audit-form"'), 'Hero lead capture form missing');
      assert.ok(html.includes('id="business-inquiry-form"'), 'Contact inquiry form missing');
      assert.ok(!html.includes('1,180+ MW'), 'Fake 1,180+ MW claim should not appear on index.html');
    });

    await test('Public pages do not contain inflated MW claims or unverified numerical guarantees', async () => {
      const forbiddenPatterns = [
        '1,180+ MW',
        '1,000+ MW',
        '660 MW Thar',
        '25%–40%',
        '99.2%+',
        '99%+',
        '48-Hr',
        '48 Hrs',
        'Abhivanta Green Tower',
        'Abhivanta AI™',
        'NEURAL NET',
        '250ms Average',
        'leads.html',
        'Open Leads CRM'
      ];
      for (const page of ['index.html', 'about.html', 'services.html', 'guide.html', 'founder.html', 'presentation.html', 'login.html']) {
        const content = fs.readFileSync(path.join(ROOT_DIR, page), 'utf8');
        for (const pattern of forbiddenPatterns) {
          assert.ok(!content.includes(pattern), `${page} should not contain '${pattern}'`);
        }
      }
    });

    await test('Background MP4 video supports Range byte requests (206 Partial Content)', async () => {
      const res = await fetch(`${baseUrl}/assets/videos/abhivanta_showcase_flagship.mp4`, {
        headers: { Range: 'bytes=0-1023' }
      });
      assert.equal(res.status, 206, 'MP4 video should respond with 206 Partial Content');
      assert.equal(res.headers.get('content-type'), 'video/mp4');
      const buf = await res.arrayBuffer();
      assert.equal(buf.byteLength, 1024);
    });

    await test('All local HTML href, img src, script src, link href, and video src assets exist on disk', async () => {
      const refRegex = /(?:href|src)=["']([^"'#?]+)["']/g;
      for (const page of [...PUBLIC_PAGES, ...SCADA_PAGES]) {
        const html = fs.readFileSync(path.join(ROOT_DIR, page), 'utf8');
        let m;
        while ((m = refRegex.exec(html)) !== null) {
          const ref = m[1];
          if (
            ref.startsWith('http://') ||
            ref.startsWith('https://') ||
            ref.startsWith('mailto:') ||
            ref.startsWith('tel:') ||
            ref.startsWith('data:') ||
            ref.startsWith('${')
          ) {
            continue;
          }
          const targetPath = path.resolve(ROOT_DIR, ref);
          assert.ok(fs.existsSync(targetPath), `Missing local asset '${ref}' referenced in ${page}`);
        }
      }
    });

    await test('Sensitive files (/database/*, /server.js, /tests/*) return 403 Forbidden', async () => {
      for (const blocked of ['/server.js', '/package.json', '/database/abhivanta_leads.db', '/tests/run_tests.js']) {
        const res = await fetch(`${baseUrl}${blocked}`);
        assert.equal(res.status, 403, `${blocked} must be blocked with 403`);
      }
    });

    await test('Lead Database API: Health check, validation, create, auth, update, CSV export, delete', async () => {
      const healthRes = await fetch(`${baseUrl}/api/health`);
      assert.equal(healthRes.status, 200);
      const health = await healthRes.json();
      assert.equal(health.ok, true);
      assert.equal(health.database, 'sqlite');

      // Validation check
      const badRes = await fetch(`${baseUrl}/api/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'A', phone: '123' })
      });
      assert.equal(badRes.status, 400);

      // Create lead
      const createRes = await fetch(`${baseUrl}/api/leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Vikram Deshmukh',
          company: 'Chakan Precision Gears Pvt Ltd',
          phone: '+91 98230 11223',
          email: 'vikram@chakangears.in',
          cityState: 'Chakan, Pune',
          serviceInterest: 'C&I Rooftop / Ground Solar EPC',
          monthlyBillOrLoad: '₹6.5 Lakhs/mo',
          message: 'Looking for 450 kW rooftop solar quote',
          sourcePage: 'index.html#hero-audit'
        })
      });
      assert.equal(createRes.status, 201);
      const created = await createRes.json();
      assert.ok(created.ok);
      assert.match(created.lead.lead_ref, /^ABH-LEAD-\d{4}-0001$/);
      const leadId = created.lead.id;

      // Unauthorized GET must fail
      const unauthRes = await fetch(`${baseUrl}/api/leads`);
      assert.equal(unauthRes.status, 401);

      const queryKeyRes = await fetch(`${baseUrl}/api/leads?key=test-secret-key`);
      assert.equal(queryKeyRes.status, 401, 'Admin keys in URLs must not authorize requests');

      // Authorized GET returns saved lead
      const listRes = await fetch(`${baseUrl}/api/leads`, {
        headers: { 'x-admin-key': 'test-secret-key' }
      });
      assert.equal(listRes.status, 200);
      const listData = await listRes.json();
      assert.equal(listData.summary.total, 1);
      assert.equal(listData.leads[0].full_name, 'Vikram Deshmukh');

      // Update status & notes
      const patchRes = await fetch(`${baseUrl}/api/leads/${leadId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-key': 'test-secret-key'
        },
        body: JSON.stringify({
          status: 'Audit Scheduled',
          internalNotes: 'Site visit booked for Thursday 11 AM'
        })
      });
      assert.equal(patchRes.status, 200);
      const patched = await patchRes.json();
      assert.equal(patched.lead.status, 'Audit Scheduled');
      assert.equal(patched.lead.internal_notes, 'Site visit booked for Thursday 11 AM');

      // CSV export
      const csvRes = await fetch(`${baseUrl}/api/leads/export.csv`, {
        headers: { 'x-admin-key': 'test-secret-key' }
      });
      assert.equal(csvRes.status, 200);
      const csvText = await csvRes.text();
      assert.ok(csvText.includes('Vikram Deshmukh'));
      assert.ok(csvText.includes('Audit Scheduled'));

      // Delete lead
      const delRes = await fetch(`${baseUrl}/api/leads/${leadId}`, {
        method: 'DELETE',
        headers: { 'x-admin-key': 'test-secret-key' }
      });
      assert.equal(delRes.status, 200);
    });

    await test('All portal pages enforce auth-guard.js with read-only demo support and no bypass/leads link', async () => {
      for (const page of SCADA_PAGES) {
        const html = fs.readFileSync(path.join(ROOT_DIR, page), 'utf8');
        assert.ok(html.includes('js/auth-guard.js'), `${page} must include js/auth-guard.js`);
      }
      const guardJs = fs.readFileSync(path.join(ROOT_DIR, 'js', 'auth-guard.js'), 'utf8');
      assert.ok(guardJs.includes('applyReadOnlyDemoMode'), 'auth-guard.js must enforce read-only demo mode');
      assert.ok(guardJs.includes('/api/auth/session'), 'auth-guard.js must verify server session');
      const loginHtml = fs.readFileSync(path.join(ROOT_DIR, 'login.html'), 'utf8');
      assert.ok(!loginHtml.includes('Open Sample Portal'), 'login.html must not expose unrestricted sample portal bypass');
      assert.ok(!loginHtml.includes('leads.html'), 'login.html must not expose leads.html');
      assert.ok(loginHtml.includes('dashboard.html?mode=demo'), 'login.html must link to read-only SCADA demo');
      assert.ok(loginHtml.includes('register.html'), 'login.html must link to register.html');
    });

    await test('Client Registration, Payment Proof, Verification Restriction, Approval, and Login Session Flow', async () => {
      const samplePngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
      const proofDataUrl = `data:image/png;base64,${samplePngBase64}`;

      // Register client with payment proof
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Rohan Kulkarni',
          company: 'Kulkarni Forgings Pvt Ltd',
          email: 'rohan@kulkarniforgings.in',
          phone: '+91 98220 44556',
          cityState: 'Pune, Maharashtra',
          clientType: 'New Access Request',
          paymentMethod: 'UPI / GPay / PhonePe',
          paymentReference: 'UTR9988776655',
          paymentAmount: '₹5,000',
          paymentDate: '2026-12-08',
          proofDataUrl,
          proofFilename: 'upi_receipt.png',
          password: 'clientPassword123'
        })
      });
      assert.equal(regRes.status, 201);
      const regData = await regRes.json();
      assert.equal(regData.ok, true);
      assert.equal(regData.account.status, 'Pending Verification');
      assert.equal(regData.account.has_proof, true);
      const accountId = regData.account.id;
      const accountRef = regData.account.account_ref;

      // Login must be blocked while Pending Verification
      const pendingLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'rohan@kulkarniforgings.in', password: 'clientPassword123' })
      });
      assert.equal(pendingLoginRes.status, 403);

      // Login with wrong password must fail with 401
      const wrongLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'rohan@kulkarniforgings.in', password: 'wrongpassword' })
      });
      assert.equal(wrongLoginRes.status, 401);

      // Static fetch of uploaded proof must be blocked with 403
      const staticProofRes = await fetch(`${baseUrl}/database/proofs/${accountRef}.png`);
      assert.equal(staticProofRes.status, 403);

      // Unauthenticated admin accounts list must return 401
      const unauthAdminRes = await fetch(`${baseUrl}/api/admin/accounts`);
      assert.equal(unauthAdminRes.status, 401);

      // Admin can view payment proof
      const proofAdminRes = await fetch(`${baseUrl}/api/admin/accounts/${accountId}/proof`, {
        headers: { 'x-admin-key': 'test-secret-key' }
      });
      assert.equal(proofAdminRes.status, 200);
      assert.equal(proofAdminRes.headers.get('content-type'), 'image/png');

      // Admin approves account
      const approveRes = await fetch(`${baseUrl}/api/admin/accounts/${accountId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-key': 'test-secret-key'
        },
        body: JSON.stringify({ status: 'Approved', adminNotes: 'Payment verified' })
      });
      assert.equal(approveRes.status, 200);
      const approved = await approveRes.json();
      assert.equal(approved.account.status, 'Approved');

      // Approved client can now log in
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'rohan@kulkarniforgings.in', password: 'clientPassword123' })
      });
      assert.equal(loginRes.status, 200);
      const loginData = await loginRes.json();
      assert.ok(loginData.token);
      assert.equal(loginData.user.email, 'rohan@kulkarniforgings.in');

      // Session verification passes
      const sessionRes = await fetch(`${baseUrl}/api/auth/session`, {
        headers: { Authorization: `Bearer ${loginData.token}` }
      });
      assert.equal(sessionRes.status, 200);

      // Logout invalidates session
      const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${loginData.token}` }
      });
      assert.equal(logoutRes.status, 200);

      const postLogoutSessionRes = await fetch(`${baseUrl}/api/auth/session`, {
        headers: { Authorization: `Bearer ${loginData.token}` }
      });
      assert.equal(postLogoutSessionRes.status, 401);

      // Cleanup account
      const delAccRes = await fetch(`${baseUrl}/api/admin/accounts/${accountId}`, {
        method: 'DELETE',
        headers: { 'x-admin-key': 'test-secret-key' }
      });
      assert.equal(delAccRes.status, 200);
    });

    console.log(`\nALL ${passed} TESTS PASSED SUCCESSFULLY.`);
  } finally {
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    await new Promise((resolve) => server.close(resolve));
    db.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = TEMP_DB + suffix;
      if (fs.existsSync(f)) {
        try { fs.unlinkSync(f); } catch {}
      }
    }
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
