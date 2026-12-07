/**
 * ABHIVANTA Energy — Static Site & Separate Lead Database Server
 * Uses Node.js built-in http, fs, path, and node:sqlite (zero external dependencies).
 *
 * Run: node server.js
 * Env: PORT=3000 ABHIVANTA_ADMIN_KEY=your-secret-key
 */

'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = __dirname;
const DB_DIR = path.join(ROOT_DIR, 'database');
const DB_PATH = process.env.ABHIVANTA_DB_PATH || path.join(DB_DIR, 'abhivanta_leads.db');
const PROOF_DIR = path.join(path.dirname(DB_PATH), 'proofs');
const PORT = Number(process.env.PORT || 3000);
const ADMIN_KEY = process.env.ABHIVANTA_ADMIN_KEY;
if (!ADMIN_KEY) {
  throw new Error('ABHIVANTA_ADMIN_KEY must be configured in the server environment.');
}

// Ensure database & payment proof directories exist
if (!fs.existsSync(path.dirname(DB_PATH))) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}
if (!fs.existsSync(PROOF_DIR)) {
  fs.mkdirSync(PROOF_DIR, { recursive: true });
}

// Initialize separate SQLite database for leads & client portal accounts
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_ref TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    full_name TEXT NOT NULL,
    company TEXT DEFAULT '',
    phone TEXT NOT NULL,
    email TEXT DEFAULT '',
    city_state TEXT DEFAULT '',
    service_interest TEXT DEFAULT 'C&I Solar EPC',
    monthly_bill_or_load TEXT DEFAULT '',
    message TEXT DEFAULT '',
    source_page TEXT DEFAULT 'website',
    referrer TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'New',
    internal_notes TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS lead_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    event_detail TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS client_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_ref TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    full_name TEXT NOT NULL,
    company TEXT DEFAULT '',
    email TEXT NOT NULL UNIQUE,
    phone TEXT NOT NULL,
    city_state TEXT DEFAULT '',
    client_type TEXT NOT NULL DEFAULT 'New Access Request',
    payment_method TEXT DEFAULT '',
    payment_reference TEXT DEFAULT '',
    payment_amount TEXT DEFAULT '',
    payment_date TEXT DEFAULT '',
    proof_filename TEXT DEFAULT '',
    proof_mime TEXT DEFAULT '',
    proof_path TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    password_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Pending Verification',
    admin_notes TEXT DEFAULT '',
    approved_at TEXT DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS client_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    token TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY (account_id) REFERENCES client_accounts(id) ON DELETE CASCADE
  );
`);

const ALLOWED_STATUSES = new Set([
  'New',
  'Contacted',
  'Audit Scheduled',
  'Proposal Sent',
  'Won',
  'Archived'
]);

const ALLOWED_ACCOUNT_STATUSES = new Set([
  'Pending Verification',
  'Approved',
  'Rejected',
  'Suspended'
]);

const ALLOWED_PROOF_MIMES = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/webp', '.webp'],
  ['application/pdf', '.pdf']
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.md': 'text/markdown; charset=utf-8'
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function sanitizeText(val, maxLen = 500) {
  if (val === undefined || val === null) return '';
  return String(val).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function isAuthorized(req) {
  const headerKey = req.headers['x-admin-key'] || '';
  return headerKey === ADMIN_KEY;
}

function generateLeadRef() {
  const year = new Date().getFullYear();
  const row = db.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM leads').get();
  const nextNum = Number(row.max_id || 0) + 1;
  return `ABH-LEAD-${year}-${String(nextNum).padStart(4, '0')}`;
}

function generateAccountRef() {
  const year = new Date().getFullYear();
  const row = db.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM client_accounts').get();
  const nextNum = Number(row.max_id || 0) + 1;
  return `ABH-ACC-${year}-${String(nextNum).padStart(4, '0')}`;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, originalHex] = storedHash.split(':');
  if (!salt || !originalHex) return false;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

function extractSessionToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return String(req.headers['x-session-token'] || '').trim();
}

function getActiveSession(token) {
  if (!token) return null;
  const row = db.prepare(`
    SELECT
      s.id AS session_id,
      s.token,
      s.expires_at,
      a.id AS account_id,
      a.account_ref,
      a.full_name,
      a.company,
      a.email,
      a.phone,
      a.city_state,
      a.client_type,
      a.status
    FROM client_sessions s
    JOIN client_accounts a ON a.id = s.account_id
    WHERE s.token = ?
  `).get(token);

  if (!row) return null;
  if (row.status !== 'Approved' || new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM client_sessions WHERE id = ?').run(row.session_id);
    return null;
  }
  return row;
}

function sanitizeAccountRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    account_ref: row.account_ref,
    created_at: row.created_at,
    updated_at: row.updated_at,
    full_name: row.full_name,
    company: row.company,
    email: row.email,
    phone: row.phone,
    city_state: row.city_state,
    client_type: row.client_type,
    payment_method: row.payment_method,
    payment_reference: row.payment_reference,
    payment_amount: row.payment_amount,
    payment_date: row.payment_date,
    proof_filename: row.proof_filename,
    proof_mime: row.proof_mime,
    has_proof: Boolean(row.proof_path && fs.existsSync(row.proof_path)),
    notes: row.notes,
    status: row.status,
    admin_notes: row.admin_notes,
    approved_at: row.approved_at
  };
}

function saveProofDataUrl(accountRef, proofDataUrl, originalName = '') {
  if (!proofDataUrl || typeof proofDataUrl !== 'string') {
    throw new Error('Payment proof image or PDF is required.');
  }
  const match = proofDataUrl.match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Invalid payment proof format. Please upload PNG, JPG, WebP, or PDF.');
  }
  const mime = match[1].toLowerCase();
  const ext = ALLOWED_PROOF_MIMES.get(mime);
  if (!ext) {
    throw new Error('Unsupported proof file type. Allowed: PNG, JPG, WebP, or PDF.');
  }
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length < 32 || buf.length > 3.5 * 1024 * 1024) {
    throw new Error('Payment proof file must be under 3.5 MB.');
  }
  const safeOrig = sanitizeText(path.basename(originalName || `proof${ext}`), 120) || `proof${ext}`;
  const filePath = path.join(PROOF_DIR, `${accountRef}${ext}`);
  fs.writeFileSync(filePath, buf);
  return {
    proofFilename: safeOrig,
    proofMime: mime === 'image/jpg' ? 'image/jpeg' : mime,
    proofPath: filePath
  };
}

function csvEscape(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;

  if (req.method === 'GET' && pathname === '/api/health') {
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM leads').get();
    return sendJson(res, 200, {
      ok: true,
      service: 'Abhivanta Lead Database API',
      database: 'sqlite',
      dbFile: path.basename(DB_PATH),
      leadCount: Number(countRow.count || 0),
      timestamp: new Date().toISOString()
    });
  }

  if (req.method === 'POST' && pathname === '/api/leads') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }

    const fullName = sanitizeText(body.fullName || body.name, 120);
    const phone = sanitizeText(body.phone, 40);
    const email = sanitizeText(body.email, 160);
    const company = sanitizeText(body.company, 160);
    const cityState = sanitizeText(body.cityState || body.location, 120);
    const serviceInterest = sanitizeText(body.serviceInterest || body.service, 120) || 'C&I Solar EPC';
    const monthlyBillOrLoad = sanitizeText(body.monthlyBillOrLoad || body.loadOrBill, 120);
    const message = sanitizeText(body.message || body.notes, 1500);
    const sourcePage = sanitizeText(body.sourcePage || body.source, 80) || 'website';
    const referrer = sanitizeText(body.referrer || req.headers.referer || '', 250);

    if (!fullName || fullName.length < 2) {
      return sendJson(res, 400, { ok: false, error: 'Full name is required.' });
    }
    const digitsOnly = phone.replace(/\D/g, '');
    if (!phone || digitsOnly.length < 7) {
      return sendJson(res, 400, { ok: false, error: 'Valid phone or WhatsApp number is required.' });
    }

    const now = new Date().toISOString();
    const leadRef = generateLeadRef();

    const insertStmt = db.prepare(`
      INSERT INTO leads (
        lead_ref, created_at, updated_at, full_name, company, phone, email,
        city_state, service_interest, monthly_bill_or_load, message,
        source_page, referrer, status, internal_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New', '')
    `);

    const result = insertStmt.run(
      leadRef, now, now, fullName, company, phone, email,
      cityState, serviceInterest, monthlyBillOrLoad, message,
      sourcePage, referrer
    );

    const leadId = Number(result.lastInsertRowid);
    db.prepare(`
      INSERT INTO lead_events (lead_id, event_type, event_detail, created_at)
      VALUES (?, 'created', ?, ?)
    `).run(leadId, `Captured from ${sourcePage}`, now);

    const savedLead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
    return sendJson(res, 201, {
      ok: true,
      lead: savedLead,
      message: 'Lead saved to Abhivanta separate database.'
    });
  }

  if (req.method === 'GET' && pathname === '/api/leads') {
    if (!isAuthorized(req)) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized. Valid founder passcode required.' });
    }
    const statusFilter = sanitizeText(urlObj.searchParams.get('status'), 40);
    const search = sanitizeText(urlObj.searchParams.get('q'), 120).toLowerCase();

    let rows = db.prepare('SELECT * FROM leads ORDER BY id DESC').all();
    const allSummary = {
      total: rows.length,
      new: rows.filter(r => r.status === 'New').length,
      contacted: rows.filter(r => r.status === 'Contacted').length,
      auditScheduled: rows.filter(r => r.status === 'Audit Scheduled').length,
      proposalSent: rows.filter(r => r.status === 'Proposal Sent').length,
      won: rows.filter(r => r.status === 'Won').length
    };

    if (statusFilter && statusFilter !== 'ALL') {
      rows = rows.filter(r => r.status === statusFilter);
    }
    if (search) {
      rows = rows.filter(r =>
        [r.lead_ref, r.full_name, r.company, r.phone, r.email, r.city_state, r.service_interest, r.message]
          .some(v => String(v || '').toLowerCase().includes(search))
      );
    }

    return sendJson(res, 200, { ok: true, summary: allSummary, leads: rows });
  }

  if (req.method === 'GET' && pathname === '/api/leads/export.csv') {
    if (!isAuthorized(req)) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    }
    const rows = db.prepare('SELECT * FROM leads ORDER BY id DESC').all();
    const headers = [
      'Lead Ref', 'Created At', 'Status', 'Full Name', 'Company', 'Phone',
      'Email', 'City/State', 'Service Interest', 'Monthly Bill / Load',
      'Message', 'Source Page', 'Internal Notes'
    ];
    const lines = [headers.map(csvEscape).join(',')];
    for (const r of rows) {
      lines.push([
        r.lead_ref, r.created_at, r.status, r.full_name, r.company, r.phone,
        r.email, r.city_state, r.service_interest, r.monthly_bill_or_load,
        r.message, r.source_page, r.internal_notes
      ].map(csvEscape).join(','));
    }
    const csvContent = '\uFEFF' + lines.join('\r\n');
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="abhivanta_leads_${new Date().toISOString().slice(0, 10)}.csv"`,
      'Content-Length': Buffer.byteLength(csvContent)
    });
    return res.end(csvContent);
  }

  const leadIdMatch = pathname.match(/^\/api\/leads\/(\d+)$/);
  if (leadIdMatch) {
    if (!isAuthorized(req)) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    }
    const leadId = Number(leadIdMatch[1]);
    const existing = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
    if (!existing) {
      return sendJson(res, 404, { ok: false, error: 'Lead not found' });
    }

    if (req.method === 'PATCH') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
      const nextStatus = body.status !== undefined ? sanitizeText(body.status, 40) : existing.status;
      if (!ALLOWED_STATUSES.has(nextStatus)) {
        return sendJson(res, 400, { ok: false, error: 'Invalid lead status' });
      }
      const nextNotes = body.internalNotes !== undefined
        ? sanitizeText(body.internalNotes, 2000)
        : existing.internal_notes;
      const now = new Date().toISOString();

      db.prepare(`
        UPDATE leads SET status = ?, internal_notes = ?, updated_at = ? WHERE id = ?
      `).run(nextStatus, nextNotes, now, leadId);

      if (nextStatus !== existing.status) {
        db.prepare(`
          INSERT INTO lead_events (lead_id, event_type, event_detail, created_at)
          VALUES (?, 'status_changed', ?, ?)
        `).run(leadId, `${existing.status} -> ${nextStatus}`, now);
      }

      const updated = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
      return sendJson(res, 200, { ok: true, lead: updated });
    }

    if (req.method === 'DELETE') {
      db.prepare('DELETE FROM leads WHERE id = ?').run(leadId);
      return sendJson(res, 200, { ok: true, deletedId: leadId });
    }
  }

  // Client Registration & Payment Proof Verification
  if (req.method === 'POST' && pathname === '/api/auth/register') {
    let body;
    try {
      body = await readJsonBody(req, 6 * 1024 * 1024);
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }

    const fullName = sanitizeText(body.fullName, 120);
    const company = sanitizeText(body.company, 160);
    const email = sanitizeText(body.email, 160).toLowerCase();
    const phone = sanitizeText(body.phone, 40);
    const cityState = sanitizeText(body.cityState, 120);
    const clientType = sanitizeText(body.clientType, 80) || 'New Access Request';
    const paymentMethod = sanitizeText(body.paymentMethod, 80);
    const paymentReference = sanitizeText(body.paymentReference, 120);
    const paymentAmount = sanitizeText(body.paymentAmount, 60);
    const paymentDate = sanitizeText(body.paymentDate, 40);
    const notes = sanitizeText(body.notes, 1500);
    const password = String(body.password || '');

    if (!fullName || fullName.length < 2) {
      return sendJson(res, 400, { ok: false, error: 'Full name is required.' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(res, 400, { ok: false, error: 'Valid email address is required.' });
    }
    if (!phone || phone.replace(/\D/g, '').length < 7) {
      return sendJson(res, 400, { ok: false, error: 'Valid phone or WhatsApp number is required.' });
    }
    if (!password || password.length < 6) {
      return sendJson(res, 400, { ok: false, error: 'Password must be at least 6 characters.' });
    }
    if (!paymentReference || paymentReference.length < 3) {
      return sendJson(res, 400, { ok: false, error: 'Payment transaction reference or client ID is required.' });
    }

    const existing = db.prepare('SELECT id FROM client_accounts WHERE email = ?').get(email);
    if (existing) {
      return sendJson(res, 409, { ok: false, error: 'An account with this email already exists.' });
    }

    const accountRef = generateAccountRef();
    let proofMeta;
    try {
      proofMeta = saveProofDataUrl(accountRef, body.proofDataUrl, body.proofFilename);
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }

    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);

    const result = db.prepare(`
      INSERT INTO client_accounts (
        account_ref, created_at, updated_at, full_name, company, email, phone,
        city_state, client_type, payment_method, payment_reference, payment_amount,
        payment_date, proof_filename, proof_mime, proof_path, notes, password_hash, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Verification')
    `).run(
      accountRef, now, now, fullName, company, email, phone,
      cityState, clientType, paymentMethod, paymentReference, paymentAmount,
      paymentDate, proofMeta.proofFilename, proofMeta.proofMime, proofMeta.proofPath,
      notes, passwordHash
    );

    const created = db.prepare('SELECT * FROM client_accounts WHERE id = ?').get(Number(result.lastInsertRowid));
    return sendJson(res, 201, {
      ok: true,
      account: sanitizeAccountRow(created),
      message: 'Account request submitted. Access will be enabled once your details and payment proof are verified.'
    });
  }

  // Client Login Verification
  if (req.method === 'POST' && pathname === '/api/auth/login') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }

    const email = sanitizeText(body.email, 160).toLowerCase();
    const password = String(body.password || '');

    if (!email || !password) {
      return sendJson(res, 400, { ok: false, error: 'Email address and password are required.' });
    }

    const account = db.prepare('SELECT * FROM client_accounts WHERE email = ?').get(email);
    if (!account || !verifyPassword(password, account.password_hash)) {
      return sendJson(res, 401, { ok: false, error: 'Invalid email address or password.' });
    }

    if (account.status === 'Pending Verification') {
      return sendJson(res, 403, {
        ok: false,
        code: 'PENDING_VERIFICATION',
        error: 'Your account and payment proof are pending verification. Access is enabled once approved.'
      });
    }

    if (account.status !== 'Approved') {
      return sendJson(res, 403, {
        ok: false,
        code: 'ACCOUNT_INACTIVE',
        error: 'This account does not have active portal access. Please contact Abhivanta Energy.'
      });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    db.prepare(`
      INSERT INTO client_sessions (account_id, token, created_at, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(account.id, token, now.toISOString(), expires.toISOString());

    return sendJson(res, 200, {
      ok: true,
      token,
      expiresAt: expires.toISOString(),
      user: {
        account_ref: account.account_ref,
        full_name: account.full_name,
        company: account.company,
        email: account.email,
        phone: account.phone,
        city_state: account.city_state,
        client_type: account.client_type
      }
    });
  }

  // Client Session Verification
  if (req.method === 'GET' && pathname === '/api/auth/session') {
    const token = extractSessionToken(req);
    const session = getActiveSession(token);
    if (!session) {
      return sendJson(res, 401, { ok: false, error: 'Authentication required.' });
    }
    return sendJson(res, 200, {
      ok: true,
      expiresAt: session.expires_at,
      user: {
        account_ref: session.account_ref,
        full_name: session.full_name,
        company: session.company,
        email: session.email,
        phone: session.phone,
        city_state: session.city_state,
        client_type: session.client_type
      }
    });
  }

  // Client Logout
  if (req.method === 'POST' && pathname === '/api/auth/logout') {
    const token = extractSessionToken(req);
    if (token) {
      db.prepare('DELETE FROM client_sessions WHERE token = ?').run(token);
    }
    return sendJson(res, 200, { ok: true });
  }

  // Admin: List Client Accounts
  if (req.method === 'GET' && pathname === '/api/admin/accounts') {
    if (!isAuthorized(req)) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    }
    const statusFilter = sanitizeText(urlObj.searchParams.get('status'), 40);
    let rows = db.prepare('SELECT * FROM client_accounts ORDER BY id DESC').all();
    const summary = {
      total: rows.length,
      pending: rows.filter(r => r.status === 'Pending Verification').length,
      approved: rows.filter(r => r.status === 'Approved').length,
      rejected: rows.filter(r => r.status === 'Rejected' || r.status === 'Suspended').length
    };
    if (statusFilter && statusFilter !== 'ALL') {
      rows = rows.filter(r => r.status === statusFilter);
    }
    return sendJson(res, 200, {
      ok: true,
      summary,
      accounts: rows.map(sanitizeAccountRow)
    });
  }

  // Admin: Download / View Payment Proof
  const proofMatch = pathname.match(/^\/api\/admin\/accounts\/(\d+)\/proof$/);
  if (req.method === 'GET' && proofMatch) {
    if (!isAuthorized(req)) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    }
    const accountId = Number(proofMatch[1]);
    const account = db.prepare('SELECT * FROM client_accounts WHERE id = ?').get(accountId);
    if (!account || !account.proof_path || !fs.existsSync(account.proof_path)) {
      return sendJson(res, 404, { ok: false, error: 'Payment proof not found' });
    }
    const buf = fs.readFileSync(account.proof_path);
    res.writeHead(200, {
      'Content-Type': account.proof_mime || 'application/octet-stream',
      'Content-Length': buf.length,
      'Content-Disposition': `inline; filename="${account.proof_filename || 'payment-proof'}"`,
      'Cache-Control': 'no-store'
    });
    return res.end(buf);
  }

  // Admin: Approve / Reject / Delete Client Account
  const adminAccountMatch = pathname.match(/^\/api\/admin\/accounts\/(\d+)$/);
  if (adminAccountMatch) {
    if (!isAuthorized(req)) {
      return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    }
    const accountId = Number(adminAccountMatch[1]);
    const existing = db.prepare('SELECT * FROM client_accounts WHERE id = ?').get(accountId);
    if (!existing) {
      return sendJson(res, 404, { ok: false, error: 'Account not found' });
    }

    if (req.method === 'PATCH') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
      const nextStatus = body.status !== undefined ? sanitizeText(body.status, 40) : existing.status;
      if (!ALLOWED_ACCOUNT_STATUSES.has(nextStatus)) {
        return sendJson(res, 400, { ok: false, error: 'Invalid account status' });
      }
      const nextAdminNotes = body.adminNotes !== undefined
        ? sanitizeText(body.adminNotes, 1500)
        : existing.admin_notes;
      const now = new Date().toISOString();
      const approvedAt = nextStatus === 'Approved'
        ? (existing.approved_at || now)
        : existing.approved_at;

      db.prepare(`
        UPDATE client_accounts
        SET status = ?, admin_notes = ?, approved_at = ?, updated_at = ?
        WHERE id = ?
      `).run(nextStatus, nextAdminNotes, approvedAt, now, accountId);

      if (nextStatus !== 'Approved') {
        db.prepare('DELETE FROM client_sessions WHERE account_id = ?').run(accountId);
      }

      const updated = db.prepare('SELECT * FROM client_accounts WHERE id = ?').get(accountId);
      return sendJson(res, 200, { ok: true, account: sanitizeAccountRow(updated) });
    }

    if (req.method === 'DELETE') {
      if (existing.proof_path && fs.existsSync(existing.proof_path)) {
        try { fs.unlinkSync(existing.proof_path); } catch {}
      }
      db.prepare('DELETE FROM client_accounts WHERE id = ?').run(accountId);
      return sendJson(res, 200, { ok: true, deletedId: accountId });
    }
  }

  return sendJson(res, 404, { ok: false, error: 'API route not found' });
}

function serveStatic(req, res, urlObj) {
  let reqPath = decodeURIComponent(urlObj.pathname);
  if (reqPath === '/') reqPath = '/index.html';

  // Block sensitive directories and files
  const normalized = path.posix.normalize(reqPath);
  if (
    normalized.startsWith('/database') ||
    normalized.startsWith('/tests') ||
    normalized.startsWith('/.git') ||
    normalized === '/server.js' ||
    normalized === '/package.json'
  ) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('403 Forbidden');
  }

  const filePath = path.resolve(ROOT_DIR, '.' + normalized);
  if (!filePath.startsWith(ROOT_DIR)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('403 Forbidden');
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      const notFoundPage = path.join(ROOT_DIR, '404.html');
      if (fs.existsSync(notFoundPage)) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        fs.createReadStream(notFoundPage).pipe(res);
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 Not Found');
      }
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    // Support HTTP Range requests (essential for MP4 background video playback/looping)
    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stats.size - 1;
      if (Number.isNaN(start) || start >= stats.size || end >= stats.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${stats.size}` });
        return res.end();
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stats.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType
      });
      return fs.createReadStream(filePath, { start, end }).pipe(res);
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stats.size,
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff'
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

function createAppServer() {
  return http.createServer(async (req, res) => {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    // CORS headers for local testing
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-key, Authorization, x-session-token');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    if (urlObj.pathname.startsWith('/api/')) {
      return handleApi(req, res, urlObj);
    }

    return serveStatic(req, res, urlObj);
  });
}

if (require.main === module) {
  const server = createAppServer();
  server.listen(PORT, () => {
    console.log(`ABHIVANTA Energy server running at http://localhost:${PORT}`);
    console.log(`Separate Lead SQLite DB: ${DB_PATH}`);
  });
}

module.exports = { createAppServer, db };
