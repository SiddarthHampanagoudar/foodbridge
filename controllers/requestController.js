const { pool } = require('../db');
const { syncExpiredDonations, syncDonationStatus } = require('../utils/expiryService');
const { cleanText, parsePositiveDecimal } = require('../middleware/validation');

const TRANSITION_RULES = {
  Accepted: {
    'Ready for Pickup': ['donor'],
    Cancelled: ['donor', 'ngo']
  },
  'Ready for Pickup': {
    'Picked Up': ['donor', 'ngo']
  },
  'Picked Up': {
    Completed: ['donor', 'ngo']
  },
  Requested: {
    Cancelled: ['ngo']
  }
};

async function createRequest(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const donationId = Number(req.body.donation_id);
    const requestedQuantity = parsePositiveDecimal(req.body.requested_quantity);
    const message = cleanText(req.body.message, 600) || null;

    if (!Number.isInteger(donationId) || donationId <= 0) {
      return res.status(400).json({ success: false, message: 'Valid donation ID is required.' });
    }
    if (!requestedQuantity) {
      return res.status(400).json({ success: false, message: 'Requested quantity must be a positive number.' });
    }

    await connection.beginTransaction();
    await syncExpiredDonations(connection);

    const [donationRows] = await connection.query(
      `SELECT d.*, u.is_active AS donor_active
       FROM donations d
       INNER JOIN users u ON u.id = d.donor_id
       WHERE d.id = ?
       FOR UPDATE`,
      [donationId]
    );

    if (donationRows.length === 0 || !donationRows[0].donor_active) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: 'Donation not found or unavailable.' });
    }

    const donation = donationRows[0];
    if (
      !['Available', 'Requested', 'Accepted'].includes(donation.status) ||
      new Date(donation.expires_at) <= new Date() ||
      Number(donation.quantity_available) <= 0
    ) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: 'This donation is no longer available for requests.'
      });
    }

    if (requestedQuantity > Number(donation.quantity_available)) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `Requested quantity (${requestedQuantity}) exceeds available quantity (${Number(
          donation.quantity_available
        )} ${donation.quantity_unit}).`
      });
    }

    const [existingReq] = await connection.query(
      'SELECT id, status FROM donation_requests WHERE donation_id = ? AND ngo_id = ?',
      [donationId, req.user.id]
    );
    if (existingReq.length > 0) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: 'You have already submitted a request for this donation.'
      });
    }

    const [insertResult] = await connection.query(
      `INSERT INTO donation_requests (donation_id, ngo_id, requested_quantity, message, status)
       VALUES (?, ?, ?, ?, 'Requested')`,
      [donationId, req.user.id, requestedQuantity, message]
    );

    if (donation.status === 'Available') {
      await connection.query("UPDATE donations SET status = 'Requested' WHERE id = ?", [donationId]);
    }

    await connection.commit();

    return res.status(201).json({
      success: true,
      message: 'Food request sent to donor successfully.',
      data: { requestId: insertResult.insertId }
    });
  } catch (err) {
    await connection.rollback().catch(() => {});
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        success: false,
        message: 'You have already submitted a request for this donation.'
      });
    }
    return next(err);
  } finally {
    connection.release();
  }
}

async function getNgoRequests(req, res, next) {
  try {
    await syncExpiredDonations();

    const [requests] = await pool.query(
      `SELECT dr.*,
              d.food_name, d.category, d.quantity_unit, d.quantity_total, d.quantity_available,
              d.prepared_at, d.expires_at, d.pickup_address, d.city, d.village_town,
              d.district, d.state, d.pin_code, d.contact_name, d.contact_phone, d.image_path,
              d.status AS donation_status,
              COALESCE(NULLIF(donor.organization_name, ''), donor.full_name) AS donor_name,
              donor.donor_type,
              donor.phone AS donor_phone,
              pd.pickup_person_name, pd.pickup_person_phone, pd.scheduled_pickup_time,
              pd.ready_at, pd.picked_up_at, pd.completed_at, pd.notes AS pickup_notes
       FROM donation_requests dr
       INNER JOIN donations d ON d.id = dr.donation_id
       INNER JOIN users donor ON donor.id = d.donor_id
       LEFT JOIN pickup_details pd ON pd.request_id = dr.id
       WHERE dr.ngo_id = ?
       ORDER BY dr.created_at DESC`,
      [req.user.id]
    );

    const [availRows] = await pool.query(
      `SELECT COUNT(*) AS available_count
       FROM donations d
       INNER JOIN users u ON u.id = d.donor_id
       WHERE d.quantity_available > 0
         AND d.status IN ('Available', 'Requested', 'Accepted')
         AND d.expires_at > NOW()
         AND u.is_active = 1`
    );

    const stats = {
      totalAvailableFood: Number(availRows[0].available_count || 0),
      totalRequests: requests.length,
      acceptedRequests: requests.filter((r) =>
        ['Accepted', 'Ready for Pickup', 'Picked Up'].includes(r.status)
      ).length,
      completedPickups: requests.filter((r) => r.status === 'Completed').length
    };

    const normalized = requests.map((r) => ({
      ...r,
      requested_quantity: Number(r.requested_quantity),
      quantity_total: Number(r.quantity_total),
      quantity_available: Number(r.quantity_available)
    }));

    return res.status(200).json({
      success: true,
      data: { requests: normalized, stats }
    });
  } catch (err) {
    return next(err);
  }
}

async function getDonorRequests(req, res, next) {
  try {
    await syncExpiredDonations();

    const [requests] = await pool.query(
      `SELECT dr.*,
              d.food_name, d.category, d.quantity_unit, d.quantity_total, d.quantity_available,
              d.expires_at, d.status AS donation_status,
              ngo.full_name AS ngo_contact_name,
              COALESCE(NULLIF(ngo.organization_name, ''), ngo.full_name) AS ngo_name,
              ngo.phone AS ngo_phone,
              ngo.email AS ngo_email,
              ngo.ngo_registration_no,
              ngo.city AS ngo_city,
              ngo.district AS ngo_district,
              ngo.state AS ngo_state,
              pd.pickup_person_name, pd.pickup_person_phone, pd.scheduled_pickup_time,
              pd.ready_at, pd.picked_up_at, pd.completed_at, pd.notes AS pickup_notes
       FROM donation_requests dr
       INNER JOIN donations d ON d.id = dr.donation_id
       INNER JOIN users ngo ON ngo.id = dr.ngo_id
       LEFT JOIN pickup_details pd ON pd.request_id = dr.id
       WHERE d.donor_id = ?
       ORDER BY dr.created_at DESC`,
      [req.user.id]
    );

    const normalized = requests.map((r) => ({
      ...r,
      requested_quantity: Number(r.requested_quantity),
      quantity_total: Number(r.quantity_total),
      quantity_available: Number(r.quantity_available)
    }));

    return res.status(200).json({
      success: true,
      data: { requests: normalized }
    });
  } catch (err) {
    return next(err);
  }
}

async function acceptRequest(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid request ID.' });
    }

    const donorNote = cleanText(req.body.donor_response_note, 255) || 'Accepted by donor.';
    const scheduledPickupTime = req.body.scheduled_pickup_time
      ? new Date(req.body.scheduled_pickup_time)
      : null;
    if (scheduledPickupTime && Number.isNaN(scheduledPickupTime.getTime())) {
      return res.status(400).json({ success: false, message: 'Invalid scheduled pickup date/time.' });
    }

    await connection.beginTransaction();
    await syncExpiredDonations(connection);

    const [reqRows] = await connection.query(
      `SELECT dr.*, d.donor_id, d.quantity_available, d.quantity_unit, d.status AS donation_status, d.expires_at
       FROM donation_requests dr
       INNER JOIN donations d ON d.id = dr.donation_id
       WHERE dr.id = ?
       FOR UPDATE`,
      [requestId]
    );

    if (reqRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }

    const reqRow = reqRows[0];
    if (reqRow.donor_id !== req.user.id) {
      await connection.rollback();
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    if (reqRow.status !== 'Requested') {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `Cannot accept request in '${reqRow.status}' status.`
      });
    }

    // Lock donation row explicitly before mutating available quantity
    const [donationRows] = await connection.query(
      'SELECT * FROM donations WHERE id = ? FOR UPDATE',
      [reqRow.donation_id]
    );
    const donation = donationRows[0];

    if (
      ['Expired', 'Cancelled', 'Completed'].includes(donation.status) ||
      new Date(donation.expires_at) <= new Date()
    ) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: 'Cannot accept a request for an expired, cancelled, or completed donation.'
      });
    }

    const qtyAvail = Number(donation.quantity_available);
    const reqQty = Number(reqRow.requested_quantity);

    if (reqQty > qtyAvail) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: `Insufficient available quantity (${qtyAvail} ${donation.quantity_unit} left, NGO requested ${reqQty}).`
      });
    }

    const newAvailable = Math.round((qtyAvail - reqQty) * 100) / 100;

    await connection.query(
      `UPDATE donation_requests
       SET status = 'Accepted', donor_response_note = ?
       WHERE id = ?`,
      [donorNote, requestId]
    );

    await connection.query(
      `INSERT INTO pickup_details (request_id, scheduled_pickup_time, notes)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE
         scheduled_pickup_time = COALESCE(VALUES(scheduled_pickup_time), scheduled_pickup_time),
         notes = COALESCE(VALUES(notes), notes)`,
      [requestId, scheduledPickupTime || null, donorNote]
    );

    await connection.query('UPDATE donations SET quantity_available = ? WHERE id = ?', [
      newAvailable,
      donation.id
    ]);

    if (newAvailable <= 0) {
      await connection.query(
        `UPDATE donation_requests
         SET status = 'Rejected',
             donor_response_note = 'All remaining food quantity was allocated to another NGO.'
         WHERE donation_id = ? AND id <> ? AND status = 'Requested'`,
        [donation.id, requestId]
      );
    } else {
      await connection.query(
        `UPDATE donation_requests
         SET status = 'Rejected',
             donor_response_note = 'Remaining available food quantity is less than your requested quantity.'
         WHERE donation_id = ? AND id <> ? AND status = 'Requested' AND requested_quantity > ?`,
        [donation.id, requestId, newAvailable]
      );
    }

    await syncDonationStatus(connection, donation.id);
    await connection.commit();

    return res.status(200).json({
      success: true,
      message: 'Request accepted and quantity allocated successfully.'
    });
  } catch (err) {
    await connection.rollback().catch(() => {});
    return next(err);
  } finally {
    connection.release();
  }
}

async function rejectRequest(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid request ID.' });
    }

    const donorNote = cleanText(req.body.donor_response_note, 255) || 'Rejected by donor.';

    await connection.beginTransaction();

    const [reqRows] = await connection.query(
      `SELECT dr.*, d.donor_id
       FROM donation_requests dr
       INNER JOIN donations d ON d.id = dr.donation_id
       WHERE dr.id = ?
       FOR UPDATE`,
      [requestId]
    );

    if (reqRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }

    const reqRow = reqRows[0];
    if (reqRow.donor_id !== req.user.id) {
      await connection.rollback();
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    if (reqRow.status !== 'Requested') {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `Cannot reject request in '${reqRow.status}' status.`
      });
    }

    await connection.query(
      "UPDATE donation_requests SET status = 'Rejected', donor_response_note = ? WHERE id = ?",
      [donorNote, requestId]
    );

    await syncDonationStatus(connection, reqRow.donation_id);
    await connection.commit();

    return res.status(200).json({
      success: true,
      message: 'Request rejected.'
    });
  } catch (err) {
    await connection.rollback().catch(() => {});
    return next(err);
  } finally {
    connection.release();
  }
}

async function updateRequestStatus(req, res, next) {
  const connection = await pool.getConnection();
  try {
    const requestId = Number(req.params.id);
    const nextStatus = cleanText(req.body.status, 40);
    const pickupPersonName = cleanText(req.body.pickup_person_name, 120) || null;
    const pickupPersonPhone = cleanText(req.body.pickup_person_phone, 20) || null;
    const notes = cleanText(req.body.notes, 255) || null;

    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid request ID.' });
    }

    await connection.beginTransaction();

    const [reqRows] = await connection.query(
      `SELECT dr.*, d.donor_id, d.quantity_available, d.quantity_total
       FROM donation_requests dr
       INNER JOIN donations d ON d.id = dr.donation_id
       WHERE dr.id = ?
       FOR UPDATE`,
      [requestId]
    );

    if (reqRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }

    const reqRow = reqRows[0];
    const isDonorOwner = req.user.role === 'donor' && reqRow.donor_id === req.user.id;
    const isNgoOwner = req.user.role === 'ngo' && reqRow.ngo_id === req.user.id;

    if (!isDonorOwner && !isNgoOwner) {
      await connection.rollback();
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    const allowedNext = TRANSITION_RULES[reqRow.status];
    if (!allowedNext || !allowedNext[nextStatus]) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: `Invalid status transition from '${reqRow.status}' to '${nextStatus}'.`
      });
    }

    if (!allowedNext[nextStatus].includes(req.user.role)) {
      await connection.rollback();
      return res.status(403).json({
        success: false,
        message: `Your role (${req.user.role}) is not permitted to transition from '${reqRow.status}' to '${nextStatus}'.`
      });
    }

    // If an Accepted request is cancelled before pickup, restore quantity back to donation
    if (reqRow.status === 'Accepted' && nextStatus === 'Cancelled') {
      await connection.query(
        'UPDATE donations SET quantity_available = LEAST(quantity_total, quantity_available + ?) WHERE id = ?',
        [reqRow.requested_quantity, reqRow.donation_id]
      );
    }

    await connection.query('UPDATE donation_requests SET status = ? WHERE id = ?', [
      nextStatus,
      requestId
    ]);

    if (['Ready for Pickup', 'Picked Up', 'Completed'].includes(nextStatus)) {
      const readyAt = nextStatus === 'Ready for Pickup' ? new Date() : null;
      const pickedUpAt = nextStatus === 'Picked Up' ? new Date() : null;
      const completedAt = nextStatus === 'Completed' ? new Date() : null;

      await connection.query(
        `INSERT INTO pickup_details (
          request_id, pickup_person_name, pickup_person_phone,
          ready_at, picked_up_at, completed_at, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          pickup_person_name = COALESCE(VALUES(pickup_person_name), pickup_person_name),
          pickup_person_phone = COALESCE(VALUES(pickup_person_phone), pickup_person_phone),
          ready_at = COALESCE(VALUES(ready_at), ready_at),
          picked_up_at = COALESCE(VALUES(picked_up_at), picked_up_at),
          completed_at = COALESCE(VALUES(completed_at), completed_at),
          notes = COALESCE(VALUES(notes), notes)`,
        [requestId, pickupPersonName, pickupPersonPhone, readyAt, pickedUpAt, completedAt, notes]
      );
    }

    await syncDonationStatus(connection, reqRow.donation_id);
    await connection.commit();

    return res.status(200).json({
      success: true,
      message: `Pickup status updated to '${nextStatus}'.`
    });
  } catch (err) {
    await connection.rollback().catch(() => {});
    return next(err);
  } finally {
    connection.release();
  }
}

module.exports = {
  createRequest,
  getNgoRequests,
  getDonorRequests,
  acceptRequest,
  rejectRequest,
  updateRequestStatus
};
