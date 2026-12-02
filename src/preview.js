// Short-lived previews of unpublished page text. A preview lives in the staff member's
// session and is referenced by a random token in the public page URL. Anyone without that
// session sees the normal published page, and previews expire after 30 minutes.
const crypto = require('crypto');

const TTL_MS = 30 * 60 * 1000;
const MAX_PREVIEWS = 5;

// Drop expired previews and keep the newest few so a long editing session cannot grow
// the session record without limit.
function prune(store) {
  const now = Date.now();
  const entries = Object.entries(store || {})
    .filter(([, preview]) => preview && now - preview.createdAt < TTL_MS);
  return Object.fromEntries(entries.slice(-MAX_PREVIEWS));
}

// Returns the token to put in the preview URL. `slug` is the section being edited, used for
// the "Back to editor" link; `overrides` maps section slugs to page_versions-shaped rows.
function createPreview(req, slug, overrides, label) {
  const store = prune(req.session.previews);
  const token = crypto.randomUUID();
  store[token] = { slug, overrides, label, createdAt: Date.now() };
  req.session.previews = store;
  return token;
}

function getPreview(req, token) {
  if (!token || typeof token !== 'string') return null;
  const preview = prune(req.session.previews)[token];
  return preview && Date.now() - preview.createdAt < TTL_MS ? preview : null;
}

module.exports = { createPreview, getPreview };
