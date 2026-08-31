// Country detection from the request, in two tiers:
//   1) A country header set by the host/CDN (Cloudflare's `CF-IPCountry`, Vercel,
//      or a configurable header via GEO_COUNTRY_HEADER) — fastest and most
//      reliable when the platform is fronted by such a CDN.
//   2) IP-based geolocation (geoip-lite) against the client IP — works with no
//      CDN in front, and reflects the exit IP of a VPN/proxy the visitor uses.
//
// Returns an uppercase ISO-2 code, or null if it can't be determined — callers
// fall back to the default (USD) package, so a miss is never fatal.
import geoip from 'geoip-lite';

// Best-effort client IP. `trust proxy` is enabled on the app, so req.ip already
// resolves the left-most X-Forwarded-For entry; we still read the raw header
// first in case a call path bypasses Express' resolution.
const getClientIp = (req) => {
  const xff = req.headers['x-forwarded-for'];
  if (xff && typeof xff === 'string') {
    const first = xff.split(',')[0].trim();
    if (first) return first;
  }
  return req.ip || req.socket?.remoteAddress || null;
};

// Strip an IPv4-mapped IPv6 prefix ("::ffff:1.2.3.4" → "1.2.3.4") so geoip-lite
// gets a plain address it can resolve.
const normalizeIp = (ip) => (ip || '').replace(/^::ffff:/i, '').trim();

const isValidCode = (code) =>
  /^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1';

export const detectCountry = (req) => {
  if (!req || !req.headers) return null;

  // 1) CDN/proxy-provided country header.
  const candidates = [
    process.env.GEO_COUNTRY_HEADER, // optional custom header name
    'cf-ipcountry', // Cloudflare
    'x-vercel-ip-country', // Vercel
    'x-country', // generic / manual override
    'x-geo-country',
  ].filter(Boolean);

  for (const name of candidates) {
    const val = req.headers[name.toLowerCase()];
    if (val && typeof val === 'string') {
      const code = val.trim().toUpperCase();
      // Cloudflare uses "XX"/"T1" for unknown/Tor; ignore those.
      if (isValidCode(code)) return code;
    }
  }

  // 2) IP-based geolocation fallback. Wrapped defensively so a lookup failure
  //    (bad IP, private/loopback address, missing data) degrades to the default
  //    package rather than throwing.
  try {
    const ip = normalizeIp(getClientIp(req));
    if (ip) {
      const geo = geoip.lookup(ip);
      const code = geo?.country ? geo.country.toUpperCase() : null;
      if (code && isValidCode(code)) return code;
    }
  } catch {
    // fall through to null
  }

  return null;
};
