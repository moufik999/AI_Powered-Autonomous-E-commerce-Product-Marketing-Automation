/**
 * OmniMarket AI - Processed webhook event keys
 * Meta can deliver the same webhook more than once (and serverless instances do not
 * share memory), so each handled event is recorded with a unique key. Expires after 7 days.
 */

const mongoose = require('mongoose');

const webhookEventSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 7 }
});

module.exports = mongoose.model('WebhookEvent', webhookEventSchema);
