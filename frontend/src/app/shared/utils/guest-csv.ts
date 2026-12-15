import { Guest, NewGuest } from '../../core/wedding.models';
import { isValidParty } from './guests';

/**
 * Columns of the guest export. The first ones match the import template, so an exported file
 * can be edited and imported again (import ignores the extra columns).
 */
const EXPORT_HEADER = [
  'Khmer Name',
  'English Name',
  'group',
  'side',
  'relationship',
  'email',
  'phone',
  'partySize',
  'plusOnes',
  'children',
  'tags',
  'wish',
  'note',
  'language',
  'rsvp',
  'attending',
  'checkedIn',
  'invitationLink',
];

/**
 * Guests as CSV text (no byte-order mark; add one when saving for Excel).
 * `inviteBaseUrl` is the site origin used to build each guest's invitation link.
 */
export function guestsToCsv(guests: Guest[], inviteBaseUrl: string): string {
  const base = inviteBaseUrl.replace(/\/+$/, '');
  const rows = guests.map((guest) => [
    guest.name,
    guest.nickname ?? '',
    guest.group === 'New invitation' ? '' : guest.group,
    guest.side,
    guest.relationship,
    guest.email,
    guest.phone,
    guest.partySize,
    guest.plusOnes,
    guest.children,
    guest.tags.join('; '),
    guest.wish ?? '',
    guest.note ?? '',
    guest.language ?? '',
    guest.rsvp,
    guest.attendingCount,
    guest.checkedIn ? 'yes' : 'no',
    guest.invitationToken ? `${base}/invite/${guest.invitationToken}` : '',
  ]);
  return [EXPORT_HEADER, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

/**
 * One CSV cell: quotes values with commas, quotes or line breaks, and prefixes values starting
 * with = + - @ so spreadsheet apps show them as text instead of running them as formulas.
 */
function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export type GuestCsvResult =
  { ok: true; guests: NewGuest[]; skipped: number } | { ok: false; error: string };

/** Parses guest rows from CSV text. Rows with a missing name or invalid party counts are skipped. */
export function parseGuestCsv(contents: string): GuestCsvResult {
  if (contents.includes('\uFFFD')) {
    return {
      ok: false,
      error: 'The CSV contains unreadable text. Save it as CSV UTF-8 and import it again.',
    };
  }

  const rows = parseCsv(contents);
  if (rows === null) {
    return {
      ok: false,
      error: 'The CSV has an unclosed quoted field. Check the quotation marks and try again.',
    };
  }
  if (!rows.length) {
    return { ok: false, error: 'The CSV is empty.' };
  }

  const headers = rows[0].map((header) =>
    header
      .trim()
      .replace(/^﻿/, '')
      .toLowerCase()
      .replace(/[\s_-]/g, ''),
  );
  const primaryNameKey = headers.includes('khmername')
    ? 'khmername'
    : headers.includes('name')
      ? 'name'
      : 'englishname';
  const alternateNameKey = headers.includes('englishname')
    ? 'englishname'
    : headers.includes('nickname')
      ? 'nickname'
      : '';
  if (
    !headers.includes('khmername') &&
    !headers.includes('name') &&
    !headers.includes('englishname')
  ) {
    return {
      ok: false,
      error: 'The CSV needs a "Khmer Name", "Name", or "English Name" header.',
    };
  }

  const read = (row: string[], key: string): string => {
    const index = headers.indexOf(key);
    // Exports prefix values like "+855…" with ' (see csvCell); drop it so they round-trip.
    return index < 0 ? '' : (row[index] ?? '').trim().replace(/^'(?=[=+\-@])/, '');
  };
  const guests: NewGuest[] = [];
  let skipped = 0;
  for (const row of rows.slice(1)) {
    if (row.every((value) => !value.trim())) {
      continue;
    }
    const name = read(row, primaryNameKey) || (alternateNameKey ? read(row, alternateNameKey) : '');
    if (/^\?+(?:\s+\?+)*$/.test(name)) {
      return {
        ok: false,
        error: 'Khmer names became question marks. Save the file as CSV UTF-8 and import it again.',
      };
    }
    const partySize = Number(read(row, 'partysize') || 1);
    const plusOnes = Number(read(row, 'plusones') || 0);
    const children = Number(read(row, 'children') || 0);
    if (!name || !isValidParty(partySize, plusOnes, children)) {
      skipped++;
      continue;
    }
    const side = read(row, 'side').toLowerCase();
    guests.push({
      name,
      group: read(row, 'group') || 'Imported guests',
      partySize,
      plusOnes,
      children,
      side: side === 'bride' ? 'Bride' : side === 'groom' ? 'Groom' : 'Shared',
      relationship: read(row, 'relationship'),
      email: read(row, 'email'),
      phone: read(row, 'phone'),
      tags: read(row, 'tags')
        .split(';')
        .map((tag) => tag.trim())
        .filter(Boolean),
      ...(alternateNameKey && alternateNameKey !== primaryNameKey
        ? { nickname: read(row, alternateNameKey) }
        : {}),
      ...(headers.includes('wish') ? { wish: read(row, 'wish') } : {}),
      ...(headers.includes('note') ? { note: read(row, 'note') } : {}),
    });
  }
  return { ok: true, guests, skipped };
}

/** Minimal RFC 4180 parser. Returns null when a quoted field is never closed. */
export function parseCsv(input: string): string[][] | null {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    if (character === '"') {
      if (quoted && input[index + 1] === '"') {
        cell += '"';
        index++;
      } else {
        quoted = !quoted;
      }
    } else if (character === ',' && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && input[index + 1] === '\n') {
        index++;
      }
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }
  if (quoted) {
    return null;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
