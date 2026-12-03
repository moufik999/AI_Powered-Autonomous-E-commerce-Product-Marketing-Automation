/**
 * OmniMarket AI - Generate Market Post Component
 * AI-Powered Dynamic Product Marketing Photocard Generator.
 * Integrates Gemini product analysis, dynamic template selection,
 * AI commercial background generation, Sharp composition, and direct Facebook Page publishing.
 */

import React, { useState, useEffect, useRef } from 'react';
import { useRAGPost } from '../hooks/useRAGPost';
import { removeImageBackground } from '../utils/photocardCompositor';
import { photocardService } from '../services/photocardService';
import { postService } from '../services/postService';
import { useAuth } from '../context/AuthContext';
import { useLocation, useNavigate } from 'react-router-dom';
import { analyticsService } from '../services/analyticsService';
import ScheduleTimePicker from './ScheduleTimePicker';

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
    ...extra
  });

  const applyPhotocard = (res) => {
    const photocard = res?.photocard || res?.data?.photocard || res?.data;
    if (photocard && photocard.finalImageUrl) {
      setPhotocardResult(photocard);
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
    setActionMessage({ type: '', text: '' });

    setPreviewScheduleOpen(false);

    const [generatedPosts, photocard] = await Promise.all([
      generatePostText(null, { pageId: selectedPage?.pageId, previousCaption: repostOf?.generatedCaption || undefined }),
      generatePhotocard()
    ]);
    const caption = generatedPosts?.[0]?.caption || photocard?.analysis?.marketingHeadline || '';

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
    const result = await publishToFacebook(captionText, 'Facebook', photocardUrl, selectedPage.pageId);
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

  const isGenerating = postLoading || generatingPhotocard;
  const isBusy = isGenerating || publishing || scheduling;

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
              Product Price <span className="text-gray-400 font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="Enter price (e.g., 185000 BDT or 1850 BDT)"
              className="w-full px-4 py-3 border border-gray-300 rounded-xl text-gray-900 bg-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm transition"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
              Discount <span className="text-gray-400 font-normal">(Optional)</span>
            </label>
            <input
              type="text"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              placeholder="Enter discount (e.g., 10% or 15000 BDT OFF)"
              className="w-full px-4 py-3 border border-gray-300 rounded-xl text-gray-900 bg-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm transition"
            />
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

        {/* Design layout picker */}
        <div className="pt-1">
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
            Photocard Design
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[{ id: 'auto', name: 'Auto (varied)', description: 'A different design each time, matched to the category' }, ...layouts].map((l) => (
              <button
                key={l.id}
                type="button"
                title={l.description}
                onClick={() => handleLayoutChange(l.id)}
                disabled={generatingPhotocard}
                className={`px-3 py-2 rounded-xl border text-xs font-bold text-left transition disabled:opacity-50 ${
                  layoutStyle === l.id
                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-md'
                    : 'bg-white border-gray-300 text-gray-700 hover:border-indigo-400'
                }`}
              >
                {l.name}
              </button>
            ))}
          </div>
        </div>

        {/* Primary Generate / Post / Schedule Button */}
        <button
          type="submit"
          disabled={isBusy || !productName.trim() || !category.trim()}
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

        {/* After generating: Preview / Direct Post / Schedule Post */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            disabled={posts.length === 0}
            className="px-3 py-2.5 rounded-xl border text-xs font-bold transition bg-white border-gray-300 text-gray-700 hover:border-blue-400 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Preview
          </button>
          <button
            type="button"
            onClick={() => handlePublishClick(posts[0]?.caption, 0)}
            disabled={posts.length === 0 || publishing || scheduling}
            className="px-3 py-2.5 rounded-xl border text-xs font-bold transition bg-blue-600 border-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {publishing ? 'Posting...' : 'Direct Post'}
          </button>
          <button
            type="button"
            onClick={() => setPreviewScheduleOpen((v) => !v)}
            disabled={posts.length === 0 || publishing || scheduling}
            className={`px-3 py-2.5 rounded-xl border text-xs font-bold transition disabled:opacity-40 disabled:cursor-not-allowed ${
              previewScheduleOpen ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-indigo-300 text-indigo-700 hover:bg-indigo-50'
            }`}
          >
            Schedule Post
          </button>
        </div>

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
              {/* Dynamic Post Caption */}
              <div className="p-4 bg-white rounded-2xl border border-gray-200 text-gray-800 text-sm whitespace-pre-wrap leading-relaxed shadow-sm">
                {post.caption}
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
              </div>

            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default RAGPostGenerator;
