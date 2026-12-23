document.addEventListener('DOMContentLoaded', async () => {
  const user = await FoodBridge.requireDashboardUser('donor');
  if (!user) return;

  let myDonations = [];
  let incomingRequests = [];

  // Populate header & sidebar
  const displayName = user.organization_name || user.full_name;
  document.getElementById('welcomeHeading').textContent = `Welcome, ${displayName}`;
  document.getElementById('donorLocationSub').textContent = `${user.donor_type || 'Food Donor'} · ${FoodBridge.formatLocation(user)}`;
  document.getElementById('sidebarUserName').textContent = user.full_name;
  document.getElementById('sidebarUserMeta').textContent = user.email;

  // Prefill donor's saved location and contact details on Create form
  function prefillLocationFields() {
    document.getElementById('pickup_address').value = user.address || '';
    document.getElementById('city').value = user.city || '';
    document.getElementById('village_town').value = user.village_town || '';
    document.getElementById('district').value = user.district || '';
    document.getElementById('state').value = user.state || '';
    document.getElementById('pin_code').value = user.pin_code || '';
    document.getElementById('contact_name').value = user.full_name || '';
    document.getElementById('contact_phone').value = user.phone || '';

    const now = new Date();
    const expiry = new Date(now.getTime() + 6 * 60 * 60 * 1000);
    document.getElementById('prepared_at').value = FoodBridge.toDateTimeLocalInput(now);
    document.getElementById('expires_at').value = FoodBridge.toDateTimeLocalInput(expiry);
  }
  prefillLocationFields();

  // Sidebar navigation & tabs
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
  document.getElementById('quickAddBtn').addEventListener('click', () => switchTab('addDonationTab'));
  document.getElementById('logoutBtn').addEventListener('click', () => FoodBridge.logoutAndRedirect());

  // Image preview on create
  document.getElementById('food_image').addEventListener('change', (e) => {
    const file = e.target.files[0];
    const preview = document.getElementById('createImagePreview');
    if (!file) {
      preview.style.display = 'none';
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      FoodBridge.showToast('Image must be 2 MB or smaller.', 'error');
      e.target.value = '';
      preview.style.display = 'none';
      return;
    }
    preview.src = URL.createObjectURL(file);
    preview.style.display = 'block';
  });

  function renderDonations() {
    const activeContainer = document.getElementById('myDonationsContainer');
    const historyContainer = document.getElementById('historyContainer');

    const getEffectiveStatus = (d) => d.effective_status || d.status;
    const activeList = myDonations.filter(
      (d) => !['Completed', 'Expired', 'Cancelled'].includes(getEffectiveStatus(d))
    );
    const historyList = myDonations.filter((d) =>
      ['Completed', 'Expired', 'Cancelled'].includes(getEffectiveStatus(d))
    );

    if (!activeList.length) {
      activeContainer.innerHTML = `
        <div class="empty-state">
          <h3>No Active Donations Yet</h3>
          <p>Post surplus food so nearby NGOs can discover and collect it.</p>
          <button type="button" class="btn btn-primary" onclick="document.querySelector('[data-tab=addDonationTab]').click()" style="margin-top:10px;">+ Add Food Donation</button>
        </div>
      `;
    } else {
      activeContainer.innerHTML = buildDonationTable(activeList, { showActions: true, isHistory: false });
    }

    if (!historyList.length) {
      historyContainer.innerHTML = `
        <div class="empty-state">
          <h3>No Completed or Expired History Yet</h3>
          <p>Completed, expired, and cancelled donations will appear here.</p>
        </div>
      `;
    } else {
      historyContainer.innerHTML = buildDonationTable(historyList, { showActions: false, isHistory: true });
    }

    FoodBridge.startLiveCountdowns();
    attachDonationRowHandlers();
  }

  function formatRequestBreakdown(d) {
    const counts = d.request_counts || {};
    const parts = [];
    if (counts.completed > 0) parts.push(`${counts.completed} Completed`);
    if (counts.picked_up > 0) parts.push(`${counts.picked_up} Picked Up`);
    if (counts.ready > 0) parts.push(`${counts.ready} Ready for Pickup`);
    if (counts.accepted > 0) parts.push(`${counts.accepted} Accepted`);
    if (counts.pending > 0) parts.push(`${counts.pending} Pending`);
    if (counts.rejected > 0) parts.push(`${counts.rejected} Rejected`);
    if (counts.cancelled > 0) parts.push(`${counts.cancelled} Cancelled`);
    if (!parts.length) return '';
    return `<div style="font-size:0.78rem;color:var(--ink-subtle);margin-top:2px;">${FoodBridge.escapeHtml(parts.join(' · '))}</div>`;
  }

  function renderDonationActionCell(d, showActions) {
    const displayStatus = d.effective_status || d.status;
    const buttons = [];
    if (showActions && d.can_edit) {
      buttons.push(`<button type="button" class="btn btn-outline btn-sm edit-donation-btn" data-id="${d.id}">Edit</button>`);
    }
    if (showActions && ['Available', 'Requested'].includes(displayStatus) && d.can_delete) {
      buttons.push(`<button type="button" class="btn btn-warning btn-sm cancel-donation-btn" data-id="${d.id}">Cancel</button>`);
    }
    if (d.can_delete) {
      buttons.push(`<button type="button" class="btn btn-danger btn-sm delete-donation-btn" data-id="${d.id}">Delete</button>`);
    }

    const statusBadge = d.action_status
      ? `<span class="badge ${FoodBridge.statusBadgeClass(d.action_status)}">${FoodBridge.escapeHtml(d.action_status)}</span>`
      : '';

    const secondaryPendingBadge =
      d.pending_requests > 0 && d.action_status && d.action_status !== 'Pending'
        ? `<span class="badge badge-amber">${FoodBridge.escapeHtml(d.pending_requests)} Pending</span>`
        : '';

    if (!statusBadge && !buttons.length) {
      return '<span style="font-size:0.8rem;color:var(--ink-subtle);">No requests</span>';
    }

    return `${statusBadge}${secondaryPendingBadge}${buttons.join('')}`;
  }

  function formatDonationQuantityCell(d, isHistory) {
    if (isHistory) {
      const completedQty = Number(d.completed_quantity || 0);
      return `${FoodBridge.escapeHtml(completedQty)} / ${FoodBridge.escapeHtml(d.quantity_total)} ${FoodBridge.escapeHtml(d.quantity_unit)}`;
    }
    return `${FoodBridge.escapeHtml(d.quantity_available)} / ${FoodBridge.escapeHtml(d.quantity_total)} ${FoodBridge.escapeHtml(d.quantity_unit)}`;
  }

  function buildDonationTable(rows, options = {}) {
    const showActions = typeof options === 'boolean' ? options : Boolean(options.showActions);
    const isHistory = typeof options === 'boolean' ? !options : Boolean(options.isHistory);
    const quantityHeader = isHistory ? 'Distributed / Total' : 'Quantity';

    return `
      <div class="table-responsive">
        <table>
          <thead>
            <tr>
              <th>Food</th>
              <th>${quantityHeader}</th>
              <th>Location</th>
              <th>Expires</th>
              <th>Status</th>
              <th>Requests</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (d) => `
              <tr>
                <td>
                  <strong>${FoodBridge.escapeHtml(d.food_name)}</strong><br/>
                  <span style="font-size:0.8rem;color:var(--ink-subtle);">${FoodBridge.escapeHtml(d.category)}</span>
                </td>
                <td>${formatDonationQuantityCell(d, isHistory)}</td>
                <td>${FoodBridge.escapeHtml(FoodBridge.formatLocation(d))}</td>
                <td>${isHistory ? FoodBridge.escapeHtml(FoodBridge.formatDateTime(d.expires_at)) : FoodBridge.renderCountdownHtml(d.expires_at)}</td>
                <td><span class="badge ${FoodBridge.statusBadgeClass(d.effective_status || d.status)}">${FoodBridge.escapeHtml(d.effective_status || d.status)}</span></td>
                <td>
                  ${d.pending_requests} pending / ${d.total_requests} total
                  ${formatRequestBreakdown(d)}
                </td>
                <td>
                  <div class="table-actions">
                    ${renderDonationActionCell(d, showActions)}
                  </div>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function attachDonationRowHandlers() {
    document.querySelectorAll('.edit-donation-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = myDonations.find((item) => item.id === Number(btn.dataset.id));
        if (!d) return;
        document.getElementById('editFormError').classList.remove('show');
        document.getElementById('edit_id').value = d.id;
        document.getElementById('edit_food_name').value = d.food_name;
        document.getElementById('edit_category').value = d.category;
        document.getElementById('edit_description').value = d.description || '';
        document.getElementById('edit_quantity').value = d.quantity_total;
        document.getElementById('edit_quantity_unit').value = d.quantity_unit;
        document.getElementById('edit_prepared_at').value = FoodBridge.toDateTimeLocalInput(d.prepared_at);
        document.getElementById('edit_expires_at').value = FoodBridge.toDateTimeLocalInput(d.expires_at);
        document.getElementById('edit_pickup_address').value = d.pickup_address;
        document.getElementById('edit_city').value = d.city;
        document.getElementById('edit_village_town').value = d.village_town || '';
        document.getElementById('edit_district').value = d.district;
        document.getElementById('edit_state').value = d.state;
        document.getElementById('edit_pin_code').value = d.pin_code;
        document.getElementById('edit_contact_name').value = d.contact_name;
        document.getElementById('edit_contact_phone').value = d.contact_phone;
        document.getElementById('edit_food_image').value = '';
        document.getElementById('editDonationModal').classList.add('open');
      });
    });

    document.querySelectorAll('.cancel-donation-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await FoodBridge.confirmDialog({
          title: 'Cancel Donation',
          message: 'Cancel this food listing? Any pending NGO requests on it will also be cancelled.',
          confirmText: 'Yes, Cancel Listing',
          danger: true
        });
        if (!ok) return;
        try {
          const res = await FoodBridge.apiFetch(`/api/donations/${btn.dataset.id}/cancel`, {
            method: 'PATCH'
          });
          FoodBridge.showToast(res.message, 'success');
          await loadAllDonorData();
        } catch (err) {
          FoodBridge.showToast(err.message, 'error');
        }
      });
    });

    document.querySelectorAll('.delete-donation-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await FoodBridge.confirmDialog({
          title: 'Delete Donation',
          message: 'Permanently delete this donation record from FoodBridge?',
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        try {
          const res = await FoodBridge.apiFetch(`/api/donations/${btn.dataset.id}`, {
            method: 'DELETE'
          });
          FoodBridge.showToast(res.message, 'success');
          await loadAllDonorData();
        } catch (err) {
          FoodBridge.showToast(err.message, 'error');
        }
      });
    });
  }

  function renderIncomingRequests() {
    const container = document.getElementById('incomingRequestsContainer');
    if (!incomingRequests.length) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No Incoming NGO Requests</h3>
          <p>When an NGO requests one of your food donations, it will appear here for approval and pickup tracking.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="table-responsive">
        <table>
          <thead>
            <tr>
              <th>Food Item</th>
              <th>NGO Details</th>
              <th>Requested Qty</th>
              <th>Message / Notes</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${incomingRequests
              .map(
                (r) => `
              <tr>
                <td>
                  <strong>${FoodBridge.escapeHtml(r.food_name)}</strong><br/>
                  <span style="font-size:0.8rem;color:var(--ink-subtle);">Remaining: ${FoodBridge.escapeHtml(r.quantity_available)} ${FoodBridge.escapeHtml(r.quantity_unit)}</span>
                </td>
                <td>
                  <strong>${FoodBridge.escapeHtml(r.ngo_name)}</strong><br/>
                  <span style="font-size:0.82rem;color:var(--ink-muted);">
                    ${FoodBridge.escapeHtml(r.ngo_contact_name)} &middot; ${FoodBridge.escapeHtml(r.ngo_phone)}<br/>
                    ${FoodBridge.escapeHtml([r.ngo_city, r.ngo_district, r.ngo_state].filter(Boolean).join(', '))}
                  </span>
                </td>
                <td><strong>${FoodBridge.escapeHtml(r.requested_quantity)} ${FoodBridge.escapeHtml(r.quantity_unit)}</strong></td>
                <td>
                  ${FoodBridge.escapeHtml(r.message || 'No message')}
                  ${r.pickup_person_name ? `<div style="font-size:0.8rem;color:var(--primary-dark);margin-top:4px;">Pickup by: ${FoodBridge.escapeHtml(r.pickup_person_name)} (${FoodBridge.escapeHtml(r.pickup_person_phone || '')})</div>` : ''}
                </td>
                <td><span class="badge ${FoodBridge.statusBadgeClass(r.status)}">${FoodBridge.escapeHtml(r.status)}</span></td>
                <td>
                  <div class="table-actions">
                    ${
                      r.status === 'Requested'
                        ? `<button type="button" class="btn btn-primary btn-sm accept-req-btn" data-id="${r.id}">Accept</button>
                           <button type="button" class="btn btn-danger btn-sm reject-req-btn" data-id="${r.id}">Reject</button>`
                        : ''
                    }
                    ${
                      r.status === 'Accepted'
                        ? `<button type="button" class="btn btn-primary btn-sm status-req-btn" data-id="${r.id}" data-next="Ready for Pickup">Ready for Pickup</button>
                           <button type="button" class="btn btn-outline btn-sm cancel-req-btn" data-id="${r.id}">Cancel</button>`
                        : ''
                    }
                    ${
                      r.status === 'Ready for Pickup'
                        ? `<button type="button" class="btn btn-primary btn-sm status-req-btn" data-id="${r.id}" data-next="Picked Up">Mark Picked Up</button>`
                        : ''
                    }
                    ${
                      r.status === 'Picked Up'
                        ? `<button type="button" class="btn btn-primary btn-sm status-req-btn" data-id="${r.id}" data-next="Completed">Mark Completed</button>`
                        : ''
                    }
                  </div>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('.accept-req-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById('accept_request_id').value = btn.dataset.id;
        document.getElementById('accept_note').value = '';
        document.getElementById('scheduled_pickup_time').value = '';
        document.getElementById('acceptModal').classList.add('open');
      });
    });

    container.querySelectorAll('.reject-req-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await FoodBridge.confirmDialog({
          title: 'Reject NGO Request',
          message: 'Are you sure you want to reject this NGO request?',
          confirmText: 'Reject Request',
          danger: true
        });
        if (!ok) return;
        try {
          const res = await FoodBridge.apiFetch(`/api/requests/${btn.dataset.id}/reject`, {
            method: 'PATCH',
            body: JSON.stringify({ donor_response_note: 'Declined by donor.' })
          });
          FoodBridge.showToast(res.message, 'success');
          await loadAllDonorData();
        } catch (err) {
          FoodBridge.showToast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('.status-req-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextStatus = btn.dataset.next;
        try {
          const res = await FoodBridge.apiFetch(`/api/requests/${btn.dataset.id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: nextStatus })
          });
          FoodBridge.showToast(res.message, 'success');
          await loadAllDonorData();
        } catch (err) {
          FoodBridge.showToast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('.cancel-req-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await FoodBridge.confirmDialog({
          title: 'Cancel Accepted Request',
          message: 'Cancelling will restore the reserved quantity back to your available donation.',
          confirmText: 'Cancel Request',
          danger: true
        });
        if (!ok) return;
        try {
          const res = await FoodBridge.apiFetch(`/api/requests/${btn.dataset.id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'Cancelled' })
          });
          FoodBridge.showToast(res.message, 'success');
          await loadAllDonorData();
        } catch (err) {
          FoodBridge.showToast(err.message, 'error');
        }
      });
    });
  }

  async function loadAllDonorData() {
    try {
      const [donRes, reqRes] = await Promise.all([
        FoodBridge.apiFetch('/api/donations/my'),
        FoodBridge.apiFetch('/api/requests/donor')
      ]);
      myDonations = donRes.data.donations;
      const stats = donRes.data.stats;
      incomingRequests = reqRes.data.requests;

      document.getElementById('statTotal').textContent = stats.total;
      document.getElementById('statAvailable').textContent = stats.available;
      document.getElementById('statRequested').textContent = stats.requested;
      document.getElementById('statAccepted').textContent = stats.accepted;
      document.getElementById('statCompleted').textContent = stats.completed;
      document.getElementById('statExpired').textContent = stats.expired;

      renderDonations();
      renderIncomingRequests();
    } catch (err) {
      FoodBridge.showToast(err.message, 'error');
    }
  }

  // Create donation form submit
  const createForm = document.getElementById('createDonationForm');
  const createBtn = document.getElementById('createDonationBtn');
  const createErr = document.getElementById('donationFormError');

  createForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    createErr.classList.remove('show');
    FoodBridge.setButtonLoading(createBtn, true, 'Publishing...');

    try {
      const formData = new FormData(createForm);
      const res = await FoodBridge.apiFetch('/api/donations', {
        method: 'POST',
        body: formData
      });
      FoodBridge.showToast(res.message, 'success');
      createForm.reset();
      document.getElementById('createImagePreview').style.display = 'none';
      prefillLocationFields();
      await loadAllDonorData();
      switchTab('donationsTab');
    } catch (err) {
      createErr.textContent = err.message;
      createErr.classList.add('show');
    } finally {
      FoodBridge.setButtonLoading(createBtn, false);
    }
  });

  // Edit donation modal handlers
  const editModal = document.getElementById('editDonationModal');
  document.getElementById('closeEditModal').addEventListener('click', () => editModal.classList.remove('open'));
  document.getElementById('cancelEditBtn').addEventListener('click', () => editModal.classList.remove('open'));

  const editForm = document.getElementById('editDonationForm');
  const saveEditBtn = document.getElementById('saveEditBtn');
  const editErr = document.getElementById('editFormError');

  editForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    editErr.classList.remove('show');
    FoodBridge.setButtonLoading(saveEditBtn, true, 'Saving...');

    try {
      const id = document.getElementById('edit_id').value;
      const formData = new FormData(editForm);
      const res = await FoodBridge.apiFetch(`/api/donations/${id}`, {
        method: 'PUT',
        body: formData
      });
      FoodBridge.showToast(res.message, 'success');
      editModal.classList.remove('open');
      await loadAllDonorData();
    } catch (err) {
      editErr.textContent = err.message;
      editErr.classList.add('show');
    } finally {
      FoodBridge.setButtonLoading(saveEditBtn, false);
    }
  });

  // Accept request modal handlers
  const acceptModal = document.getElementById('acceptModal');
  document.getElementById('closeAcceptModal').addEventListener('click', () => acceptModal.classList.remove('open'));
  document.getElementById('cancelAcceptBtn').addEventListener('click', () => acceptModal.classList.remove('open'));

  document.getElementById('acceptRequestForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const confirmBtn = document.getElementById('confirmAcceptBtn');
    FoodBridge.setButtonLoading(confirmBtn, true, 'Accepting...');
    try {
      const id = document.getElementById('accept_request_id').value;
      const res = await FoodBridge.apiFetch(`/api/requests/${id}/accept`, {
        method: 'PATCH',
        body: JSON.stringify({
          donor_response_note: document.getElementById('accept_note').value.trim(),
          scheduled_pickup_time: document.getElementById('scheduled_pickup_time').value || null
        })
      });
      FoodBridge.showToast(res.message, 'success');
      acceptModal.classList.remove('open');
      await loadAllDonorData();
    } catch (err) {
      FoodBridge.showToast(err.message, 'error');
    } finally {
      FoodBridge.setButtonLoading(confirmBtn, false);
    }
  });

  document.getElementById('refreshDonationsBtn').addEventListener('click', loadAllDonorData);
  document.getElementById('refreshRequestsBtn').addEventListener('click', loadAllDonorData);

  await loadAllDonorData();
});
