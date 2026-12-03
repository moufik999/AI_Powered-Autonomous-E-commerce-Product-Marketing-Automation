/**
 * Vercel Serverless Function Entrypoint
 * Routes incoming HTTP requests to Express application
 */

require('../config/fonts');
const app = require('../app');

module.exports = app;
