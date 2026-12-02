/**
 * OmniMarket AI - Auto Reply Service (Multi-Tenant)
 * Handles Meta Page webhooks for every connected Page, using that Page's own
 * settings (AutoReplyRule) and its own Page Access Token:
 *  - New comment on a Page post  -> public reply under the comment
 *                                 -> private reply in Messenger to the commenter
 *  - "Get Started" / first message in Messenger -> welcome message (once per person)
 *  - Later Messenger messages    -> optional auto reply
 * Anti-loop: ignores the Page's own comments and message echoes.
 * Idempotent: each event key is stored once (WebhookEvent) so retries are not answered twice.
 */

const mongoose = require('mongoose');
const AutoReplyRule = require('../models/AutoReplyRule');
const WebhookEvent = require('../models/WebhookEvent');
const MessengerContact = require('../models/MessengerContact');
const facebookPageService = require('./facebookPageService');
const facebookConfig = require('../config/facebook');
const logger = require('../utils/logger');

const MAX_TEXT_LENGTH = 2000; // Messenger text limit
const EDITABLE_FIELDS = {
  booleans: ['commentReplyEnabled', 'privateReplyEnabled', 'welcomeMessageEnabled', 'inboxReplyEnabled'],
  texts: ['commentReplyText', 'privateReplyText', 'welcomeMessageText', 'inboxReplyText']
};

const fillName = (text, name) => (text || '').replace(/\{name\}/g, name || '');

const publicRule = (rule) => ({
  pageId: rule.pageId,
  commentReplyEnabled: rule.commentReplyEnabled,
  commentReplyText: rule.commentReplyText,
  privateReplyEnabled: rule.privateReplyEnabled,
  privateReplyText: rule.privateReplyText,
  welcomeMessageEnabled: rule.welcomeMessageEnabled,
  welcomeMessageText: rule.welcomeMessageText,
  inboxReplyEnabled: rule.inboxReplyEnabled,
  inboxReplyText: rule.inboxReplyText,
  stats: rule.stats || {}
});

class AutoReplyService {
  constructor() {
    // Fallback de-duplication when MongoDB is not connected
    this._memoryKeys = new Set();
  }

  // ------------------------------------------------------------------
  // Settings API (per user + page)
  // ------------------------------------------------------------------

  async _getOrCreateRule(pageId, userId) {
    let rule = await AutoReplyRule.findOne({ pageId: String(pageId) });
    if (!rule) {
      rule = await AutoReplyRule.create({ pageId: String(pageId), user: userId || null });
    } else if (userId && String(rule.user) !== String(userId)) {
      rule.user = userId;
      await rule.save();
    }
    return rule;
  }

  async getRulesForUserPage(userId, pageId) {
    const page = await facebookPageService.assertUserOwnsPage(userId, pageId);
    const rule = await this._getOrCreateRule(pageId, userId);
    return {
      rules: publicRule(rule),
      page: {
        pageId: page.pageId,
        name: page.name,
        webhookSubscribed: Boolean(page.webhookSubscribed),
        webhookError: page.webhookError || ''
      },
      diagnostics: {
        graphApiVersion: facebookConfig.getGraphApiVersion(),
        webhookPath: '/webhook'
      }
    };
  }

  async updateRulesForUserPage(userId, pageId, updates = {}) {
    await facebookPageService.assertUserOwnsPage(userId, pageId);
    const rule = await this._getOrCreateRule(pageId, userId);

    EDITABLE_FIELDS.booleans.forEach((key) => {
      if (typeof updates[key] === 'boolean') rule[key] = updates[key];
    });
    for (const key of EDITABLE_FIELDS.texts) {
      if (typeof updates[key] === 'string') {
        const text = updates[key].trim();
        if (!text) {
          const error = new Error('Reply messages cannot be empty.');
          error.statusCode = 400;
          throw error;
        }
        if (text.length > MAX_TEXT_LENGTH) {
          const error = new Error(`Messages must be at most ${MAX_TEXT_LENGTH} characters.`);
          error.statusCode = 400;
          throw error;
        }
        rule[key] = text;
      }
    }

    await rule.save();
    logger.info(`Auto-reply rules updated for Page ${pageId} by user ${userId}`);
    return { message: 'Auto-reply settings saved.', rules: publicRule(rule) };
  }

  /**
   * Preview what would be sent, without calling Facebook.
   */
  async simulateForUserPage(userId, pageId, { type = 'comment', testMessage = '', senderName = 'Test Customer' } = {}) {
    await facebookPageService.assertUserOwnsPage(userId, pageId);
    const rule = await this._getOrCreateRule(pageId, userId);

    if (type === 'comment') {
      return {
        type,
        input: { message: testMessage || 'Is this product available?', senderName },
        publicReply: rule.commentReplyEnabled ? fillName(rule.commentReplyText, senderName) : null,
        privateReply: rule.privateReplyEnabled ? fillName(rule.privateReplyText, senderName) : null
      };
    }
    if (type === 'welcome') {
      return {
        type,
        input: { message: 'Get Started' },
        welcomeMessage: rule.welcomeMessageEnabled ? rule.welcomeMessageText : null
      };
    }
    return {
      type: 'inbox',
      input: { message: testMessage || 'Hi, I want to order.' },
      inboxReply: rule.inboxReplyEnabled ? rule.inboxReplyText : null
    };
  }

  // ------------------------------------------------------------------
  // Webhook processing
  // ------------------------------------------------------------------

  /**
   * Returns true the first time a key is seen (claims it), false for duplicates.
   */
  async _claim(key) {
    if (mongoose.connection.readyState === 1) {
      try {
        await WebhookEvent.create({ key });
        return true;
      } catch (err) {
        if (err.code === 11000) return false;
        logger.debug(`Webhook dedupe store failed, using memory: ${err.message}`);
      }
    }
    if (this._memoryKeys.has(key)) return false;
    this._memoryKeys.add(key);
    if (this._memoryKeys.size > 5000) {
      this._memoryKeys.delete(this._memoryKeys.values().next().value);
    }
    return true;
  }

  async _recordStat(pageId, field, errorMessage = null) {
    const update = { $set: { 'stats.lastEventAt': new Date() } };
    if (field) update.$inc = { [`stats.${field}`]: 1 };
    if (errorMessage) update.$set['stats.lastError'] = String(errorMessage).slice(0, 300);
    await AutoReplyRule.updateOne({ pageId }, update).catch(() => {});
  }

  async _send(path, token, body, pageId, statField) {
    try {
      const data = await facebookPageService.graphPost(path, token, body);
      await this._recordStat(pageId, statField);
      return { success: true, data };
    } catch (err) {
      logger.warn(`Auto-reply ${statField} failed for Page ${pageId}: ${err.message}`);
      await this._recordStat(pageId, null, `${statField}: ${err.message}`);
      return { success: false, error: err.message };
    }
  }

  /**
   * Process a Meta webhook payload (object === 'page').
   */
  async handleWebhookPayload(payload) {
    const results = { entries: 0, actions: [] };
    if (!payload || payload.object !== 'page') return results;

    const entries = Array.isArray(payload.entry) ? payload.entry : [];
    results.entries = entries.length;

    for (const entry of entries) {
      const pageId = String(entry.id || '');
      const owner = await facebookPageService.findPageOwner(pageId);
      if (!owner) {
        logger.debug(`Webhook for Page ${pageId} ignored: no connected user/token.`);
        continue;
      }

      const rule =
        (await AutoReplyRule.findOne({ pageId })) ||
        (await AutoReplyRule.create({ pageId, user: owner.user._id }).catch(() => new AutoReplyRule({ pageId })));
      const token = owner.pageAccessToken;

      for (const change of entry.changes || []) {
        await this._handleFeedChange({ pageId, token, rule, change, results });
      }
      for (const event of entry.messaging || []) {
        await this._handleMessagingEvent({ pageId, token, rule, event, results });
      }
    }

    return results;
  }

  async _handleFeedChange({ pageId, token, rule, change, results }) {
    const val = change?.value || {};
    if (change?.field !== 'feed' || val.item !== 'comment' || val.verb !== 'add') return;

    const commentId = val.comment_id;
    const fromId = String(val.from?.id || '');
    const fromName = val.from?.name || '';
    // Anti-loop: never answer the Page's own comments (including our auto replies)
    if (!commentId || !fromId || fromId === pageId) return;
    if (!(await this._claim(`comment:${commentId}`))) return;

    if (rule.commentReplyEnabled && rule.commentReplyText) {
      const r = await this._send(
        `${commentId}/comments`,
        token,
        { message: fillName(rule.commentReplyText, fromName) },
        pageId,
        'commentRepliesSent'
      );
      results.actions.push({ type: 'COMMENT_REPLY', commentId, success: r.success });
    }

    if (rule.privateReplyEnabled && rule.privateReplyText) {
      // Private Replies API: message the commenter in Messenger (one per comment, within 7 days)
      const r = await this._send(
        `${pageId}/messages`,
        token,
        { recipient: { comment_id: commentId }, message: { text: fillName(rule.privateReplyText, fromName) } },
        pageId,
        'privateRepliesSent'
      );
      results.actions.push({ type: 'PRIVATE_REPLY', commentId, success: r.success });
      if (r.success && r.data?.recipient_id) {
        // They already got a greeting from us, so don't send the welcome message again
        await this._markWelcomed(pageId, r.data.recipient_id);
      }
    }
  }

  async _markWelcomed(pageId, psid) {
    if (mongoose.connection.readyState !== 1) return;
    await MessengerContact.updateOne(
      { pageId, psid: String(psid) },
      { $setOnInsert: { welcomedAt: new Date() } },
      { upsert: true }
    ).catch(() => {});
  }

  /**
   * Returns true if this person has not been welcomed yet on this Page (and marks them).
   */
  async _claimWelcome(pageId, psid) {
    if (mongoose.connection.readyState !== 1) {
      return this._claim(`welcome:${pageId}:${psid}`);
    }
    try {
      const res = await MessengerContact.updateOne(
        { pageId, psid },
        { $setOnInsert: { welcomedAt: new Date() } },
        { upsert: true }
      );
      return Boolean(res.upsertedCount);
    } catch (err) {
      if (err.code === 11000) return false;
      throw err;
    }
  }

  async _handleMessagingEvent({ pageId, token, rule, event, results }) {
    const senderId = String(event?.sender?.id || '');
    const message = event?.message;
    const postback = event?.postback;

    // Anti-loop: ignore echoes of messages the Page itself sent, and delivery/read receipts
    if (!senderId || senderId === pageId || message?.is_echo) return;
    if (!message && !postback) return;

    const eventKey = message?.mid ? `msg:${message.mid}` : `pb:${pageId}:${senderId}:${event.timestamp}`;
    if (!(await this._claim(eventKey))) return;

    const isGetStarted = postback?.payload === facebookPageService.GET_STARTED_PAYLOAD;
    const send = (text, statField) =>
      this._send(
        `${pageId}/messages`,
        token,
        { recipient: { id: senderId }, messaging_type: 'RESPONSE', message: { text } },
        pageId,
        statField
      );

    // Welcome message: "Get Started" button or the first message from this person
    if (rule.welcomeMessageEnabled && rule.welcomeMessageText) {
      const firstContact = await this._claimWelcome(pageId, senderId);
      if (isGetStarted || firstContact) {
        const r = await send(rule.welcomeMessageText, 'welcomeMessagesSent');
        results.actions.push({ type: 'WELCOME_MESSAGE', senderId, success: r.success });
        return;
      }
    } else if (isGetStarted) {
      return;
    }

    if (message && rule.inboxReplyEnabled && rule.inboxReplyText) {
      const r = await send(rule.inboxReplyText, 'inboxRepliesSent');
      results.actions.push({ type: 'INBOX_REPLY', senderId, success: r.success });
    }
  }
}

module.exports = new AutoReplyService();
