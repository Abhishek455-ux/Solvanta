/**
 * ABHIVANTA Energy — Client Portal Access Guard & Read-Only Demo Controller
 *
 * 1. Verified approved client session (via /api/auth/session) -> Full workspace access.
 * 2. Demo visitor (?mode=demo or sessionStorage ABHIVANTA_DEMO_MODE=1) -> Read-only
 *    access to view the SCADA pages with all uploads, edits, exports, and saves locked.
 * 3. Neither -> Redirect immediately to login.html.
 */
(function () {
  const SESSION_KEY = 'ABHIVANTA_CLIENT_SESSION';
  const DEMO_KEY = 'ABHIVANTA_DEMO_MODE';

  function clearSession() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore storage errors
    }
  }

  function clearDemoMode() {
    try {
      sessionStorage.removeItem(DEMO_KEY);
    } catch {
      // ignore storage errors
    }
  }

  function redirectToLogin() {
    clearSession();
    clearDemoMode();
    window.location.replace('login.html?reason=auth');
  }

  function isDemoRequested() {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('mode') === 'demo') {
        sessionStorage.setItem(DEMO_KEY, '1');
        return true;
      }
      return sessionStorage.getItem(DEMO_KEY) === '1';
    } catch {
      return false;
    }
  }

  // Hide page immediately until authentication or demo mode is confirmed
  document.documentElement.style.visibility = 'hidden';

  let parsed = null;
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }

  const hasCandidateToken = Boolean(
    parsed &&
    parsed.token &&
    (!parsed.expiresAt || new Date(parsed.expiresAt).getTime() > Date.now())
  );

  function showDemoPermissionModal(actionDesc) {
    const existing = document.getElementById('abhivanta-demo-lock-modal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'abhivanta-demo-lock-modal';
    modal.style.cssText = 'position:fixed; inset:0; z-index:10050; background:rgba(15,23,42,0.68); backdrop-filter:blur(5px); display:flex; align-items:center; justify-content:center; padding:16px;';
    modal.innerHTML = `
      <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:18px; max-width:460px; width:100%; padding:26px; box-shadow:0 24px 60px rgba(15,23,42,0.28); position:relative;">
        <button type="button" id="demo-lock-close" aria-label="Close" style="position:absolute; top:14px; right:14px; width:32px; height:32px; border-radius:8px; border:1px solid #e2e8f0; background:#f8fafc; color:#334155; font-size:18px; font-weight:700; cursor:pointer;">&times;</button>
        <div style="display:inline-flex; align-items:center; gap:6px; background:#fffbeb; border:1px solid #fde68a; color:#92400e; padding:4px 10px; border-radius:9999px; font-size:11px; font-weight:700; text-transform:uppercase; margin-bottom:10px;">
          Permission Required &bull; Demo View Only
        </div>
        <h3 style="margin:0 0 8px; font-size:1.25rem; font-weight:800; color:#0f172a;">Client Account Approval Needed</h3>
        <p style="margin:0 0 14px; font-size:13.5px; color:#475569; line-height:1.6;">
          You are viewing the SCADA system in <strong>Read-Only Demo Mode</strong>. ${actionDesc || 'This action'} is locked until you create an account, submit payment proof, and receive approval.
        </p>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <a href="register.html" class="btn btn-primary" style="flex:1; justify-content:center;">Create Account &amp; Submit Proof</a>
          <a href="login.html" class="btn btn-outline" style="justify-content:center;">Client Login</a>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById('demo-lock-close')?.addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.remove();
    });
  }

  function applyReadOnlyDemoMode() {
    window.ABHIVANTA_IS_DEMO = true;
    document.documentElement.style.visibility = '';

    const setupDemoRestrictions = () => {
      // Update sidebar identity to Demo Visitor
      const nameEl = document.querySelector('.sidebar-user .user-name');
      const roleEl = document.querySelector('.sidebar-user .user-role');
      const avatarEl = document.querySelector('.sidebar-user .user-avatar');
      if (nameEl) nameEl.textContent = 'Demo Visitor';
      if (roleEl) roleEl.textContent = 'Read-Only Preview';
      if (avatarEl) avatarEl.textContent = 'DV';

      // Ensure Exit to Login clears demo mode
      document.querySelectorAll('a[href="login.html"]').forEach((link) => {
        link.addEventListener('click', () => {
          clearDemoMode();
        });
      });

      // Inject clear Read-Only Demo Banner above main workspace content
      const appMain = document.querySelector('.app-main');
      const appContent = document.querySelector('.app-content');
      if (appMain && appContent && !document.getElementById('abhivanta-demo-banner')) {
        const banner = document.createElement('div');
        banner.id = 'abhivanta-demo-banner';
        banner.style.cssText = 'background:#fffbeb; border-bottom:1px solid #fde68a; padding:10px 24px; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;';
        banner.innerHTML = `
          <div style="font-size:12.5px; color:#78350f; line-height:1.45;">
            <strong style="color:#92400e; text-transform:uppercase; font-size:11px; letter-spacing:0.04em; margin-right:6px;">Read-Only Demo Mode</strong>
            You can view the SCADA system using simulated sample data. Adding your own data, uploading CSVs, exporting reports, and saving changes are disabled until permission is granted.
          </div>
          <div style="display:flex; gap:8px; flex-shrink:0;">
            <a href="register.html" class="btn btn-primary btn-sm" style="font-size:12px;">Create Account</a>
            <a href="login.html" class="btn btn-outline btn-sm" style="font-size:12px; background:#ffffff;" onclick="sessionStorage.removeItem('ABHIVANTA_DEMO_MODE')">Client Login</a>
          </div>
        `;
        appMain.insertBefore(banner, appContent);
      }

      // Lock storage write & export methods if loaded
      if (window.AbhivantaStorage) {
        const blockedReadOnly = () => {
          showDemoPermissionModal('Saving or modifying workspace data');
          return false;
        };
        [
          'savePlants', 'addPlant', 'updatePlant', 'deletePlant',
          'saveAlerts', 'acknowledgeAlert', 'resolveAlert',
          'saveMaintenance', 'addWorkOrder', 'updateWorkOrder', 'deleteWorkOrder',
          'saveSettings', 'resetAllData', 'importBackupJSON', 'addReportLog'
        ].forEach((fn) => {
          if (typeof window.AbhivantaStorage[fn] === 'function') {
            window.AbhivantaStorage[fn] = blockedReadOnly;
          }
        });
      }
      if (window.AbhivantaPDF) {
        Object.keys(window.AbhivantaPDF).forEach((k) => {
          if (typeof window.AbhivantaPDF[k] === 'function') {
            window.AbhivantaPDF[k] = () => showDemoPermissionModal('Exporting PDF reports');
          }
        });
      }
      if (window.AbhivantaExcel) {
        Object.keys(window.AbhivantaExcel).forEach((k) => {
          if (typeof window.AbhivantaExcel[k] === 'function') {
            window.AbhivantaExcel[k] = () => showDemoPermissionModal('Exporting Excel/CSV spreadsheets');
          }
        });
      }

      // Capture-phase interception of write, upload, export, and custom actions
      const LOCKED_IDS = new Set([
        'add-plant-btn',
        'export-dashboard-pdf-btn',
        'export-plants-btn',
        'export-analytics-btn',
        'export-table-btn',
        'download-pdf-btn',
        'download-excel-btn',
        'generate-report-btn',
        'clear-history-btn',
        'export-json-btn',
        'factory-reset-btn',
        'btn-download-csv-template',
        'btn-export-live-csv',
        'btn-commit-csv-data',
        'btn-clear-csv',
        'inject-event-btn',
        'toggle-cb-solar-btn',
        'toggle-cb-bess-btn',
        'tracker-stow-btn',
        'btn-fix-inv4',
        'btn-dispatch-robots',
        'sim-toggle-btn',
        'studio-send-btn',
        'ai-send-btn'
      ]);

      const LOCKED_TEXT_RE = /\b(add|new|edit|delete|remove|upload|import|export|download|generate|pdf|excel|csv|save|reset|acknowledge|resolve|dispatch|create|commit|apply|stow|trip|simulate|backup|restore|clear history)\b/i;
      const ALLOWED_TEXT_RE = /\b(30 days|today|hourly|view|details|close|cancel|refresh|filter|search)\b/i;

      function shouldLockElement(target) {
        if (!target) return false;
        if (target.closest('#abhivanta-demo-banner') || target.closest('#abhivanta-demo-lock-modal')) {
          return false;
        }
        const fileInput = target.closest('input[type="file"]');
        if (fileInput) return 'Uploading files or telemetry data';

        const btn = target.closest('button, a.btn, [role="button"], label[for="csv-file-input"], label[for="import-json-file"]');
        if (!btn) return false;

        // Allow sidebar toggle, mobile nav, modal close, and sidebar page navigation
        if (
          btn.id === 'sidebar-toggle-btn' ||
          btn.id === 'mobile-menu-btn' ||
          btn.id === 'refresh-dashboard-btn' ||
          btn.classList.contains('modal-close') ||
          btn.classList.contains('sidebar-toggle-btn') ||
          btn.classList.contains('nav-link')
        ) {
          return false;
        }

        const href = (btn.getAttribute('href') || '').trim();
        if (btn.tagName === 'A' && href && !href.startsWith('#') && !href.includes('csv-upload') && href !== 'reports.html') {
          return false;
        }

        if (LOCKED_IDS.has(btn.id)) {
          return `Using "${(btn.textContent || 'this action').trim()}"`;
        }

        const labelText = (btn.textContent || btn.getAttribute('title') || btn.getAttribute('aria-label') || '').trim();
        if (labelText && LOCKED_TEXT_RE.test(labelText) && !ALLOWED_TEXT_RE.test(labelText)) {
          return `Using "${labelText}"`;
        }
        return false;
      }

      document.addEventListener('click', (e) => {
        const reason = shouldLockElement(e.target);
        if (reason) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          showDemoPermissionModal(reason);
        }
      }, true);

      document.addEventListener('change', (e) => {
        if (e.target && e.target.type === 'file') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          e.target.value = '';
          showDemoPermissionModal('Uploading your own CSV, JSON, or image files');
        }
      }, true);

      document.addEventListener('submit', (e) => {
        if (e.target && !e.target.closest('#abhivanta-demo-lock-modal')) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          showDemoPermissionModal('Submitting changes or workspace forms');
        }
      }, true);
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', setupDemoRestrictions);
    } else {
      setupDemoRestrictions();
    }
  }

  async function verifyServerSession() {
    if (hasCandidateToken) {
      try {
        const res = await fetch('/api/auth/session', {
          headers: { Authorization: `Bearer ${parsed.token}` },
          cache: 'no-store'
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (data && data.ok && data.user) {
            clearDemoMode();
            window.ABHIVANTA_IS_DEMO = false;
            window.AbhivantaClientUser = data.user;
            document.documentElement.style.visibility = '';

            const applyUserUI = () => {
              const nameEl = document.querySelector('.sidebar-user .user-name');
              const roleEl = document.querySelector('.sidebar-user .user-role');
              const avatarEl = document.querySelector('.sidebar-user .user-avatar');
              if (nameEl) nameEl.textContent = data.user.full_name || data.user.email;
              if (roleEl) roleEl.textContent = data.user.company || data.user.client_type || 'Approved Client';
              if (avatarEl && data.user.full_name) {
                const initials = data.user.full_name
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map(part => part[0].toUpperCase())
                  .join('');
                if (initials) avatarEl.textContent = initials;
              }

              document.querySelectorAll('a[href="login.html"]').forEach((link) => {
                link.addEventListener('click', async (e) => {
                  e.preventDefault();
                  try {
                    await fetch('/api/auth/logout', {
                      method: 'POST',
                      headers: { Authorization: `Bearer ${parsed.token}` }
                    });
                  } catch {
                    // ignore logout network errors
                  }
                  clearSession();
                  clearDemoMode();
                  window.location.href = 'login.html';
                });
              });
            };

            if (document.readyState === 'loading') {
              document.addEventListener('DOMContentLoaded', applyUserUI);
            } else {
              applyUserUI();
            }
            return;
          }
        }
      } catch {
        // fall through to demo check or login redirect
      }
      clearSession();
    }

    if (isDemoRequested()) {
      applyReadOnlyDemoMode();
      return;
    }

    redirectToLogin();
  }

  verifyServerSession();
})();
