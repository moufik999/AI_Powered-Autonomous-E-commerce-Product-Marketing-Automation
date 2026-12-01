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
      sparse: true,
    },
    googleId: {
      type: String,
      sparse: true,
    },
    facebookUserAccessToken: {
      type: String,
      select: false,
    },
    facebookPages: [
      {
        pageId: { type: String, required: true },
        name: { type: String },
        category: { type: String },
        accessToken: { type: String, select: false },
        tasks: [{ type: String }],
      },
    ],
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

// Compare password method
userSchema.methods.comparePassword = async function (enteredPassword) {
  return bcrypt.compare(enteredPassword, this.password);
};

module.exports = mongoose.model('User', userSchema);
