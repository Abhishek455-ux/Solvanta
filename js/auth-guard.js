/**
 * ABHIVANTA Energy — Client Portal Access Guard
 * Restricts portal pages strictly to clients with a verified server session.
 */
(function () {
  const SESSION_KEY = 'ABHIVANTA_CLIENT_SESSION';

  function clearSession() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore storage errors
    }
  }

  function redirectToLogin() {
    clearSession();
    window.location.replace('login.html?reason=auth');
  }

  // Hide page immediately until authentication is confirmed
  document.documentElement.style.visibility = 'hidden';

  let parsed = null;
  try {
    const raw = sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY);
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }

  if (!parsed || !parsed.token || (parsed.expiresAt && new Date(parsed.expiresAt).getTime() <= Date.now())) {
    redirectToLogin();
    return;
  }

  async function verifyServerSession() {
    try {
      const res = await fetch('/api/auth/session', {
        headers: { Authorization: `Bearer ${parsed.token}` },
        cache: 'no-store'
      });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        redirectToLogin();
        return;
      }
      const data = await res.json();
      if (!data || !data.ok || !data.user) {
        redirectToLogin();
        return;
      }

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
            window.location.href = 'login.html';
          });
        });
      };

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', applyUserUI);
      } else {
        applyUserUI();
      }
    } catch {
      redirectToLogin();
    }
  }

  verifyServerSession();
})();
