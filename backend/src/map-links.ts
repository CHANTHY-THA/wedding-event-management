/**
 * Short Google Maps links (maps.app.goo.gl/…) carry no coordinates, so an invitation map made
 * from one can only search the address and shows an area instead of the couple's pin. When such
 * a link is saved, follow its redirects to the full google.com/maps link, which has the exact
 * place (…/@lat,lng… and !3d…!4d…) and still opens the same spot.
 */

const SHORT_LINK_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl']);
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 4000;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

function isShortMapLink(url: URL): boolean {
  return (
    SHORT_LINK_HOSTS.has(url.hostname) &&
    (url.hostname === 'maps.app.goo.gl' || url.pathname.startsWith('/maps'))
  );
}

/** Redirects are followed only within Google, never to another server. */
function isGoogleHost(hostname: string): boolean {
  return (
    SHORT_LINK_HOSTS.has(hostname) ||
    /(^|\.)google\.[a-z.]+$/.test(hostname)
  );
}

function hasCoordinates(url: string): boolean {
  return /!3d-?\d|@-?\d{1,2}\.\d+,-?\d{1,3}\.\d+|[?&](q|ll)=-?\d{1,2}\.\d+,/.test(
    decodeURIComponentSafe(url),
  );
}

function decodeURIComponentSafe(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * The full Google Maps link behind a short one, or the link unchanged when it is not a short
 * Google Maps link or cannot be expanded (offline, timeout, unexpected answer).
 */
export async function expandMapLink(link: string, fetcher: Fetch = fetch): Promise<string> {
  let current: URL;
  try {
    current = new URL(link);
  } catch {
    return link;
  }
  if (!isShortMapLink(current)) {
    return link;
  }
  try {
    for (let hop = 0; hop < MAX_REDIRECTS; hop++) {
      const response = await fetcher(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const location = response.headers.get('location');
      if (response.status < 300 || response.status >= 400 || !location) {
        break;
      }
      let next = new URL(location, current);
      // A cookie-consent stop carries the real address in its "continue" parameter.
      const resume = next.hostname.startsWith('consent.') && next.searchParams.get('continue');
      if (resume) {
        next = new URL(resume);
      }
      if (next.protocol !== 'https:' || !isGoogleHost(next.hostname)) {
        break;
      }
      if (!isShortMapLink(next)) {
        const expanded = next.toString();
        return expanded.length <= 2048 && hasCoordinates(expanded) ? expanded : link;
      }
      current = next;
    }
  } catch {
    // Keep the couple's link as typed; the map then searches the address.
  }
  return link;
}
