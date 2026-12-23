// Shared FoodBridge frontend helpers: API client, toasts, modals, formatting, navbar auth state

window.FoodBridge = (() => {
  const DASHBOARD_BY_ROLE = {
    donor: '/donor-dashboard.html',
    ngo: '/ngo-dashboard.html',
    admin: '/admin-dashboard.html'
  };

  function ensureToastContainer() {
    let container = document.querySelector('.toast-container');
    if (!container) {
      container = document.createElement('div');
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    return container;
  }

  function showToast(message, type = 'success') {
    const container = ensureToastContainer();
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
      <span>${escapeHtml(message)}</span>
      <button type="button" class="modal-close" aria-label="Dismiss">&times;</button>
    `;
    toast.querySelector('button').addEventListener('click', () => toast.remove());
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 4500);
  }

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDateTime(value) {
    if (!value) return '-';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function toDateTimeLocalInput(value) {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  }

  function formatLocation(item) {
    return [item.village_town, item.city, item.district, item.state]
      .filter((part) => part && String(part).trim() !== '')
      .join(', ') + (item.pin_code ? ` - ${item.pin_code}` : '');
  }

  function formatCountdownText(expiresAt) {
    if (!expiresAt) return 'Expired';
    const targetMs = new Date(expiresAt).getTime();
    if (Number.isNaN(targetMs)) return 'Expired';
    const diffMs = targetMs - Date.now();
    if (diffMs <= 0) return 'Expired';

    const totalSeconds = Math.floor(diffMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return `Time remaining: ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  }

  function renderCountdownHtml(expiresAt) {
    return `
      <div class="countdown-box">
        <span class="countdown-live">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>
          </svg>
          <span data-countdown-expires="${escapeHtml(expiresAt)}">${escapeHtml(formatCountdownText(expiresAt))}</span>
        </span>
        <span class="countdown-expiry">Expires: ${escapeHtml(formatDateTime(expiresAt))}</span>
      </div>
    `;
  }

  let countdownIntervalId = null;

  function updateAllCountdowns() {
    document.querySelectorAll('[data-countdown-expires]').forEach((el) => {
      const expiresAt = el.getAttribute('data-countdown-expires');
      const nextText = formatCountdownText(expiresAt);
      if (el.textContent !== nextText) {
        el.textContent = nextText;
      }
    });
  }

  function startLiveCountdowns() {
    updateAllCountdowns();
    if (!countdownIntervalId) {
      countdownIntervalId = setInterval(updateAllCountdowns, 1000);
    }
  }

  function sanitizeTelHref(phone) {
    if (!phone) return '';
    const cleaned = String(phone).trim().replace(/[^\d+]/g, '');
    return cleaned ? `tel:${cleaned}` : '';
  }

  function renderCallDonorButton(phone) {
    const href = sanitizeTelHref(phone);
    if (!href) return '';
    return `
      <a href="${escapeHtml(href)}" class="btn btn-outline btn-sm call-donor-btn">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>
        </svg>
        <span>Call Donor</span>
      </a>
    `;
  }

  function statusBadgeClass(status) {
    switch (status) {
      case 'Available':
      case 'Completed':
        return 'badge-green';
      case 'Requested':
      case 'Pending':
        return 'badge-amber';
      case 'Accepted':
      case 'Ready for Pickup':
      case 'Picked Up':
      case 'In Progress':
        return 'badge-blue';
      case 'Rejected':
      case 'Expired':
      case 'Cancelled':
      case 'Cancelled / Rejected':
        return 'badge-red';
      default:
        return 'badge-gray';
    }
  }

  async function apiFetch(url, options = {}) {
    const isFormData = options.body instanceof FormData;
    const headers = isFormData
      ? { ...(options.headers || {}) }
      : { 'Content-Type': 'application/json', ...(options.headers || {}) };

    const response = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers
    });

    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json')
      ? await response.json()
      : { success: response.ok, message: await response.text() };

    if (!response.ok || payload.success === false) {
      const err = new Error(payload.message || `Request failed (${response.status})`);
      err.status = response.status;
      throw err;
    }
    return payload;
  }

  function setButtonLoading(button, isLoading, loadingText = 'Please wait...') {
    if (!button) return;
    if (isLoading) {
      button.dataset.originalHtml = button.innerHTML;
      button.disabled = true;
      button.innerHTML = `<span class="spinner spinner-sm"></span> ${escapeHtml(loadingText)}`;
    } else {
      button.disabled = false;
      if (button.dataset.originalHtml) {
        button.innerHTML = button.dataset.originalHtml;
      }
    }
  }

  function confirmDialog({
    title = 'Confirm Action',
    message = 'Are you sure you want to continue?',
    confirmText = 'Confirm',
    danger = false
  }) {
    return new Promise((resolve) => {
      const backdrop = document.createElement('div');
      backdrop.className = 'modal-backdrop open';
      backdrop.innerHTML = `
        <div class="modal" role="dialog" aria-modal="true">
          <div class="modal-header">
            <h3>${escapeHtml(title)}</h3>
            <button type="button" class="modal-close" data-action="cancel">&times;</button>
          </div>
          <div class="modal-body">
            <p style="margin:0;color:var(--ink-muted)">${escapeHtml(message)}</p>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-ghost" data-action="cancel">Cancel</button>
            <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm">
              ${escapeHtml(confirmText)}
            </button>
          </div>
        </div>
      `;

      const cleanup = (result) => {
        backdrop.remove();
        resolve(result);
      };

      backdrop.querySelectorAll('[data-action="cancel"]').forEach((btn) =>
        btn.addEventListener('click', () => cleanup(false))
      );
      backdrop.querySelector('[data-action="confirm"]').addEventListener('click', () => cleanup(true));
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) cleanup(false);
      });

      document.body.appendChild(backdrop);
    });
  }

  async function initPublicNavbar() {
    const navToggle = document.getElementById('navToggle');
    const navInner = document.getElementById('navInner');
    if (navToggle && navInner) {
      navToggle.addEventListener('click', () => navInner.classList.toggle('open'));
    }

    const actionsEl = document.getElementById('navAuthActions');
    if (!actionsEl) return null;

    try {
      const res = await apiFetch('/api/auth/me');
      const user = res.data.user;
      const dashUrl = DASHBOARD_BY_ROLE[user.role] || '/';
      actionsEl.innerHTML = `
        <a href="${dashUrl}" class="btn btn-primary btn-sm">Dashboard (${escapeHtml(user.role.toUpperCase())})</a>
        <button type="button" id="navLogoutBtn" class="btn btn-outline btn-sm">Logout</button>
      `;
      document.getElementById('navLogoutBtn').addEventListener('click', async () => {
        await logoutAndRedirect();
      });
      return user;
    } catch {
      return null;
    }
  }

  async function logoutAndRedirect() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore error and redirect anyway
    }
    window.location.href = '/login.html';
  }

  async function requireDashboardUser(expectedRole) {
    try {
      const res = await apiFetch('/api/auth/me');
      const user = res.data.user;
      if (user.role !== expectedRole) {
        window.location.href = DASHBOARD_BY_ROLE[user.role] || '/login.html';
        return null;
      }
      return user;
    } catch {
      window.location.href = '/login.html';
      return null;
    }
  }

  return {
    DASHBOARD_BY_ROLE,
    showToast,
    escapeHtml,
    formatDateTime,
    toDateTimeLocalInput,
    formatLocation,
    formatCountdownText,
    renderCountdownHtml,
    startLiveCountdowns,
    sanitizeTelHref,
    renderCallDonorButton,
    statusBadgeClass,
    apiFetch,
    setButtonLoading,
    confirmDialog,
    initPublicNavbar,
    logoutAndRedirect,
    requireDashboardUser
  };
})();
