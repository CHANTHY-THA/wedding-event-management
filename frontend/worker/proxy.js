export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // API calls go to the backend Worker.
    if (url.pathname.startsWith('/api/')) {
      return env.API.fetch(request);
    }

    // Everything else is the Angular site.
    return env.ASSETS.fetch(request);
  },
};