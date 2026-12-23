import { describe, expect, it } from 'vitest';
import { expandMapLink } from '../src/map-links.js';

const FULL =
  'https://www.google.com/maps/place/Wedding+Hall/@13.0957,103.2022,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d13.0957!4d103.2022';

/** A fake network: each address answers with a redirect to the next one. */
function redirects(map: Record<string, string | null>) {
  const seen: string[] = [];
  const fetcher = async (url: string) => {
    seen.push(url);
    const location = map[url];
    return location
      ? new Response(null, { status: 302, headers: { location } })
      : new Response('ok', { status: 200 });
  };
  return { fetcher, seen };
}

describe('expandMapLink', () => {
  it('expands a short Google Maps link to the full link with the pin', async () => {
    const { fetcher } = redirects({ 'https://maps.app.goo.gl/abc123': FULL });
    expect(await expandMapLink('https://maps.app.goo.gl/abc123', fetcher)).toBe(FULL);
  });

  it('reads the real address behind a cookie-consent stop', async () => {
    const consent = `https://consent.google.com/m?continue=${encodeURIComponent(FULL)}`;
    const { fetcher } = redirects({ 'https://maps.app.goo.gl/abc123': consent });
    expect(await expandMapLink('https://maps.app.goo.gl/abc123', fetcher)).toBe(FULL);
  });

  it('leaves other links alone without going online', async () => {
    const { fetcher, seen } = redirects({});
    expect(await expandMapLink(FULL, fetcher)).toBe(FULL);
    expect(await expandMapLink('https://example.com/map', fetcher)).toBe('https://example.com/map');
    expect(await expandMapLink('not a link', fetcher)).toBe('not a link');
    expect(seen).toEqual([]);
  });

  it('keeps the short link when the redirect leaves Google or has no pin', async () => {
    const away = redirects({ 'https://maps.app.goo.gl/x': 'https://evil.example/maps/@1.5,2.5' });
    expect(await expandMapLink('https://maps.app.goo.gl/x', away.fetcher)).toBe(
      'https://maps.app.goo.gl/x',
    );
    const noPin = redirects({ 'https://maps.app.goo.gl/y': 'https://www.google.com/maps?q=Hall' });
    expect(await expandMapLink('https://maps.app.goo.gl/y', noPin.fetcher)).toBe(
      'https://maps.app.goo.gl/y',
    );
  });

  it('keeps the short link when the network fails', async () => {
    const failing = async () => {
      throw new Error('offline');
    };
    expect(await expandMapLink('https://maps.app.goo.gl/z', failing)).toBe(
      'https://maps.app.goo.gl/z',
    );
  });
});
