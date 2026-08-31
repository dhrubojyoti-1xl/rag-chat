/**
 * Server-side rich-text sanitisation — the single write-time defence for any
 * user-submitted HTML (support tickets, feature requests, replies).
 *
 * Client-side sanitisation (DOMPurify in the SPA) is a UX nicety only; THIS is
 * the authority. Every rich-text body must pass through `sanitizeRichText`
 * before it is stored, and `htmlToText` derives the plaintext used for search,
 * list previews and notifications.
 *
 * Allowlist matches the constrained editor toolbar: basic marks, lists,
 * blockquote, inline/block code, h2–h4, hr and links. Everything else — style,
 * class, event handlers, images, iframes, raw HTML — is discarded. Link hrefs
 * are limited to http/https/mailto (no `javascript:` / `data:`) and every link
 * is forced to rel="noopener noreferrer nofollow".
 */
import sanitizeHtml from 'sanitize-html';

// Reject oversize input BEFORE sanitising — sanitisers are DoS-able by huge
// input. 64 KB of HTML is a generous ceiling for a ticket/feature-request body.
export const MAX_RICH_TEXT_BYTES = 64 * 1024;

const SANITIZE_OPTIONS = {
  allowedTags: [
    'p', 'br', 'strong', 'em', 'u', 's',
    'ul', 'ol', 'li', 'blockquote',
    'code', 'pre', 'h2', 'h3', 'h4', 'hr', 'a',
  ],
  allowedAttributes: { a: ['href', 'title', 'rel'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { a: ['http', 'https', 'mailto'] },
  disallowedTagsMode: 'discard',
  transformTags: {
    // Force safe rel on every link; strip target so nothing can retarget frames.
    a: (tagName, attribs) => ({
      tagName: 'a',
      attribs: { ...attribs, rel: 'noopener noreferrer nofollow' },
    }),
  },
};

/** Sanitise dirty HTML to the allowlist above. Returns a safe HTML string. */
export const sanitizeRichText = (dirty) => {
  if (!dirty || typeof dirty !== 'string') return '';
  return sanitizeHtml(dirty, SANITIZE_OPTIONS);
};

/** Strip all tags → collapsed plaintext, for search/preview/notifications. */
export const htmlToText = (html) => {
  if (!html || typeof html !== 'string') return '';
  // Insert a space at block boundaries first, so "<h2>Bug</h2><p>Export…" does
  // not collapse into "BugExport…".
  const spaced = html
    .replace(/<\/(p|h2|h3|h4|li|ul|ol|blockquote|pre)>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ');
  return sanitizeHtml(spaced, { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * The empty-content trap: an editor that looks empty still posts `<p></p>` or
 * `<p><br></p>`. Validate against the STRIPPED plaintext length, never the HTML.
 */
export const isEffectivelyEmpty = (html) => htmlToText(html).length === 0;

/** True if the raw input exceeds the byte ceiling (check BEFORE sanitising). */
export const exceedsMaxBytes = (raw) =>
  typeof raw === 'string' && Buffer.byteLength(raw, 'utf8') > MAX_RICH_TEXT_BYTES;
