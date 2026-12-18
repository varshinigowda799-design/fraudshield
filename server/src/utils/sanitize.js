/**
 * Escape special regex characters so user search queries cannot cause ReDoS or invalid regex errors.
 */
const escapeRegex = (str = '') => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Strip whitespace and remove angle brackets from free-text inputs.
 */
const sanitizeText = (value = '') =>
  String(value)
    .replace(/[<>]/g, '')
    .trim();

/**
 * Generate a readable unique identifier with a domain prefix (e.g. TXN, ALT).
 */
const generateReadableId = (prefix) => {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `${prefix}-${ts}-${rand}`;
};

module.exports = {
  escapeRegex,
  sanitizeText,
  generateReadableId,
};
