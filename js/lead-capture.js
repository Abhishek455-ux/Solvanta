/**
 * ABHIVANTA Energy — Lead Capture & Separate Database Client
 * Captures leads from Hero Quick Audit, Consultation Form, Services Tariff Estimator,
 * and Global Audit Modal. Persists to the separate SQLite backend (/api/leads) with
 * automatic fallback to a separate IndexedDB store (AbhivantaLeadsSeparateDB) and
 * optional static-host webhook forwarding (Google Sheets / Web3Forms / Formspree).
 */

const AbhivantaLeads = (() => {
  const IDB_NAME = 'AbhivantaLeadsSeparateDB';
  const IDB_VERSION = 1;
  const IDB_STORE = 'leads';
  const WEBHOOK_KEY = 'ABHIVANTA_LEAD_WEBHOOK_URL';

  function openLeadsIDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB not supported'));
        return;
      }
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          const store = db.createObjectStore(IDB_STORE, { keyPath: 'lead_ref' });
          store.createIndex('created_at', 'created_at', { unique: false });
          store.createIndex('status', 'status', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveToIndexedDB(leadRecord) {
    const db = await openLeadsIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(leadRecord);
      tx.oncomplete = () => resolve(leadRecord);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getAllFromIndexedDB() {
    const db = await openLeadsIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result || []).sort((a, b) =>
          String(b.created_at).localeCompare(String(a.created_at))
        );
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function updateInIndexedDB(leadRef, patch) {
    const db = await openLeadsIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const getReq = store.get(leadRef);
      getReq.onsuccess = () => {
        const existing = getReq.result;
        if (!existing) {
          reject(new Error('Lead not found in local database'));
          return;
        }
        const updated = { ...existing, ...patch, updated_at: new Date().toISOString() };
        store.put(updated);
        tx.oncomplete = () => resolve(updated);
      };
      getReq.onerror = () => reject(getReq.error);
    });
  }

  async function deleteFromIndexedDB(leadRef) {
    const db = await openLeadsIDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(leadRef);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  function generateFallbackRef() {
    const year = new Date().getFullYear();
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `ABH-LOC-${year}-${rand}`;
  }

  function getWebhookUrl() {
    try {
      return (localStorage.getItem(WEBHOOK_KEY) || '').trim();
    } catch {
      return '';
    }
  }

  function setWebhookUrl(url) {
    try {
      const cleaned = String(url || '').trim();
      if (cleaned) localStorage.setItem(WEBHOOK_KEY, cleaned);
      else localStorage.removeItem(WEBHOOK_KEY);
    } catch {
      // ignore storage errors
    }
  }

  async function forwardToWebhook(payload) {
    const webhookUrl = getWebhookUrl();
    if (!webhookUrl) return false;
    try {
      await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload)
      });
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Submit a lead to the separate backend SQLite DB (/api/leads),
   * falling back to separate IndexedDB if static-only hosting is used.
   */
  async function submitLead(rawData) {
    const payload = {
      fullName: String(rawData.fullName || rawData.name || '').trim(),
      company: String(rawData.company || '').trim(),
      phone: String(rawData.phone || '').trim(),
      email: String(rawData.email || '').trim(),
      cityState: String(rawData.cityState || rawData.location || '').trim(),
      serviceInterest: String(rawData.serviceInterest || rawData.service || 'C&I Solar EPC').trim(),
      monthlyBillOrLoad: String(rawData.monthlyBillOrLoad || rawData.loadOrBill || '').trim(),
      message: String(rawData.message || rawData.notes || '').trim(),
      sourcePage: String(rawData.sourcePage || window.location.pathname.split('/').pop() || 'index.html'),
      referrer: document.referrer || window.location.href
    };

    if (!payload.fullName || payload.fullName.length < 2) {
      throw new Error('Please enter your full name.');
    }
    if (!payload.phone || payload.phone.replace(/\D/g, '').length < 7) {
      throw new Error('Please enter a valid 10-digit phone or WhatsApp number.');
    }

    let savedRecord = null;
    let storageTarget = 'sqlite';

    if (window.location.protocol !== 'file:') {
      try {
        const res = await fetch('/api/leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (res.ok && data && data.ok && data.lead) {
          savedRecord = data.lead;
          storageTarget = 'sqlite';
        } else if (res.status === 400 && data && data.error) {
          throw new Error(data.error);
        }
      } catch (err) {
        if (err && /required|valid/i.test(err.message)) {
          throw err;
        }
        // Static server / offline fallback
      }
    }

    if (!savedRecord) {
      storageTarget = 'indexeddb';
      const now = new Date().toISOString();
      savedRecord = {
        id: Date.now(),
        lead_ref: generateFallbackRef(),
        created_at: now,
        updated_at: now,
        full_name: payload.fullName,
        company: payload.company,
        phone: payload.phone,
        email: payload.email,
        city_state: payload.cityState,
        service_interest: payload.serviceInterest,
        monthly_bill_or_load: payload.monthlyBillOrLoad,
        message: payload.message,
        source_page: payload.sourcePage,
        referrer: payload.referrer,
        status: 'New',
        internal_notes: '',
        synced_to_server: false
      };
      await saveToIndexedDB(savedRecord);
    }

    // Also forward to optional external webhook if configured
    const webhookSent = await forwardToWebhook({
      ...savedRecord,
      source: payload.sourcePage
    });

    return {
      ok: true,
      lead: savedRecord,
      storageTarget,
      webhookSent
    };
  }

  function buildWhatsAppUrl(lead) {
    const text = [
      'Hello Abhishek, I submitted a consultation request on Abhivanta Energy.',
      '',
      `Ref: ${lead.lead_ref || 'New Inquiry'}`,
      `Name: ${lead.full_name}`,
      `Company: ${lead.company || 'N/A'}`,
      `Phone: ${lead.phone}`,
      `Location: ${lead.city_state || 'N/A'}`,
      `Service: ${lead.service_interest}`,
      `Load / Bill: ${lead.monthly_bill_or_load || 'N/A'}`,
      `Notes: ${lead.message || 'Requesting free 48-hr site & tariff audit'}`
    ].join('\n');
    return `https://wa.me/919503199010?text=${encodeURIComponent(text)}`;
  }

  function openAuditModal(defaultService = 'C&I Rooftop / Ground Solar EPC', prefillNotes = '') {
    const existing = document.getElementById('abhivanta-audit-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'abhivanta-audit-modal';
    modal.style.cssText = 'position:fixed; inset:0; z-index:10000; background:rgba(15,23,42,0.68); backdrop-filter:blur(6px); display:flex; align-items:center; justify-content:center; padding:16px;';
    modal.innerHTML = `
      <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:20px; max-width:520px; width:100%; padding:28px; box-shadow:0 24px 60px rgba(15,23,42,0.28); position:relative; max-height:92vh; overflow-y:auto;">
        <button type="button" id="audit-modal-close" aria-label="Close modal" style="position:absolute; top:16px; right:16px; width:34px; height:34px; border-radius:8px; border:1px solid #e2e8f0; background:#f8fafc; color:#334155; cursor:pointer; font-size:18px; font-weight:700;">&times;</button>
        <div style="display:inline-flex; align-items:center; gap:6px; background:#ecfdf5; border:1px solid #a7f3d0; color:#047857; padding:4px 10px; border-radius:9999px; font-size:11px; font-weight:700; text-transform:uppercase; margin-bottom:10px;">
          Free 48-Hour Site &amp; Tariff Audit
        </div>
        <h3 style="margin:0 0 6px; font-size:1.35rem; font-weight:800; color:#0f172a;">Book a Consultation with Our Founder</h3>
        <p style="margin:0 0 18px; font-size:13.5px; color:#475569; line-height:1.5;">
          Share your site or electricity load details. Your request is logged directly in our inquiry system for a 48-hour ROI &amp; technical review.
        </p>
        <form id="modal-lead-form">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:12px;">
            <div>
              <label style="display:block; font-size:12px; font-weight:600; color:#334155; margin-bottom:4px;">Your Name *</label>
              <input type="text" id="m-lead-name" class="corp-input" placeholder="e.g. Rajesh Patil" required>
            </div>
            <div>
              <label style="display:block; font-size:12px; font-weight:600; color:#334155; margin-bottom:4px;">Phone / WhatsApp *</label>
              <input type="tel" id="m-lead-phone" class="corp-input" placeholder="+91 98XXX XXXXX" required>
            </div>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:12px;">
            <div>
              <label style="display:block; font-size:12px; font-weight:600; color:#334155; margin-bottom:4px;">Company / Facility</label>
              <input type="text" id="m-lead-company" class="corp-input" placeholder="e.g. Chakan Auto Works">
            </div>
            <div>
              <label style="display:block; font-size:12px; font-weight:600; color:#334155; margin-bottom:4px;">City / State</label>
              <input type="text" id="m-lead-city" class="corp-input" placeholder="e.g. Pune, MH">
            </div>
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:12px;">
            <div>
              <label style="display:block; font-size:12px; font-weight:600; color:#334155; margin-bottom:4px;">Service Required</label>
              <select id="m-lead-service" class="corp-select">
                <option value="C&I Rooftop / Ground Solar EPC">C&amp;I Rooftop / Ground Solar EPC</option>
                <option value="Green Open Access Power Procurement">Green Open Access Procurement</option>
                <option value="Solar Plant O&M & Cleaning">Solar Plant O&amp;M &amp; Cleaning</option>
                <option value="BESS Battery Storage">BESS Battery Storage</option>
                <option value="SCADA Monitoring Retrofit">SCADA Monitoring Retrofit</option>
              </select>
            </div>
            <div>
              <label style="display:block; font-size:12px; font-weight:600; color:#334155; margin-bottom:4px;">Monthly Bill or Load</label>
              <input type="text" id="m-lead-bill" class="corp-input" placeholder="e.g. ₹4.5L/mo or 250 kW">
            </div>
          </div>
          <div style="margin-bottom:14px;">
            <label style="display:block; font-size:12px; font-weight:600; color:#334155; margin-bottom:4px;">Project Notes</label>
            <textarea id="m-lead-notes" class="corp-textarea" rows="2" placeholder="Roof area, DISCOM name, or timeline..."></textarea>
          </div>
          <div id="m-lead-feedback" style="display:none; margin-bottom:12px; padding:12px; border-radius:10px; font-size:13px;"></div>
          <button type="submit" id="m-lead-submit" class="btn btn-primary w-full" style="justify-content:center; padding:12px 18px; font-size:14px;">
            Submit Audit Request
          </button>
        </form>
      </div>
    `;
    document.body.appendChild(modal);

    const svcEl = document.getElementById('m-lead-service');
    if (svcEl && defaultService) {
      for (const opt of svcEl.options) {
        if (opt.value === defaultService) {
          svcEl.value = defaultService;
          break;
        }
      }
    }
    const notesEl = document.getElementById('m-lead-notes');
    if (notesEl && prefillNotes) notesEl.value = prefillNotes;

    const close = () => modal.remove();
    document.getElementById('audit-modal-close').addEventListener('click', close);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) close();
    });

    document.getElementById('modal-lead-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('m-lead-submit');
      const fb = document.getElementById('m-lead-feedback');
      btn.disabled = true;
      btn.textContent = 'Saving Request...';
      try {
        const res = await submitLead({
          fullName: document.getElementById('m-lead-name').value,
          phone: document.getElementById('m-lead-phone').value,
          company: document.getElementById('m-lead-company').value,
          cityState: document.getElementById('m-lead-city').value,
          serviceInterest: document.getElementById('m-lead-service').value,
          monthlyBillOrLoad: document.getElementById('m-lead-bill').value,
          message: document.getElementById('m-lead-notes').value,
          sourcePage: `${window.location.pathname.split('/').pop() || 'index.html'}#audit-modal`
        });
        fb.style.display = 'block';
        fb.style.background = '#ecfdf5';
        fb.style.border = '1px solid #a7f3d0';
        fb.style.color = '#065f46';
        fb.innerHTML = `
          <strong>Request Saved (${res.lead.lead_ref})</strong><br>
          Thank you, ${res.lead.full_name}. Abhishek Singh will reach out within 24–48 hours.
          <div style="margin-top:8px;">
            <a href="${buildWhatsAppUrl(res.lead)}" target="_blank" rel="noopener noreferrer" style="color:#047857; font-weight:700; text-decoration:underline;">Also send details on WhatsApp &rarr;</a>
          </div>
        `;
        document.getElementById('modal-lead-form').reset();
      } catch (err) {
        fb.style.display = 'block';
        fb.style.background = '#fef2f2';
        fb.style.border = '1px solid #fecaca';
        fb.style.color = '#991b1b';
        fb.textContent = err.message || 'Unable to save request.';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Submit Audit Request';
      }
    });
  }

  return {
    submitLead,
    buildWhatsAppUrl,
    openAuditModal,
    getAllFromIndexedDB,
    updateInIndexedDB,
    deleteFromIndexedDB,
    getWebhookUrl,
    setWebhookUrl
  };
})();

window.AbhivantaLeads = AbhivantaLeads;
