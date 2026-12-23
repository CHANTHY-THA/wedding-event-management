const INVITATION_FONTS_ID = 'invitation-fonts';
const INVITATION_FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Moul&family=Moulpali&family=Battambang:wght@300;400;700&family=Noto+Serif+Khmer:wght@300&family=Great+Vibes&family=Lobster+Two:ital,wght@1,700&family=Alfa+Slab+One&display=swap';

/**
 * Adds the decorative invitation fonts (Moul, Moulpali, Battambang, Great Vibes; Noto Serif Khmer
 * Light for the free design's programme; Lobster Two and Alfa Slab One for its English cover)
 * to the page,
 * once. Only pages that show invitation designs call this, so the planner pages don't download
 * fonts they never use. Works during server rendering too (the link is part of the HTML).
 */
export function loadInvitationFonts(document: Document): void {
  if (document.getElementById(INVITATION_FONTS_ID)) {
    return;
  }
  const link = document.createElement('link');
  link.id = INVITATION_FONTS_ID;
  link.rel = 'stylesheet';
  link.href = INVITATION_FONTS_URL;
  document.head.appendChild(link);
}
