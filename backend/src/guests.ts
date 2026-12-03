import { randomUUID } from 'node:crypto';
import type { Db } from './db.js';
import { HttpError } from './http.js';

/** What a planner may edit. RSVP, check-in and the invitation token are never taken from a client. */
export interface GuestInput {
  name: string;
  nickname: string;
  group: string;
  tags: string[];
  phone: string;
  email: string;
  partySize: number;
  wish: string;
  note: string;
}

export interface GuestRow {
  id: number;
  name: string;
  nickname: string;
  guest_group: string;
  tags: string[] | null;
  phone: string;
  email: string;
  party_size: number;
  rsvp: 'Pending' | 'Confirmed' | 'Declined';
  attending_count: number;
  checked_in: boolean;
  meal_choice: string;
  wish: string;
  note: string;
  table_id: number | null;
  invitation_token: string;
  responded_at: Date | string | null;
}

const COLUMNS = `id, name, nickname, guest_group, tags, phone, email, party_size, rsvp,
  attending_count, checked_in, meal_choice, wish, note, table_id, invitation_token, responded_at`;

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => [...part][0] ?? '')
    .join('')
    .toUpperCase();
}

/** The shape the Angular app expects. */
export function guestView(row: GuestRow) {
  return {
    id: row.id,
    name: row.name,
    nickname: row.nickname,
    initials: initialsOf(row.name),
    group: row.guest_group,
    tags: row.tags ?? [],
    phone: row.phone,
    email: row.email,
    partySize: row.party_size,
    rsvp: row.rsvp,
    attendingCount: row.attending_count,
    checkedIn: row.checked_in,
    mealChoice: row.meal_choice,
    wish: row.wish,
    note: row.note,
    tableId: row.table_id,
    invitationToken: row.invitation_token,
    respondedAt: row.responded_at ? new Date(row.responded_at).toISOString() : undefined,
  };
}

function text(value: unknown, field: string, max: number, required = false): string {
  const result =
    typeof value === 'string' ? value.trim() : value === undefined || value === null ? '' : null;
  if (result === null) {
    throw new HttpError(400, `${field} must be text.`);
  }
  if (required && !result) {
    throw new HttpError(400, `${field} is required.`);
  }
  if (result.length > max) {
    throw new HttpError(400, `${field} is too long.`);
  }
  return result;
}

export function parseGuestInput(body: unknown): GuestInput {
  if (typeof body !== 'object' || body === null) {
    throw new HttpError(400, 'Guest details are required.');
  }
  const input = body as Record<string, unknown>;

  const partySize = Number(input['partySize'] ?? 1);
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 50) {
    throw new HttpError(400, 'Party size must be a whole number from 1 to 50.');
  }

  const rawTags = input['tags'] ?? [];
  if (!Array.isArray(rawTags) || rawTags.length > 20) {
    throw new HttpError(400, 'Tags must be a list of up to 20 items.');
  }
  const tags = [...new Set(rawTags.map((tag) => text(tag, 'Tag', 40)).filter(Boolean))];

  const email = text(input['email'], 'Email', 254);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'Email is not valid.');
  }

  return {
    name: text(input['name'], 'Name', 120, true),
    nickname: text(input['nickname'], 'Nickname', 120),
    group: text(input['group'], 'Group', 80),
    tags,
    phone: text(input['phone'], 'Phone', 40),
    email,
    partySize,
    wish: text(input['wish'], 'Wish', 500),
    note: text(input['note'], 'Note', 500),
  };
}

function first<T>(rows: T[]): T {
  const row = rows[0];
  if (!row) {
    throw new Error('The database returned no row.');
  }
  return row;
}

export function listGuests(db: Db, weddingId: number): Promise<GuestRow[]> {
  return db.query<GuestRow>(
    `SELECT ${COLUMNS} FROM guests WHERE wedding_id = $1 ORDER BY id DESC`,
    [weddingId],
  );
}

export async function createGuest(db: Db, weddingId: number, input: GuestInput): Promise<GuestRow> {
  const rows = await db.query<GuestRow>(
    `INSERT INTO guests
       (wedding_id, name, nickname, guest_group, tags, phone, email, party_size, wish, note, invitation_token)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11)
     RETURNING ${COLUMNS}`,
    [
      weddingId,
      input.name,
      input.nickname,
      input.group,
      JSON.stringify(input.tags),
      input.phone,
      input.email,
      input.partySize,
      input.wish,
      input.note,
      randomUUID().replaceAll('-', ''),
    ],
  );
  return first(rows);
}

/** All or nothing: one bad row leaves the list unchanged. */
export function createGuests(db: Db, weddingId: number, inputs: GuestInput[]): Promise<GuestRow[]> {
  return db.transaction(async (tx) => {
    const created: GuestRow[] = [];
    for (const input of inputs) {
      created.push(await createGuest(tx, weddingId, input));
    }
    return created;
  });
}

export async function updateGuest(
  db: Db,
  weddingId: number,
  id: number,
  input: GuestInput,
): Promise<GuestRow> {
  const rows = await db.query<GuestRow>(
    `UPDATE guests SET
       name = $3, nickname = $4, guest_group = $5, tags = $6::jsonb, phone = $7, email = $8,
       party_size = $9, wish = $10, note = $11,
       attending_count = LEAST(attending_count, $9)
     WHERE id = $1 AND wedding_id = $2
     RETURNING ${COLUMNS}`,
    [
      id,
      weddingId,
      input.name,
      input.nickname,
      input.group,
      JSON.stringify(input.tags),
      input.phone,
      input.email,
      input.partySize,
      input.wish,
      input.note,
    ],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Guest not found.');
  }
  return first(rows);
}

export async function deleteGuests(db: Db, weddingId: number, ids: number[]): Promise<number> {
  if (!ids.length) {
    return 0;
  }
  const marks = ids.map((_, index) => `$${index + 2}`).join(', ');
  const rows = await db.query<{ id: number }>(
    `DELETE FROM guests WHERE wedding_id = $1 AND id IN (${marks}) RETURNING id`,
    [weddingId, ...ids],
  );
  return rows.length;
}

export async function toggleCheckIn(db: Db, weddingId: number, id: number): Promise<GuestRow> {
  const rows = await db.query<GuestRow>(
    `UPDATE guests SET checked_in = NOT checked_in
     WHERE id = $1 AND wedding_id = $2 AND rsvp = 'Confirmed'
     RETURNING ${COLUMNS}`,
    [id, weddingId],
  );
  if (rows.length) {
    return first(rows);
  }
  const exists = await db.query<{ id: number }>(
    'SELECT id FROM guests WHERE id = $1 AND wedding_id = $2',
    [id, weddingId],
  );
  throw exists.length
    ? new HttpError(409, 'Only confirmed guests can be checked in.')
    : new HttpError(404, 'Guest not found.');
}