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
let modelLookup = null; // shared promise so parallel calls look up only once

const isModelMissing = (err) => /not found|404|is not supported|unknown model|invalid model/i.test(String(err?.message || ''));

// Pick a current Flash text model from the account's model list
const findAvailableModel = async () => {
  const names = [];
  const pager = await genAIClient.models.list({ config: { pageSize: 100 } });
  for await (const m of pager) {
    const name = String(m.name || '').replace(/^models\//, '');
    const actions = m.supportedActions || [];
    if (actions.length && !actions.includes('generateContent')) continue;
    if (!/gemini/i.test(name) || /image|tts|audio|live|embedding|vision|exp|preview|learnlm/i.test(name)) continue;
    names.push(name);
  }
  const score = (n) => (/flash/.test(n) ? 100 : 0) - (/lite/.test(n) ? 20 : 0) + parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  names.sort((a, b) => score(b) - score(a));
  return names[0] || null;
};

// Short, key-free reason that can be shown in the app
const describeAiError = (err) => {
  const msg = String(err?.message || err || '');
  if (!isAiConfigured()) return 'GEMINI_API_KEY is not set on the server.';
  if (/timed out/i.test(msg)) return 'Gemini took too long to answer.';
  if (/api key not valid|API_KEY_INVALID|permission|403|401/i.test(msg)) return 'The Gemini API key on the server is not valid.';
  if (/quota|429|RESOURCE_EXHAUSTED|rate/i.test(msg)) return 'Gemini free limit reached for now. Try again in a minute.';
  if (isModelMissing(msg)) return `Gemini model "${activeModel}" was not found. Set GEMINI_MODEL on the server.`;
  if (/empty/i.test(msg)) return 'Gemini returned an empty answer.';
  return `Gemini error: ${msg.replace(/key=[^&\s]+/gi, 'key=***').slice(0, 140)}`;
};

/**
 * Call Gemini with a timeout. If the configured model does not exist, look up a working one once and retry.
 * @returns {Promise<string>} response text
 */
const generateText = async ({ contents, config = {}, timeoutMs = 20000 }) => {
  if (!isAiConfigured()) throw new Error('GEMINI_API_KEY is not set');

  const callOnce = async (model) => {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Gemini timed out after ${timeoutMs}ms`)), timeoutMs);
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

  try {
    return await callOnce(activeModel);
  } catch (err) {
    if (!isModelMissing(err)) throw err;
    const failedModel = activeModel;
    if (!modelLookup) {
      modelLookup = findAvailableModel()
        .then((replacement) => {
          if (replacement && replacement !== failedModel) {
            logger.warn(`Gemini model "${failedModel}" not available; using "${replacement}". Set GEMINI_MODEL=${replacement} to skip this lookup.`);
            activeModel = replacement;
          }
        })
        .catch(() => null);
    }
    await modelLookup;
    if (activeModel === failedModel) throw err;
    return callOnce(activeModel);
  }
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
