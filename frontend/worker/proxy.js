import { invitePage } from './invite-preview.js';

const RSVP_PATH = /^\/api\/public\/invitations\/([^/]+)\/rsvp\/?$/;
const INVITATION_PATH = /^\/api\/public\/invitations\/([^/]+)\/?$/;
const INVITE_PAGE_PATH = /^\/invite\/([^/]+)\/?$/;
const CAMBODIA_OFFSET = '+07:00';

/** A malformed % sequence in the URL must not crash the worker. */
function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** True when this visitor has made too many calls. Never blocks if the binding is missing. */
async function isLimited(limiter, request, token) {
  if (!limiter) {
    return false;
  }
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const { success } = await limiter.limit({ key: `${ip}:${token}` });
  return !success;
}

const tooManyRequests = () =>
  Response.json(
    { error: 'Too many requests' },
    { status: 429, headers: { 'Retry-After': '60' } },
  );

/** True once the RSVP deadline day has ended in Cambodia time. */
async function isRsvpClosed(request, env, token) {
  try {
    const response = await env.API.fetch(
      new Request(new URL(`/api/public/invitations/${encodeURIComponent(token)}`, request.url), {
        headers: { accept: 'application/json' },
      }),
    );
    if (!response.ok) {
      return false; // unknown invitation or API trouble: let the API answer for itself
    }
    const data = await response.json();
    const deadline = data?.event?.details?.rsvpDeadline;
    if (!deadline) {
      return false;
    }
    const end = new Date(`${deadline}T23:59:59${CAMBODIA_OFFSET}`).getTime();
    return !Number.isNaN(end) && Date.now() > end;
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Invitation page with link-preview tags.
    const pageMatch = url.pathname.match(INVITE_PAGE_PATH);
    if (pageMatch && request.method === 'GET') {
      return invitePage(request, env, safeDecode(pageMatch[1]));
    }

    // RSVP submit: rate limit first, then the deadline, then the API.
    const rsvpMatch = url.pathname.match(RSVP_PATH);
    if (rsvpMatch && request.method === 'POST') {
      const token = safeDecode(rsvpMatch[1]);
      if (await isLimited(env.RSVP_LIMITER, request, token)) {
        return tooManyRequests();
      }
      if (await isRsvpClosed(request, env, token)) {
        return Response.json({ error: 'RSVP is closed' }, { status: 403 });
      }
      return env.API.fetch(request);
    }

    // Invitation data used by the page.
    const invitationMatch = url.pathname.match(INVITATION_PATH);
    if (invitationMatch && request.method === 'GET') {
      if (await isLimited(env.INVITE_READ_LIMITER, request, safeDecode(invitationMatch[1]))) {
        return tooManyRequests();
      }
      return env.API.fetch(request);
    }

    // All other API calls go to the backend Worker.
    if (url.pathname.startsWith('/api/')) {
      return env.API.fetch(request);
    }

    // Everything else is the Angular site.
    return env.ASSETS.fetch(request);
  },
};