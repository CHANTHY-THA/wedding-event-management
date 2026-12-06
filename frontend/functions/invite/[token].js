// Adds preview tags to /invite/:token so Telegram and Facebook show a card.
// Only public details are used: couple names, date, venue, cover photo. Never the guest's name.

const escapeHtml = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export async function onRequest({ request, params, env, next }) {
  const page = await next(); // the normal Angular index.html
  if (!(page.headers.get('content-type') ?? '').includes('text/html')) {
    return page;
  }

  const origin = new URL(request.url).origin;
  const token = String(params.token ?? '');

  let title = 'Wedding Invitation';
  let description = 'You are warmly invited to our wedding.';
  let imagePath = '/images/cover.jpg';

  try {
    const apiBase = env.API_ORIGIN || origin;
    const response = await fetch(
      `${apiBase}/api/public/invitations/${encodeURIComponent(token)}`,
      { headers: { accept: 'application/json' } },
    );
    if (response.ok) {
      const data = await response.json();
      const settings = data.settings ?? {};
      const event = data.event ?? {};
      const details = event.details ?? {};

      const nameOne = settings.nameOneEnglish || details.partnerOne || '';
      const nameTwo = settings.nameTwoEnglish || details.partnerTwo || '';
      if (nameOne && nameTwo) {
        title = `${nameOne} & ${nameTwo} – Wedding Invitation`;
      }

      const parts = [];
      if (details.date) {
        parts.push(
          new Date(`${details.date}T12:00:00Z`).toLocaleDateString('en-GB', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          }),
        );
      }
      if (details.venue) {
        parts.push(details.venue);
      }
      if (parts.length) {
        description = `You are warmly invited. ${parts.join(' · ')}`;
      }

      imagePath = settings.coverPhotoUrl || event.coverPhotoUrl || imagePath;
    }
  } catch {
    // API unreachable: keep the generic preview. The page itself still works.
  }

  const image = new URL(imagePath, origin).href; // previews need a full URL
  const url = `${origin}/invite/${encodeURIComponent(token)}`;
  const tags = `
    <meta name="description" content="${escapeHtml(description)}">
    <meta property="og:type" content="website">
    <meta property="og:title" content="${escapeHtml(title)}">
    <meta property="og:description" content="${escapeHtml(description)}">
    <meta property="og:image" content="${escapeHtml(image)}">
    <meta property="og:url" content="${escapeHtml(url)}">
    <meta name="twitter:card" content="summary_large_image">
  `;

  return new HTMLRewriter()
    .on('title', { element: (element) => element.setInnerContent(title) })
    .on('head', { element: (element) => element.append(tags, { html: true }) })
    .transform(page);
}