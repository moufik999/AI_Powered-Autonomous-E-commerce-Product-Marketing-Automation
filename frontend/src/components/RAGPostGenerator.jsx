/**
 * OmniMarket AI - Generate Market Post Component
 * AI-Powered Dynamic Product Marketing Photocard Generator.
 * Integrates Gemini product analysis, dynamic template selection,
 * AI commercial background generation, Sharp composition, and direct Facebook Page publishing.
 */

import React, { useState, useEffect, useRef } from 'react';
import { useRAGPost, MAX_EXTRA_PHOTOS } from '../hooks/useRAGPost';
import { removeImageBackground } from '../utils/photocardCompositor';
import { photocardService } from '../services/photocardService';
import { postService } from '../services/postService';
import { useAuth } from '../context/AuthContext';
import { useLocation, useNavigate } from 'react-router-dom';
import { analyticsService } from '../services/analyticsService';
import ScheduleTimePicker from './ScheduleTimePicker';

const LANGUAGE_OPTIONS = [
  { id: 'bn', label: 'Bangla' },
  { id: 'en', label: 'English' },
  { id: 'banglish', label: 'Banglish' }
];

const TONE_OPTIONS = [
  { id: 'friendly', label: 'Friendly' },
  { id: 'professional', label: 'Professional' },
  { id: 'offer', label: 'Offer / Sale' },
  { id: 'premium', label: 'Premium' },
  { id: 'fun', label: 'Fun' }
];

const optionLabel = (list, id) => list.find((o) => o.id === id)?.label || '';

// Transparent cutout of a photo (falls back to the photo itself)
const makeCutout = (src) =>
  new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        resolve(removeImageBackground(img).toDataURL('image/png'));
      } catch {
        resolve(src);
      }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });

// Compact dropdown (text only). Shows the chosen value; opens a list below.
const Dropdown = ({ label, options, value, onChange, disabled }) => {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const current = options.find((o) => o.id === value) || options[0];

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={boxRef} className="relative">
      <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5 truncate">{label}</label>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full h-11 pl-3.5 pr-10 rounded-xl border bg-white text-left text-sm font-semibold text-gray-900 transition disabled:opacity-50 relative ${
          open ? 'border-indigo-500 ring-2 ring-indigo-100' : 'border-gray-300 hover:border-indigo-400'
        }`}
      >
        <span className="block truncate">{current?.label}</span>
        <svg
          className={`w-4 h-4 text-gray-500 absolute right-3.5 top-1/2 -translate-y-1/2 transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && (
        <ul
          role="listbox"
          className="absolute z-30 left-0 right-0 mt-1.5 max-h-72 overflow-auto rounded-xl border border-gray-200 bg-white shadow-xl p-1"
        >
          {options.map((o) => {
            const active = o.id === value;
            return (
              <li key={o.id} role="option" aria-selected={active}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(o.id);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm transition ${
                    active ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-gray-700 hover:bg-gray-50 font-medium'
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span>{o.label}</span>
                    {active && (
                      <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </span>
                  {o.hint && <span className={`block text-[11px] font-normal mt-0.5 ${active ? 'text-indigo-500' : 'text-gray-400'}`}>{o.hint}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

const CATEGORY_SUGGESTIONS = [
  'Gaming',
  'Electronics',
  'Skincare',
  'Fashion',
  'Food',
  'Sports',
  'Home Decor'
];

// "2026-12-03T18:30" in the browser's local time (24h)
const toLocalInputValue = (date) => {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const defaultScheduleValue = () => toLocalInputValue(new Date(Date.now() + 60 * 60 * 1000));

// Returns an error message, or '' when the picked time is usable
const validateScheduleValue = (value) => {
  if (!value) return 'Pick a date and time for the scheduled post.';
  const when = new Date(value);
  if (Number.isNaN(when.getTime())) return 'Pick a valid date and time.';
  if (when.getTime() < Date.now() + 2 * 60 * 1000) return 'Pick a time at least 2 minutes from now.';
  return '';
};

const RAGPostGenerator = () => {
  const {
    productName,
    setProductName,
    category,
    setCategory,
    price,
    setPrice,
    discount,
    setDiscount,
    details,
    setDetails,
    language,
    setLanguage,
    tone,
    setTone,
    pricing,
    pricingErrors,
    captionMeta,
    regenerating,
    regenerateCaption,
    updateCaption,
    extraPhotos,
    extraImageUrls,
    extraPhotosUploading,
    addExtraPhotos,
    removeExtraPhoto,
    moveExtraPhoto,
    imagePreviewUrl,
    handleFileUpload,
    handleUrlChange,
    clearImage,
    loading: postLoading,
    publishing,
    posts,
    feedback,
    clearFeedback,
    generate: generatePostText,
    publishToFacebook
  } = useRAGPost();
  const { user, selectedPage } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // Set when the user came from "Repost with new design" on the dashboard
  const [repostOf, setRepostOf] = useState(null);
  const activeUserEmail = user?.email || localStorage.getItem('userEmail') || '';

  const [isDragging, setIsDragging] = useState(false);
  const [activePublishIndex, setActivePublishIndex] = useState(null);
  const [cutoutDataUrl, setCutoutDataUrl] = useState(null);
  const [processingImage, setProcessingImage] = useState(false);
  
  // Photocard State
  const [photocardResult, setPhotocardResult] = useState(null);
  const [generatingPhotocard, setGeneratingPhotocard] = useState(false);
  const [regeneratingBg, setRegeneratingBg] = useState(false);
  const [availableTemplates, setAvailableTemplates] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [showBackgroundOnly, setShowBackgroundOnly] = useState(false);

  // Design layout (Split-Screen, Editorial, Flash-Sale, ...). 'auto' = varied pick each time.
  const [layouts, setLayouts] = useState([]);
  const [layoutStyle, setLayoutStyle] = useState('auto');

  // Posting option: 'preview' (generate only), 'now' (generate + publish), 'schedule' (generate + schedule)
  const [scheduleAt, setScheduleAt] = useState(defaultScheduleValue);
  const [scheduling, setScheduling] = useState(false);
  const [previewScheduleOpen, setPreviewScheduleOpen] = useState(false);
  const [actionMessage, setActionMessage] = useState({ type: '', text: '' });

  // Each extra photo turned into its own photocard: { [photoId]: { status, url, layoutName, error } }
  const [designEachPhoto, setDesignEachPhoto] = useState(true);
  const [extraCards, setExtraCards] = useState({});

  // Text printed on the photocard; once the user edits it, re-renders keep their text
  const [cardText, setCardText] = useState({ headline: '', features: ['', '', ''], edited: false });

  useEffect(() => {
    const repost = location.state?.repost;
    if (!repost?._id) return;
    setRepostOf(repost);
    setProductName(String(repost.productName || ''));
    setCategory(String(repost.category || ''));
    setPrice(String(repost.price ?? ''));
    setDiscount(String(repost.discount ?? ''));
    setDetails(String(repost.productDetails || ''));
    // Drop the router state so a page refresh does not prefill again
    navigate(location.pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finishRepost = async () => {
    if (!repostOf?._id) return;
    try {
      await analyticsService.markReposted(repostOf._id);
      window.dispatchEvent(new Event('repost-suggestions-changed'));
    } catch (err) {
      console.debug('Could not mark repost:', err.message);
    }
    setRepostOf(null);
  };

  const fileInputRef = useRef(null);
  const extraPhotosInputRef = useRef(null);
  const previewRef = useRef(null);

  // Process Real Product Photo into Transparent Cutout
  useEffect(() => {
    if (!imagePreviewUrl) {
      setCutoutDataUrl(null);
      return;
    }

    setProcessingImage(true);
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const croppedCanvas = removeImageBackground(img);
        setCutoutDataUrl(croppedCanvas.toDataURL('image/png'));
      } catch (err) {
        console.warn('Background removal fallback:', err);
        setCutoutDataUrl(imagePreviewUrl);
      } finally {
        setProcessingImage(false);
      }
    };

    img.onerror = () => {
      console.warn('Could not load image preview URL');
      setProcessingImage(false);
    };

    img.src = imagePreviewUrl;
  }, [imagePreviewUrl]);

  useEffect(() => {
    photocardService
      .getLayouts()
      .then((res) => setLayouts(res?.layouts || res?.data?.layouts || []))
      .catch((err) => console.debug('Layout list fetch notice:', err.message));
  }, []);

  // Load available templates when category changes or when photocard is generated
  useEffect(() => {
    const fetchTemplates = async () => {
      if (!category.trim()) return;
      try {
        const res = await photocardService.getTemplates(category.trim());
        const templates = res?.templates || res?.data?.templates || (Array.isArray(res?.data) ? res.data : []);
        if (templates && templates.length > 0) {
          setAvailableTemplates(templates);
        }
      } catch (err) {
        console.debug('Template list fetch notice:', err.message);
      }
    };
    fetchTemplates();
  }, [category, photocardResult?.template?.category]);

  const buildPhotocardParams = (extra = {}) => ({
    productName: productName.trim(),
    category: category.trim(),
    price: price.trim(),
    discount: discount.trim(),
    details: details.trim(),
    productCutout: cutoutDataUrl,
    templateId: selectedTemplateId || undefined,
    layoutStyle,
    // When "auto", avoid repeating the design that is on screen now
    excludeLayout: layoutStyle === 'auto' ? photocardResult?.layout?.id : undefined,
    pageId: selectedPage?.pageId || undefined,
    userEmail: activeUserEmail,
    ...(cardText.edited
      ? { headline: cardText.headline.trim(), features: cardText.features.map((f) => f.trim()).filter(Boolean) }
      : {}),
    ...extra
  });

  const applyPhotocard = (res) => {
    const photocard = res?.photocard || res?.data?.photocard || res?.data;
    if (photocard && photocard.finalImageUrl) {
      setPhotocardResult(photocard);
      setCardText((prev) =>
        prev.edited
          ? prev
          : {
              headline: photocard.analysis?.marketingHeadline || '',
              features: [0, 1, 2].map((i) => photocard.analysis?.features?.[i] || ''),
              edited: false
            }
      );
      return photocard;
    }
    return null;
  };

  // Generates the photocard only; returns it (or null)
  const generatePhotocard = async (extra = {}) => {
    setGeneratingPhotocard(true);
    try {
      const photocard = applyPhotocard(await photocardService.generatePhotocard(buildPhotocardParams(extra)));
      if (photocard?.template?.templateId) setSelectedTemplateId(photocard.template.templateId);
      return photocard;
    } catch (err) {
      console.error('Photocard generation error:', err);
      return null;
    } finally {
      setGeneratingPhotocard(false);
    }
  };

  const requirePage = () => {
    if (selectedPage) return true;
    alert('Please connect Facebook and select the Page to publish to first.');
    navigate('/profile');
    return false;
  };

  // Combined Form Submission: Generates Post Copy + AI Photocard, then posts / schedules if chosen
  const handleSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!productName.trim() || !category.trim()) return;
    if (!price.trim() || pricingErrors.price || pricingErrors.discount) return;
    setActionMessage({ type: '', text: '' });

    setPreviewScheduleOpen(false);
    // A fresh post starts from the AI's card text again
    const freshCard = { headline: '', features: ['', '', ''], edited: false };
    setCardText(freshCard);

    const [generatedPosts, photocard] = await Promise.all([
      generatePostText(null, {
        pageId: selectedPage?.pageId,
        ...(repostOf?.generatedCaption ? { previousCaption: repostOf.generatedCaption, mode: 'repost' } : {})
      }),
      generatePhotocard({ headline: undefined, features: undefined })
    ]);
    const caption = generatedPosts?.[0]?.caption || photocard?.analysis?.marketingHeadline || '';

    setExtraCards({});
    if (photocard && designEachPhoto && extraPhotos.length) {
      designAllExtraPhotos(photocard.layout?.id);
    }

    if (photocard) {
      // Auto-save complete post document into MongoDB
      try {
        await postService.savePost({
          userEmail: activeUserEmail,
          productName: productName.trim(),
          category: category.trim(),
          productDetails: details.trim(),
          price: price.trim(),
          discount: discount.trim(),
          generatedCaption: caption || `${productName.trim()} - Special launch offer!`,
          photocardUrl: photocard.finalImageUrl
        });
      } catch (saveErr) {
        console.debug('Post record auto-save notice:', saveErr.message);
      }
    }

    if (caption) {
      setTimeout(() => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    }
  };

  // Layout for the n-th extra photo: a different design from the main card and from each other
  const layoutForExtra = (n, mainLayoutId) => {
    const ids = layouts.map((l) => l.id).filter(Boolean);
    if (!ids.length) return 'auto';
    const start = Math.max(0, ids.indexOf(mainLayoutId));
    return ids[(start + 1 + n) % ids.length];
  };

  // Design one extra photo as its own photocard
  const designExtraPhoto = async (photo, n, mainLayoutId, layoutOverride = null) => {
    if (!photo?.preview) return;
    setExtraCards((m) => ({ ...m, [photo.id]: { ...(m[photo.id] || {}), status: 'working', error: '' } }));
    try {
      const productCutout = await makeCutout(photo.preview);
      const res = await photocardService.generatePhotocard(
        buildPhotocardParams({
          productCutout,
          layoutStyle: layoutOverride || layoutForExtra(n, mainLayoutId),
          excludeLayout: undefined,
          templateId: undefined
        })
      );
      const card = res?.photocard || res?.data?.photocard || res?.data;
      if (!card?.finalImageUrl) throw new Error('No design returned');
      setExtraCards((m) => ({
        ...m,
        [photo.id]: { status: 'done', url: card.finalImageUrl, layoutId: card.layout?.id, layoutName: card.layout?.name || '', error: '' }
      }));
    } catch (err) {
      setExtraCards((m) => ({ ...m, [photo.id]: { status: 'error', url: '', error: err.message } }));
    }
  };

  const designAllExtraPhotos = async (mainLayoutId) => {
    const list = extraPhotos.filter((p) => p.preview);
    // Two at a time so the server is not flooded
    for (let i = 0; i < list.length; i += 2) {
      await Promise.all(list.slice(i, i + 2).map((p, k) => designExtraPhoto(p, i + k, mainLayoutId)));
    }
  };

  const redesignExtraPhoto = (photo) => {
    const n = extraPhotos.findIndex((p) => p.id === photo.id);
    const current = extraCards[photo.id]?.layoutId;
    const ids = layouts.map((l) => l.id);
    const next = ids.length ? ids[(Math.max(0, ids.indexOf(current)) + 1) % ids.length] : null;
    return designExtraPhoto(photo, n, photocardResult?.layout?.id, next);
  };

  // URLs that go into the post after the main photocard
  const postExtraUrls = extraPhotos
    .filter((p) => p.status === 'ready' && p.url)
    .map((p) => (designEachPhoto && extraCards[p.id]?.status === 'done' ? extraCards[p.id].url : p.url));
  const extraDesignsWorking = Object.values(extraCards).some((c) => c.status === 'working');
  const missingDesigns = designEachPhoto && photocardResult && extraPhotos.some((p) => p.preview && !extraCards[p.id]);

  // Re-render the card with the text the user typed
  const handleApplyCardText = async () => {
    setCardText((c) => ({ ...c, edited: true }));
    await generatePhotocard({
      headline: cardText.headline.trim(),
      features: cardText.features.map((f) => f.trim()).filter(Boolean),
      layoutStyle: photocardResult?.layout?.id || layoutStyle,
      excludeLayout: undefined
    });
  };

  const handleRegenerateCaption = async () => {
    await regenerateCaption({ pageId: selectedPage?.pageId });
  };

  // Switch Template Variation (colour theme)
  const handleTemplateChange = async (newTemplateId) => {
    setSelectedTemplateId(newTemplateId);
    await generatePhotocard({ templateId: newTemplateId });
  };

  // Switch Design Layout and re-render the card
  const handleLayoutChange = async (newLayout) => {
    setLayoutStyle(newLayout);
    if (photocardResult) {
      await generatePhotocard({ layoutStyle: newLayout, excludeLayout: newLayout === 'auto' ? photocardResult?.layout?.id : undefined });
    }
  };

  // Regenerate AI Background Only
  const handleRegenerateBackground = async () => {
    if (!productName.trim()) return;
    setRegeneratingBg(true);
    try {
      applyPhotocard(
        await photocardService.regenerateBackground(
          buildPhotocardParams({ layoutStyle: photocardResult?.layout?.id || layoutStyle, excludeLayout: undefined })
        )
      );
    } catch (err) {
      console.error('Background regeneration error:', err);
    } finally {
      setRegeneratingBg(false);
    }
  };

  // Schedule the caption + photocard for the selected Page
  const handleSchedule = async (captionText, photocardUrl, whenValue) => {
    if (!requirePage()) return false;
    const problem = validateScheduleValue(whenValue);
    if (problem) {
      setActionMessage({ type: 'error', text: problem });
      return false;
    }
    setScheduling(true);
    try {
      const when = new Date(whenValue);
      await postService.schedulePost({
        caption: captionText,
        photocardUrl: photocardUrl || photocardResult?.finalImageUrl || '',
        extraImageUrls: postExtraUrls,
        scheduledAt: when.toISOString(),
        pageId: selectedPage.pageId,
        productName: productName.trim(),
        category: category.trim(),
        productDetails: details.trim(),
        price: price.trim(),
        discount: discount.trim()
      });
      setActionMessage({
        type: 'success',
        text: `Scheduled for ${when.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', hour12: true })} on ${selectedPage.name}. Manage it in Scheduled Posts.`
      });
      setPreviewScheduleOpen(false);
      await finishRepost();
      return true;
    } catch (err) {
      setActionMessage({ type: 'error', text: `Scheduling failed: ${err.message}` });
      return false;
    } finally {
      setScheduling(false);
    }
  };

  // Download Photocard
  const handleDownload = () => {
    const imageUrl = showBackgroundOnly
      ? photocardResult?.backgroundImage
      : photocardResult?.finalImageUrl;
    if (!imageUrl) return;

    const link = document.createElement('a');
    link.download = `${productName.replace(/[^\w]/g, '_') || 'product'}_photocard.png`;
    link.href = imageUrl;
    link.click();
  };

  // Publish to Facebook (Caption + High-Res Photocard)
  const handlePublishClick = async (captionText, index, photocardUrlOverride = null) => {
    if (!requirePage()) return;
    setActivePublishIndex(index);
    const photocardUrl = photocardUrlOverride || photocardResult?.finalImageUrl || imagePreviewUrl || null;
    const result = await publishToFacebook(captionText, 'Facebook', photocardUrl, selectedPage.pageId, postExtraUrls);
    if (result.success) {
      const fbPostId = result.data?.postId || result.data?.data?.id || result.data?.id;
      if (fbPostId) {
        try {
          await postService.savePost({
            userEmail: activeUserEmail,
            productName: productName.trim(),
            category: category.trim(),
            productDetails: details.trim(),
            price: price.trim(),
            discount: discount.trim(),
            generatedCaption: captionText,
            photocardUrl: photocardUrl && !String(photocardUrl).startsWith('data:') ? photocardUrl : photocardResult?.finalImageUrl || '',
            facebookPostId: fbPostId,
            facebookPageId: result.data?.pageId || selectedPage.pageId
          });
        } catch (e) {
          console.debug('Failed to sync published post ID to Mongo:', e.message);
        }
      }
      await finishRepost();
      alert(`Post and Photocard successfully published to ${result.data?.pageName || selectedPage.name}!`);
    } else {
      alert(`Publishing failed: ${result.message}`);
    }
    setActivePublishIndex(null);
  };

  // Drag and drop handlers
  const handleDragOver = (e) => { e.preventDefault(); setIsDragging(true); };
  const handleDragLeave = () => { setIsDragging(false); };
  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  const isGenerating = (postLoading && !regenerating) || generatingPhotocard;
  const isBusy = isGenerating || publishing || scheduling;
  const hasPriceError = Boolean(pricingErrors.price || pricingErrors.discount);
  const priceMissing = !price.trim();
  const totalPhotos = 1 + postExtraUrls.length;
  const inputClass = (hasError) =>
    `w-full px-4 py-3 border rounded-xl text-gray-900 bg-white placeholder-gray-400 focus:outline-none focus:ring-2 text-sm transition ${
      hasError ? 'border-rose-400 focus:ring-rose-400 focus:border-rose-400' : 'border-gray-300 focus:ring-blue-500 focus:border-blue-500'
    }`;

  return (
    <div className="max-w-3xl mx-auto p-6 sm:p-8 bg-white rounded-2xl shadow-xl border border-slate-100 font-sans">
      {/* 1. Header (Cleaned up: Strictly "Generate Market Post") */}
      <div className="pb-4 border-b border-gray-100 mb-6 flex items-center justify-between">
        <h2 className="text-2xl font-extrabold text-gray-900 tracking-tight">
          {repostOf ? 'Repost with a new design' : 'Generate Market Post'}
        </h2>
      </div>

      {repostOf && (
        <div className="mb-6 p-4 rounded-xl bg-indigo-50 border border-indigo-200 text-sm text-indigo-900">
          <div className="font-bold">Reposting: {repostOf.productName}</div>
          <p className="mt-1">
            The first post got {repostOf.percentOfUsual}% of your usual response. The product details are filled in below.
            Add the product photo again, then create the post: AI will write a completely new caption and design a new photocard.
            Review it, then publish or schedule it.
          </p>
          <button type="button" onClick={() => setRepostOf(null)} className="mt-2 text-xs font-semibold underline">
            Cancel repost
          </button>
        </div>
      )}

      {/* Error Feedback Banner */}
      {feedback.type === 'error' && feedback.message && (
        <div className="mb-5 p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between bg-rose-50 text-rose-700 border border-rose-200">
          <span>{feedback.message}</span>
          <button
            onClick={clearFeedback}
            className="text-gray-400 hover:text-gray-600 font-bold ml-2 text-xs"
          >
            Close
          </button>
        </div>
      )}

      {/* 2. Structured Product Input Form */}
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Row 1: Product Name & Category */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
              Product Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
              placeholder="Enter product name (e.g., Gaming GPU, Face Cream)"
              className="w-full px-4 py-3 border border-gray-300 rounded-xl text-gray-900 bg-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm transition"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
              Product Category <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              list="category-suggestions"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="Enter product category (e.g., Gaming, Skincare, Sports)"
              className="w-full px-4 py-3 border border-gray-300 rounded-xl text-gray-900 bg-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm transition"
            />
            <datalist id="category-suggestions">
              {CATEGORY_SUGGESTIONS.map((cat, idx) => (
                <option key={idx} value={cat} />
              ))}
            </datalist>
          </div>
        </div>

        {/* Row 2: Price & Discount */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
              Product Price <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              inputMode="decimal"
              required
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="Enter price (e.g., 1850 or 1,850 BDT)"
              aria-invalid={Boolean(pricingErrors.price)}
              className={inputClass(pricingErrors.price)}
            />
            {pricingErrors.price && <p className="mt-1 text-[11px] font-semibold text-rose-600">{pricingErrors.price}</p>}
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
              Discount <span className="text-gray-400 font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              placeholder="Enter discount (e.g., 10% or 200)"
              aria-invalid={Boolean(pricingErrors.discount)}
              className={inputClass(pricingErrors.discount)}
            />
            {pricingErrors.discount ? (
              <p className="mt-1 text-[11px] font-semibold text-rose-600">{pricingErrors.discount}</p>
            ) : pricing.offerPrice !== null ? (
              <p className="mt-1 text-[11px] font-semibold text-emerald-700">
                Offer price {pricing.offerPrice.toLocaleString('en-US')} BDT, customer saves {pricing.savings.toLocaleString('en-US')} BDT ({pricing.discountPercent}% off)
              </p>
            ) : null}
          </div>
        </div>

        {/* Row 3: Product Prompt & Details */}
        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
            PRODUCT PROMPT & DETAILS <span className="text-gray-400 font-normal">(Optional)</span>
          </label>
          <textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Key features or offer details"
            className="w-full p-4 border border-gray-300 rounded-xl text-gray-900 bg-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm transition"
            rows="3"
          />
          <p className="mt-1 text-[11px] text-gray-500">
            Features, size, colour, delivery or warranty. AI only states facts you write here.
          </p>
        </div>

        {/* Row 3b: Caption language, tone and photocard design, as dropdowns in one row */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
          <Dropdown label="Language" options={LANGUAGE_OPTIONS} value={language} onChange={setLanguage} disabled={isBusy} />
          <Dropdown label="Tone" options={TONE_OPTIONS} value={tone} onChange={setTone} disabled={isBusy} />
          <div className="col-span-2 sm:col-span-1">
          <Dropdown
            label="Photocard Design"
            options={[
              { id: 'auto', label: 'Auto (varied)', hint: 'A different design each time' },
              ...layouts.map((l) => ({ id: l.id, label: l.name, hint: l.description }))
            ]}
            value={layoutStyle}
            onChange={handleLayoutChange}
            disabled={generatingPhotocard}
          />
          </div>
        </div>

        {/* Row 4: Real Product Photo Upload */}
        <div className="pt-1">
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
            Real Product Photo <span className="text-gray-400 font-normal">(Optional)</span>
          </label>

          {!imagePreviewUrl ? (
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current && fileInputRef.current.click()}
              className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all duration-200 ${
                isDragging
                  ? 'border-blue-500 bg-blue-50/60'
                  : 'border-gray-300 hover:border-blue-400 hover:bg-slate-50'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => e.target.files && handleFileUpload(e.target.files[0])}
              />
              <div className="w-12 h-12 mx-auto rounded-full bg-blue-50 flex items-center justify-center text-blue-600 mb-2">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </div>
              <p className="text-sm font-semibold text-gray-800">
                Drag & drop your real product photo here, or <span className="text-blue-600 underline">browse file</span>
              </p>

              <div className="mt-4 pt-3 border-t border-gray-100 flex items-center gap-2 max-w-md mx-auto" onClick={(e) => e.stopPropagation()}>
                <span className="text-xs text-gray-400 font-semibold">Or Image URL:</span>
                <input
                  type="url"
                  placeholder="Paste image link (https://...)"
                  onChange={(e) => handleUrlChange(e.target.value)}
                  className="flex-1 px-3 py-1.5 border border-gray-300 rounded-lg text-xs text-gray-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
              <div className="flex items-center gap-3">
                <img
                  src={imagePreviewUrl}
                  alt="Product preview"
                  className="w-14 h-14 object-contain rounded-xl bg-white border border-slate-200 p-1 shadow-sm"
                />
                <div>
                  <p className="text-xs font-bold text-gray-800">Real Product Photo Loaded</p>
                  <p className="text-[11px] text-emerald-600 font-semibold">
                    {processingImage ? 'Removing background...' : 'Ready'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={clearImage}
                className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 text-xs font-bold rounded-xl border border-rose-200 transition"
              >
                Change Photo
              </button>
            </div>
          )}
        </div>

        {/* Row 4b: More photos for a multi-photo post */}
        <div className="pt-1">
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide">
              More Photos <span className="text-gray-400 font-normal">(Optional, carousel)</span>
            </label>
            <span className="text-[11px] font-semibold text-gray-500">{extraPhotos.length}/{MAX_EXTRA_PHOTOS}</span>
          </div>
          <p className="text-[11px] text-gray-500 mb-2">
            The photocard is the first photo. Add up to {MAX_EXTRA_PHOTOS} more photos (other angles, colours, packaging) and they post together in one Facebook post.
          </p>
          <input
            ref={extraPhotosInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            className="hidden"
            onChange={(e) => {
              addExtraPhotos(e.target.files);
              e.target.value = '';
            }}
          />
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {extraPhotos.map((p, i) => (
              <div key={p.id} className="relative rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
                <div className="aspect-square bg-white flex items-center justify-center">
                  {p.preview ? (
                    <img src={p.preview} alt={`Extra photo ${i + 1}`} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-[10px] text-gray-400">Loading</span>
                  )}
                </div>
                <div className="px-1.5 py-1 flex items-center justify-between gap-1 text-[10px] font-bold">
                  <span className={p.status === 'error' ? 'text-rose-600' : p.status === 'uploading' ? 'text-amber-600' : 'text-emerald-700'}>
                    {p.status === 'error' ? 'Failed' : p.status === 'uploading' ? 'Uploading' : `Photo ${i + 2}`}
                  </span>
                  <span className="flex items-center gap-1">
                    <button type="button" onClick={() => moveExtraPhoto(p.id, -1)} disabled={i === 0} className="px-1.5 rounded border border-slate-300 bg-white text-gray-700 disabled:opacity-30" aria-label="Move left">&lt;</button>
                    <button type="button" onClick={() => moveExtraPhoto(p.id, 1)} disabled={i === extraPhotos.length - 1} className="px-1.5 rounded border border-slate-300 bg-white text-gray-700 disabled:opacity-30" aria-label="Move right">&gt;</button>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => removeExtraPhoto(p.id)}
                  className="absolute top-1 right-1 px-1.5 py-0.5 rounded-md bg-white/90 border border-rose-200 text-rose-600 text-[10px] font-bold"
                >
                  Remove
                </button>
              </div>
            ))}
            {extraPhotos.length < MAX_EXTRA_PHOTOS && (
              <button
                type="button"
                onClick={() => extraPhotosInputRef.current?.click()}
                className="aspect-square rounded-xl border-2 border-dashed border-gray-300 hover:border-blue-400 hover:bg-slate-50 text-xs font-bold text-gray-600 flex items-center justify-center text-center px-2"
              >
                Add photos
              </button>
            )}
          </div>
        </div>

        {/* Primary Generate / Post / Schedule Button */}
        <button
          type="submit"
          disabled={isBusy || regenerating || hasPriceError || priceMissing || !productName.trim() || !category.trim()}
          className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold py-3.5 px-6 rounded-xl shadow-lg transition active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm mt-3"
        >
          {isBusy ? (
            <>
              <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
              </svg>
              <span>
                {isGenerating
                  ? 'Analyzing Product & Compositing Photocard...'
                  : scheduling
                    ? 'Scheduling Post...'
                    : `Publishing to ${selectedPage?.name || 'your Page'}...`}
              </span>
            </>
          ) : (
            <span>{posts.length > 0 ? 'Generate Again' : 'Generate Post'}</span>
          )}
        </button>

      </form>

      {/* 3. Generated Marketing Post Preview Section */}
      {posts.length > 0 && (
        <div ref={previewRef} className="mt-8 space-y-6 scroll-mt-4">
          <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wide">
            Preview
          </h3>

          {posts.map((post, index) => (
            <div
              key={index}
              className="p-5 sm:p-6 border border-gray-200 rounded-3xl bg-gray-50/80 shadow-md space-y-5"
            >
              {/* Editable caption */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold text-gray-700 uppercase tracking-wide">Caption</span>
                    {captionMeta && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-indigo-100/70 text-indigo-800">
                        {optionLabel(LANGUAGE_OPTIONS, captionMeta.language)} · {optionLabel(TONE_OPTIONS, captionMeta.tone)}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleRegenerateCaption}
                    disabled={regenerating || isBusy}
                    className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-xl border border-indigo-200 transition disabled:opacity-50"
                  >
                    {regenerating ? 'Writing a new caption...' : 'Regenerate Caption'}
                  </button>
                </div>
                <textarea
                  value={post.caption}
                  onChange={(e) => updateCaption(e.target.value, index)}
                  rows={Math.min(16, Math.max(6, (post.caption || '').split('\n').length + 1))}
                  className="w-full p-4 bg-white rounded-2xl border border-gray-200 text-gray-800 text-sm leading-relaxed shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-400"
                  aria-label="Caption"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 mt-1 text-[11px]">
                  <span className="text-gray-500">You can edit the caption. Language and tone above apply to Regenerate too.</span>
                  <span className="text-gray-400">{(post.caption || '').length} characters</span>
                </div>
                {captionMeta && !captionMeta.aiUsed && (
                  <p className="mt-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                    Gemini AI did not answer, so a simple caption was written instead.
                    {captionMeta.aiError ? ` Reason: ${captionMeta.aiError}` : ''} Try Regenerate Caption.
                  </p>
                )}
              </div>

              {/* 3D Commercial Studio Photocard Preview Section */}
              <div className="pt-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold text-gray-700 uppercase tracking-wide">
                      Photocard
                    </span>
                    {photocardResult?.layout && (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-indigo-100/70 text-indigo-800">
                        {photocardResult.layout.name}
                      </span>
                    )}
                  </div>

                  {/* Multiple Design Variations Selector */}
                  {availableTemplates.length > 1 && (
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className="text-gray-500 font-semibold">Colour theme:</span>
                      <select
                        value={selectedTemplateId}
                        onChange={(e) => handleTemplateChange(e.target.value)}
                        disabled={generatingPhotocard}
                        className="px-2.5 py-1 bg-white border border-gray-300 rounded-lg font-bold text-gray-800 text-xs focus:ring-1 focus:ring-blue-500"
                      >
                        {availableTemplates.map((tmpl) => (
                          <option key={tmpl.templateId} value={tmpl.templateId}>
                            {tmpl.templateName}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {/* Photocard Image Container */}
                <div className="relative w-full max-w-md mx-auto aspect-square rounded-2xl overflow-hidden shadow-2xl border border-slate-800 bg-[#02050c]">
                  {photocardResult?.finalImageUrl ? (
                    <img
                      src={showBackgroundOnly ? photocardResult.backgroundImage : photocardResult.finalImageUrl}
                      alt="AI Product Photocard"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-white bg-slate-900">
                      <p className="text-sm font-bold">Your AI Photocard is Ready to Render</p>
                      <p className="text-xs text-slate-400 mt-1 max-w-xs">
                        Enter your product details and click "Generate Post".
                      </p>
                    </div>
                  )}

                  {generatingPhotocard && (
                    <div className="absolute inset-0 bg-black/75 backdrop-blur-sm flex flex-col items-center justify-center text-white gap-2">
                      <svg className="animate-spin h-7 w-7 text-cyan-400" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                      </svg>
                      <span className="text-xs font-bold">Creating photocard...</span>
                    </div>
                  )}
                </div>

                {/* Action Controls: Regenerate Background & Download */}
                <div className="flex flex-wrap items-center justify-between gap-2 mt-3 pt-2 border-t border-gray-200">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRegenerateBackground}
                      disabled={regeneratingBg || generatingPhotocard}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl border border-slate-300 transition flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {regeneratingBg ? 'Generating Background...' : 'Regenerate Background'}
                    </button>
                    <button
                      type="button"
                      onClick={() => generatePhotocard()}
                      disabled={isGenerating}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl border border-slate-300 transition flex items-center gap-1.5 disabled:opacity-50"
                    >
                      New Design
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleDownload}
                    disabled={!photocardResult?.finalImageUrl}
                    className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1.5 transition disabled:opacity-40"
                  >
                    Download Photocard
                  </button>
                </div>

                {/* Edit the text printed on the card */}
                {photocardResult?.finalImageUrl && (
                  <div className="mt-4 p-4 rounded-2xl bg-white border border-gray-200 space-y-2">
                    <div className="text-xs font-extrabold text-gray-700 uppercase tracking-wide">Text on Photocard</div>
                    <input
                      type="text"
                      value={cardText.headline}
                      maxLength={80}
                      onChange={(e) => setCardText((c) => ({ ...c, headline: e.target.value, edited: true }))}
                      placeholder="Headline on the card"
                      className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {cardText.features.map((f, i) => (
                        <input
                          key={i}
                          type="text"
                          value={f}
                          maxLength={60}
                          onChange={(e) =>
                            setCardText((c) => ({ ...c, edited: true, features: c.features.map((x, j) => (j === i ? e.target.value : x)) }))
                          }
                          placeholder={`Point ${i + 1}`}
                          className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-400"
                        />
                      ))}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-gray-500">Edit the text, then press Update Card to print it on the photocard.</span>
                      <button
                        type="button"
                        onClick={handleApplyCardText}
                        disabled={generatingPhotocard || (!cardText.headline.trim() && !cardText.features.some((f) => f.trim()))}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl transition disabled:opacity-40"
                      >
                        {generatingPhotocard ? 'Updating card...' : 'Update Card'}
                      </button>
                    </div>
                  </div>
                )}

                {/* All photos that go in this post */}
                {extraPhotos.length > 0 && (
                  <div className="mt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="text-xs font-extrabold text-gray-700 uppercase tracking-wide">
                        Photos in this post ({totalPhotos})
                      </div>
                      <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={designEachPhoto}
                          onChange={(e) => setDesignEachPhoto(e.target.checked)}
                          className="w-4 h-4 accent-indigo-600"
                        />
                        Make every photo a photocard
                      </label>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {photocardResult?.finalImageUrl && (
                        <div className="rounded-xl border-2 border-indigo-500 overflow-hidden bg-white">
                          <img src={photocardResult.finalImageUrl} alt="Main photocard" className="w-full aspect-square object-cover" />
                          <div className="px-2 py-1 text-[10px] font-bold text-indigo-700 truncate">1. {photocardResult.layout?.name || 'Photocard'}</div>
                        </div>
                      )}
                      {extraPhotos.map((p, i) => {
                        const card = extraCards[p.id];
                        const showCard = designEachPhoto && card?.status === 'done';
                        const src = showCard ? card.url : p.preview;
                        return (
                          <div key={p.id} className="relative rounded-xl border border-slate-200 overflow-hidden bg-white">
                            {src ? <img src={src} alt={`Photo ${i + 2}`} className="w-full aspect-square object-cover" /> : <div className="w-full aspect-square bg-slate-100" />}
                            {designEachPhoto && card?.status === 'working' && (
                              <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-white text-[11px] font-bold">Designing...</div>
                            )}
                            <div className="px-2 py-1 flex items-center justify-between gap-1">
                              <span className={`text-[10px] font-bold truncate ${card?.status === 'error' && designEachPhoto ? 'text-rose-600' : 'text-gray-600'}`}>
                                {i + 2}. {!designEachPhoto ? 'Original photo' : card?.status === 'error' ? 'Design failed' : showCard ? card.layoutName || 'Photocard' : 'Original photo'}
                              </span>
                              {designEachPhoto && photocardResult && card?.status !== 'working' && (
                                <button
                                  type="button"
                                  onClick={() => redesignExtraPhoto(p)}
                                  className="text-[10px] font-bold text-indigo-700 underline whitespace-nowrap"
                                >
                                  {card ? 'New Design' : 'Design'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {missingDesigns && !extraDesignsWorking && (
                      <button
                        type="button"
                        onClick={() => designAllExtraPhotos(photocardResult?.layout?.id)}
                        className="mt-2 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-xl border border-indigo-200"
                      >
                        Design all photos
                      </button>
                    )}
                    {extraDesignsWorking && <p className="mt-1 text-[11px] font-semibold text-indigo-700">Designing a photocard for each photo...</p>}
                    {extraPhotosUploading && <p className="mt-1 text-[11px] font-semibold text-amber-700">Uploading photos, posting will be ready in a moment.</p>}
                  </div>
                )}
              </div>

            </div>
          ))}

            {/* Final actions, at the very bottom of the preview */}
            <div className="pt-4 border-t border-gray-200 space-y-3">
            <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                setTimeout(() => document.querySelector('textarea[aria-label="Caption"]')?.focus({ preventScroll: true }), 400);
              }}
              className="px-3 py-3 rounded-xl border text-xs sm:text-sm font-bold transition bg-white border-gray-300 text-gray-700 hover:border-blue-400"
            >
              Preview / Edit
            </button>
            <button
              type="button"
              onClick={() => handlePublishClick(posts[0]?.caption, 0)}
              disabled={posts.length === 0 || publishing || scheduling || extraPhotosUploading || extraDesignsWorking || !posts[0]?.caption?.trim()}
              className="px-3 py-3 rounded-xl border text-xs sm:text-sm font-bold transition bg-blue-600 border-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {publishing ? 'Posting...' : 'Direct Post'}
            </button>
            <button
              type="button"
              onClick={() => setPreviewScheduleOpen((v) => !v)}
              disabled={posts.length === 0 || publishing || scheduling || extraPhotosUploading || extraDesignsWorking}
              className={`px-3 py-3 rounded-xl border text-xs sm:text-sm font-bold transition disabled:opacity-40 disabled:cursor-not-allowed ${
                previewScheduleOpen ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-indigo-300 text-indigo-700 hover:bg-indigo-50'
              }`}
            >
              Schedule Post
            </button>
          </div>

          {totalPhotos > 1 && (
            <p className="text-[11px] font-semibold text-gray-500 text-center">
              {totalPhotos} photos go together in one post.
            </p>
          )}

          {posts.length > 0 && !selectedPage && (
            <p className="text-[11px] font-semibold text-amber-700">
              Select a Facebook Page in My Profile first. Posts go to that Page.
            </p>
          )}

          {previewScheduleOpen && posts.length > 0 && (
            <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-col gap-3">
              <ScheduleTimePicker value={scheduleAt} onChange={setScheduleAt} />
              <button
                type="button"
                onClick={() => handleSchedule(posts[0]?.caption, photocardResult?.finalImageUrl, scheduleAt)}
                disabled={scheduling}
                className="self-start px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-60"
              >
                {scheduling ? 'Scheduling...' : `Confirm schedule${selectedPage ? ` on ${selectedPage.name}` : ''}`}
              </button>
            </div>
          )}

          {actionMessage.text && (
            <div
              className={`p-3 rounded-xl text-xs font-semibold flex items-center justify-between ${
                actionMessage.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              <span>{actionMessage.text}</span>
              {actionMessage.type === 'success' ? (
                <button type="button" onClick={() => navigate('/scheduled')} className="ml-2 underline font-bold whitespace-nowrap">
                  Open Scheduled Posts
                </button>
              ) : (
                <button type="button" onClick={() => setActionMessage({ type: '', text: '' })} className="ml-2 font-bold text-xs">
                  Close
                </button>
              )}
            </div>
          )}
            </div>
        </div>
      )}
    </div>
  );
};

export default RAGPostGenerator;
