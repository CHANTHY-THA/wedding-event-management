import { Guest } from '../../core/wedding.models';
import { guestsToCsv, parseCsv, parseGuestCsv } from './guest-csv';

describe('guestsToCsv', () => {
  const guest: Guest = {
    id: 1,
    invitationToken: 'abc123',
    name: 'ចាន់រី',
    nickname: 'Chanrey',
    group: 'Work, CKSN',
    initials: 'ច',
    partySize: 3,
    attendingCount: 2,
    plusOnes: 1,
    children: 1,
    side: 'Groom',
    relationship: 'Friend',
    email: 'chanrey@example.com',
    phone: '+85512345678',
    tags: ['VIP', 'Says "hi"'],
    rsvp: 'Confirmed',
    checkedIn: true,
    mealChoice: '',
    wish: 'Congratulations!',
    note: '',
    language: 'km',
    tableId: null,
  };

  it('writes the details, RSVP and invitation link, escaping commas, quotes and formulas', () => {
    const rows = parseCsv(guestsToCsv([guest], 'https://example.com/'))!;
    expect(rows[0].slice(0, 3)).toEqual(['Khmer Name', 'English Name', 'group']);
    const row = Object.fromEntries(rows[0].map((header, index) => [header, rows[1][index]]));
    expect(row).toMatchObject({
      'Khmer Name': 'ចាន់រី',
      'English Name': 'Chanrey',
      group: 'Work, CKSN',
      phone: "'+85512345678",
      tags: 'VIP; Says "hi"',
      language: 'km',
      rsvp: 'Confirmed',
      attending: '2',
      checkedIn: 'yes',
      invitationLink: 'https://example.com/invite/abc123',
    });
  });

  it('can be imported again without losing details', () => {
    const result = parseGuestCsv('﻿' + guestsToCsv([guest], 'https://example.com'));
    expect(result).toEqual({
      ok: true,
      skipped: 0,
      guests: [
        expect.objectContaining({
          name: 'ចាន់រី',
          nickname: 'Chanrey',
          group: 'Work, CKSN',
          side: 'Groom',
          phone: '+85512345678',
          partySize: 3,
          plusOnes: 1,
          children: 1,
          tags: ['VIP', 'Says "hi"'],
          wish: 'Congratulations!',
        }),
      ],
    });
  });
});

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
    const result = parseGuestCsv('Khmer Name,English Name,Party Size\nសុខ ស្រីពៅ,Sok Srey Pov,2');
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
