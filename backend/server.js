/**
 * OmniMarket AI - Server Startup & Lifecycle Management
 * Handles environment loading, DNS resolution, database connection, and HTTP listening.
 */

const dns = require('dns');
const path = require('path');

// 1. Load Environment Variables
require('dotenv').config({ path: path.join(__dirname, '.env') });

// 2. DNS Resolution Fix for MongoDB SRV on local Windows dev only
if (process.platform === 'win32' && !process.env.VERCEL && process.env.NODE_ENV !== 'production') {
  try {
    dns.setServers(['8.8.8.8', '8.8.4.4']);
  } catch (dnsErr) {
    console.warn('DNS server override warning:', dnsErr.message);
  }
}

const app = require('./app');
const connectDB = require('./config/db');
const productService = require('./services/productService');
const templateService = require('./services/templateService');
const scheduledPostService = require('./services/scheduledPostService');
const logger = require('./utils/logger');

const PORT = process.env.PORT || 5000;

// 3. Initialize Database and Start Server for standalone long-running host
const startServer = async () => {
  try {
    // Connect to MongoDB Atlas
    await connectDB();

    // Auto-seed default products for RAG if empty
    await productService.seedDefaultProducts();

    // Auto-seed default category templates for Photocard generator
    await templateService.ensureTemplatesSeeded();

    // Start HTTP Server
    const server = app.listen(PORT, () => {
      logger.info(`==================================================`);
      logger.info(`⚡ Backend Server running successfully`);
      logger.info(`🌐 URL: http://localhost:${PORT}`);
      logger.info(`🩺 Health Check: http://localhost:${PORT}/health`);
      logger.info(`🛡️ Environment: ${process.env.NODE_ENV || 'development'}`);
      logger.info(`==================================================`);
    });

    // Scheduled-post worker: checks the database every minute and publishes due posts.
    // (On Vercel this file doesn't run; the /api/cron/publish-scheduled endpoint is used instead.)
    let schedulerTimer = null;
    if (String(process.env.ENABLE_LOCAL_SCHEDULER || 'true').toLowerCase() !== 'false') {
      const intervalMs = Math.max(15000, Number(process.env.SCHEDULER_INTERVAL_MS) || 60000);
      let running = false;
      schedulerTimer = setInterval(async () => {
        if (running) return;
        running = true;
        try {
          await scheduledPostService.processDuePosts({ limit: 20 });
        } catch (err) {
          logger.warn(`[Scheduler] Worker tick failed: ${err.message}`);
        } finally {
          running = false;
        }
      }, intervalMs);
      logger.info(`🗓️ Scheduled-post worker running every ${Math.round(intervalMs / 1000)}s`);
    }

    // Graceful Shutdown Handlers
    const shutdown = (signal) => {
      logger.info(`${signal} received. Initiating graceful shutdown...`);
      if (schedulerTimer) clearInterval(schedulerTimer);
      server.close(() => {
        logger.info('HTTP server closed.');
        process.exit(0);
      });

      // Force close after 10s timeout
      setTimeout(() => {
        logger.error('Could not close connections in time, forcefully shutting down');
        process.exit(1);
      }, 10000);
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

    process.on('unhandledRejection', (reason, promise) => {
      logger.error('Unhandled Promise Rejection at:', promise, 'reason:', reason);
    });

    return server;
  } catch (error) {
    logger.error('Server Initialization Failed:', error.message);
    process.exit(1);
  }
};

// Start the server when running in non-serverless mode
if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
  startServer();
}

module.exports = app;
