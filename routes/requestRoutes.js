const express = require('express');
const requestController = require('../controllers/requestController');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

// NGO routes
router.post('/', requireRole('ngo'), requestController.createRequest);
router.get('/ngo', requireRole('ngo'), requestController.getNgoRequests);

// Donor routes
router.get('/donor', requireRole('donor'), requestController.getDonorRequests);
router.patch('/:id/accept', requireRole('donor'), requestController.acceptRequest);
router.patch('/:id/reject', requireRole('donor'), requestController.rejectRequest);

// Shared workflow pickup status update (Donor or NGO, enforced by role & state machine)
router.patch('/:id/status', requireRole('donor', 'ngo'), requestController.updateRequestStatus);

module.exports = router;
