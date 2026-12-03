/**
 * Price and discount parsing shared by captions and photocards.
 * Accepts "3325", "3,325 BDT", "Tk 3325", "৩৩২৫ টাকা" for price,
 * and "10%", "100", "100 BDT", "100 tk off" for discount.
 * Anything without a usable number is reported as an error instead of being printed.
 * Keep in sync with backend/utils/pricing.js.
 */

const BANGLA_DIGITS = '০১২৩৪৫৬৭৮৯';

const toLatinDigits = (value) =>
  String(value ?? '').replace(/[০-৯]/g, (d) => String(BANGLA_DIGITS.indexOf(d)));

// First number in the text, or null. "3,325.50" -> 3325.5
const parseAmount = (value) => {
  const text = toLatinDigits(value).trim();
  if (!text) return null;
  const match = text.match(/\d[\d,]*(?:\.\d+)?/);
  if (!match) return null;
  const num = parseFloat(match[0].replace(/,/g, ''));
  return Number.isFinite(num) ? num : null;
};

const isPercent = (value) => /%|percent|parcent|শতাংশ/i.test(String(value || ''));

/**
 * @returns {{
 *   price: number|null, offerPrice: number|null, savings: number|null,
 *   discountPercent: number|null, discountType: 'percent'|'amount'|null,
 *   errors: {price?: string, discount?: string}
 * }}
 */
const normalizePricing = (priceInput, discountInput) => {
  const result = {
    price: null,
    offerPrice: null,
    savings: null,
    discountPercent: null,
    discountType: null,
    errors: {}
  };

  const priceText = String(priceInput ?? '').trim();
  const discountText = String(discountInput ?? '').trim();

  if (priceText) {
    const price = parseAmount(priceText);
    if (price === null || price <= 0) {
      result.errors.price = 'Price must be a number, for example 1500 or 1,500 BDT.';
    } else {
      result.price = price;
    }
  }

  if (discountText) {
    const amount = parseAmount(discountText);
    if (amount === null || amount <= 0) {
      result.errors.discount = 'Discount must be a number or a percentage, for example 10% or 200.';
    } else if (isPercent(discountText)) {
      if (amount >= 100) {
        result.errors.discount = 'A percentage discount must be less than 100%.';
      } else {
        result.discountType = 'percent';
        result.discountPercent = amount;
      }
    } else {
      result.discountType = 'amount';
      result.savings = amount;
    }
  }

  if (result.discountType && result.price === null) {
    if (!result.errors.price) result.errors.discount = 'Add the regular price so the offer price can be worked out.';
    result.discountType = null;
    result.discountPercent = null;
    result.savings = null;
  }

  if (result.price !== null && result.discountType === 'percent') {
    result.offerPrice = Math.round(result.price * (1 - result.discountPercent / 100));
    result.savings = result.price - result.offerPrice;
  } else if (result.price !== null && result.discountType === 'amount') {
    if (result.savings >= result.price) {
      result.errors.discount = 'Discount must be less than the price.';
      result.discountType = null;
      result.savings = null;
    } else {
      result.offerPrice = result.price - result.savings;
      result.discountPercent = Math.round((result.savings / result.price) * 100);
    }
  }

  return result;
};

const CURRENCY = { bn: 'টাকা', banglish: 'Tk', en: 'BDT' };

const toBanglaDigits = (text) => String(text).replace(/\d/g, (d) => BANGLA_DIGITS[d]);

// 3225 -> "3,225 BDT" / "৩,২২৫ টাকা" / "3,225 Tk"
const formatMoney = (amount, language = 'en') => {
  if (amount === null || amount === undefined) return '';
  const num = Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (language === 'bn') return `${toBanglaDigits(num)} ${CURRENCY.bn}`;
  return `${num} ${CURRENCY[language] || CURRENCY.en}`;
};

export { parseAmount, normalizePricing, formatMoney, toBanglaDigits };
