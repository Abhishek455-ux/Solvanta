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
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = __dirname;
const DB_DIR = path.join(ROOT_DIR, 'database');
const DB_PATH = process.env.ABHIVANTA_DB_PATH || path.join(DB_DIR, 'abhivanta_leads.db');
const PORT = Number(process.env.PORT || 3000);
const ADMIN_KEY = process.env.ABHIVANTA_ADMIN_KEY;
if (!ADMIN_KEY) {
  throw new Error('ABHIVANTA_ADMIN_KEY must be configured in the server environment.');
}

// Ensure database directory exists
if (!fs.existsSync(path.dirname(DB_PATH))) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}

// Initialize separate SQLite database for leads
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
`);

const ALLOWED_STATUSES = new Set([
  'New',
  'Contacted',
  'Audit Scheduled',
  'Proposal Sent',
  'Won',
  'Archived'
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
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-key');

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
