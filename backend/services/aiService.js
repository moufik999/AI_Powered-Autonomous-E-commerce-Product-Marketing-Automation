/**
 * OmniMarket AI - Caption Generation Service
 * Google Gemini writes a fresh caption for each product, in the chosen language and tone.
 * Every request also picks a different caption structure, so two products never share one template.
 * If Gemini is unreachable, a varied local writer is used and the response says so.
 */

require('dotenv').config();
const aiConfig = require('../config/ai');
const logger = require('../utils/logger');
const { normalizePricing, formatMoney } = require('../utils/pricing');

const CAPTION_TIMEOUT_MS = parseInt(process.env.GEMINI_CAPTION_TIMEOUT_MS || '20000', 10);

const LANGUAGES = {
  bn: {
    label: 'Bangla',
    rule: 'Write the whole caption in natural, everyday Bangla using Bengali script (the way Bangladeshi Facebook shops write). Product names and brand names may stay in English. Use the Bengali-digit prices exactly as written in PRICE.'
  },
  en: {
    label: 'English',
    rule: 'Write the whole caption in simple, natural English that a Bangladeshi customer understands easily.'
  },
  banglish: {
    label: 'Banglish',
    rule: 'Write the whole caption in Banglish: Bangla language typed in English letters (for example "Ekhon order korun", "dam ekdom kom"). Do not use Bengali script. Use the "Tk" prices exactly as written in PRICE.'
  }
};

const TONES = {
  friendly: 'Friendly and warm, like a trusted local shop talking to a regular customer.',
  professional: 'Professional and clear, confident and factual, no hype.',
  offer: 'Urgent sale energy: the deal is the star, create a real reason to order today without lying about stock.',
  premium: 'Premium and calm: elegant short sentences, focus on quality and the feeling of owning it.',
  fun: 'Playful and fun: light humour, casual wording, still clear about what is being sold.'
};

// Different shapes for the caption. One is picked per request so captions do not look alike.
const STRUCTURES = [
  {
    id: 'problem',
    brief: 'Open with a short, relatable everyday problem that this specific product solves. Then show how the product fixes it in 2-3 short lines. Then price/offer, then a clear call to action.'
  },
  {
    id: 'question',
    brief: 'Open with one direct question to the reader about their need or habit. Answer it with the product. Give 2-3 concrete benefits in one flowing paragraph (no bullet list). Then price/offer and call to action.'
  },
  {
    id: 'scene',
    brief: 'Open with a tiny scene (one or two sentences) of a real moment where someone uses this product. Then name the product and why it fits that moment. Then price/offer and call to action.'
  },
  {
    id: 'spotlight',
    brief: 'One strong opening line about the product. Then 3 short benefit lines, each starting with a different fitting emoji and each about a different concrete benefit of THIS product. Then price/offer and call to action.'
  },
  {
    id: 'short',
    brief: 'Very short and punchy: at most 4 short lines in total plus hashtags. Product, the main benefit, price/offer, call to action.'
  },
  {
    id: 'offer_first',
    needsOffer: true,
    brief: 'Lead with the deal in the first line (the savings or percentage). Then why this product is worth it in 2 short lines. Then regular vs offer price and a call to action that invites people to message or comment.'
  },
  {
    id: 'gift',
    brief: 'Angle it as a great pick for themselves or as a gift for someone close (only if that makes sense for this product; otherwise use a "daily life upgrade" angle). Short paragraph, then price/offer, then call to action.'
  }
];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

class AiService {
  _pickStructure({ hasOffer, avoid }) {
    const options = STRUCTURES.filter((s) => (!s.needsOffer || hasOffer) && s.id !== avoid);
    return pick(options);
  }

  _priceFacts(pricing, language) {
    if (pricing.price === null) {
      return 'No price was given. Do NOT mention any price or amount. Ask people to message the Page for the price instead.';
    }
    if (pricing.offerPrice === null) {
      return `Price: ${formatMoney(pricing.price, language)}. No discount. Do not invent a discount.`;
    }
    return [
      `Regular price: ${formatMoney(pricing.price, language)}`,
      `Offer price: ${formatMoney(pricing.offerPrice, language)}`,
      `Customer saves: ${formatMoney(pricing.savings, language)} (${pricing.discountPercent}% off)`,
      'Show both prices clearly. Use these numbers exactly; do not calculate new ones.'
    ].join('\n');
  }

  /**
   * @param {Object} options
   * @param {string} options.productName
   * @param {string} options.category
   * @param {string} [options.price]
   * @param {string} [options.discount]
   * @param {string} [options.details]
   * @param {'bn'|'en'|'banglish'} [options.language='en']
   * @param {string} [options.tone='friendly'] - key of TONES
   * @param {string} [options.storeName] - the user's Facebook Page name
   * @param {string} [options.previousCaption] - caption to move away from (Regenerate / Repost)
   * @param {'regenerate'|'repost'} [options.mode]
   */
  async generateMarketingPost({
    productName = '',
    category = '',
    price = '',
    discount = '',
    details = '',
    prompt = '',
    platform = 'Facebook',
    language = 'en',
    tone = 'friendly',
    storeName = '',
    previousCaption = '',
    previousStructure = '',
    mode = ''
  }) {
    const name = String(productName || prompt || '').trim();
    if (!name) {
      const error = new Error('Product Name is required to generate a marketing post.');
      error.statusCode = 400;
      throw error;
    }

    const lang = LANGUAGES[language] ? language : 'en';
    const toneKey = TONES[tone] ? tone : 'friendly';
    const pricing = normalizePricing(price, discount);
    const hasOffer = pricing.offerPrice !== null;
    const structure = this._pickStructure({ hasOffer, avoid: previousStructure });

    const input = {
      productName: name,
      category: String(category || '').trim() || 'General',
      details: String(details || (productName ? '' : prompt) || '').trim(),
      pricing,
      language: lang,
      tone: toneKey,
      structure,
      platform,
      storeName: String(storeName || '').trim(),
      previousCaption: String(previousCaption || '').slice(0, 1500),
      mode: previousCaption ? (mode === 'repost' ? 'repost' : 'regenerate') : ''
    };

    const meta = {
      platform,
      language: lang,
      tone: toneKey,
      structure: structure.id,
      pricingWarnings: Object.values(pricing.errors)
    };

    if (aiConfig.isAiConfigured() && aiConfig.genAIClient) {
      try {
        const caption = await this._generateWithGemini(input);
        if (caption && caption.length > 20) {
          return { success: true, caption, provider: 'Google Gemini AI', model: aiConfig.modelName, aiUsed: true, ...meta };
        }
        logger.warn('Gemini returned an empty or very short caption. Using local caption writer.');
      } catch (err) {
        logger.warn(`Gemini caption failed (${err.message}). Using local caption writer.`);
      }
    }

    return {
      success: true,
      caption: this._generateLocalCaption(input),
      provider: 'OmniMarket local writer',
      aiUsed: false,
      ...meta
    };
  }

  _buildPrompt({ productName, category, details, pricing, language, tone, structure, platform, storeName, previousCaption, mode }) {
    const lines = [
      `You are a skilled Facebook marketer for small online shops in Bangladesh. Write ONE ${platform} post caption for the product below${storeName ? `, posted by the Page "${storeName}"` : ''}.`,
      '',
      'PRODUCT',
      `- Name: ${productName}`,
      `- Category: ${category}`,
      details ? `- Seller's details (the only facts you may state as specific features): ${details}` : '- Seller gave no extra details.',
      '',
      'PRICE',
      this._priceFacts(pricing, language),
      '',
      `LANGUAGE: ${LANGUAGES[language].rule}`,
      `TONE: ${TONES[tone]}`,
      `STRUCTURE FOR THIS CAPTION: ${structure.brief}`,
      '',
      'RULES',
      `1. Think about what "${productName}" actually is and who buys it in the "${category}" category. Write benefits that are true for this kind of product (for a mouse: grip, click feel, smooth tracking; for a keyboard: typing feel, keys, layout; for food: taste, freshness). Never write generic filler like "Next-Gen Performance", "Top-Tier Quality", "Premium Materials" or "Guaranteed Satisfaction".`,
      '2. Do not invent exact specifications (battery hours, DPI, wattage, warranty, ingredients, sizes) unless the seller gave them.',
      '3. Do not repeat the product name more than twice. Do not use the product name as a feature.',
      '4. Do not use the headings "Product Highlights", "Special Offer", "Regular Price" as a fixed block; write the price naturally in the chosen language.',
      '5. Use emojis only where they help, 2 to 6 in total.',
      `6. End with a call to action that fits the tone (message the Page, comment, or order${storeName ? ` from ${storeName}` : ''}), then 3 to 5 hashtags that fit this product and Bangladesh shoppers.`,
      '7. Keep it under 120 words. Return only the caption text, no title, no quotes, no explanation, no markdown.'
    ];

    if (previousCaption) {
      lines.push(
        '',
        mode === 'repost'
          ? 'REPOST: this product was posted before and got low engagement. Earlier caption:'
          : 'The seller wants a different version of this caption:',
        `"""${previousCaption}"""`,
        'Write a clearly different caption: different first line, different angle and different hashtags. Do not reuse its sentences.'
      );
    }

    return lines.join('\n');
  }

  async _generateWithGemini(input) {
    const promptText = this._buildPrompt(input);
    logger.info(`Gemini caption: model=${aiConfig.modelName} language=${input.language} tone=${input.tone} structure=${input.structure.id}`);

    let timer;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Gemini caption timed out after ${CAPTION_TIMEOUT_MS}ms`)), CAPTION_TIMEOUT_MS);
    });

    try {
      const response = await Promise.race([
        aiConfig.genAIClient.models.generateContent({
          model: aiConfig.modelName,
          contents: promptText,
          config: {
            temperature: Math.max(aiConfig.temperature, 0.9),
            // Thinking models spend part of this budget before writing, so keep it roomy
            maxOutputTokens: Math.max(aiConfig.maxOutputTokens, 4096)
          }
        }),
        timeoutPromise
      ]);

      return this._cleanCaption(response?.text || '');
    } finally {
      clearTimeout(timer);
    }
  }

  _cleanCaption(text) {
    return String(text || '')
      .replace(/^```[a-z]*\s*/i, '')
      .replace(/```\s*$/i, '')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/^\s*(caption|post)\s*:\s*/i, '')
      .trim();
  }

  // ---------------------------------------------------------------------------
  // Local writer, used only when Gemini is unavailable. Still varies per request
  // and only states what the seller entered.
  // ---------------------------------------------------------------------------

  _hashtags(productName, category, storeName) {
    const clean = (t) => String(t || '').replace(/[^\p{L}\p{N}]/gu, '');
    const tags = [clean(productName), clean(category), clean(storeName), 'OnlineShoppingBD']
      .filter((t) => t && t.length > 1)
      .map((t) => `#${t}`);
    return [...new Set(tags)].slice(0, 4).join(' ');
  }

  _detailLines(details) {
    return String(details || '')
      .split(/[\n,;•|]/)
      .map((p) => p.trim())
      .filter((p) => p.length > 2)
      .slice(0, 3);
  }

  _generateLocalCaption({ productName, category, details, pricing, language, tone, structure, storeName }) {
    const L = language;
    const money = (n) => formatMoney(n, L);
    const points = this._detailLines(details);
    const from = storeName;

    const text = {
      en: {
        open: [
          `Looking for a good ${category.toLowerCase()} pick? Meet ${productName}.`,
          `${productName} is here, and it is worth a look.`,
          `Your next ${category.toLowerCase()} favourite: ${productName}.`,
          `Need a reliable ${productName}? We have you covered.`
        ],
        priceOnly: (p) => `Price: ${p}`,
        offer: (o, r, s, pct) => pick([`Now ${o} instead of ${r}. You save ${s}.`, `${pct}% off today: ${o} (regular ${r}).`, `Deal price ${o}, down from ${r}.`]),
        noPrice: 'Message us for the price.',
        why: 'Why you will like it:',
        cta: {
          friendly: `Send us a message to order${from ? ` from ${from}` : ''}.`,
          professional: `Order now by sending a message${from ? ` to ${from}` : ''}.`,
          offer: 'The offer price will not last long, order today.',
          premium: 'Message us to make it yours.',
          fun: 'Drop a comment or message us, we will sort it out.'
        }
      },
      banglish: {
        open: [
          `Valo ${category.toLowerCase()} khujchen? ${productName} dekhe nin.`,
          `${productName} ekhon available!`,
          `Notun ${productName} chole esheche.`,
          `${productName} niye ar chinta nai.`
        ],
        priceOnly: (p) => `Dam: ${p}`,
        offer: (o, r, s, pct) => pick([`Ekhon matro ${o} (age chilo ${r}). Save ${s}!`, `${pct}% chhar: ${o}, regular dam ${r}.`]),
        noPrice: 'Dam jante inbox korun.',
        why: 'Keno nibe:',
        cta: {
          friendly: `Order korte inbox korun${from ? `, ${from}` : ''}.`,
          professional: 'Order korte message din.',
          offer: 'Offer shesh howar age order korun.',
          premium: 'Nijer kore nite message din.',
          fun: 'Comment ba inbox, je kono ekta korlei hobe!'
        }
      },
      bn: {
        open: [
          `ভালো একটা ${category} খুঁজছেন? দেখে নিন ${productName}।`,
          `${productName} এখন পাওয়া যাচ্ছে!`,
          `নতুন ${productName} চলে এসেছে।`,
          `${productName} নিয়ে আর চিন্তা নেই।`
        ],
        priceOnly: (p) => `দাম: ${p}`,
        offer: (o, r, s, pct) => pick([`এখন মাত্র ${o} (আগে ছিল ${r})। সাশ্রয় ${s}!`, `অফার দাম ${o}, নিয়মিত দাম ${r}।`]),
        noPrice: 'দাম জানতে ইনবক্স করুন।',
        why: 'কেন নেবেন:',
        cta: {
          friendly: `অর্ডার করতে ইনবক্স করুন${from ? `, ${from}` : ''}।`,
          professional: 'অর্ডার করতে মেসেজ দিন।',
          offer: 'অফার শেষ হওয়ার আগেই অর্ডার করুন।',
          premium: 'নিজের করে নিতে মেসেজ দিন।',
          fun: 'কমেন্ট বা ইনবক্স, যেকোনো একটা করলেই হবে!'
        }
      }
    }[L];

    let priceLine = text.noPrice;
    if (pricing.offerPrice !== null) {
      priceLine = text.offer(money(pricing.offerPrice), money(pricing.price), money(pricing.savings), pricing.discountPercent);
    } else if (pricing.price !== null) {
      priceLine = text.priceOnly(money(pricing.price));
    }

    const parts = [];
    if (structure.id === 'offer_first') parts.push(priceLine, pick(text.open));
    else parts.push(pick(text.open));

    if (points.length && structure.id !== 'short') {
      parts.push(`${text.why}\n${points.map((p) => `- ${p}`).join('\n')}`);
    } else if (points.length) {
      parts.push(points[0]);
    }

    if (structure.id !== 'offer_first') parts.push(priceLine);
    parts.push(text.cta[tone] || text.cta.friendly);
    parts.push(this._hashtags(productName, category, storeName));

    return parts.join('\n\n').trim();
  }

  /**
   * Several captions with different structures (used by /api/ai/variations)
   */
  async generateVariations({ count = 3, ...input }) {
    const results = [];
    let previousStructure = '';
    for (let i = 0; i < Math.min(Number(count) || 3, 5); i += 1) {
      const res = await this.generateMarketingPost({ ...input, previousStructure });
      previousStructure = res.structure;
      results.push({ id: i + 1, style: res.structure, caption: res.caption });
    }
    return results;
  }
}

module.exports = new AiService();
module.exports.LANGUAGES = LANGUAGES;
module.exports.TONES = TONES;
