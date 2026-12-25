const express = require('express');
const router  = express.Router();
const { getUserRank, getRankProgress } = require('../services/rankService');
const { authenticate } = require('../middleware/authenticate');
const { asyncHandler } = require('../middleware/asyncHandler');

// GET /api/rank  — recalculate and return rank
router.get('/', authenticate, asyncHandler(async (req, res) => {
  res.json(await getUserRank(req.userId));
}));

// GET /api/rank/progress  — next-rank criteria with current values
router.get('/progress', authenticate, asyncHandler(async (req, res) => {
  res.json(await getRankProgress(req.userId));
}));

module.exports = router;
