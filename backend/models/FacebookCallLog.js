/**
 * OmniMarket AI - Failed Facebook call log
 * One row per failed Graph API call (publish, scheduled post, insights ...),
 * shown under "Recent problems" on the Connection Health page.
 * Rows delete themselves after 7 days.
 */

const mongoose = require('mongoose');

const facebookCallLogSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    pageId: { type: String, default: '' },
    pageName: { type: String, default: '' },
    action: { type: String, default: '' },
    code: { type: Number, default: null },
    subcode: { type: Number, default: null },
    message: { type: String, default: '' },
    at: { type: Date, default: Date.now, expires: 7 * 24 * 60 * 60 }
  },
  { versionKey: false }
);

facebookCallLogSchema.index({ userId: 1, at: -1 });

module.exports = mongoose.model('FacebookCallLog', facebookCallLogSchema);
