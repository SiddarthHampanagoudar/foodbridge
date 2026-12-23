
const bcrypt = require('bcryptjs');
const { pool } = require('../db');
const { ROLE_DASHBOARD_MAP } = require('../middleware/auth');
const {
  cleanText,
  isValidEmail,
  validateRegistrationPayload
} = require('../middleware/validation');

function sanitizeUser(row) {
  return {
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    role: row.role,
    phone: row.phone,
    organization_name: row.organization_name,
    donor_type: row.donor_type,
    ngo_registration_no: row.ngo_registration_no,
    address: row.address,
    city: row.city,
    village_town: row.village_town,
    district: row.district,
    state: row.state,
    pin_code: row.pin_code,
    is_active: Boolean(row.is_active),
    created_at: row.created_at
  };
}

function saveSession(req, userId, role) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((regenErr) => {
      if (regenErr) return reject(regenErr);

      req.session.userId = userId;
      req.session.role = role;

      req.session.save((saveErr) => {
        if (saveErr) return reject(saveErr);
        return resolve();
      });
    });
  });
}

// REGISTER
async function register(req, res, next) {
  try {
    const { error, data } =
      validateRegistrationPayload(req.body);

    if (error) {
      return res.status(400).json({
        success: false,
        message: error
      });
    }

    const [existing] = await pool.query(
      'SELECT id FROM users WHERE email = ?',
      [data.email]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'An account with this email address already exists.'
      });
    }

    const passwordHash = await bcrypt.hash(
      data.password, 12
    );

    const [result] = await pool.query(
      `INSERT INTO users (
        full_name, email, password_hash, role, phone,
        organization_name, donor_type,
        ngo_registration_no, address, city,
        village_town, district, state, pin_code,
        is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        data.full_name,
        data.email,
        passwordHash,
        data.role,
        data.phone,
        data.organization_name,
        data.donor_type,
        data.ngo_registration_no,
        data.address,
        data.city,
        data.village_town,
        data.district,
        data.state,
        data.pin_code
      ]
    );

    const [createdRows] = await pool.query(
      'SELECT * FROM users WHERE id = ?',
      [result.insertId]
    );

    const user = sanitizeUser(createdRows[0]);

    await saveSession(req, user.id, user.role);

    res.setHeader('Cache-Control', 'no-store');

    return res.status(201).json({
      success: true,
      message: 'Registration successful! Welcome to FoodBridge.',
      data: {
        user,
        redirectTo: ROLE_DASHBOARD_MAP[user.role]
      }
    });

  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        success: false,
        message: 'An account with this email address already exists.'
      });
    }

    return next(err);
  }
}

// LOGIN
async function login(req, res, next) {
  try {
    const email = cleanText(
      req.body.email, 160
    ).toLowerCase();

    const password =
      typeof req.body.password === 'string'
        ? req.body.password
        : '';

    if (!isValidEmail(email) || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address and password.'
      });
    }

    const [rows] = await pool.query(
      'SELECT * FROM users WHERE email = ?',
      [email]
    );

    if (rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.'
      });
    }

    const userRow = rows[0];

    const passwordMatches = await bcrypt.compare(
      password, userRow.password_hash
    );

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password.'
      });
    }

    if (!userRow.is_active) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been deactivated by an administrator. Please contact support.'
      });
    }

    const user = sanitizeUser(userRow);

    await saveSession(req, user.id, user.role);

    // Temporary diagnostic logging
    console.log('LOGIN SESSION DEBUG', {
      secure: req.secure,
      forwardedProto: req.get('x-forwarded-proto'),
      sessionExists: !!req.session,
      userIdPresent: !!req.session?.userId,
      cookieSecure: req.session?.cookie?.secure
    });

    res.setHeader('Cache-Control', 'no-store');

    return res.status(200).json({
      success: true,
      message: 'Login successful.',
      data: {
        user,
        redirectTo: ROLE_DASHBOARD_MAP[user.role] || '/'
      }
    });

  } catch (err) {
    return next(err);
  }
}

// LOGOUT
async function logout(req, res, next) {
  try {
    if (!req.session) {
      res.clearCookie('foodbridge.sid');

      return res.status(200).json({
        success: true,
        message: 'Logged out successfully.'
      });
    }

    req.session.destroy((err) => {
      if (err) return next(err);

      res.clearCookie('foodbridge.sid');

      return res.status(200).json({
        success: true,
        message: 'Logged out successfully.'
      });
    });

  } catch (err) {
    return next(err);
  }
}

// CURRENT LOGGED-IN USER
async function me(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');

  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Not authenticated.'
    });
  }

  return res.status(200).json({
    success: true,
    data: {
      user: sanitizeUser(req.user),
      redirectTo: ROLE_DASHBOARD_MAP[req.user.role] || '/'
    }
  });
}

module.exports = {
  register,
  login,
  logout,
  me
};
