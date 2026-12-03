/**
 * OmniMarket AI - useRAGPost Custom Hook
 * Manages structured product inputs, image upload, AI post generation, and Facebook publishing.
 */

import { useState } from 'react';
import { aiService } from '../services/aiService';
import { facebookService } from '../services/facebookService';
import { postService } from '../services/postService';
import { normalizePricing } from '../utils/pricing';

export const MAX_EXTRA_PHOTOS = 9;

// Shrink a photo to max 1600px JPEG so uploads stay small
const resizeImageFile = (file, maxSide = 1600) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the photo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not open the photo.'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

export const useRAGPost = () => {
  const [productName, setProductName] = useState('');
  const [category, setCategory] = useState('');
  const [price, setPrice] = useState('');
  const [discount, setDiscount] = useState('');
  const [details, setDetails] = useState('');
  const [language, setLanguage] = useState(() => localStorage.getItem('captionLanguage') || 'bn');
  const [tone, setTone] = useState(() => localStorage.getItem('captionTone') || 'friendly');
  const [captionMeta, setCaptionMeta] = useState(null); // { aiUsed, structure, language, tone }
  const [regenerating, setRegenerating] = useState(false);

  // Extra product photos for a multi-photo post: { id, preview, url, status: 'uploading'|'ready'|'error', error }
  const [extraPhotos, setExtraPhotos] = useState([]);

  const chooseLanguage = (value) => {
    setLanguage(value);
    try { localStorage.setItem('captionLanguage', value); } catch { /* ignore */ }
  };
  const chooseTone = (value) => {
    setTone(value);
    try { localStorage.setItem('captionTone', value); } catch { /* ignore */ }
  };

  const pricing = normalizePricing(price, discount);
  const pricingErrors = pricing.errors;

  // Real Product Image State
  const [imageFile, setImageFile] = useState(null);
  const [imageUrl, setImageUrl] = useState('');
  const [imagePreviewUrl, setImagePreviewUrl] = useState('');
  const [photocardTheme, setPhotocardTheme] = useState('teal'); // 'teal' | 'blue'

  const [loading, setLoading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [posts, setPosts] = useState([]);
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  const clearFeedback = () => setFeedback({ type: '', message: '' });

  // Handle local file upload
  const handleFileUpload = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'error', message: 'Please upload a valid image file (PNG, JPG, WEBP).' });
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      setImageFile(file);
      setImagePreviewUrl(e.target.result);
      clearFeedback();
    };
    reader.readAsDataURL(file);
  };

  // Handle remote image URL
  const handleUrlChange = (url) => {
    setImageUrl(url);
    if (url && (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:image'))) {
      setImagePreviewUrl(url);
    } else if (!url) {
      if (!imageFile) setImagePreviewUrl('');
    }
  };

  const addExtraPhotos = async (fileList) => {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    const room = MAX_EXTRA_PHOTOS - extraPhotos.length;
    if (!files.length || room <= 0) return;
    const picked = files.slice(0, room);
    const entries = picked.map((file, i) => ({ id: `${Date.now()}_${i}`, file, preview: '', url: '', status: 'uploading', error: '' }));
    setExtraPhotos((list) => [...list, ...entries.map(({ file, ...rest }) => rest)]);

    await Promise.all(
      entries.map(async ({ id, file }) => {
        try {
          const dataUrl = await resizeImageFile(file);
          setExtraPhotos((list) => list.map((p) => (p.id === id ? { ...p, preview: dataUrl } : p)));
          const res = await postService.uploadImage(dataUrl);
          const url = res?.url || res?.data?.url || dataUrl;
          setExtraPhotos((list) => list.map((p) => (p.id === id ? { ...p, url, status: 'ready' } : p)));
        } catch (err) {
          setExtraPhotos((list) => list.map((p) => (p.id === id ? { ...p, status: 'error', error: err.message } : p)));
        }
      })
    );
  };

  const removeExtraPhoto = (id) => setExtraPhotos((list) => list.filter((p) => p.id !== id));

  const moveExtraPhoto = (id, delta) =>
    setExtraPhotos((list) => {
      const i = list.findIndex((p) => p.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const extraImageUrls = extraPhotos.filter((p) => p.status === 'ready' && p.url).map((p) => p.url);
  const extraPhotosUploading = extraPhotos.some((p) => p.status === 'uploading');

  const clearImage = () => {
    setImageFile(null);
    setImageUrl('');
    setImagePreviewUrl('');
  };

  // Generate marketing post dynamically based on user inputs
  // Returns the generated posts array (or [] on failure) so callers can chain publishing
  const generate = async (e, extra = {}) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!productName.trim() || !category.trim()) {
      setFeedback({
        type: 'error',
        message: 'Product Name and Category are required.'
      });
      return [];
    }
    if (!price.trim()) {
      setFeedback({ type: 'error', message: 'Product Price is required.' });
      return [];
    }
    if (pricingErrors.price || pricingErrors.discount) {
      setFeedback({ type: 'error', message: pricingErrors.price || pricingErrors.discount });
      return [];
    }

    setLoading(true);
    clearFeedback();

    try {
      const data = await aiService.generatePost({
        productName: productName.trim(),
        category: category.trim(),
        price: price.trim(),
        discount: discount.trim(),
        details: details.trim(),
        language,
        tone,
        ...extra
      });

      if (data.success || data.caption || data.posts) {
        const generatedPosts = data.posts || [{ caption: data.caption || data.text, platform: 'Facebook' }];
        setPosts(generatedPosts);
        setCaptionMeta({ aiUsed: data.aiUsed !== false, aiError: data.aiError || '', structure: data.structure || '', language: data.language, tone: data.tone });
        return generatedPosts;
      }
      setFeedback({ type: 'error', message: data.message || 'Failed to generate post.' });
      return [];
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err.message || 'Error communicating with backend server.'
      });
      return [];
    } finally {
      setLoading(false);
    }
  };

  // Edit the caption by hand
  const updateCaption = (text, index = 0) =>
    setPosts((list) => list.map((p, i) => (i === index ? { ...p, caption: text } : p)));

  // Ask AI for a different caption for the same product (keeps the photocard)
  const regenerateCaption = async (extra = {}) => {
    const current = posts[0]?.caption || '';
    setRegenerating(true);
    try {
      return await generate(null, {
        previousCaption: current,
        previousStructure: captionMeta?.structure || '',
        mode: 'regenerate',
        ...extra
      });
    } finally {
      setRegenerating(false);
    }
  };

  // Publish post + Photocard to Facebook Page
  const publishToFacebook = async (captionText, targetPlatform = 'Facebook', photocardDataUrl = null, pageId = null, extraUrlsOverride = null) => {
    setPublishing(true);
    clearFeedback();

    try {
      const data = await facebookService.publishPost({
        caption: captionText,
        imageUrl: photocardDataUrl || imagePreviewUrl || null,
        extraImageUrls: extraUrlsOverride || extraImageUrls,
        platform: targetPlatform,
        pageId
      });

      if (data.success) {
        return { success: true, data };
      } else {
        setFeedback({
          type: 'error',
          message: data.message || 'Publishing failed.'
        });
        return { success: false, message: data.message };
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err.message || 'An error occurred while publishing to Facebook.'
      });
      return { success: false, message: err.message };
    } finally {
      setPublishing(false);
    }
  };

  return {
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
    setLanguage: chooseLanguage,
    tone,
    setTone: chooseTone,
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
    imageFile,
    imageUrl,
    imagePreviewUrl,
    setImagePreviewUrl,
    photocardTheme,
    setPhotocardTheme,
    handleFileUpload,
    handleUrlChange,
    clearImage,
    loading,
    publishing,
    posts,
    setPosts,
    feedback,
    clearFeedback,
    generate,
    publishToFacebook
  };
};

export default useRAGPost;
