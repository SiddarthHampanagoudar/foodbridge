document.addEventListener('DOMContentLoaded', async () => {
  const currentUser = await FoodBridge.initPublicNavbar();
  if (currentUser && (document.getElementById('loginForm') || document.getElementById('registerForm'))) {
    window.location.href = FoodBridge.DASHBOARD_BY_ROLE[currentUser.role] || '/';
    return;
  }

  const errorBox = document.getElementById('authError');
  const showError = (msg) => {
    if (!errorBox) return;
    errorBox.textContent = msg;
    errorBox.classList.add('show');
  };
  const clearError = () => {
    if (!errorBox) return;
    errorBox.textContent = '';
    errorBox.classList.remove('show');
  };

  // Login Handler
  const loginForm = document.getElementById('loginForm');
  if (loginForm) {
    const loginBtn = document.getElementById('loginBtn');
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      FoodBridge.setButtonLoading(loginBtn, true, 'Logging in...');

      try {
        const res = await FoodBridge.apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: document.getElementById('loginEmail').value.trim(),
            password: document.getElementById('loginPassword').value
          })
        });
        FoodBridge.showToast('Login successful! Redirecting...', 'success');
        window.location.href = res.data.redirectTo;
      } catch (err) {
        showError(err.message);
        FoodBridge.setButtonLoading(loginBtn, false);
      }
    });
  }

  // Registration Handler (Donor or NGO)
  const registerForm = document.getElementById('registerForm');
  if (registerForm) {
    const registerBtn = document.getElementById('registerBtn');
    const role = registerForm.dataset.role;

    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearError();
      FoodBridge.setButtonLoading(registerBtn, true, 'Creating account...');

      const payload = {
        role,
        full_name: document.getElementById('full_name').value.trim(),
        organization_name: document.getElementById('organization_name')?.value.trim() || '',
        donor_type: document.getElementById('donor_type')?.value || '',
        ngo_registration_no: document.getElementById('ngo_registration_no')?.value.trim() || '',
        phone: document.getElementById('phone').value.trim(),
        email: document.getElementById('email').value.trim(),
        password: document.getElementById('password').value,
        address: document.getElementById('address').value.trim(),
        city: document.getElementById('city').value.trim(),
        village_town: document.getElementById('village_town').value.trim(),
        district: document.getElementById('district').value.trim(),
        state: document.getElementById('state').value.trim(),
        pin_code: document.getElementById('pin_code').value.trim()
      };

      try {
        const res = await FoodBridge.apiFetch('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        FoodBridge.showToast('Account created! Redirecting to dashboard...', 'success');
        window.location.href = res.data.redirectTo;
      } catch (err) {
        showError(err.message);
        FoodBridge.setButtonLoading(registerBtn, false);
      }
    });
  }
});
