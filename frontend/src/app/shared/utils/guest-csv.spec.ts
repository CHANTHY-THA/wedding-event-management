import { parseCsv, parseGuestCsv } from './guest-csv';

describe('parseCsv', () => {
  it('handles quoted commas, escaped quotes and CRLF line endings', () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3')).toEqual([
      ['a', 'b, c', 'say "hi"'],
      ['1', '2', '3'],
    ]);
  });

  it('returns null for an unclosed quoted field', () => {
    expect(parseCsv('name\n"Unclosed')).toBeNull();
  });
});

describe('parseGuestCsv', () => {
  it('normalizes headers and maps rows to guests', () => {
    const result = parseGuestCsv('﻿Name,Party Size,side,tags\nJamie Lee,2,groom,VIP; Transport');
    expect(result).toEqual({
      ok: true,
      skipped: 0,
      guests: [
        expect.objectContaining({
          name: 'Jamie Lee',
          group: 'Imported guests',
          partySize: 2,
          side: 'Groom',
          tags: ['VIP', 'Transport'],
        }),
      ],
    });
  });

  it('imports Khmer and English names from the CSV template columns', () => {
    const result = parseGuestCsv(
      'Khmer Name,English Name,Party Size\nសុខ ស្រីពៅ,Sok Srey Pov,2',
    );
    expect(result).toMatchObject({
      ok: true,
      guests: [{ name: 'សុខ ស្រីពៅ', nickname: 'Sok Srey Pov', partySize: 2 }],
    });
  });

  it('rejects Khmer names that were replaced with question marks', () => {
    expect(parseGuestCsv('Khmer Name,English Name\n??? ?????,Sok Srey Pov')).toEqual({
      ok: false,
      error: 'Khmer names became question marks. Save the file as CSV UTF-8 and import it again.',
    });
  });

  it('rejects text that could not be decoded as UTF-8', () => {
    expect(parseGuestCsv('Name\nSok\uFFFD')).toEqual({
      ok: false,
      error: 'The CSV contains unreadable text. Save it as CSV UTF-8 and import it again.',
    });
  });

  it('skips rows with invalid party counts', () => {
    const result = parseGuestCsv('name,partySize,plusOnes\nA,1,2\nB,21,0\nC,2,1');
    expect(result.ok && result.guests.map((guest) => guest.name)).toEqual(['C']);
    expect(result.ok && result.skipped).toBe(2);
  });

  it('requires a name column', () => {
    expect(parseGuestCsv('email\na@example.com').ok).toBe(false);
  });
});
