document.addEventListener('DOMContentLoaded', async () => {
  const user = await FoodBridge.requireDashboardUser('ngo');
  if (!user) return;

  let availableDonations = [];
  let myRequests = [];

  const displayName = user.organization_name || user.full_name;
  document.getElementById('welcomeHeading').textContent = `Welcome, ${displayName}`;
  document.getElementById('ngoLocationSub').textContent = `Coordinator: ${user.full_name} · ${FoodBridge.formatLocation(user)}`;
  document.getElementById('sidebarUserName').textContent = displayName;
  document.getElementById('sidebarUserMeta').textContent = user.ngo_registration_no
    ? `Reg: ${user.ngo_registration_no}`
    : user.email;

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

  document.getElementById('filterMyLocationBtn').addEventListener('click', () => {
    switchTab('browseTab');
    document.getElementById('searchDistrict').value = user.district || '';
    document.getElementById('searchState').value = user.state || '';
    document.getElementById('searchCity').value = '';
    document.getElementById('searchPin').value = '';
    loadAvailableDonations();
  });

  async function loadAvailableDonations() {
    const grid = document.getElementById('availableFoodGrid');
    grid.innerHTML = `
      <div class="loader-wrap" style="grid-column:1/-1;">
        <div class="spinner"></div>
        <span>Loading available surplus food...</span>
      </div>
    `;

    const params = new URLSearchParams();
    const fields = {
      search: document.getElementById('searchFood').value.trim(),
      category: document.getElementById('searchCategory').value,
      city: document.getElementById('searchCity').value.trim(),
      district: document.getElementById('searchDistrict').value.trim(),
      state: document.getElementById('searchState').value.trim(),
      pin_code: document.getElementById('searchPin').value.trim()
    };
    Object.entries(fields).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });

    try {
      const res = await FoodBridge.apiFetch(`/api/donations?${params.toString()}`);
      availableDonations = res.data.donations;

      if (!availableDonations.length) {
        grid.innerHTML = `
          <div class="empty-state" style="grid-column:1/-1;">
            <h3>No Matching Food Donations Found</h3>
            <p>Try broadening your city, district, state, or PIN code filters.</p>
          </div>
        `;
        return;
      }

      grid.innerHTML = availableDonations
        .map((d) => {
          const imgHtml = d.image_path
            ? `<img src="${FoodBridge.escapeHtml(d.image_path)}" alt="${FoodBridge.escapeHtml(d.food_name)}" />`
            : `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 11h18M5 11v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
          const reqAction = d.already_requested
            ? `<button type="button" class="btn btn-outline btn-sm" disabled style="flex:1;">Requested (${FoodBridge.escapeHtml(d.my_request_status)})</button>`
            : `<button type="button" class="btn btn-primary btn-sm open-request-btn" data-id="${d.id}" style="flex:1;">Request Food</button>`;

          return `
            <article class="donation-card">
              <div class="donation-thumb">${imgHtml}</div>
              <div class="donation-body">
                <div class="donation-meta">
                  <span class="badge badge-green">${FoodBridge.escapeHtml(d.category)}</span>
                  <span class="badge badge-blue">${FoodBridge.escapeHtml(d.quantity_available)} ${FoodBridge.escapeHtml(d.quantity_unit)} left</span>
                </div>
                <h3 class="donation-title">${FoodBridge.escapeHtml(d.food_name)}</h3>
                <ul class="donation-info-list">
                  <li><strong>Donor:</strong> ${FoodBridge.escapeHtml(d.donor_name)}</li>
                  <li><strong>Location:</strong> ${FoodBridge.escapeHtml(FoodBridge.formatLocation(d))}</li>
                  <li>${FoodBridge.renderCountdownHtml(d.expires_at)}</li>
                </ul>
                <div class="donation-actions">
                  <button type="button" class="btn btn-outline btn-sm view-full-btn" data-id="${d.id}">Details</button>
                  ${reqAction}
                </div>
              </div>
            </article>
          `;
        })
        .join('');

      FoodBridge.startLiveCountdowns();

      grid.querySelectorAll('.view-full-btn').forEach((btn) => {
        btn.addEventListener('click', () => openFullDetailModal(Number(btn.dataset.id)));
      });
      grid.querySelectorAll('.open-request-btn').forEach((btn) => {
        btn.addEventListener('click', () => openRequestModal(Number(btn.dataset.id)));
      });
    } catch (err) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><p>${FoodBridge.escapeHtml(err.message)}</p></div>`;
    }
  }

  function openFullDetailModal(donationId) {
    const d = availableDonations.find((item) => item.id === donationId);
    if (!d) return;
    const donorPhone = d.donor_phone || d.contact_phone;
    document.getElementById('ngoDetailTitle').textContent = d.food_name;
    document.getElementById('ngoDetailBody').innerHTML = `
      ${d.image_path ? `<img src="${FoodBridge.escapeHtml(d.image_path)}" alt="${FoodBridge.escapeHtml(d.food_name)}" style="width:100%;max-height:220px;object-fit:cover;border-radius:8px;margin-bottom:14px;" />` : ''}
      <p style="margin-top:0;color:var(--ink-muted);">${FoodBridge.escapeHtml(d.description || 'No description provided.')}</p>
      <ul class="donation-info-list">
        <li><strong>Category:</strong> ${FoodBridge.escapeHtml(d.category)}</li>
        <li><strong>Available:</strong> ${FoodBridge.escapeHtml(d.quantity_available)} / ${FoodBridge.escapeHtml(d.quantity_total)} ${FoodBridge.escapeHtml(d.quantity_unit)}</li>
        <li><strong>Prepared:</strong> ${FoodBridge.escapeHtml(FoodBridge.formatDateTime(d.prepared_at))}</li>
        <li>${FoodBridge.renderCountdownHtml(d.expires_at)}</li>
        <li><strong>Pickup Address:</strong> ${FoodBridge.escapeHtml(d.pickup_address)}</li>
        <li><strong>Location:</strong> ${FoodBridge.escapeHtml(FoodBridge.formatLocation(d))}</li>
        <li><strong>Donor:</strong> ${FoodBridge.escapeHtml(d.donor_name)} (${FoodBridge.escapeHtml(d.donor_type || 'Donor')})</li>
        <li>
          <div class="contact-row-wrap">
            <span><strong>Contact:</strong> ${FoodBridge.escapeHtml(d.contact_name)} &middot; ${FoodBridge.escapeHtml(donorPhone)}</span>
            ${d.can_view_contact !== false ? FoodBridge.renderCallDonorButton(donorPhone) : ''}
          </div>
        </li>
      </ul>
    `;
    FoodBridge.startLiveCountdowns();
    const footer = document.getElementById('ngoDetailFooter');
    if (d.already_requested) {
      footer.innerHTML = `<span class="badge badge-amber">Already Requested (${FoodBridge.escapeHtml(d.my_request_status)})</span>`;
    } else {
      footer.innerHTML = `<button type="button" class="btn btn-primary" id="modalReqNowBtn">Request This Food</button>`;
      document.getElementById('modalReqNowBtn').addEventListener('click', () => {
        document.getElementById('donationDetailModal').classList.remove('open');
        openRequestModal(d.id);
      });
    }
    document.getElementById('donationDetailModal').classList.add('open');
  }

  function openRequestModal(donationId) {
    const d = availableDonations.find((item) => item.id === donationId);
    if (!d) return;
    document.getElementById('requestFormError').classList.remove('show');
    document.getElementById('req_donation_id').value = d.id;
    document.getElementById('requestFoodSummary').textContent = `${d.food_name} — ${d.quantity_available} ${d.quantity_unit} available (${FoodBridge.formatLocation(d)})`;
    document.getElementById('reqMaxHint').textContent = `(max ${d.quantity_available} ${d.quantity_unit})`;
    const qtyInput = document.getElementById('req_quantity');
    qtyInput.max = d.quantity_available;
    qtyInput.value = d.quantity_available;
    document.getElementById('req_message').value = '';
    document.getElementById('requestFoodModal').classList.add('open');
  }

  function renderRequestsTabs() {
    const allContainer = document.getElementById('myRequestsContainer');
    const acceptedContainer = document.getElementById('acceptedContainer');
    const completedContainer = document.getElementById('completedContainer');

    const acceptedList = myRequests.filter((r) =>
      ['Accepted', 'Ready for Pickup', 'Picked Up'].includes(r.status)
    );
    const completedList = myRequests.filter((r) => r.status === 'Completed');

    allContainer.innerHTML = myRequests.length
      ? buildRequestsTable(myRequests)
      : `<div class="empty-state"><h3>No Requests Yet</h3><p>Browse available donations and send your first food request.</p></div>`;

    acceptedContainer.innerHTML = acceptedList.length
      ? buildRequestsTable(acceptedList)
      : `<div class="empty-state"><h3>No Accepted Pickups Currently Active</h3><p>Once a donor accepts your request, pickup details and progress controls will appear here.</p></div>`;

    completedContainer.innerHTML = completedList.length
      ? buildRequestsTable(completedList)
      : `<div class="empty-state"><h3>No Completed Pickups Yet</h3><p>Completed food collections will be saved in this history tab.</p></div>`;

    FoodBridge.startLiveCountdowns();
    attachRequestActionHandlers();
  }

  function buildRequestsTable(rows) {
    return `
      <div class="table-responsive">
        <table>
          <thead>
            <tr>
              <th>Food Item</th>
              <th>Donor &amp; Pickup Address</th>
              <th>Requested Qty</th>
              <th>Status &amp; Notes</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map(
                (r) => {
                  const donorPhone = r.donor_phone || r.contact_phone;
                  const showCountdown = ['Requested', 'Accepted', 'Ready for Pickup', 'Picked Up'].includes(r.status);
                  return `
              <tr>
                <td>
                  <strong>${FoodBridge.escapeHtml(r.food_name)}</strong><br/>
                  <span style="font-size:0.8rem;color:var(--ink-subtle);">${FoodBridge.escapeHtml(r.category)}</span>
                  ${showCountdown ? `<div style="margin-top:6px;">${FoodBridge.renderCountdownHtml(r.expires_at)}</div>` : ''}
                </td>
                <td>
                  <strong>${FoodBridge.escapeHtml(r.donor_name)}</strong><br/>
                  <div class="contact-row-wrap" style="font-size:0.82rem;color:var(--ink-muted);">
                    <span>
                      ${FoodBridge.escapeHtml(r.pickup_address)}<br/>
                      ${FoodBridge.escapeHtml(FoodBridge.formatLocation(r))}<br/>
                      Contact: ${FoodBridge.escapeHtml(r.contact_name)} (${FoodBridge.escapeHtml(donorPhone)})
                    </span>
                    ${FoodBridge.renderCallDonorButton(donorPhone)}
                  </div>
                </td>
                <td><strong>${FoodBridge.escapeHtml(r.requested_quantity)} ${FoodBridge.escapeHtml(r.quantity_unit)}</strong></td>
                <td>
                  <span class="badge ${FoodBridge.statusBadgeClass(r.status)}">${FoodBridge.escapeHtml(r.status)}</span>
                  ${r.donor_response_note ? `<div style="font-size:0.8rem;color:var(--ink-muted);margin-top:4px;">Donor: ${FoodBridge.escapeHtml(r.donor_response_note)}</div>` : ''}
                  ${r.scheduled_pickup_time ? `<div style="font-size:0.8rem;color:var(--primary-dark);margin-top:2px;">Pickup slot: ${FoodBridge.escapeHtml(FoodBridge.formatDateTime(r.scheduled_pickup_time))}</div>` : ''}
                  ${r.completed_at ? `<div style="font-size:0.8rem;color:var(--primary-dark);margin-top:2px;">Completed: ${FoodBridge.escapeHtml(FoodBridge.formatDateTime(r.completed_at))}</div>` : ''}
                </td>
                <td>
                  <div class="table-actions">
                    ${
                      r.status === 'Requested'
                        ? `<button type="button" class="btn btn-outline btn-sm cancel-ngo-req-btn" data-id="${r.id}">Cancel Request</button>`
                        : ''
                    }
                    ${
                      r.status === 'Accepted'
                        ? `<button type="button" class="btn btn-outline btn-sm cancel-ngo-req-btn" data-id="${r.id}">Cancel Pickup</button>`
                        : ''
                    }
                    ${
                      r.status === 'Ready for Pickup'
                        ? `<button type="button" class="btn btn-primary btn-sm open-pickup-btn" data-id="${r.id}" data-next="Picked Up">Mark Picked Up</button>`
                        : ''
                    }
                    ${
                      r.status === 'Picked Up'
                        ? `<button type="button" class="btn btn-primary btn-sm open-pickup-btn" data-id="${r.id}" data-next="Completed">Mark Completed</button>`
                        : ''
                    }
                  </div>
                </td>
              </tr>
            `;
                }
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function attachRequestActionHandlers() {
    document.querySelectorAll('.cancel-ngo-req-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await FoodBridge.confirmDialog({
          title: 'Cancel Request',
          message: 'Are you sure you want to cancel this request?',
          confirmText: 'Yes, Cancel',
          danger: true
        });
        if (!ok) return;
        try {
          const res = await FoodBridge.apiFetch(`/api/requests/${btn.dataset.id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'Cancelled' })
          });
          FoodBridge.showToast(res.message, 'success');
          await loadNgoDashboardData();
        } catch (err) {
          FoodBridge.showToast(err.message, 'error');
        }
      });
    });

    document.querySelectorAll('.open-pickup-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextStatus = btn.dataset.next;
        document.getElementById('pickup_req_id').value = btn.dataset.id;
        document.getElementById('pickup_next_status').value = nextStatus;
        document.getElementById('pickupModalTitle').textContent = `Update Status to "${nextStatus}"`;
        document.getElementById('pickup_person_name').value = user.full_name || '';
        document.getElementById('pickup_person_phone').value = user.phone || '';
        document.getElementById('pickup_notes').value = '';
        document.getElementById('pickupUpdateModal').classList.add('open');
      });
    });
  }

  async function loadNgoRequests() {
    try {
      const res = await FoodBridge.apiFetch('/api/requests/ngo');
      myRequests = res.data.requests;
      const stats = res.data.stats;

      document.getElementById('statAvailableFood').textContent = stats.totalAvailableFood;
      document.getElementById('statTotalRequests').textContent = stats.totalRequests;
      document.getElementById('statAcceptedRequests').textContent = stats.acceptedRequests;
      document.getElementById('statCompletedPickups').textContent = stats.completedPickups;

      renderRequestsTabs();
    } catch (err) {
      FoodBridge.showToast(err.message, 'error');
    }
  }

  async function loadNgoDashboardData() {
    await Promise.all([loadAvailableDonations(), loadNgoRequests()]);
  }

  // Modal & Form handlers
  document.getElementById('closeNgoDetailModal').addEventListener('click', () => {
    document.getElementById('donationDetailModal').classList.remove('open');
  });
  document.getElementById('closeRequestModal').addEventListener('click', () => {
    document.getElementById('requestFoodModal').classList.remove('open');
  });
  document.getElementById('cancelRequestBtn').addEventListener('click', () => {
    document.getElementById('requestFoodModal').classList.remove('open');
  });
  document.getElementById('closePickupModal').addEventListener('click', () => {
    document.getElementById('pickupUpdateModal').classList.remove('open');
  });
  document.getElementById('cancelPickupBtn').addEventListener('click', () => {
    document.getElementById('pickupUpdateModal').classList.remove('open');
  });

  document.getElementById('ngoSearchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    loadAvailableDonations();
  });

  document.getElementById('resetSearchBtn').addEventListener('click', () => {
    document.getElementById('ngoSearchForm').reset();
    loadAvailableDonations();
  });

  document.getElementById('refreshNgoBtn').addEventListener('click', loadNgoDashboardData);

  const requestForm = document.getElementById('requestFoodForm');
  const submitRequestBtn = document.getElementById('submitRequestBtn');
  const reqErr = document.getElementById('requestFormError');

  requestForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    reqErr.classList.remove('show');
    FoodBridge.setButtonLoading(submitRequestBtn, true, 'Submitting...');

    try {
      const res = await FoodBridge.apiFetch('/api/requests', {
        method: 'POST',
        body: JSON.stringify({
          donation_id: Number(document.getElementById('req_donation_id').value),
          requested_quantity: Number(document.getElementById('req_quantity').value),
          message: document.getElementById('req_message').value.trim()
        })
      });
      FoodBridge.showToast(res.message, 'success');
      document.getElementById('requestFoodModal').classList.remove('open');
      await loadNgoDashboardData();
      switchTab('myRequestsTab');
    } catch (err) {
      reqErr.textContent = err.message;
      reqErr.classList.add('show');
    } finally {
      FoodBridge.setButtonLoading(submitRequestBtn, false);
    }
  });

  document.getElementById('pickupUpdateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = document.getElementById('savePickupBtn');
    FoodBridge.setButtonLoading(saveBtn, true, 'Updating...');
    try {
      const reqId = document.getElementById('pickup_req_id').value;
      const res = await FoodBridge.apiFetch(`/api/requests/${reqId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: document.getElementById('pickup_next_status').value,
          pickup_person_name: document.getElementById('pickup_person_name').value.trim(),
          pickup_person_phone: document.getElementById('pickup_person_phone').value.trim(),
          notes: document.getElementById('pickup_notes').value.trim()
        })
      });
      FoodBridge.showToast(res.message, 'success');
      document.getElementById('pickupUpdateModal').classList.remove('open');
      await loadNgoDashboardData();
    } catch (err) {
      FoodBridge.showToast(err.message, 'error');
    } finally {
      FoodBridge.setButtonLoading(saveBtn, false);
    }
  });

  await loadNgoDashboardData();
});
