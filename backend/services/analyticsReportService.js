/**
 * OmniMarket AI - AI performance report
 *
 * Compares the selected period (last 7 / 30 / 90 days) with the period of the
 * same length before it and asks Gemini to explain the difference in plain
 * language: what changed, why it probably changed, and what to do next.
 * Falls back to a rule-based report when Gemini is not configured or fails,
 * so the dashboard always shows something.
 */

const aiConfig = require('../config/ai');
const analyticsService = require('./analyticsService');
const logger = require('../utils/logger');

const AI_TIMEOUT_MS = 15000;
const CACHE_TTL_MS = 30 * 60 * 1000;
const cache = new Map(); // key -> { at, report }

const LANGS = { en: 'English', bn: 'Bangla (Bengali script)' };
const METRICS = [
  ['posts', 'Posts published'],
  ['reactions', 'Reactions'],
  ['comments', 'Comments'],
  ['shares', 'Shares'],
  ['engagement', 'Total engagement'],
  ['avgEngagement', 'Engagement per post']
];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pct = (now = 0, before = 0) => {
  if (!before) return now ? 100 : 0;
  return Math.round(((now - before) / before) * 1000) / 10;
};

const verdictOf = (now, before) => {
  const c = pct(now, before);
  if (c > 5) return 'better';
  if (c < -5) return 'worse';
  return 'same';
};

const buildFacts = (ov) => {
  const t = ov.totals || {};
  const p = ov.previousTotals || {};
  return {
    days: ov.range,
    metrics: METRICS.map(([key, label]) => ({
      metric: label,
      previousPeriod: p[key] || 0,
      currentPeriod: t[key] || 0,
      changePercent: pct(t[key], p[key])
    })),
    categoriesNow: (ov.categories || []).map((c) => ({ category: c.category, posts: c.posts, engagement: c.engagement })),
    categoriesBefore: (ov.previousCategories || []).map((c) => ({ category: c.category, posts: c.posts, engagement: c.engagement })),
    topPostsNow: (ov.topPosts || []).slice(0, 3).map((x) => ({
      product: x.productName || '(untitled)',
      category: x.category || '',
      reactions: x.reactionsCount,
      comments: x.commentsCount,
      shares: x.sharesCount
    })),
    bestPostingTime: ov.bestSlot
      ? { weekday: DAY_NAMES[ov.bestSlot.day], hour: ov.bestSlot.hour, avgEngagement: ov.bestSlot.avgEngagement }
      : null
  };
};

const ruleReport = (facts, lang) => {
  const by = Object.fromEntries(facts.metrics.map((m) => [m.metric, m]));
  const eng = by['Total engagement'];
  const verdict = verdictOf(eng.currentPeriod, eng.previousPeriod);
  const d = facts.days;
  const bn = lang === 'bn';
  const headline = bn
    ? verdict === 'better'
      ? `আগের ${d} দিনের চেয়ে পেজ ভালো করছে, মোট এনগেজমেন্ট ${Math.abs(eng.changePercent)}% বেড়েছে।`
      : verdict === 'worse'
        ? `আগের ${d} দিনের চেয়ে পেজ খারাপ করছে, মোট এনগেজমেন্ট ${Math.abs(eng.changePercent)}% কমেছে।`
        : `আগের ${d} দিনের মতোই আছে।`
    : verdict === 'better'
      ? `Your Page is doing better than the ${d} days before: total engagement is up ${Math.abs(eng.changePercent)}%.`
      : verdict === 'worse'
        ? `Your Page is doing worse than the ${d} days before: total engagement is down ${Math.abs(eng.changePercent)}%.`
        : `Your Page is performing about the same as the ${d} days before.`;
  const highlights = facts.metrics
    .filter((m) => m.metric !== 'Total engagement')
    .map((m) => (bn
      ? `${m.metric}: আগে ${m.previousPeriod}, এখন ${m.currentPeriod} (${m.changePercent > 0 ? '+' : ''}${m.changePercent}%)`
      : `${m.metric}: ${m.previousPeriod} before, ${m.currentPeriod} now (${m.changePercent > 0 ? '+' : ''}${m.changePercent}%)`));
  const suggestions = [];
  if (facts.bestPostingTime) {
    const { weekday, hour } = facts.bestPostingTime;
    const time = `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'AM' : 'PM'}`;
    suggestions.push(bn
      ? `${weekday} ${time}-এর দিকে পোস্ট করলে সবচেয়ে বেশি রেসপন্স আসে।`
      : `Posts around ${weekday} ${time} get the most response. Schedule more posts then.`);
  }
  if (by['Posts published'].currentPeriod < by['Posts published'].previousPeriod) {
    suggestions.push(bn ? 'আগের চেয়ে কম পোস্ট হয়েছে, নিয়মিত পোস্ট করুন।' : 'You posted less than before. Post more regularly.');
  }
  return { verdict, headline, summary: '', highlights, suggestions };
};

const buildPrompt = (facts, lang) => `You are a social media analyst for a small e-commerce business that sells on a Facebook Page.
Compare the last ${facts.days} days ("now") with the ${facts.days} days before it ("before") using ONLY the data below, and write a short report the shop owner can understand in 20 seconds.

DATA (JSON):
${JSON.stringify(facts, null, 2)}

Rules:
- Write in ${LANGS[lang]}. Keep numbers as digits.
- Be specific: quote the before and now numbers and the % change for the metrics that matter.
- Explain the most likely reasons using the data (number of posts, categories, top posts, posting time). Do not invent data that is not given.
- If there is little or no data, say so honestly and suggest how to get started.
- No emoji, no markdown.

Return ONLY a JSON object with this exact shape:
{
  "verdict": "better" | "worse" | "same",
  "headline": "one sentence: is the Page doing better or worse than before, and by how much",
  "summary": "2-3 sentences explaining what changed and why",
  "highlights": ["3-5 short bullet points comparing before vs now"],
  "suggestions": ["2-3 short, concrete actions for the next ${facts.days} days"]
}`;

const parseJson = (text) => {
  const cleaned = String(text || '').replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end < 0) throw new Error('No JSON in AI response');
  return JSON.parse(cleaned.slice(start, end + 1));
};

const asList = (v, max) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, max) : []);

const askGemini = async (facts, lang) => {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Gemini report timed out after ${AI_TIMEOUT_MS}ms`)), AI_TIMEOUT_MS);
  });
  try {
    const response = await Promise.race([
      aiConfig.genAIClient.models.generateContent({
        model: aiConfig.modelName,
        contents: buildPrompt(facts, lang),
        config: { temperature: 0.4, maxOutputTokens: 1500, responseMimeType: 'application/json' }
      }),
      timeout
    ]);
    const data = parseJson(response?.text);
    const verdict = ['better', 'worse', 'same'].includes(data.verdict) ? data.verdict : null;
    if (!data.headline) throw new Error('AI report has no headline');
    return {
      verdict,
      headline: String(data.headline).trim(),
      summary: String(data.summary || '').trim(),
      highlights: asList(data.highlights, 6),
      suggestions: asList(data.suggestions, 4)
    };
  } finally {
    clearTimeout(timer);
  }
};

class AnalyticsReportService {
  async periodReport(user, { pageId = '', days = 30, tz = 0, lang = 'en', fresh = false } = {}) {
    const language = LANGS[lang] ? lang : 'en';
    const ov = await analyticsService.overview(user, { pageId, days, tz });
    const facts = buildFacts(ov);
    const eng = facts.metrics.find((m) => m.metric === 'Total engagement');

    const key = `${user._id}|${pageId}|${ov.range}|${language}`;
    const factsSig = JSON.stringify(facts);
    const hit = cache.get(key);
    if (!fresh && hit && hit.sig === factsSig && Date.now() - hit.at < CACHE_TTL_MS) return hit.report;

    let body;
    let source = 'rules';
    let aiError = null;
    if (aiConfig.isAiConfigured() && aiConfig.genAIClient) {
      try {
        body = await askGemini(facts, language);
        source = 'ai';
      } catch (err) {
        aiError = err.message;
        logger.warn(`AI period report failed, using rule-based report: ${err.message}`);
      }
    }
    if (!body) body = ruleReport(facts, language);

    const report = {
      source,
      aiError: source === 'ai' ? null : aiError || (aiConfig.isAiConfigured() ? null : 'GEMINI_API_KEY is not configured'),
      language,
      days: ov.range,
      verdict: body.verdict || verdictOf(eng.currentPeriod, eng.previousPeriod),
      headline: body.headline,
      summary: body.summary,
      highlights: body.highlights,
      suggestions: body.suggestions,
      metrics: facts.metrics,
      generatedAt: new Date()
    };
    if (source === 'ai') cache.set(key, { at: Date.now(), sig: factsSig, report });
    return report;
  }
}

module.exports = new AnalyticsReportService();
