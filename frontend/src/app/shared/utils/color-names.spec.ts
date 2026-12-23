import { colorName } from './color-names';

describe('colorName', () => {
  it('should name dress code colours in English and Khmer', () => {
    expect(colorName('#ffffff', 'en')).toBe('White');
    expect(colorName('#1a2456', 'en')).toBe('Navy');
    expect(colorName('#1a2456', 'km')).toBe('ខៀវចាស់');
    expect(colorName('#6b7090', 'en')).toBe('Slate blue');
    expect(colorName('#e0a8b4', 'en')).toBe('Pink');
    expect(colorName('#a83232', 'km')).toBe('ក្រហម');
    expect(colorName('#fff', 'en')).toBe('White');
  });

  it('should give nothing for a value that is not a hex colour', () => {
    expect(colorName('rebeccapurple', 'en')).toBe('');
    expect(colorName('', 'km')).toBe('');
  });
});
