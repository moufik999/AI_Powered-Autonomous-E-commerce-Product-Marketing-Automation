const mongoose = require('mongoose');

const postSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      default: '',
      index: true
    },
    userEmail: {
      type: String,
      required: [true, 'userEmail is required'],
      trim: true,
      index: true
    },
    productName: {
      type: String,
      required: [true, 'productName is required'],
      trim: true
    },
    category: {
      type: String,
      default: '',
      trim: true
    },
    productDetails: {
      type: String,
      default: '',
      trim: true
    },
    price: {
      type: mongoose.Schema.Types.Mixed,
      default: ''
    },
    discount: {
      type: mongoose.Schema.Types.Mixed,
      default: ''
    },
    generatedCaption: {
      type: String,
      required: [true, 'generatedCaption is required']
    },
    photocardUrl: {
      type: String,
      default: ''
    },
    // Extra product photos posted together with the photocard as one multi-photo post
    extraImageUrls: {
      type: [String],
      default: []
    },
    facebookPostId: {
      type: String,
      default: ''
    },
    facebookPageId: {
      type: String,
      default: ''
    },
    reactionsCount: {
      type: Number,
      default: 0
    },
    likesCount: {
      type: Number,
      default: 0
    },
    commentsCount: {
      type: Number,
      default: 0
    },
    repliesCount: {
      type: Number,
      default: 0
    },
    sharesCount: {
      type: Number,
      default: 0
    },
    // Post insights (views = Meta's replacement for impressions; needs read_insights)
    viewsCount: {
      type: Number,
      default: 0
    },
    reachCount: {
      type: Number,
      default: 0
    },
    clicksCount: {
      type: Number,
      default: 0
    },
    // Low-engagement repost suggestions
    lastRepostedAt: {
      type: Date,
      default: null
    },
    repostDismissedAt: {
      type: Date,
      default: null
    },
    insightsSyncedAt: {
      type: Date,
      default: null
    },
    // Publishing lifecycle. Older records have no status (treated as drafts/published by facebookPostId).
    status: {
      type: String,
      enum: ['draft', 'scheduled', 'publishing', 'published', 'failed', 'cancelled'],
      default: 'draft',
      index: true
    },
    scheduledAt: {
      type: Date,
      default: null,
      index: true
    },
    publishedAt: {
      type: Date,
      default: null
    },
    // 'facebook' = handed to Facebook's own scheduler (scheduled_publish_time);
    // 'server'   = published by our cron/worker when scheduledAt is reached
    scheduleMode: {
      type: String,
      enum: ['server', 'facebook', ''],
      default: ''
    },
    // Facebook object id of a natively scheduled (unpublished) post, used to edit/cancel it
    facebookScheduledObjectId: {
      type: String,
      default: ''
    },
    facebookPageName: {
      type: String,
      default: ''
    },
    publishAttempts: {
      type: Number,
      default: 0
    },
    publishError: {
      type: String,
      default: ''
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }
  },
  {
    timestamps: true
  }
);

postSchema.index({ userEmail: 1, createdAt: -1 });
postSchema.index({ status: 1, scheduledAt: 1 });

module.exports = mongoose.model('Post', postSchema);
