/**
 * OmniMarket AI - Cron Controller
 * Entry point for scheduled-post publishing on serverless hosts (Vercel Cron or any external
 * cron service). Protected by CRON_SECRET: Vercel Cron sends it automatically as
 * "Authorization: Bearer <CRON_SECRET>" when that env var is set on the project.
 */

const crypto = require('crypto');
const scheduledPostService = require('../services/scheduledPostService');
const logger = require('../utils/logger');

const safeEqual = (a, b) => {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};

exports.publishScheduled = async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return res.status(503).json({ success: false, code: 'CRON_NOT_CONFIGURED', message: 'Set CRON_SECRET to enable the scheduler endpoint.' });
  }

  const header = req.headers.authorization || '';
  const provided = header.startsWith('Bearer ') ? header.slice(7) : req.headers['x-cron-secret'] || '';
  if (!provided || !safeEqual(provided, secret)) {
    return res.status(401).json({ success: false, code: 'UNAUTHORIZED', message: 'Invalid cron secret.' });
  }

  try {
    const summary = await scheduledPostService.processDuePosts({ limit: 20 });
    return res.status(200).json({ success: true, ranAt: new Date().toISOString(), summary });
  } catch (err) {
    logger.error(`[Scheduler] Cron run failed: ${err.message}`);
    return res.status(500).json({ success: false, code: 'CRON_RUN_FAILED', message: 'Scheduler run failed.' });
  }
};
