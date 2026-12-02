/**
 * OmniMarket AI - Messenger contacts per Page
 * Remembers which people (page-scoped ids) already received the welcome message,
 * so the greeting is sent once per person per Page.
 */

const mongoose = require('mongoose');

const messengerContactSchema = new mongoose.Schema(
  {
    pageId: { type: String, required: true },
    psid: { type: String, required: true },
    welcomedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

messengerContactSchema.index({ pageId: 1, psid: 1 }, { unique: true });

module.exports = mongoose.model('MessengerContact', messengerContactSchema);
