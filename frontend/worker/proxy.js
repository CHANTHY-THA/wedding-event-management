import { invitePage } from './invite-preview.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const inviteMatch = url.pathname.match(/^\/invite\/([^/]+)\/?$/);
    if (inviteMatch && request.method === 'GET') {
      return invitePage(request, env, decodeURIComponent(inviteMatch[1]));
    }

    // API calls go to the backend Worker.
    if (url.pathname.startsWith('/api/')) {
      return env.API.fetch(request);
    }

    // Everything else is the Angular site.
    return env.ASSETS.fetch(request);
  },
};