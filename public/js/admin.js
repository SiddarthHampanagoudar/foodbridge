document.addEventListener('DOMContentLoaded', async () => {
  const user = await FoodBridge.requireDashboardUser('admin');
  if (!user) return;

  document.getElementById('welcomeHeading').textContent = `Welcome, ${user.full_name}`;
  document.getElementById('sidebarUserName').textContent = user.full_name;
  document.getElementById('sidebarUserMeta').textContent = user.email;

  const sidebar = document.getElementById('sidebar');
  document.getElementById('mobileMenuBtn').addEventListener('click', () => sidebar.classList.toggle('open'));

  function switchTab(tabId) {
    document.querySelectorAll('.sidebar-btn[data-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tabId);
    });
    document.querySelectorAll('.tab-section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === tabId);
    });
    sidebar.classList.remove('open');
  }

  document.querySelectorAll('.sidebar-btn[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.getElementById('logoutBtn').addEventListener('click', () => FoodBridge.logoutAndRedirect());

  async function loadStats() {
    const res = await FoodBridge.apiFetch('/api/admin/stats');
    const s = res.data.stats;
    document.getElementById('statTotalUsers').textContent = s.totalUsers;
    document.getElementById('statTotalDonors').textContent = s.totalDonors;
    document.getElementById('statTotalNgos').textContent = s.totalNgos;
    document.getElementById('statTotalDonations').textContent = s.totalDonations;
    document.getElementById('statPendingDonations').textContent = s.pendingDonations;
    document.getElementById('statCompletedDonations').textContent = s.completedDonations;
    document.getElementById('statExpiredDonations').textContent = s.expiredDonations;
    document.getElementById('statFoodRedistributed').textContent = s.totalFoodRedistributed;
  }

  async function loadUsers() {
    const container = document.getElementById('adminUsersContainer');
    const params = new URLSearchParams();
    const role = document.getElementById('userRoleFilter').value;
    const search = document.getElementById('userSearchInput').value.trim();
    if (role) params.set('role', role);
    if (search) params.set('search', search);

    const res = await FoodBridge.apiFetch(`/api/admin/users?${params.toString()}`);
    const users = res.data.users;

    if (!users.length) {
      container.innerHTML = `<div class="empty-state"><h3>No Users Found</h3></div>`;
      return;
    }

    container.innerHTML = `
      <div class="table-responsive">
        <table>
          <thead>
            <tr>
              <th>Name / Organization</th>
              <th>Role</th>
              <th>Contact</th>
              <th>Location</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${users
              .map(
                (u) => `
              <tr>
                <td>
                  <strong>${FoodBridge.escapeHtml(u.organization_name || u.full_name)}</strong><br/>
                  <span style="font-size:0.8rem;color:var(--ink-subtle);">${FoodBridge.escapeHtml(u.full_name)} &middot; ${FoodBridge.escapeHtml(u.email)}</span>
                </td>
                <td><span class="badge ${u.role === 'ngo' ? 'badge-blue' : u.role === 'admin' ? 'badge-amber' : 'badge-green'}">${FoodBridge.escapeHtml(u.role.toUpperCase())}</span></td>
                <td>${FoodBridge.escapeHtml(u.phone)}</td>
                <td>${FoodBridge.escapeHtml(FoodBridge.formatLocation(u))}</td>
                <td><span class="badge ${u.is_active ? 'badge-green' : 'badge-red'}">${u.is_active ? 'Active' : 'Deactivated'}</span></td>
                <td>
                  ${
                    u.role === 'admin'
                      ? '<span style="font-size:0.8rem;color:var(--ink-subtle);">Protected</span>'
                      : `<button type="button" class="btn btn-sm ${u.is_active ? 'btn-danger' : 'btn-primary'} toggle-user-btn" data-id="${u.id}" data-next="${u.is_active ? 0 : 1}">
                           ${u.is_active ? 'Deactivate' : 'Activate'}
                         </button>`
                  }
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('.toggle-user-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const activate = btn.dataset.next === '1';
        const ok = await FoodBridge.confirmDialog({
          title: activate ? 'Activate Account' : 'Deactivate Account',
          message: activate
            ? 'Allow this user to log in and use FoodBridge again?'
            : 'Deactivate this user account and terminate any active login sessions?',
          confirmText: activate ? 'Activate' : 'Deactivate',
          danger: !activate
        });
        if (!ok) return;

        try {
          const res = await FoodBridge.apiFetch(`/api/admin/users/${btn.dataset.id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ is_active: activate })
          });
          FoodBridge.showToast(res.message, 'success');
          await loadAllAdminData();
        } catch (err) {
          FoodBridge.showToast(err.message, 'error');
        }
      });
    });
  }

  async function loadDonations() {
    const container = document.getElementById('adminDonationsContainer');
    const params = new URLSearchParams();
    const status = document.getElementById('donationStatusFilter').value;
    const search = document.getElementById('donationSearchInput').value.trim();
    if (status) params.set('status', status);
    if (search) params.set('search', search);

    const res = await FoodBridge.apiFetch(`/api/admin/donations?${params.toString()}`);
    const donations = res.data.donations;

    if (!donations.length) {
      container.innerHTML = `<div class="empty-state"><h3>No Donations Found</h3></div>`;
      return;
    }

    container.innerHTML = `
      <div class="table-responsive">
        <table>
          <thead>
            <tr>
              <th>Food &amp; Category</th>
              <th>Donor</th>
              <th>Quantity</th>
              <th>Location</th>
              <th>Expires</th>
              <th>Status</th>
              <th>Moderation</th>
            </tr>
          </thead>
          <tbody>
            ${donations
              .map(
                (d) => `
              <tr>
                <td>
                  <strong>${FoodBridge.escapeHtml(d.food_name)}</strong><br/>
                  <span style="font-size:0.8rem;color:var(--ink-subtle);">${FoodBridge.escapeHtml(d.category)}</span>
                </td>
                <td>${FoodBridge.escapeHtml(d.donor_name)}</td>
                <td>${FoodBridge.escapeHtml(d.quantity_available)} / ${FoodBridge.escapeHtml(d.quantity_total)} ${FoodBridge.escapeHtml(d.quantity_unit)}</td>
                <td>${FoodBridge.escapeHtml(FoodBridge.formatLocation(d))}</td>
                <td>${FoodBridge.escapeHtml(FoodBridge.formatDateTime(d.expires_at))}</td>
                <td><span class="badge ${FoodBridge.statusBadgeClass(d.status)}">${FoodBridge.escapeHtml(d.status)}</span></td>
                <td>
                  ${
                    ['Completed', 'Cancelled'].includes(d.status)
                      ? '<span style="font-size:0.8rem;color:var(--ink-subtle);">Closed</span>'
                      : `<button type="button" class="btn btn-danger btn-sm cancel-listing-btn" data-id="${d.id}" data-name="${FoodBridge.escapeHtml(d.food_name)}">Remove Listing</button>`
                  }
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('.cancel-listing-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await FoodBridge.confirmDialog({
          title: 'Remove Inappropriate / Invalid Listing',
          message: `Cancel "${btn.dataset.name}" and notify/cancel any active requests on it?`,
          confirmText: 'Remove Listing',
          danger: true
        });
        if (!ok) return;

        try {
          const res = await FoodBridge.apiFetch(`/api/admin/donations/${btn.dataset.id}/cancel`, {
            method: 'PATCH',
            body: JSON.stringify({ reason: 'Flagged as invalid or inappropriate by administrator.' })
          });
          FoodBridge.showToast(res.message, 'success');
          await loadAllAdminData();
        } catch (err) {
          FoodBridge.showToast(err.message, 'error');
        }
      });
    });
  }

  async function loadRequests() {
    const container = document.getElementById('adminRequestsContainer');
    const res = await FoodBridge.apiFetch('/api/admin/requests');
    const requests = res.data.requests;

    if (!requests.length) {
      container.innerHTML = `<div class="empty-state"><h3>No Donation Requests Yet</h3></div>`;
      return;
    }

    container.innerHTML = `
      <div class="table-responsive">
        <table>
          <thead>
            <tr>
              <th>Food</th>
              <th>Donor</th>
              <th>NGO</th>
              <th>Quantity</th>
              <th>Location</th>
              <th>Status</th>
              <th>Updated</th>
            </tr>
          </thead>
          <tbody>
            ${requests
              .map(
                (r) => `
              <tr>
                <td><strong>${FoodBridge.escapeHtml(r.food_name)}</strong></td>
                <td>${FoodBridge.escapeHtml(r.donor_name)}</td>
                <td>${FoodBridge.escapeHtml(r.ngo_name)}</td>
                <td>${FoodBridge.escapeHtml(r.requested_quantity)} ${FoodBridge.escapeHtml(r.quantity_unit)}</td>
                <td>${FoodBridge.escapeHtml([r.city, r.district, r.state].filter(Boolean).join(', '))}</td>
                <td><span class="badge ${FoodBridge.statusBadgeClass(r.status)}">${FoodBridge.escapeHtml(r.status)}</span></td>
                <td>${FoodBridge.escapeHtml(FoodBridge.formatDateTime(r.updated_at))}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  async function loadLogs() {
    const logsContainer = document.getElementById('adminLogsContainer');
    const msgContainer = document.getElementById('adminMessagesContainer');
    const res = await FoodBridge.apiFetch('/api/admin/logs');
    const { logs, messages } = res.data;

    logsContainer.innerHTML = logs.length
      ? `
        <div class="table-responsive">
          <table>
            <thead><tr><th>Time</th><th>Admin</th><th>Action</th><th>Details</th></tr></thead>
            <tbody>
              ${logs
                .map(
                  (l) => `
                <tr>
                  <td>${FoodBridge.escapeHtml(FoodBridge.formatDateTime(l.created_at))}</td>
                  <td>${FoodBridge.escapeHtml(l.admin_name || 'System')}</td>
                  <td><span class="badge badge-blue">${FoodBridge.escapeHtml(l.action)}</span></td>
                  <td>${FoodBridge.escapeHtml(l.details)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
      : `<div class="empty-state"><p>No admin moderation logs recorded yet.</p></div>`;

    msgContainer.innerHTML = messages.length
      ? `
        <div class="table-responsive">
          <table>
            <thead><tr><th>Date</th><th>Name</th><th>Email</th><th>Subject</th><th>Message</th></tr></thead>
            <tbody>
              ${messages
                .map(
                  (m) => `
                <tr>
                  <td>${FoodBridge.escapeHtml(FoodBridge.formatDateTime(m.created_at))}</td>
                  <td>${FoodBridge.escapeHtml(m.name)}</td>
                  <td>${FoodBridge.escapeHtml(m.email)}</td>
                  <td><strong>${FoodBridge.escapeHtml(m.subject)}</strong></td>
                  <td>${FoodBridge.escapeHtml(m.message)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `
      : `<div class="empty-state"><p>No contact messages received yet.</p></div>`;
  }

  async function loadAllAdminData() {
    try {
      await Promise.all([loadStats(), loadUsers(), loadDonations(), loadRequests(), loadLogs()]);
    } catch (err) {
      FoodBridge.showToast(err.message, 'error');
    }
  }

  document.getElementById('filterUsersBtn').addEventListener('click', loadUsers);
  document.getElementById('filterDonationsBtn').addEventListener('click', loadDonations);
  document.getElementById('refreshAdminBtn').addEventListener('click', loadAllAdminData);

  await loadAllAdminData();
});
