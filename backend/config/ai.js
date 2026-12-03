/**
 * OmniMarket AI - Google Gemini AI Configuration
 * Uses official @google/genai SDK
 */

require('dotenv').config();
const { GoogleGenAI } = require('@google/genai');
const logger = require('../utils/logger');

const apiKey = process.env.GEMINI_API_KEY;
const modelName = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

let genAIClient = null;

if (apiKey && apiKey !== 'your_gemini_api_key_here') {
  try {
    genAIClient = new GoogleGenAI({ apiKey });
    logger.info(`Gemini AI Client initialized successfully (Model: ${modelName})`);
  } catch (err) {
    logger.error('Failed to initialize Google GenAI client:', err.message);
  }
} else {
  logger.warn('GEMINI_API_KEY is not configured. AI fallback templates will be used.');
}

const isAiConfigured = () => Boolean(genAIClient && process.env.GEMINI_API_KEY);

// Model actually in use. Starts as GEMINI_MODEL; switches once if Google says that model does not exist.
let activeModel = modelName;
let modelListPromise = null; // cached list of usable models, looked up once

const errText = (err) => String(err?.message || err || '');
const isModelMissing = (err) => /not found|404|is not supported|unknown model|invalid model/i.test(errText(err));
// Google side overloaded or rate limited: another try, or another model, usually works
const isBusy = (err) => /503|UNAVAILABLE|overloaded|high demand|try again later|500|INTERNAL|429|RESOURCE_EXHAUSTED|rate limit/i.test(errText(err));
const isQuota = (err) => /429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(errText(err));

// Usable Gemini text models on this key, best first (Flash before Pro, newer first, Lite last)
const listUsableModels = () => {
  if (!modelListPromise) {
    modelListPromise = (async () => {
      const names = [];
      const pager = await genAIClient.models.list({ config: { pageSize: 100 } });
      for await (const m of pager) {
        const name = String(m.name || '').replace(/^models\//, '');
        const actions = m.supportedActions || [];
        if (actions.length && !actions.includes('generateContent')) continue;
        if (!/gemini/i.test(name) || /image|tts|audio|live|embedding|vision|exp|preview|learnlm|thinking/i.test(name)) continue;
        names.push(name);
      }
      const score = (n) => (/flash/.test(n) ? 100 : 0) - (/lite/.test(n) ? 20 : 0) + parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
      return names.sort((x, y) => score(y) - score(x));
    })().catch((err) => {
      logger.warn(`Could not list Gemini models: ${err.message}`);
      modelListPromise = null;
      return [];
    });
  }
  return modelListPromise;
};

// Short, key-free reason that can be shown in the app
const describeAiError = (err) => {
  const msg = errText(err);
  if (!isAiConfigured()) return 'GEMINI_API_KEY is not set on the server.';
  if (/timed out/i.test(msg)) return 'Gemini took too long to answer.';
  if (/api key not valid|API_KEY_INVALID|PERMISSION_DENIED|\b401\b|\b403\b/i.test(msg)) return 'The Gemini API key on the server is not valid.';
  if (isQuota(msg)) return 'Gemini free limit reached for now. Try again in a minute.';
  if (isBusy(msg)) return 'Google Gemini is overloaded right now. Try Regenerate Caption in a minute.';
  if (isModelMissing(msg)) return `Gemini model "${activeModel}" was not found. Set GEMINI_MODEL on the server.`;
  if (/empty/i.test(msg)) return 'Gemini returned an empty answer.';
  return `Gemini error: ${msg.replace(/key=[^&\s]+/gi, 'key=***').slice(0, 140)}`;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Call Gemini with a timeout.
 * - Model missing: switch for good to the best available model.
 * - Model busy (503) or rate limited: retry once, then try up to two other models.
 * The whole thing stays within totalMs.
 * @returns {Promise<string>} response text
 */
const generateText = async ({ contents, config = {}, timeoutMs = 20000, totalMs = 45000 }) => {
  if (!isAiConfigured()) throw new Error('GEMINI_API_KEY is not set');
  const deadline = Date.now() + totalMs;

  const callOnce = async (model) => {
    const budget = Math.min(timeoutMs, deadline - Date.now());
    if (budget < 1500) throw new Error(`Gemini timed out after ${totalMs}ms`);
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Gemini timed out after ${budget}ms`)), budget);
    });
    try {
      const response = await Promise.race([genAIClient.models.generateContent({ model, contents, config }), timeout]);
      const text = String(response?.text || '').trim();
      if (!text) throw new Error('Gemini returned an empty response');
      return text;
    } finally {
      clearTimeout(timer);
    }
  };

  let lastErr;
  try {
    return await callOnce(activeModel);
  } catch (err) {
    lastErr = err;
  }

  if (isModelMissing(lastErr)) {
    const failed = activeModel;
    const best = (await listUsableModels()).find((m) => m !== failed);
    if (!best) throw lastErr;
    if (activeModel === failed) {
      logger.warn(`Gemini model "${failed}" not available; using "${best}". Set GEMINI_MODEL=${best} to skip this lookup.`);
      activeModel = best;
    }
    return callOnce(activeModel);
  }

  if (!isBusy(lastErr)) throw lastErr;

  const tried = new Set([activeModel]);
  // Same model once more after a short pause (not for quota errors, which will not clear in a second)
  if (!isQuota(lastErr)) {
    await sleep(1200);
    try {
      return await callOnce(activeModel);
    } catch (err) {
      lastErr = err;
      if (!isBusy(err)) throw err;
    }
  }

  // Then other models on the same key
  const others = (await listUsableModels()).filter((m) => !tried.has(m)).slice(0, 2);
  for (const model of others) {
    try {
      const text = await callOnce(model);
      logger.warn(`Gemini "${activeModel}" was busy; answered with "${model}".`);
      return text;
    } catch (err) {
      lastErr = err;
      if (!isBusy(err) && !isModelMissing(err)) break;
    }
  }
  throw lastErr;
};

module.exports = {
  genAIClient,
  get modelName() {
    return activeModel;
  },
  isAiConfigured,
  generateText,
  describeAiError,
  temperature: parseFloat(process.env.GEMINI_TEMPERATURE || '0.7'),
  maxOutputTokens: parseInt(process.env.GEMINI_MAX_TOKENS || '1024', 10)
};
