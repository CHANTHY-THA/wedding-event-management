import { mapCoordinates } from './guest-invitation-page';

describe('mapCoordinates', () => {
  it('should read the pin from the usual Google Maps links', () => {
    expect(mapCoordinates('https://www.google.com/maps/@13.0957,103.2022,15z')).toBe(
      '13.0957,103.2022',
    );
    expect(mapCoordinates('https://maps.google.com/?q=13.0957,103.2022')).toBe('13.0957,103.2022');
    expect(
      mapCoordinates(
        'https://www.google.com/maps/place/Hall/@13.09,103.2,17z/data=!3m1!4b1!4m6!3m5!3d13.0957!4d103.2022',
      ),
    ).toBe('13.0957,103.2022');
  });

  it('should give nothing for a short link or an empty value', () => {
    expect(mapCoordinates('https://maps.app.goo.gl/AbCdEf')).toBe('');
    expect(mapCoordinates('')).toBe('');
    expect(mapCoordinates(undefined)).toBe('');
    expect(mapCoordinates('https://example.com/%E0%A4%A')).toBe('');
  });
});
