/** Everyday colour names guests know, in English and Khmer, for the dress code swatches. */
const NAMED_COLORS: readonly { rgb: [number, number, number]; en: string; km: string }[] = [
  { rgb: [255, 255, 255], en: 'White', km: 'ស' },
  { rgb: [245, 238, 220], en: 'Cream', km: 'ក្រែម' },
  { rgb: [222, 200, 165], en: 'Beige', km: 'បេហ្ស' },
  { rgb: [201, 168, 104], en: 'Gold', km: 'មាស' },
  { rgb: [192, 192, 196], en: 'Silver', km: 'ប្រាក់' },
  { rgb: [128, 128, 128], en: 'Grey', km: 'ប្រផេះ' },
  { rgb: [20, 20, 20], en: 'Black', km: 'ខ្មៅ' },
  { rgb: [242, 211, 79], en: 'Yellow', km: 'លឿង' },
  { rgb: [240, 138, 60], en: 'Orange', km: 'ទឹកក្រូច' },
  { rgb: [246, 196, 170], en: 'Peach', km: 'ទឹកក្រូចស្រាល' },
  { rgb: [225, 168, 180], en: 'Pink', km: 'ផ្កាឈូក' },
  { rgb: [214, 76, 130], en: 'Hot pink', km: 'ផ្កាឈូកដិត' },
  { rgb: [176, 48, 48], en: 'Red', km: 'ក្រហម' },
  { rgb: [110, 31, 43], en: 'Maroon', km: 'ក្រហមចាស់' },
  { rgb: [200, 180, 225], en: 'Lavender', km: 'ស្វាយស្រាល' },
  { rgb: [110, 50, 140], en: 'Purple', km: 'ស្វាយ' },
  { rgb: [160, 200, 235], en: 'Light blue', km: 'ខៀវខ្ចី' },
  { rgb: [50, 100, 200], en: 'Blue', km: 'ខៀវ' },
  { rgb: [106, 115, 150], en: 'Slate blue', km: 'ខៀវប្រផេះ' },
  { rgb: [30, 40, 90], en: 'Navy', km: 'ខៀវចាស់' },
  { rgb: [160, 185, 150], en: 'Sage', km: 'បៃតងស្រាល' },
  { rgb: [60, 140, 80], en: 'Green', km: 'បៃតង' },
  { rgb: [30, 75, 50], en: 'Dark green', km: 'បៃតងចាស់' },
  { rgb: [140, 95, 60], en: 'Brown', km: 'ត្នោត' },
];

function parseHex(color: string): [number, number, number] | null {
  let hex = color.trim().replace(/^#/, '');
  if (/^[\da-f]{3}$/i.test(hex)) {
    hex = [...hex].map((digit) => digit + digit).join('');
  }
  if (!/^[\da-f]{6}$/i.test(hex)) {
    return null;
  }
  return [0, 2, 4].map((start) => parseInt(hex.slice(start, start + 2), 16)) as [
    number,
    number,
    number,
  ];
}

/**
 * The closest everyday name for a colour such as '#1a2456' ('Navy' / 'ខៀវចាស់'), or '' when the
 * value is not a hex colour.
 */
export function colorName(color: string, language: 'en' | 'km'): string {
  const rgb = parseHex(color);
  if (!rgb) {
    return '';
  }
  let best = NAMED_COLORS[0];
  let bestDistance = Infinity;
  for (const named of NAMED_COLORS) {
    // A "redmean" weighted distance: close to how different two colours look to people.
    const meanRed = (rgb[0] + named.rgb[0]) / 2;
    const [dr, dg, db] = rgb.map((value, index) => value - named.rgb[index]);
    const distance =
      (2 + meanRed / 256) * dr * dr + 4 * dg * dg + (2 + (255 - meanRed) / 256) * db * db;
    if (distance < bestDistance) {
      best = named;
      bestDistance = distance;
    }
  }
  return best[language];
}
