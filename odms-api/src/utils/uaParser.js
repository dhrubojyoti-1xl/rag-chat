/**
 * Thin wrapper around ua-parser-js that turns a raw User-Agent string into the
 * three fields the Visitor Logs module stores: browser, os, device.
 *
 * `device` is normalised to one of: desktop | mobile | tablet. ua-parser-js
 * leaves device.type undefined for desktops, so we default to 'desktop'.
 */
import { UAParser } from 'ua-parser-js';

export const parseUserAgent = (userAgent) => {
  if (!userAgent) {
    return { browser: null, os: null, device: 'desktop' };
  }

  const parser = new UAParser(userAgent);
  const result = parser.getResult();

  const browserName = result.browser?.name || null;
  const browserVersion = result.browser?.version
    ? String(result.browser.version).split('.')[0]
    : null;
  const browser = browserName
    ? browserVersion
      ? `${browserName} ${browserVersion}`
      : browserName
    : null;

  const osName = result.os?.name || null;
  const os = osName
    ? result.os?.version
      ? `${osName} ${result.os.version}`
      : osName
    : null;

  // ua-parser-js device.type is 'mobile' | 'tablet' | undefined (desktop).
  const device = result.device?.type === 'mobile'
    ? 'mobile'
    : result.device?.type === 'tablet'
      ? 'tablet'
      : 'desktop';

  return { browser, os, device };
};
