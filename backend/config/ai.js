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
const isModelMissing = (err) =>
  !/429|RESOURCE_EXHAUSTED|quota/i.test(errText(err)) && /not found|\b404\b|is not supported|unknown model|invalid model|no longer available/i.test(errText(err));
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
      // Flash first; Lite is the fastest, so it ranks right after the full Flash models
      const score = (n) => (/flash/.test(n) ? 100 : 0) - (/lite/.test(n) ? 5 : 0) - (/pro/.test(n) ? 50 : 0) + parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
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

const isTimeout = (err) => /timed out/i.test(errText(err));

// Thinking models spend many seconds "thinking" before they write. Captions and short JSON do not
// need that, so ask for the lowest thinking level the model accepts: MINIMAL, then LOW, then none.
const thinkingStep = new Map(); // model -> index into its ladder after a rejection
const thinkingLadder = (model) => {
  if (String(process.env.GEMINI_FAST_THINKING || 'true') === 'false') return [null];
  if (/gemini-(3|4|5)/i.test(model)) return [{ thinkingLevel: 'MINIMAL' }, { thinkingLevel: 'LOW' }, null];
  if (/gemini-2\.5-pro/i.test(model)) return [{ thinkingBudget: 128 }, null];
  if (/gemini-2\.5/i.test(model)) return [{ thinkingBudget: 0 }, null];
  return [null];
};
const isConfigRejected = (err) => {
  const msg = errText(err);
  return /thinking/i.test(msg) || (/INVALID_ARGUMENT|\b400\b/.test(msg) && !isModelMissing(err));
};

// Backup models for a slow answer: Lite first (fastest), then Flash, newest first, Pro last
const backupOrder = (names) => {
  const score = (n) => (/lite/.test(n) ? 200 : 0) + (/flash/.test(n) ? 100 : 0) - (/pro/.test(n) ? 50 : 0) + parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  return [...names].sort((x, y) => score(y) - score(x));
};

// Models to use, in order. GEMINI_MODELS="gemini-3.8-flash,gemini-3.5-flash-lite" uses 3.8 first and
// moves to the next one when it is slow, busy or out of quota. Without it, GEMINI_MODEL is tried first.
const preferredModels = () => {
  const list = String(process.env.GEMINI_MODELS || '').split(',').map((m) => m.trim()).filter(Boolean);
  if (!list.length) return [activeModel];
  if (activeModel !== modelName && !list.includes(activeModel)) list.unshift(activeModel);
  return [...new Set(list)];
};

// A model that ran out of free quota is skipped until it can work again:
// a daily limit until Google's reset (midnight Pacific, about 08:00 UTC), otherwise one minute.
const cooldownUntil = new Map();
const isCoolingDown = (model) => (cooldownUntil.get(model) || 0) > Date.now();
const coolDown = (model, err) => {
  const msg = errText(err);
  let until = Date.now() + 60 * 1000;
  if (/per ?day|PerDay|daily/i.test(msg)) {
    const reset = new Date();
    reset.setUTCHours(8, 0, 0, 0);
    if (reset.getTime() <= Date.now()) reset.setUTCDate(reset.getUTCDate() + 1);
    until = reset.getTime();
  }
  cooldownUntil.set(model, until);
  logger.warn(`Gemini ${model} is out of quota; skipping it until ${new Date(until).toISOString()}.`);
};

/**
 * Call Gemini and return the text, racing a backup model when the main one is slow.
 * Google's answer time swings from 1s to 50s on the same model, so waiting on one call is not enough:
 * - The main model (GEMINI_MODEL) starts first.
 * - If it has not answered after hedgeMs (default 6s), or fails, a fast backup model starts too,
 *   and another after that. The first good answer wins.
 * - A model that does not exist is skipped, and the main model is switched for good.
 * Everything stays within totalMs.
 * @returns {Promise<string>} response text
 */
const generateText = async ({ contents, config = {}, timeoutMs = 20000, totalMs = 30000 }) => {
  if (!isAiConfigured()) throw new Error('GEMINI_API_KEY is not set');
  const hedgeMs = parseInt(process.env.GEMINI_HEDGE_MS || '6000', 10);
  const maxParallel = 3;
  const started = Date.now();
  const deadline = started + totalMs;

  const callOnce = async (model, thinkingConfig, budget) => {
    const finalConfig = thinkingConfig ? { ...config, thinkingConfig } : config;
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Gemini timed out after ${budget}ms`)), budget);
    });
    try {
      const t0 = Date.now();
      const response = await Promise.race([genAIClient.models.generateContent({ model, contents, config: finalConfig }), timeout]);
      logger.info(`Gemini ${model} answered in ${Date.now() - t0}ms`);
      const text = String(response?.text || '').trim();
      if (!text) throw new Error('Gemini returned an empty response');
      return text;
    } finally {
      clearTimeout(timer);
    }
  };

  // One model, stepping down its thinking level if the model rejects it
  const callModel = async (model) => {
    const ladder = thinkingLadder(model);
    for (;;) {
      const step = thinkingStep.get(model) || 0;
      const budget = Math.min(timeoutMs, deadline - Date.now());
      if (budget < 1500) throw new Error(`Gemini timed out after ${totalMs}ms`);
      try {
        return await callOnce(model, ladder[step], budget);
      } catch (err) {
        if (step < ladder.length - 1 && ladder[step] && isConfigRejected(err)) {
          thinkingStep.set(model, step + 1);
          logger.warn(`Gemini ${model} rejected ${JSON.stringify(ladder[step])}; trying the next setting.`);
          continue;
        }
        throw err;
      }
    }
  };

  return new Promise((resolve, reject) => {
    let settled = false;
    let running = 0;
    let launched = 0;
    let lastErr = null;
    let queue = null; // backup models, loaded on first need
    let hedgeTimer = null;
    const preferred = preferredModels();
    const mainModel = preferred.find((m) => !isCoolingDown(m)) || preferred[0];

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(hedgeTimer);
      fn(value);
    };

    // Order: GEMINI_MODELS as listed, then every other usable model (Lite first).
    // Models that just ran out of quota go to the back.
    const nextModel = async () => {
      if (launched === 0 && !isCoolingDown(mainModel)) return mainModel;
      if (!queue) {
        const rest = backupOrder((await listUsableModels()).filter((m) => !preferred.includes(m)));
        const all = [...preferred, ...rest].filter((m) => launched > 0 ? m !== mainModel : true);
        queue = [...all.filter((m) => !isCoolingDown(m)), ...all.filter(isCoolingDown)];
      }
      return queue.shift() || null;
    };

    const launch = async () => {
      if (settled || launched >= maxParallel || deadline - Date.now() < 1500) return false;
      const model = await nextModel();
      if (!model || settled) return false;
      launched += 1;
      running += 1;
      callModel(model)
        .then((text) => {
          if (model !== mainModel) logger.warn(`Gemini "${mainModel}" was slow or failed; answered with "${model}".`);
          finish(resolve, text);
        })
        .catch(async (err) => {
          running -= 1;
          lastErr = err;
          if (isQuota(err)) coolDown(model, err);
          logger.warn(`Gemini ${model} failed after ${Date.now() - started}ms: ${errText(err).slice(0, 160)}`);
          if (model === mainModel && isModelMissing(err)) {
            // Main model is gone: let the next caption skip it
            const best = backupOrder(await listUsableModels()).find((m) => m !== mainModel && !/lite/.test(m));
            if (best && activeModel === mainModel) {
              logger.warn(`Gemini model "${mainModel}" not available; using "${best}". Set GEMINI_MODEL=${best}.`);
              activeModel = best;
            }
          }
          // A key or request problem will not get better on another model
          const hopeless = !isBusy(err) && !isTimeout(err) && !isModelMissing(err) && !/empty/i.test(errText(err));
          if (hopeless) return finish(reject, err);
          // Replace a failed call right away; skip models that do not exist
          let ok = false;
          while (!ok && !settled) {
            ok = await launch();
            if (!ok) break;
          }
          if (!settled && running === 0) finish(reject, lastErr);
        });
      return true;
    };

    const scheduleHedge = () => {
      hedgeTimer = setTimeout(async () => {
        if (settled) return;
        const ok = await launch();
        if (ok) scheduleHedge();
      }, hedgeMs);
    };

    launch().then((ok) => {
      if (!ok) finish(reject, new Error('No Gemini model available'));
      else scheduleHedge();
    });
  });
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
