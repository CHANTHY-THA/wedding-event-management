import type { Db } from './db.js';
import { HttpError } from './http.js';

export type GiftType = 'Cash' | 'Gift';
export type GiftCurrency = 'USD' | 'KHR';

export interface GiftInput {
  guestId: number | null;
  giverName: string;
  type: GiftType;
  amount: number;
  currency: GiftCurrency;
  item: string;
  receivedAt: string;
  recordedBy: string;
  thanked: boolean;
  notes: string;
}

export interface GiftRecord extends GiftInput {
  id: number;
  guestGroup: string;
}

export interface GiftGuestOption {
  id: number;
  name: string;
  group: string;
}

type GiftRow = GiftRecord;

const GIFT_COLUMNS = `
  g.id, g.guest_id AS "guestId",
  COALESCE(guest.name, g.giver_name) AS "giverName",
  COALESCE(guest.guest_group, '') AS "guestGroup",
  g.type, g.amount::double precision AS amount, g.currency, g.item,
  g.received_at::text AS "receivedAt", g.recorded_by AS "recordedBy", g.thanked, g.notes`;

function first<T>(rows: T[]): T {
  const row = rows[0];
  if (!row) {
    throw new Error('The database returned no gift row.');
  }
  return row;
}

function text(value: unknown, field: string, maxLength: number, required = false): string {
  let textValue: string;
  if (typeof value !== 'string') {
    if (value === undefined || value === null) {
      textValue = '';
    } else {
      throw new HttpError(400, `${field} must be text.`);
    }
  } else {
    textValue = value;
  }
  const result = textValue.trim();
  if (required && !result) {
    throw new HttpError(400, `${field} is required.`);
  }
  if (result.length > maxLength) {
    throw new HttpError(400, `${field} is too long.`);
  }
  return result;
}

export function parseGiftInput(value: unknown): GiftInput {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpError(400, 'Gift details are required.');
  }
  const input = value as Record<string, unknown>;
  const type = input['type'];
  const currency = input['currency'];
  if (type !== 'Cash' && type !== 'Gift') {
    throw new HttpError(400, 'Gift type must be Cash or Gift.');
  }
  if (currency !== 'USD' && currency !== 'KHR') {
    throw new HttpError(400, 'Currency must be USD or KHR.');
  }

  const rawGuestId = input['guestId'] ?? null;
  const guestId = rawGuestId === null ? null : Number(rawGuestId);
  if (guestId !== null && (!Number.isInteger(guestId) || guestId <= 0)) {
    throw new HttpError(400, 'Guest is not valid.');
  }

  const rawAmount = input['amount'];
  const amount = typeof rawAmount === 'number' ? rawAmount : Number(rawAmount);
  if (!Number.isFinite(amount) || amount < 0 || (type === 'Cash' && amount <= 0)) {
    throw new HttpError(400, 'Cash amount must be greater than zero.');
  }

  const receivedAt = text(input['receivedAt'], 'Received date', 10, true);
  const date = new Date(`${receivedAt}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(receivedAt) ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== receivedAt
  ) {
    throw new HttpError(400, 'Received date must be a valid calendar date.');
  }

  const item = text(input['item'], 'Gift description', 160, type === 'Gift');
  const thanked = input['thanked'];
  if (typeof thanked !== 'boolean') {
    throw new HttpError(400, 'Thank-you status must be true or false.');
  }

  return {
    guestId,
    giverName: text(input['giverName'], 'Giver name', 120, true),
    type,
    amount: type === 'Cash' ? amount : 0,
    currency,
    item: type === 'Gift' ? item : '',
    receivedAt,
    recordedBy: text(input['recordedBy'], 'Recorded by', 120),
    thanked,
    notes: text(input['notes'], 'Notes', 1000),
  };
}

async function giftForWedding(db: Db, weddingId: number, id: number): Promise<GiftRecord> {
  const rows = await db.query<GiftRow>(
    `SELECT ${GIFT_COLUMNS}
       FROM gifts g
       LEFT JOIN guests guest ON guest.id = g.guest_id AND guest.wedding_id = g.wedding_id
      WHERE g.wedding_id = $1 AND g.id = $2`,
    [weddingId, id],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Gift not found.');
  }
  return first(rows);
}

async function validateGuest(db: Db, weddingId: number, input: GiftInput): Promise<GiftInput> {
  if (input.guestId === null) {
    return input;
  }
  const [guest] = await db.query<{ name: string }>(
    'SELECT name FROM guests WHERE id = $1 AND wedding_id = $2',
    [input.guestId, weddingId],
  );
  if (!guest) {
    throw new HttpError(400, 'The selected guest does not belong to this wedding.');
  }
  return { ...input, giverName: guest.name };
}

export async function listGifts(db: Db, weddingId: number): Promise<GiftRecord[]> {
  return db.query<GiftRow>(
    `SELECT ${GIFT_COLUMNS}
       FROM gifts g
       LEFT JOIN guests guest ON guest.id = g.guest_id AND guest.wedding_id = g.wedding_id
      WHERE g.wedding_id = $1
      ORDER BY g.received_at DESC, g.id DESC`,
    [weddingId],
  );
}

export function listGiftGuests(db: Db, weddingId: number): Promise<GiftGuestOption[]> {
  return db.query<GiftGuestOption>(
    `SELECT id, name, guest_group AS "group"
       FROM guests
      WHERE wedding_id = $1 AND disabled_at IS NULL
      ORDER BY name, id`,
    [weddingId],
  );
}

export async function createGift(
  db: Db,
  weddingId: number,
  details: GiftInput,
): Promise<GiftRecord> {
  const input = await validateGuest(db, weddingId, details);
  const rows = await db.query<{ id: number }>(
    `INSERT INTO gifts
       (wedding_id, guest_id, giver_name, type, amount, currency, item, received_at,
        recorded_by, thanked, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id`,
    [
      weddingId,
      input.guestId,
      input.giverName,
      input.type,
      input.amount,
      input.currency,
      input.item,
      input.receivedAt,
      input.recordedBy,
      input.thanked,
      input.notes,
    ],
  );
  return giftForWedding(db, weddingId, first(rows).id);
}

export async function updateGift(
  db: Db,
  weddingId: number,
  id: number,
  details: GiftInput,
): Promise<GiftRecord> {
  const input = await validateGuest(db, weddingId, details);
  const rows = await db.query<{ id: number }>(
    `UPDATE gifts SET
       guest_id = $3, giver_name = $4, type = $5, amount = $6, currency = $7, item = $8,
       received_at = $9, recorded_by = $10, thanked = $11, notes = $12
     WHERE id = $1 AND wedding_id = $2
     RETURNING id`,
    [
      id,
      weddingId,
      input.guestId,
      input.giverName,
      input.type,
      input.amount,
      input.currency,
      input.item,
      input.receivedAt,
      input.recordedBy,
      input.thanked,
      input.notes,
    ],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Gift not found.');
  }
  return giftForWedding(db, weddingId, id);
}

export async function setGiftThanked(
  db: Db,
  weddingId: number,
  id: number,
  thanked: boolean,
): Promise<GiftRecord> {
  const rows = await db.query<{ id: number }>(
    'UPDATE gifts SET thanked = $3 WHERE id = $1 AND wedding_id = $2 RETURNING id',
    [id, weddingId, thanked],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Gift not found.');
  }
  return giftForWedding(db, weddingId, id);
}

export async function deleteGift(db: Db, weddingId: number, id: number): Promise<void> {
  const rows = await db.query<{ id: number }>(
    'DELETE FROM gifts WHERE id = $1 AND wedding_id = $2 RETURNING id',
    [id, weddingId],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Gift not found.');
  }
}
