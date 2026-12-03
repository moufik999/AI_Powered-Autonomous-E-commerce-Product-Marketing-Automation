/**
 * OmniMarket AI - Photocard Controller
 * Orchestrates complete AI-Powered Dynamic Product Marketing Photocard workflow:
 * Gemini Analysis -> Template Selection -> OpenAI Background -> Sharp Compositing -> Cloudinary Storage.
 */

const geminiAnalysisService = require('../services/geminiAnalysisService');
const templateService = require('../services/templateService');
const imageGenService = require('../services/imageGenService');
const sharpCompositorService = require('../services/sharpCompositorService');
const cloudinaryService = require('../services/cloudinaryService');
const Photocard = require('../models/Photocard');
const Post = require('../models/Post');
const User = require('../models/User');
const { asyncHandler } = require('../middleware/errorMiddleware');
const { successResponse, errorResponse } = require('../utils/apiResponse');
const logger = require('../utils/logger');
const { normalizePricing, formatMoney } = require('../utils/pricing');

/**
 * Branding for the card comes from the Facebook Page the user is posting to
 * (explicit pageId, else their selected Page). Nothing is hardcoded: with no
 * connected Page the card simply has no brand badge.
 */
async function resolvePageBranding(user, pageId) {
  if (!user?._id) return { pageName: '', logoUrls: [], pageId: '' };
  try {
    const doc = await User.findById(user._id).select('facebookPages selectedFacebookPageId').lean();
    const pages = doc?.facebookPages || [];
    const targetId = pageId ? String(pageId) : doc?.selectedFacebookPageId;
    const page = pages.find((p) => p.pageId === targetId);
    if (!page) return { pageName: '', logoUrls: [], pageId: '' };
    return {
      pageId: page.pageId,
      pageName: page.name || '',
      // Stored picture first; Graph's public page picture as a fresh fallback (stored CDN URLs expire)
      logoUrls: [page.picture, `https://graph.facebook.com/${encodeURIComponent(page.pageId)}/picture?type=large`].filter(Boolean)
    };
  } catch (err) {
    logger.debug(`[Photocard] Page branding lookup skipped: ${err.message}`);
    return { pageName: '', logoUrls: [], pageId: '' };
  }
}

// Generate Complete AI Photocard
exports.generatePhotocard = asyncHandler(async (req, res) => {
  const {
    productName,
    category = '',
    price = '',
    discount = '',
    details = '',
    productCutout = null,
    templateId = null,
    forceRegenerateBackground = false,
    layoutStyle = 'auto',
    excludeLayout = null,
    pageId = null,
    headline = '',
    features: featureOverrides = null
  } = req.body;

  if (!productName || !productName.trim()) {
    return errorResponse(res, {
      statusCode: 400,
      message: 'Product Name is required to generate a photocard.',
      code: 'MISSING_PRODUCT_NAME'
    });
  }

  logger.info(`[Photocard Workflow] 1. Analyzing product: "${productName}" with Gemini...`);

  // Step 1: Gemini Product Analysis & Category Detection
  const analysis = await geminiAnalysisService.analyzeProduct({
    productName: productName.trim(),
    category: category.trim(),
    details: details.trim(),
    price: price.trim(),
    discount: discount.trim()
  });

  // Text the user edited on the card wins over the AI's suggestion
  const customHeadline = String(headline || '').trim().slice(0, 80);
  if (customHeadline) analysis.marketingHeadline = customHeadline;
  let customFeatureCount = 0;
  if (Array.isArray(featureOverrides)) {
    const cleanFeatures = featureOverrides.map((f) => String(f || '').trim().slice(0, 60)).filter(Boolean).slice(0, 4);
    if (cleanFeatures.length) analysis.features = cleanFeatures;
    customFeatureCount = cleanFeatures.length;
  }

  const detectedCategory = analysis.standardCategory || category || 'General';

  // Step 2: Dynamic Template Selection
  logger.info(`[Photocard Workflow] 2. Selecting template for category: "${detectedCategory}"...`);
  const template = await templateService.getTemplateForCategory(detectedCategory, templateId);

  // Step 3: AI Background Generation (OpenAI / Procedural with Caching)
  logger.info(`[Photocard Workflow] 3. Obtaining background image for template: "${template.templateName}"...`);
  const backgroundResult = await imageGenService.getOrGenerateBackground({
    category: detectedCategory,
    backgroundPrompt: analysis.backgroundPrompt || template.promptKeyword,
    templateId: template.templateId,
    forceRegenerate: forceRegenerateBackground,
    productName: productName.trim()
  });

  // Offer price from the same validated maths the caption uses
  const pricing = normalizePricing(price, discount);
  const calculatedOfferPrice = pricing.offerPrice !== null ? formatMoney(pricing.offerPrice, 'en') : '';
  const cardPrice = pricing.price !== null ? formatMoney(pricing.price, 'en') : '';
  const cardDiscount =
    pricing.discountType === 'percent'
      ? `${pricing.discountPercent}% OFF`
      : pricing.discountType === 'amount'
        ? `${formatMoney(pricing.savings, 'en')} OFF`
        : '';
  // Text the user put on the card is drawn; otherwise the card stays clean (name, price, brand)
  const showCardText = Boolean(customHeadline || customFeatureCount);

  // Step 4: Pick a layout style and the Page branding, then composite with Sharp
  const resolvedLayout = sharpCompositorService.resolveLayoutStyle({
    layoutStyle,
    category: detectedCategory,
    hasDiscount: Boolean(cardDiscount),
    excludeLayout
  });
  const branding = await resolvePageBranding(req.user, pageId);
  logger.info(`[Photocard Workflow] 4. Compositing "${resolvedLayout}" layout with Sharp...`);
  const composedBuffer = await sharpCompositorService.composite({
    backgroundBuffer: backgroundResult.buffer,
    productCutout,
    productData: {
      productName: productName.trim(),
      category: detectedCategory,
      marketingHeadline: analysis.marketingHeadline,
      features: analysis.features || [],
      price: cardPrice,
      discount: cardDiscount,
      offerPrice: calculatedOfferPrice
    },
    template,
    layoutStyle: resolvedLayout,
    branding,
    minimal: !showCardText
  });

  // Step 5: Upload Photocard and Background to Cloudinary with unique IDs per generation
  logger.info(`[Photocard Workflow] 5. Uploading photocard & background to Cloudinary / CDN...`);
  const uniqueToken = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const [uploadResult, bgUploadResult] = await Promise.all([
    cloudinaryService.uploadImage(composedBuffer, {
      folder: `omnimarket_photocards/${detectedCategory.toLowerCase()}`,
      publicId: `${detectedCategory.toLowerCase()}_${uniqueToken}`
    }),
    cloudinaryService.uploadImage(backgroundResult.buffer, {
      folder: `omnimarket_backgrounds/${detectedCategory.toLowerCase()}`,
      publicId: `bg_${detectedCategory.toLowerCase()}_${uniqueToken}`
    })
  ]);

  // Step 6: Save Metadata in MongoDB Photocard Collection
  let photocardRecord = null;
  try {
    photocardRecord = await Photocard.create({
      userId: req.user?._id?.toString() || '',
      productName: productName.trim(),
      category: detectedCategory,
      templateId: template.templateId,
      templateName: template.templateName,
      marketingHeadline: analysis.marketingHeadline,
      features: analysis.features || [],
      price: price.trim(),
      discount: discount.trim(),
      offerPrice: calculatedOfferPrice,
      backgroundImage: bgUploadResult.secureUrl,
      finalImageUrl: uploadResult.secureUrl,
      cloudinaryPublicId: uploadResult.publicId,
      generationStatus: 'completed',
      metadata: {
        analysis,
        backgroundSource: backgroundResult.source,
        templateUsed: template.templateName,
        layoutStyle: resolvedLayout,
        brandPageId: branding.pageId
      }
    });
    logger.info(`✓ Photocard record saved to MongoDB: ${photocardRecord._id}`);

    // Auto-save comprehensive Post record (with duplicate prevention)
    try {
      const resolvedUserEmail = req.user?.email || req.body.userEmail || 'anonymous@omnimarket.local';
      const resolvedCaption = req.body.generatedCaption || req.body.caption || analysis.marketingHeadline || `🔥 Hot Deal on ${productName}! ${discount ? `Limited ${discount} special offer.` : ''}${branding.pageName ? ` Shop now at ${branding.pageName}.` : ''}`;
      
      const existingDuplicate = await Post.findOne({ photocardUrl: uploadResult.secureUrl });
      if (!existingDuplicate) {
        await Post.create({
          userId: req.user?._id?.toString() || req.body.userId || '',
          userEmail: resolvedUserEmail,
          productName: productName.trim(),
          category: detectedCategory,
          productDetails: details || (analysis.features ? analysis.features.join(', ') : ''),
          price: price || '',
          discount: discount || '',
          generatedCaption: resolvedCaption,
          photocardUrl: uploadResult.secureUrl,
          facebookPostId: '',
          reactionsCount: 0,
          likesCount: 0,
          commentsCount: 0,
          repliesCount: 0,
          sharesCount: 0,
          metadata: {
            templateId: template.templateId,
            layoutStyle: resolvedLayout,
            photocardId: photocardRecord?._id
          }
        });
        logger.info(`✓ Post document saved to MongoDB for user: ${resolvedUserEmail}`);
      }
    } catch (postSaveErr) {
      logger.warn('Failed to auto-save Post record in MongoDB:', postSaveErr.message);
    }
  } catch (dbErr) {
    logger.warn('Failed to save Photocard record in MongoDB:', dbErr.message);
  }

  const photocardPayload = {
    id: photocardRecord?._id || `gen_${Date.now()}`,
    finalImageUrl: uploadResult.secureUrl,
    backgroundImage: bgUploadResult.secureUrl,
    template: {
      templateId: template.templateId,
      templateName: template.templateName,
      category: template.category,
      backgroundStyle: template.backgroundStyle,
      colorScheme: template.colorScheme
    },
    layout: {
      id: resolvedLayout,
      name: (sharpCompositorService.LAYOUT_STYLES.find((l) => l.id === resolvedLayout) || {}).name || resolvedLayout
    },
    branding: {
      pageId: branding.pageId,
      pageName: branding.pageName
    },
    analysis: {
      marketingHeadline: analysis.marketingHeadline,
      shortDescription: analysis.shortDescription,
      features: analysis.features,
      marketingStyle: analysis.marketingStyle,
      targetAudience: analysis.targetAudience
    },
    pricing: {
      price,
      discount,
      offerPrice: calculatedOfferPrice
    },
    backgroundSource: backgroundResult.source
  };

  // Step 7: Return Complete Payload (both photocard and data.photocard for maximum frontend compatibility)
  return successResponse(res, {
    statusCode: 200,
    message: 'AI Photocard generated successfully',
    data: {
      photocard: photocardPayload
    },
    photocard: photocardPayload
  });
});

// Regenerate AI Background Only and Re-composite
exports.regenerateBackground = asyncHandler(async (req, res) => {
  req.body.forceRegenerateBackground = true;
  return exports.generatePhotocard(req, res);
});

// Get Templates (All or by Category)
exports.getTemplates = asyncHandler(async (req, res) => {
  const { category } = req.query;
  let templates;

  if (category) {
    templates = await templateService.getTemplatesByCategory(category);
  } else {
    templates = await templateService.getAllTemplates();
  }

  return successResponse(res, {
    statusCode: 200,
    count: templates.length,
    templates,
    data: {
      templates
    }
  });
});

// List the available photocard layout styles
exports.getLayouts = asyncHandler(async (req, res) => {
  const layouts = sharpCompositorService.LAYOUT_STYLES.map(({ id, name, description }) => ({ id, name, description }));
  return successResponse(res, { statusCode: 200, layouts, data: { layouts } });
});

// Get Photocard Generation History
exports.getHistory = asyncHandler(async (req, res) => {
  // Each user only sees their own photocards
  const history = await Photocard.find({ userId: req.user ? req.user._id.toString() : '__none__' })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();

  return successResponse(res, {
    statusCode: 200,
    count: history.length,
    history
  });
});
