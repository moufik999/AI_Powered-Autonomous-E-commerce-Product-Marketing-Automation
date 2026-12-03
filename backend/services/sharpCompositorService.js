/**
 * OmniMarket AI - Sharp Photocard Compositor Service
 * Composites the AI/procedural background, the real product cutout, typography,
 * price/discount badges and the connected Facebook Page's own logo + name into
 * a 1080x1080 photocard. Supports several completely different layout styles
 * so generated cards don't all look the same.
 */

const axios = require('axios');
require('../config/fonts');
const sharp = require('sharp');
const logger = require('../utils/logger');

const W = 1080;
const H = 1080;

/**
 * Available layout styles. `categories` biases the "auto" pick towards layouts
 * that suit a product category; any layout can still be chosen for any product.
 */
const LAYOUT_STYLES = [
  {
    id: 'showcase-3d',
    name: 'Dynamic 3D Showcase',
    description: 'Product on a lit 3D stage with floating price and discount badges.',
    categories: ['Gaming', 'Electronics', 'Sports', 'General']
  },
  {
    id: 'split-screen',
    name: 'Modern Split-Screen',
    description: 'Bold colour panel with headline and price on the left, product on the right.',
    categories: ['Electronics', 'Gaming', 'Sports', 'Home Decor', 'General']
  },
  {
    id: 'luxury-editorial',
    name: 'Minimalist Luxury Editorial',
    description: 'Cream magazine-style card with serif type and a thin frame.',
    categories: ['Fashion', 'Skincare', 'Home Decor']
  },
  {
    id: 'flash-sale',
    name: 'Bold Flash-Sale Promo',
    description: 'Loud diagonal promo banner with a huge discount burst.',
    categories: ['Fashion', 'Food', 'Electronics', 'General'],
    prefersDiscount: true
  },
  {
    id: 'glassmorphism',
    name: 'Gradient Glassmorphism',
    description: 'Vivid gradient with blurred orbs and a frosted glass product card.',
    categories: ['Skincare', 'Electronics', 'Gaming', 'General']
  },
  {
    id: 'lifestyle-frame',
    name: 'Lifestyle Split Frame',
    description: 'Blurred lifestyle backdrop with a framed product photo and info band.',
    categories: ['Food', 'Home Decor', 'Fashion', 'Sports']
  }
];

const LAYOUT_IDS = LAYOUT_STYLES.map((l) => l.id);

const DEFAULT_COLORS = {
  primary: '#3b82f6',
  secondary: '#1d4ed8',
  accent: '#60a5fa',
  textPrimary: '#ffffff',
  textSecondary: '#cbd5e1',
  badgeBg: 'rgba(15, 23, 42, 0.92)'
};

const SANS = "'Helvetica Neue', Arial, 'Noto Sans', 'Noto Sans Bengali', sans-serif";
const SERIF = "Georgia, 'Times New Roman', 'Noto Serif', 'Noto Serif Bengali', serif";

class SharpCompositorService {
  constructor() {
    this.LAYOUT_STYLES = LAYOUT_STYLES;
    this.LAYOUT_IDS = LAYOUT_IDS;
  }

  /**
   * Pick a layout. An explicit valid id wins; otherwise a weighted random pick
   * that favours layouts suited to the category (and flash-sale when there's a discount),
   * avoiding `excludeLayout` (the last one shown) so regenerating gives a new look.
   */
  resolveLayoutStyle({ layoutStyle, category = 'General', hasDiscount = false, excludeLayout = null } = {}) {
    if (layoutStyle && LAYOUT_IDS.includes(layoutStyle)) return layoutStyle;

    const pool = LAYOUT_STYLES.filter((l) => l.id !== excludeLayout);
    const weighted = [];
    for (const layout of pool) {
      let weight = 1;
      if (layout.categories.includes(category)) weight += 2;
      if (layout.prefersDiscount) weight += hasDiscount ? 2 : -0.5;
      for (let i = 0; i < Math.max(1, Math.round(weight * 2)); i += 1) weighted.push(layout.id);
    }
    return weighted[Math.floor(Math.random() * weighted.length)] || 'showcase-3d';
  }

  /**
   * Main compositing workflow
   * @param {Object} params
   * @param {Buffer} params.backgroundBuffer - AI or procedural background (1080x1080)
   * @param {Buffer|string} [params.productCutout] - Buffer or base64 data URL of the product cutout
   * @param {Object} params.productData - name, category, headline, features, price, discount, offerPrice
   * @param {Object} params.template - colour scheme template
   * @param {string} [params.layoutStyle] - one of LAYOUT_IDS
   * @param {Object} [params.branding] - { pageName, logoUrls[] } of the connected Facebook Page
   * @param {boolean} [params.minimal=true] - clean card: product, name, price, discount and Page brand only
   *   (drops the marketing headline and feature lines)
   * @returns {Promise<Buffer>} PNG buffer
   */
  async composite({ backgroundBuffer, productCutout, productData = {}, template, layoutStyle = 'showcase-3d', branding = {}, minimal = true }) {
    const colors = { ...DEFAULT_COLORS, ...(template?.colorScheme || {}) };
    const layout = LAYOUT_IDS.includes(layoutStyle) ? layoutStyle : 'showcase-3d';
    const ctx = {
      colors,
      data: this._normalizeProductData(productData, { minimal }),
      brandName: (branding.pageName || '').trim(),
      year: new Date().getFullYear()
    };

    const productBuffer = this._decodeImage(productCutout);
    const logoBuffer = await this._loadLogo(branding.logoUrls || (branding.logoUrl ? [branding.logoUrl] : []));

    const builder = {
      'showcase-3d': this._layoutShowcase,
      'split-screen': this._layoutSplitScreen,
      'luxury-editorial': this._layoutEditorial,
      'flash-sale': this._layoutFlashSale,
      glassmorphism: this._layoutGlass,
      'lifestyle-frame': this._layoutLifestyle
    }[layout];

    const { base, layers, logoSlot } = await builder.call(this, { ctx, backgroundBuffer, productBuffer });

    // Page logo (circular) goes on top of everything, in the slot the layout reserved
    if (logoBuffer && logoSlot) {
      const logo = await this._circleLogo(logoBuffer, logoSlot.size, logoSlot.ring);
      if (logo) layers.push({ input: logo, left: Math.round(logoSlot.x), top: Math.round(logoSlot.y) });
    }

    return sharp(base).composite(layers).png({ quality: 95 }).toBuffer();
  }

  // ---------------------------------------------------------------------------
  // Layouts
  // ---------------------------------------------------------------------------

  /** 1. Dynamic 3D Showcase: AI stage, product centred, floating badges */
  async _layoutShowcase({ ctx, backgroundBuffer, productBuffer }) {
    const { colors, data } = ctx;
    const base = await sharp(backgroundBuffer).resize(W, H, { fit: 'cover' }).png().toBuffer();
    const layers = [];

    const product = await this._fitProduct(productBuffer, 480, 450);
    if (product) {
      const left = Math.round((W - product.w) / 2);
      const top = Math.round(800 - product.h);
      layers.push({ input: Buffer.from(this._shadowSvg(W / 2, 800, product.w * 0.44, 26)), left: 0, top: 0 });
      layers.push({ input: product.buffer, left, top: Math.max(0, top) });
    }

    const nameLines = this._wrap(data.productName, 26, 2);
    const svg = `
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        ${this._defs(colors)}
        <rect x="0" y="0" width="${W}" height="300" fill="url(#topFade)" />
        <rect x="0" y="${H - 260}" width="${W}" height="260" fill="url(#bottomFade)" />
        ${this._pill(W / 2, 70, data.category.toUpperCase(), { stroke: colors.accent, fill: 'rgba(0,0,0,0.55)', color: colors.accent })}
        <text x="${W / 2}" y="135" font-family="${SANS}" font-weight="700" font-size="30" fill="${colors.textSecondary}" text-anchor="middle" filter="url(#textGlow)">${this._esc(this._truncate(data.headline, 48))}</text>
        ${this._multiline(nameLines, W / 2, 190, 50, { size: 46, weight: 900, color: '#ffffff', anchor: 'middle', glow: true })}
        ${data.discount ? this._burst(150, 340, 78, data.discountLabel, 'OFF', { fill: colors.primary, ring: colors.accent }) : ''}
        ${this._priceTag(W - 170, 330, data, { bg: colors.badgeBg, accent: colors.accent, align: 'middle' })}
        ${data.featuresLine ? `<text x="${W / 2}" y="${H - 175}" font-family="${SANS}" font-weight="600" font-size="20" fill="${colors.textSecondary}" text-anchor="middle" filter="url(#textGlow)">${this._esc(data.featuresLine)}</text>` : ''}
        ${this._cta(W / 2, H - 115, 'ORDER NOW', colors)}
        ${this._brandBadge(ctx, 48, 40, { dark: true })}
        ${this._copyright(ctx, W / 2, H - 38, { color: 'rgba(255,255,255,0.7)', anchor: 'middle' })}
      </svg>`;
    layers.push({ input: Buffer.from(svg), left: 0, top: 0 });
    return { base, layers, logoSlot: this._brandLogoSlot(ctx, 48, 40) };
  }

  /** 2. Modern Split-Screen: colour panel left, photo half right */
  async _layoutSplitScreen({ ctx, backgroundBuffer, productBuffer }) {
    const { colors, data } = ctx;
    const panelW = 500;
    const right = await sharp(backgroundBuffer).resize(W - panelW, H, { fit: 'cover' }).png().toBuffer();
    const base = await sharp({ create: { width: W, height: H, channels: 4, background: colors.secondary || colors.primary } })
      .composite([{ input: right, left: panelW, top: 0 }])
      .png()
      .toBuffer();
    const layers = [];

    const product = await this._fitProduct(productBuffer, 520, 600);
    if (product) {
      const cx = panelW + (W - panelW) / 2;
      const left = Math.round(cx - product.w / 2);
      const top = Math.round(860 - product.h);
      layers.push({ input: Buffer.from(this._shadowSvg(cx, 860, product.w * 0.42, 22)), left: 0, top: 0 });
      layers.push({ input: product.buffer, left: Math.max(panelW - 60, left), top: Math.max(0, top) });
    }

    const nameLines = this._wrap(data.productName, 14, 3);
    const nameTop = 330;
    const afterName = nameTop + nameLines.length * 66;
    const features = data.features.slice(0, 3);
    const svg = `
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        ${this._defs(colors)}
        <linearGradient id="panelGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${colors.primary}" />
          <stop offset="100%" stop-color="${colors.secondary || colors.primary}" />
        </linearGradient>
        <path d="M0 0 H${panelW} L${panelW + 70} ${H} H0 Z" fill="url(#panelGrad)" />
        <path d="M${panelW} 0 L${panelW + 70} ${H}" stroke="${colors.accent}" stroke-width="8" />
        <text x="60" y="250" font-family="${SANS}" font-weight="800" font-size="20" fill="rgba(255,255,255,0.8)" letter-spacing="5">${this._esc(data.category.toUpperCase())}</text>
        <rect x="60" y="268" width="80" height="6" rx="3" fill="${colors.accent}" />
        ${this._multiline(nameLines, 60, nameTop, 66, { size: 60, weight: 900, color: '#ffffff' })}
        <text x="60" y="${afterName + 20}" font-family="${SANS}" font-weight="600" font-size="24" fill="rgba(255,255,255,0.85)">${this._esc(this._truncate(data.headline, 30))}</text>
        ${features.map((f, i) => `
          <circle cx="72" cy="${afterName + 72 + i * 40}" r="7" fill="${colors.accent}" />
          <text x="92" y="${afterName + 80 + i * 40}" font-family="${SANS}" font-weight="600" font-size="22" fill="#ffffff">${this._esc(this._truncate(f, 26))}</text>`).join('')}
        ${this._priceTag(60, H - 300, data, { bg: 'rgba(0,0,0,0.35)', accent: colors.accent, align: 'start', width: 360 })}
        ${data.discount ? this._burst(W - 140, 150, 92, data.discountLabel, 'OFF', { fill: '#ef4444', ring: '#ffffff' }) : ''}
        ${this._cta(260, H - 90, 'SHOP NOW', { ...colors, primary: '#ffffff', secondary: '#f1f5f9' }, { text: colors.secondary || colors.primary, width: 400 })}
        ${this._brandBadge(ctx, 48, 48, { dark: true })}
        ${this._copyright(ctx, W - 40, H - 30, { color: 'rgba(255,255,255,0.85)', anchor: 'end' })}
      </svg>`;
    layers.push({ input: Buffer.from(svg), left: 0, top: 0 });
    return { base, layers, logoSlot: this._brandLogoSlot(ctx, 48, 48) };
  }

  /** 3. Minimalist Luxury Editorial: cream paper, serif type, thin frame */
  async _layoutEditorial({ ctx, productBuffer }) {
    const { colors, data } = ctx;
    const paper = '#f7f3ec';
    const ink = '#1c1917';
    const gold = colors.accent || '#b08d57';
    const baseSvg = `
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        <radialGradient id="vig" cx="50%" cy="48%" r="70%">
          <stop offset="0%" stop-color="#fffdf9" />
          <stop offset="100%" stop-color="${paper}" />
        </radialGradient>
        <rect width="${W}" height="${H}" fill="url(#vig)" />
        <ellipse cx="${W / 2}" cy="560" rx="330" ry="330" fill="${gold}" opacity="0.09" />
      </svg>`;
    const base = await sharp(Buffer.from(baseSvg)).png().toBuffer();
    const layers = [];

    const product = await this._fitProduct(productBuffer, 440, 380);
    if (product) {
      const left = Math.round((W - product.w) / 2);
      const top = Math.round(800 - product.h);
      layers.push({ input: Buffer.from(this._shadowSvg(W / 2, 800, product.w * 0.38, 16, 0.25)), left: 0, top: 0 });
      layers.push({ input: product.buffer, left, top: Math.max(0, top) });
    }

    const nameLines = this._wrap(data.productName, 28, 2);
    const priceText = data.offerPrice || data.price;
    const svg = `
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        <rect x="36" y="36" width="${W - 72}" height="${H - 72}" fill="none" stroke="${ink}" stroke-width="1.5" />
        <rect x="48" y="48" width="${W - 96}" height="${H - 96}" fill="none" stroke="${gold}" stroke-width="0.8" />
        <text x="${W / 2}" y="${ctx.brandName ? 200 : 140}" font-family="${SANS}" font-weight="600" font-size="16" fill="${gold}" text-anchor="middle" letter-spacing="8">${this._esc(`THE ${data.category.toUpperCase()} EDIT`)}</text>
        ${this._multiline(nameLines, W / 2, ctx.brandName ? 262 : 205, 58, { size: 52, weight: 400, color: ink, anchor: 'middle', family: SERIF })}
        <text x="${W / 2}" y="${ctx.brandName ? 262 : 205}" dy="${nameLines.length * 58 - 8}" font-family="${SERIF}" font-style="italic" font-size="24" fill="#57534e" text-anchor="middle">${this._esc(this._truncate(data.headline, 50))}</text>
        <line x1="${W / 2 - 220}" y1="840" x2="${W / 2 + 220}" y2="840" stroke="${ink}" stroke-width="1" />
        ${priceText ? `
          ${data.offerPrice && data.price ? `<text x="${W / 2}" y="885" font-family="${SERIF}" font-size="24" fill="#a8a29e" text-anchor="middle" text-decoration="line-through">${this._esc(data.price)}</text>` : ''}
          <text x="${W / 2}" y="${data.offerPrice && data.price ? 940 : 910}" font-family="${SERIF}" font-size="50" fill="${ink}" text-anchor="middle">${this._esc(priceText)}</text>` : ''}
        ${data.discount ? `
          <g transform="translate(${W - 190}, 120)">
            <rect x="-80" y="-30" width="160" height="60" fill="${ink}" />
            <text x="0" y="8" font-family="${SANS}" font-weight="700" font-size="22" fill="${paper}" text-anchor="middle" letter-spacing="2">${this._esc(data.discountLabel)} OFF</text>
          </g>` : ''}
        ${data.featuresLine ? `<text x="${W / 2}" y="${H - 90}" font-family="${SANS}" font-size="15" fill="#78716c" text-anchor="middle" letter-spacing="3">${this._esc(data.featuresLine.toUpperCase())}</text>` : ''}
        ${this._brandBadge(ctx, W / 2, 95, { center: true, color: ink })}
        ${this._copyright(ctx, W / 2, H - 58, { color: '#a8a29e', anchor: 'middle' })}
      </svg>`;
    layers.push({ input: Buffer.from(svg), left: 0, top: 0 });
    const logoSlot = ctx.brandName ? { x: W / 2 - 32, y: 66, size: 64, ring: gold } : null;
    return { base, layers, logoSlot };
  }

  /** 4. Bold Flash-Sale Promo: diagonal stripes, giant discount burst */
  async _layoutFlashSale({ ctx, productBuffer }) {
    const { colors, data } = ctx;
    const red = '#dc2626';
    const yellow = '#facc15';
    const stripes = Array.from({ length: 24 }, (_, i) =>
      `<path d="M${i * 110 - 400} 0 L${i * 110 - 330} 0 L${i * 110 + 170} ${H} L${i * 110 + 100} ${H} Z" fill="#ffffff" opacity="0.06" />`
    ).join('');
    const baseSvg = `
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${red}" />
          <stop offset="100%" stop-color="#7f1d1d" />
        </linearGradient>
        <rect width="${W}" height="${H}" fill="url(#bg)" />
        ${stripes}
        <circle cx="${W - 280}" cy="600" r="280" fill="${yellow}" opacity="0.18" />
      </svg>`;
    const base = await sharp(Buffer.from(baseSvg)).png().toBuffer();
    const layers = [];

    const product = await this._fitProduct(productBuffer, 420, 470);
    if (product) {
      const cx = W - 280;
      layers.push({ input: Buffer.from(this._shadowSvg(cx, 830, product.w * 0.42, 22, 0.6)), left: 0, top: 0 });
      layers.push({ input: product.buffer, left: Math.round(cx - product.w / 2), top: Math.max(0, Math.round(830 - product.h)) });
    }

    const nameLines = this._wrap(data.productName.toUpperCase(), 18, 2);
    const svg = `
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        ${this._defs(colors)}
        <g transform="rotate(-6 ${W / 2} 200)">
          <rect x="-40" y="140" width="${W + 80}" height="130" fill="${yellow}" />
          <rect x="-40" y="276" width="${W + 80}" height="10" fill="#111827" />
          <text x="${W / 2}" y="238" font-family="${SANS}" font-weight="900" font-style="italic" font-size="96" fill="#111827" text-anchor="middle" letter-spacing="4">FLASH SALE</text>
        </g>
        ${this._multiline(nameLines, 60, 380, 46, { size: 38, weight: 900, color: '#ffffff', glow: true })}
        <text x="60" y="${380 + nameLines.length * 46 + 6}" font-family="${SANS}" font-weight="700" font-size="22" fill="${yellow}" letter-spacing="2">${this._esc(data.headline ? this._truncate(data.headline.toUpperCase(), 34) : 'LIMITED TIME ONLY')}</text>
        ${this._burst(220, 640, 150, data.discount ? data.discountLabel : 'HOT', data.discount ? 'OFF' : 'DEAL', { fill: yellow, ring: '#111827', text: '#111827', spikes: 18 })}
        ${this._priceTag(60, H - 200, data, { bg: '#111827', accent: yellow, align: 'start', width: 420 })}
        <rect x="0" y="${H - 64}" width="${W}" height="64" fill="#111827" />
        <text x="${W / 2}" y="${H - 22}" font-family="${SANS}" font-weight="800" font-size="24" fill="${yellow}" text-anchor="middle" letter-spacing="3">${this._esc(ctx.brandName ? `ORDER NOW  •  ${ctx.brandName.toUpperCase()}` : 'ORDER NOW  •  WHILE STOCK LASTS')}</text>
        ${this._brandBadge(ctx, 48, 40, { dark: true })}
        ${this._copyright(ctx, W - 30, H - 78, { color: 'rgba(255,255,255,0.75)', anchor: 'end' })}
      </svg>`;
    layers.push({ input: Buffer.from(svg), left: 0, top: 0 });
    return { base, layers, logoSlot: this._brandLogoSlot(ctx, 48, 40) };
  }

  /** 5. Gradient Glassmorphism: vivid gradient, blurred orbs, frosted card */
  async _layoutGlass({ ctx, productBuffer }) {
    const { colors, data } = ctx;
    const orbsSvg = `
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${colors.secondary || colors.primary}" />
          <stop offset="55%" stop-color="${colors.primary}" />
          <stop offset="100%" stop-color="#0f172a" />
        </linearGradient>
        <rect width="${W}" height="${H}" fill="url(#bg)" />
        <circle cx="220" cy="260" r="230" fill="${colors.accent}" opacity="0.75" />
        <circle cx="880" cy="820" r="260" fill="#f472b6" opacity="0.55" />
        <circle cx="900" cy="180" r="140" fill="#facc15" opacity="0.45" />
      </svg>`;
    const base = await sharp(Buffer.from(orbsSvg)).blur(60).png().toBuffer();
    const layers = [];

    const card = { x: 140, y: 230, w: 800, h: 600 };
    const cardSvg = `
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        <rect x="${card.x}" y="${card.y}" width="${card.w}" height="${card.h}" rx="48" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.55)" stroke-width="2" />
        <rect x="${card.x + 2}" y="${card.y + 2}" width="${card.w - 4}" height="120" rx="46" fill="rgba(255,255,255,0.10)" />
      </svg>`;
    layers.push({ input: Buffer.from(cardSvg), left: 0, top: 0 });

    const product = await this._fitProduct(productBuffer, 480, 400);
    if (product) {
      const left = Math.round((W - product.w) / 2);
      const top = Math.round(card.y + card.h - 150 - product.h);
      layers.push({ input: Buffer.from(this._shadowSvg(W / 2, card.y + card.h - 150, product.w * 0.4, 18, 0.35)), left: 0, top: 0 });
      layers.push({ input: product.buffer, left, top: Math.max(card.y + 20, top) });
    }

    const nameLines = this._wrap(data.productName, 26, 2);
    const svg = `
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        ${this._defs(colors)}
        ${this._multiline(nameLines, W / 2, 95, 50, { size: 46, weight: 800, color: '#ffffff', anchor: 'middle', glow: true })}
        <text x="${W / 2}" y="${95 + nameLines.length * 50 - 6}" font-family="${SANS}" font-weight="500" font-size="22" fill="rgba(255,255,255,0.85)" text-anchor="middle">${this._esc(this._truncate(data.headline, 52))}</text>
        <g transform="translate(${W / 2}, ${card.y + card.h - 75})">
          ${this._glassPrice(data, colors)}
        </g>
        ${data.discount ? `
          <g transform="translate(${card.x + card.w - 40}, ${card.y + 30})">
            <rect x="-120" y="-10" width="150" height="56" rx="28" fill="rgba(255,255,255,0.9)" />
            <text x="-45" y="27" font-family="${SANS}" font-weight="900" font-size="24" fill="${colors.secondary || colors.primary}" text-anchor="middle">-${this._esc(data.discountLabel)}</text>
          </g>` : ''}
        ${data.featuresLine ? `<text x="${W / 2}" y="${H - 160}" font-family="${SANS}" font-weight="600" font-size="20" fill="rgba(255,255,255,0.9)" text-anchor="middle">${this._esc(data.featuresLine)}</text>` : ''}
        ${this._cta(W / 2, H - 100, 'GET YOURS NOW', { ...colors, primary: 'rgba(255,255,255,0.25)', secondary: 'rgba(255,255,255,0.15)' })}
        ${this._brandBadge(ctx, 48, H - 70, { dark: false, glass: true })}
        ${this._copyright(ctx, W - 40, H - 34, { color: 'rgba(255,255,255,0.8)', anchor: 'end' })}
      </svg>`;
    layers.push({ input: Buffer.from(svg), left: 0, top: 0 });
    return { base, layers, logoSlot: this._brandLogoSlot(ctx, 48, H - 70) };
  }

  /** 6. Lifestyle Split Frame: blurred backdrop, framed product photo, info band */
  async _layoutLifestyle({ ctx, backgroundBuffer, productBuffer }) {
    const { colors, data } = ctx;
    const blurred = await sharp(backgroundBuffer).resize(W, H, { fit: 'cover' }).blur(18).modulate({ brightness: 0.8 }).png().toBuffer();
    const frame = { x: 90, y: 110, w: 560, h: 700 };
    const frameInner = { x: frame.x + 24, y: frame.y + 24, w: frame.w - 48, h: frame.h - 140 };
    const sharpInner = await sharp(backgroundBuffer)
      .resize(frameInner.w, frameInner.h, { fit: 'cover' })
      .png()
      .toBuffer();

    const frameSvg = `
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        <filter id="fs" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="0" dy="18" stdDeviation="22" flood-opacity="0.45" /></filter>
        <g transform="rotate(-3 ${frame.x + frame.w / 2} ${frame.y + frame.h / 2})">
          <rect x="${frame.x}" y="${frame.y}" width="${frame.w}" height="${frame.h}" fill="#ffffff" filter="url(#fs)" />
        </g>
      </svg>`;
    const base = await sharp(blurred)
      .composite([
        { input: Buffer.from(frameSvg), left: 0, top: 0 },
        { input: sharpInner, left: frameInner.x, top: frameInner.y }
      ])
      .png()
      .toBuffer();
    const layers = [];

    const product = await this._fitProduct(productBuffer, frameInner.w - 60, frameInner.h - 60);
    if (product) {
      const cx = frameInner.x + frameInner.w / 2;
      const bottom = frameInner.y + frameInner.h - 30;
      layers.push({ input: Buffer.from(this._shadowSvg(cx, bottom, product.w * 0.42, 16, 0.5)), left: 0, top: 0 });
      layers.push({ input: product.buffer, left: Math.round(cx - product.w / 2), top: Math.max(frameInner.y, Math.round(bottom - product.h)) });
    }

    const nameLines = this._wrap(data.productName, 14, 3);
    const features = data.features.slice(0, 3);
    const panelX = 700;
    const svg = `
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        ${this._defs(colors)}
        <text x="${frame.x + frame.w / 2}" y="${frame.y + frame.h - 50}" font-family="${SERIF}" font-style="italic" font-size="30" fill="#292524" text-anchor="middle" transform="rotate(-3 ${frame.x + frame.w / 2} ${frame.y + frame.h / 2})">${this._esc(this._truncate(data.headline, 30))}</text>
        <rect x="${panelX - 20}" y="140" width="${W - panelX - 30}" height="660" rx="28" fill="rgba(15,23,42,0.55)" />
        <text x="${panelX + 10}" y="200" font-family="${SANS}" font-weight="800" font-size="16" fill="${colors.accent}" letter-spacing="4">${this._esc(data.category.toUpperCase())}</text>
        ${this._multiline(nameLines, panelX + 10, 255, 44, { size: 36, weight: 900, color: '#ffffff' })}
        ${features.map((f, i) => `<text x="${panelX + 10}" y="${270 + nameLines.length * 44 + i * 36}" font-family="${SANS}" font-weight="500" font-size="20" fill="rgba(255,255,255,0.85)">• ${this._esc(this._truncate(f, 22))}</text>`).join('')}
        ${data.discount ? this._burst(panelX + 70, 620, 62, data.discountLabel, 'OFF', { fill: colors.primary, ring: '#ffffff' }) : ''}
        ${this._priceTag(panelX + (data.discount ? 150 : 10), 585, data, { bg: 'rgba(255,255,255,0.12)', accent: colors.accent, align: 'start', width: data.discount ? 180 : 300, compact: true })}
        ${this._cta(panelX + (W - panelX - 50) / 2, 750, 'ORDER NOW', colors, { width: 280 })}
        <rect x="0" y="${H - 150}" width="${W}" height="150" fill="url(#bottomFade)" />
        ${this._brandBadge(ctx, 48, H - 100, { dark: true })}
        ${this._copyright(ctx, W - 40, H - 40, { color: 'rgba(255,255,255,0.8)', anchor: 'end' })}
      </svg>`;
    layers.push({ input: Buffer.from(svg), left: 0, top: 0 });
    return { base, layers, logoSlot: this._brandLogoSlot(ctx, 48, H - 100) };
  }

  // ---------------------------------------------------------------------------
  // Shared building blocks
  // ---------------------------------------------------------------------------

  _defs(colors) {
    return `
      <defs>
        <filter id="textGlow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="3" stdDeviation="5" flood-color="#000000" flood-opacity="0.85" />
        </filter>
        <filter id="softShadow" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#000000" flood-opacity="0.45" />
        </filter>
        <linearGradient id="ctaGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${colors.primary}" />
          <stop offset="100%" stop-color="${colors.secondary || colors.primary}" />
        </linearGradient>
        <linearGradient id="topFade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.7" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="bottomFade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0" />
          <stop offset="100%" stop-color="#000000" stop-opacity="0.75" />
        </linearGradient>
      </defs>`;
  }

  _pill(cx, cy, text, { stroke, fill, color }) {
    const w = Math.max(140, text.length * 12 + 60);
    return `
      <g transform="translate(${cx}, ${cy})">
        <rect x="${-w / 2}" y="-18" width="${w}" height="36" rx="18" fill="${fill}" stroke="${stroke}" stroke-width="1.5" />
        <text x="0" y="7" font-family="${SANS}" font-weight="800" font-size="15" fill="${color}" text-anchor="middle" letter-spacing="3">${this._esc(text)}</text>
      </g>`;
  }

  /** Starburst discount badge */
  _burst(cx, cy, r, big, small, { fill, ring, text = '#ffffff', spikes = 16 }) {
    const pts = [];
    for (let i = 0; i < spikes * 2; i += 1) {
      const rad = i % 2 === 0 ? r : r * 0.84;
      const a = (Math.PI * i) / spikes - Math.PI / 2;
      pts.push(`${(cx + rad * Math.cos(a)).toFixed(1)},${(cy + rad * Math.sin(a)).toFixed(1)}`);
    }
    const bigSize = Math.round(r * (String(big).length > 5 ? 0.3 : 0.46));
    return `
      <g filter="url(#softShadow)">
        <polygon points="${pts.join(' ')}" fill="${fill}" stroke="${ring}" stroke-width="3" />
        <circle cx="${cx}" cy="${cy}" r="${r * 0.7}" fill="none" stroke="${ring}" stroke-width="1.5" stroke-dasharray="4 5" opacity="0.7" />
        <text x="${cx}" y="${cy + bigSize * 0.2}" font-family="${SANS}" font-weight="900" font-size="${bigSize}" fill="${text}" text-anchor="middle">${this._esc(big)}</text>
        <text x="${cx}" y="${cy + bigSize * 0.2 + Math.round(r * 0.3)}" font-family="${SANS}" font-weight="800" font-size="${Math.round(r * 0.22)}" fill="${text}" text-anchor="middle" letter-spacing="2">${this._esc(small)}</text>
      </g>`;
  }

  /** Price tag: offer price large, original price struck through when discounted */
  _priceTag(x, y, data, { bg, accent, align = 'start', width = 320, compact = false }) {
    const main = data.offerPrice || data.price;
    if (!main) return '';
    const hasOld = Boolean(data.offerPrice && data.price);
    const h = compact ? 110 : 140;
    const left = align === 'middle' ? x - width / 2 : x;
    const tx = left + 26;
    const mainSize = this._fitFont(main, width - 52, compact ? 40 : 52);
    return `
      <g filter="url(#softShadow)">
        <rect x="${left}" y="${y}" width="${width}" height="${h}" rx="22" fill="${bg}" stroke="${accent}" stroke-width="2" />
        <text x="${tx}" y="${y + 34}" font-family="${SANS}" font-weight="800" font-size="16" fill="${accent}" letter-spacing="3">${hasOld ? 'OFFER PRICE' : 'PRICE'}</text>
        <text x="${tx}" y="${y + (compact ? 78 : 92)}" font-family="${SANS}" font-weight="900" font-size="${mainSize}" fill="#ffffff">${this._esc(main)}</text>
        ${hasOld ? `<text x="${tx}" y="${y + h - 14}" font-family="${SANS}" font-weight="600" font-size="${compact ? 17 : 20}" fill="rgba(255,255,255,0.65)" text-decoration="line-through">${this._esc(data.price)}</text>` : ''}
      </g>`;
  }

  _glassPrice(data, colors) {
    const main = data.offerPrice || data.price;
    if (!main) return '';
    const hasOld = Boolean(data.offerPrice && data.price);
    return `
      <rect x="-270" y="-48" width="540" height="96" rx="48" fill="rgba(255,255,255,0.92)" />
      <text x="${hasOld ? -60 : 0}" y="16" font-family="${SANS}" font-weight="900" font-size="${this._fitFont(main, 300, 44)}" fill="${colors.secondary || colors.primary}" text-anchor="middle">${this._esc(main)}</text>
      ${hasOld ? `<text x="170" y="12" font-family="${SANS}" font-weight="600" font-size="22" fill="#64748b" text-anchor="middle" text-decoration="line-through">${this._esc(data.price)}</text>` : ''}`;
  }

  _cta(cx, cy, label, colors, { text = '#ffffff', width = 300 } = {}) {
    return `
      <g transform="translate(${cx}, ${cy})" filter="url(#softShadow)">
        <rect x="${-width / 2}" y="-30" width="${width}" height="60" rx="30" fill="url(#ctaGrad)" stroke="rgba(255,255,255,0.5)" stroke-width="1.5" />
        ${colors.primary === '#ffffff' ? `<rect x="${-width / 2}" y="-30" width="${width}" height="60" rx="30" fill="#ffffff" />` : ''}
        <text x="0" y="8" font-family="${SANS}" font-weight="900" font-size="22" fill="${text}" text-anchor="middle" letter-spacing="2">${this._esc(label)}</text>
      </g>`;
  }

  /**
   * Page name badge. The circular logo image itself is composited separately into
   * the slot returned by _brandLogoSlot (SVG <image> with remote URLs isn't reliable in librsvg).
   */
  _brandBadge(ctx, x, y, { dark = true, glass = false, center = false, color } = {}) {
    if (!ctx.brandName) return '';
    const name = this._truncate(ctx.brandName, 26);
    if (center) {
      return `<text x="${x}" y="${y + 66}" font-family="${SANS}" font-weight="700" font-size="18" fill="${color || '#1c1917'}" text-anchor="middle" letter-spacing="3" dy="0">${this._esc(name.toUpperCase())}</text>`;
    }
    const w = 64 + 16 + Math.min(360, name.length * 13 + 30);
    const fill = glass ? 'rgba(255,255,255,0.2)' : dark ? 'rgba(15,23,42,0.78)' : 'rgba(255,255,255,0.9)';
    const txt = dark || glass ? '#ffffff' : '#0f172a';
    return `
      <g filter="url(#softShadow)">
        <rect x="${x}" y="${y}" width="${w}" height="56" rx="28" fill="${fill}" stroke="rgba(255,255,255,0.35)" stroke-width="1.2" />
        <circle cx="${x + 28}" cy="${y + 28}" r="22" fill="rgba(255,255,255,0.25)" />
        <text x="${x + 28}" y="${y + 36}" font-family="${SANS}" font-weight="900" font-size="22" fill="${txt}" text-anchor="middle">${this._esc(name.charAt(0).toUpperCase())}</text>
        <text x="${x + 62}" y="${y + 36}" font-family="${SANS}" font-weight="800" font-size="21" fill="${txt}">${this._esc(name)}</text>
      </g>`;
  }

  _brandLogoSlot(ctx, x, y) {
    if (!ctx.brandName) return null;
    return { x: x + 6, y: y + 6, size: 44, ring: 'rgba(255,255,255,0.9)' };
  }

  _copyright(ctx, x, y, { color, anchor }) {
    if (!ctx.brandName) return '';
    return `<text x="${x}" y="${y}" font-family="${SANS}" font-weight="600" font-size="15" fill="${color}" text-anchor="${anchor}" letter-spacing="1">© ${ctx.year} ${this._esc(this._truncate(ctx.brandName, 40))}</text>`;
  }

  _shadowSvg(cx, cy, rx, ry, opacity = 0.8) {
    return `
      <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="ps" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#000" stop-opacity="${opacity}" />
            <stop offset="100%" stop-color="#000" stop-opacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="${cx}" cy="${cy}" rx="${Math.round(rx)}" ry="${ry}" fill="url(#ps)" />
      </svg>`;
  }

  _multiline(lines, x, y, lineHeight, { size, weight, color, anchor = 'start', glow = false, family = SANS }) {
    return lines
      .map(
        (line, i) =>
          `<text x="${x}" y="${y + i * lineHeight}" font-family="${family}" font-weight="${weight}" font-size="${size}" fill="${color}" text-anchor="${anchor}"${glow ? ' filter="url(#textGlow)"' : ''}>${this._esc(line)}</text>`
      )
      .join('');
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  _normalizeProductData(productData, { minimal = false } = {}) {
    const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
    const features = minimal ? [] : (productData.features || []).map(str).filter(Boolean);
    const discount = str(productData.discount);
    return {
      productName: str(productData.productName) || 'Product',
      category: str(productData.category) || 'Featured',
      headline: minimal ? '' : str(productData.marketingHeadline) || `Exclusive ${str(productData.productName)}`,
      features,
      featuresLine: features.slice(0, 3).map((f) => this._truncate(f, 24)).join('   •   '),
      price: str(productData.price),
      discount,
      discountLabel: discount.replace(/\s*off\s*$/i, '').trim(),
      offerPrice: str(productData.offerPrice)
    };
  }

  _decodeImage(input) {
    if (!input) return null;
    if (Buffer.isBuffer(input)) return input;
    if (typeof input === 'string' && input.startsWith('data:image')) {
      const m = input.match(/^data:[^;]+;base64,(.+)$/);
      return m ? Buffer.from(m[1], 'base64') : null;
    }
    return null;
  }

  async _fitProduct(productBuffer, maxW, maxH) {
    if (!productBuffer) return null;
    try {
      const resized = await sharp(productBuffer)
        .resize(Math.round(maxW), Math.round(maxH), { fit: 'inside', withoutEnlargement: false })
        .png()
        .toBuffer({ resolveWithObject: true });
      return { buffer: resized.data, w: resized.info.width, h: resized.info.height };
    } catch (err) {
      logger.warn('Sharp product cutout composition warning:', err.message);
      return null;
    }
  }

  /** Download the Page logo, trying each candidate URL in turn. No logo just means the letter badge stays. */
  async _loadLogo(urls = []) {
    for (const logoUrl of urls.filter(Boolean)) {
      try {
        const decoded = this._decodeImage(logoUrl);
        if (decoded) return decoded;
        if (!/^https:\/\//i.test(logoUrl)) continue;
        const res = await axios.get(logoUrl, { responseType: 'arraybuffer', timeout: 6000, maxContentLength: 5 * 1024 * 1024 });
        const buf = Buffer.from(res.data);
        await sharp(buf).metadata(); // make sure it is really an image
        return buf;
      } catch (err) {
        logger.debug(`Page logo candidate skipped: ${err.message}`);
      }
    }
    return null;
  }

  async _circleLogo(buffer, size, ring) {
    try {
      const mask = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`);
      const img = await sharp(buffer)
        .resize(size, size, { fit: 'cover' })
        .composite([{ input: mask, blend: 'dest-in' }])
        .png()
        .toBuffer();
      const ringSvg = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2 - 1.5}" fill="none" stroke="${ring}" stroke-width="3"/></svg>`);
      return sharp(img).composite([{ input: ringSvg }]).png().toBuffer();
    } catch (err) {
      logger.debug(`Page logo processing skipped: ${err.message}`);
      return null;
    }
  }

  _wrap(text, maxChars, maxLines) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let current = '';
    for (const word of words) {
      const next = current ? `${current} ${word}` : word;
      if (next.length > maxChars && current) {
        lines.push(current);
        current = word;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
    if (lines.length > maxLines) {
      const kept = lines.slice(0, maxLines);
      kept[maxLines - 1] = this._truncate(`${kept[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`, maxChars);
      return kept;
    }
    return lines.length ? lines : [''];
  }

  _truncate(text, max) {
    const s = String(text || '');
    return s.length > max ? `${s.slice(0, max - 1).trim()}…` : s;
  }

  /** Shrink font size so a string fits roughly within `width` px */
  _fitFont(text, width, maxSize) {
    const approx = Math.floor(width / (String(text).length * 0.58));
    return Math.max(20, Math.min(maxSize, approx));
  }

  _esc(unsafe) {
    return String(unsafe ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
  }

  // Kept for backward compatibility with any caller using the old name
  _escapeXml(unsafe) {
    return this._esc(unsafe);
  }
}

module.exports = new SharpCompositorService();
