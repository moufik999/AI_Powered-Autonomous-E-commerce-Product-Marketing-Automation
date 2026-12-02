/**
 * OmniMarket AI - AutoReplyRule Model (one document per Facebook Page)
 * Each connected Page has its own automation settings, owned by the user who connected it:
 *  - Public comment reply (reply under the comment)
 *  - Private reply (Messenger message to the person who commented)
 *  - Messenger welcome message (Get Started / first message)
 *  - Messenger auto reply (later inbox messages)
 */

const mongoose = require('mongoose');

const DEFAULT_TEXTS = {
  commentReplyText: 'ধন্যবাদ আপনার কমেন্টের জন্য! বিস্তারিত জানতে অনুগ্রহ করে আপনার ইনবক্স চেক করুন।',
  privateReplyText:
    'আসসালামু আলাইকুম! আমাদের পেজে স্বাগতম। আপনার আগ্রহের জন্য ধন্যবাদ, আমাদের সাথেই থাকবেন। কীভাবে আপনাকে সাহায্য করতে পারি?',
  welcomeMessageText:
    'আসসালামু আলাইকুম! আমাদের পেজে আপনাকে স্বাগতম। আমাদের সাথেই থাকবেন, যেকোনো প্রয়োজনে এখানে মেসেজ করুন।',
  inboxReplyText: 'ধন্যবাদ আপনার মেসেজের জন্য! আমাদের টিম খুব শীঘ্রই আপনার সাথে যোগাযোগ করবে।'
};

const autoReplyRuleSchema = new mongoose.Schema(
  {
    pageId: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
      default: null
    },
    commentReplyEnabled: { type: Boolean, default: true },
    commentReplyText: { type: String, default: DEFAULT_TEXTS.commentReplyText, trim: true },
    privateReplyEnabled: { type: Boolean, default: true },
    privateReplyText: { type: String, default: DEFAULT_TEXTS.privateReplyText, trim: true },
    welcomeMessageEnabled: { type: Boolean, default: true },
    welcomeMessageText: { type: String, default: DEFAULT_TEXTS.welcomeMessageText, trim: true },
    // Reply to every later Messenger message (off by default to avoid spamming conversations)
    inboxReplyEnabled: { type: Boolean, default: false },
    inboxReplyText: { type: String, default: DEFAULT_TEXTS.inboxReplyText, trim: true },
    stats: {
      commentRepliesSent: { type: Number, default: 0 },
      privateRepliesSent: { type: Number, default: 0 },
      welcomeMessagesSent: { type: Number, default: 0 },
      inboxRepliesSent: { type: Number, default: 0 },
      lastEventAt: { type: Date, default: null },
      lastError: { type: String, default: '' }
    }
  },
  { timestamps: true }
);

autoReplyRuleSchema.statics.DEFAULT_TEXTS = DEFAULT_TEXTS;

module.exports = mongoose.model('AutoReplyRule', autoReplyRuleSchema);
