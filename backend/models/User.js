/**
 * OmniMarket AI - User Model
 * Authentication and Role-Based Access (Merchant / Admin)
 */

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address'],
    },
    password: {
      type: String,
      required: [
        function () {
          return this.isNew && (this.authProvider || 'local') === 'local';
        },
        'Password is required',
      ],
      minlength: [8, 'Password must be at least 8 characters long'],
      select: false,
    },
    name: {
      type: String,
      trim: true,
    },
    avatar: {
      type: String,
    },
    authProvider: {
      type: String,
      enum: ['local', 'facebook', 'google'],
      default: 'local',
    },
    facebookId: {
      type: String,
      index: true,
    },
    googleId: {
      type: String,
      sparse: true,
    },
    // Encrypted at rest (AES-256-GCM, see utils/tokenCrypto.js). Never selected by default.
    facebookUserAccessToken: {
      type: String,
      select: false,
    },
    facebookTokenExpiresAt: {
      type: Date,
      default: null,
    },
    facebookGrantedScopes: [{ type: String }],
    facebookPages: [
      {
        _id: false,
        pageId: { type: String, required: true },
        name: { type: String },
        category: { type: String },
        picture: { type: String },
        // Encrypted Page Access Token (AES-256-GCM)
        accessToken: { type: String, select: false },
        tasks: [{ type: String }],
        // Webhook subscription (feed + messages) for auto replies
        webhookSubscribed: { type: Boolean, default: false },
        webhookError: { type: String, default: '' },
      },
    ],
    selectedFacebookPageId: {
      type: String,
      default: null,
    },
    facebookConnectedAt: {
      type: Date,
      default: null,
    },
    // Last Connection Health result (token, permissions, API usage), reused for a few minutes
    // so the sidebar reminder does not spend Graph API calls on every page change
    facebookHealthCache: {
      type: mongoose.Schema.Types.Mixed,
      select: false,
      default: null,
    },
    // One-time nonce for the short-lived OAuth exchange code (prevents code replay)
    oauthExchangeNonce: {
      type: String,
      select: false,
    },
    role: {
      type: String,
      enum: ['Merchant', 'Admin'],
      default: 'Merchant',
    },
  },
  { timestamps: true }
);

// Hash password before saving
userSchema.pre('save', async function (next) {
  if (!this.isModified('password') || !this.password) return next();
  try {
    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (err) {
    next(err);
  }
});

/**
 * Public (token-free) view of the user's Facebook pages
 */
userSchema.methods.getPublicFacebookPages = function () {
  return (this.facebookPages || []).map((p) => ({
    pageId: p.pageId,
    name: p.name || '',
    category: p.category || '',
    picture: p.picture || '',
    tasks: p.tasks || [],
    canPost: !p.tasks || p.tasks.length === 0 || p.tasks.includes('CREATE_CONTENT'),
    webhookSubscribed: Boolean(p.webhookSubscribed),
    webhookError: p.webhookError || '',
    isSelected: p.pageId === this.selectedFacebookPageId,
  }));
};

// Compare password method
userSchema.methods.comparePassword = async function (enteredPassword) {
  return bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
