const { pool } = require('../db');

/**
 * Marks unallocated donations whose expiry timestamp has passed as 'Expired',
 * and cancels any still-pending 'Requested' requests on them.
 */
async function syncExpiredDonations(db = pool) {
  await db.query(
    `UPDATE donation_requests dr
     INNER JOIN donations d ON d.id = dr.donation_id
     SET dr.status = 'Cancelled',
         dr.donor_response_note = COALESCE(dr.donor_response_note, 'Donation expired before confirmation.')
     WHERE d.expires_at <= NOW()
       AND d.status IN ('Available', 'Requested')
       AND dr.status = 'Requested'`
  );

  await db.query(
    `UPDATE donations
     SET status = 'Expired'
     WHERE expires_at <= NOW()
       AND status IN ('Available', 'Requested')`
  );
}

/**
 * Derives the effective donation status from donation availability/expiry and
 * request status counts, separating genuinely in-progress pickups from Completed ones.
 */
function computeEffectiveDonationStatus(donation, counts) {
  const pending = Number(counts.pending || 0);
  const accepted = Number(counts.accepted || 0);
  const ready = Number(counts.ready || 0);
  const pickedUp = Number(counts.picked_up || 0);
  const completed = Number(counts.completed || 0);
  const inProgressCount = accepted + ready + pickedUp;

  if (
    donation.status === 'Cancelled' ||
    donation.status === 'Expired' ||
    (donation.status === 'Completed' && inProgressCount === 0 && pending === 0)
  ) {
    return donation.status;
  }

  const qtyAvailable = Number(donation.quantity_available);

  if (qtyAvailable <= 0 && inProgressCount + completed > 0) {
    if (inProgressCount === 0 && completed > 0) {
      return 'Completed';
    }
    if (pickedUp > 0) return 'Picked Up';
    if (ready > 0) return 'Ready for Pickup';
    return 'Accepted';
  }

  if (inProgressCount > 0) {
    if (pickedUp > 0 && ready === 0 && accepted === 0) return 'Picked Up';
    if (ready > 0 && accepted === 0 && pickedUp === 0) return 'Ready for Pickup';
    return 'Accepted';
  }

  if (pending > 0) {
    return 'Requested';
  }

  if (new Date(donation.expires_at) <= new Date()) {
    return 'Expired';
  }

  return 'Available';
}

/**
 * Recomputes a donation's overall status from its available quantity and requests.
 */
async function syncDonationStatus(connection, donationId) {
  const [donationRows] = await connection.query(
    'SELECT id, quantity_available, status, expires_at FROM donations WHERE id = ? FOR UPDATE',
    [donationId]
  );
  if (donationRows.length === 0) return;

  const donation = donationRows[0];
  if (donation.status === 'Cancelled' || donation.status === 'Expired') {
    return;
  }

  const [requests] = await connection.query(
    'SELECT status FROM donation_requests WHERE donation_id = ?',
    [donationId]
  );

  const counts = requests.reduce(
    (acc, row) => {
      if (row.status === 'Requested') acc.pending += 1;
      else if (row.status === 'Accepted') acc.accepted += 1;
      else if (row.status === 'Ready for Pickup') acc.ready += 1;
      else if (row.status === 'Picked Up') acc.picked_up += 1;
      else if (row.status === 'Completed') acc.completed += 1;
      return acc;
    },
    { pending: 0, accepted: 0, ready: 0, picked_up: 0, completed: 0 }
  );

  const nextStatus = computeEffectiveDonationStatus(donation, counts);

  if (nextStatus !== donation.status) {
    await connection.query('UPDATE donations SET status = ? WHERE id = ?', [nextStatus, donationId]);
  }
}

module.exports = {
  syncExpiredDonations,
  syncDonationStatus,
  computeEffectiveDonationStatus
};
