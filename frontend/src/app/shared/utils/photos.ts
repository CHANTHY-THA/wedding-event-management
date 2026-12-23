export const ACCEPTED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_PHOTO_BYTES = 8_000_000;

export interface PhotoCheck {
  accepted: File[];
  errors: string[];
}

/** Keeps JPG, PNG and WebP files up to 8 MB, and explains why any others were skipped. */
export function checkPhotoFiles(files: File[], limit = Infinity): PhotoCheck {
  const accepted: File[] = [];
  const errors: string[] = [];
  for (const file of files) {
    if (!ACCEPTED_PHOTO_TYPES.includes(file.type)) {
      errors.push(`${file.name}: choose a JPG, PNG, or WebP image.`);
    } else if (file.size > MAX_PHOTO_BYTES) {
      errors.push(`${file.name}: the file must be 8 MB or smaller.`);
    } else {
      accepted.push(file);
    }
  }
  if (accepted.length > limit) {
    errors.push(`Only ${limit} more ${limit === 1 ? 'photo' : 'photos'} can be added.`);
  }
  return { accepted: accepted.slice(0, limit), errors };
}

/** Longest side, in pixels, of a photo saved for the invitation album. */
export const ALBUM_PHOTO_MAX_SIDE = 1600;
/** Largest file the API accepts for the album (backend MAX_INVITATION_PHOTO_BYTES). */
export const ALBUM_PHOTO_MAX_BYTES = 3 * 1024 * 1024;

/**
 * Shrinks a photo to at most ALBUM_PHOTO_MAX_SIDE pixels and returns it as a JPEG data URL, so
 * a phone picture of several MB uploads as a few hundred KB. Where the browser cannot redraw
 * the image, a small enough file is sent as it is.
 */
export async function shrinkPhoto(file: File): Promise<string> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, ALBUM_PHOTO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('No canvas');
    }
    // JPEG has no transparency: give see-through PNGs a white background instead of black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    if (!dataUrl.startsWith('data:image/jpeg')) {
      throw new Error('No JPEG');
    }
    return dataUrl;
  } catch {
    if (file.size > ALBUM_PHOTO_MAX_BYTES) {
      throw new Error(`${file.name}: this photo is too large. Try a smaller copy.`);
    }
    return readAsDataUrl(file);
  }
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`${file.name}: the file could not be read.`));
    reader.readAsDataURL(file);
  });
}
