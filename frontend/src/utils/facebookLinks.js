/**
 * Build the public Facebook URL for a published post.
 * Graph API ids look like "{pageId}_{postId}" (feed posts) or a bare object id (photos);
 * facebook.com/{id} resolves both to the live post.
 */
export const facebookPostUrl = (postOrId) => {
  const id = String((postOrId && typeof postOrId === 'object' ? postOrId.facebookPostId : postOrId) || '').trim();
  if (!id || !/^[0-9_]+$/.test(id)) return '';
  return `https://www.facebook.com/${id}`;
};

/** Open the Facebook post when the card itself is clicked (not a button, link or text field inside it). */
export const openPostOnCardClick = (url) => (event) => {
  if (!url) return;
  if (event.target.closest('button, a, input, textarea, select, [data-no-card-link]')) return;
  if (window.getSelection && String(window.getSelection()).length > 0) return; // user is selecting text
  window.open(url, '_blank', 'noopener,noreferrer');
};
