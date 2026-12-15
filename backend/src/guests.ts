import { randomUUID } from "node:crypto";
import type { Db } from "./db.js";
import { HttpError } from "./http.js";

/** What a planner may edit. RSVP, check-in and the invitation token are never taken from a client. */
export interface GuestInput {
  name: string;
  nickname: string;
  group: string;
  tags: string[];
  phone: string;
  email: string;
  partySize: number;
  plusOnes: number;
  children: number;
  side: "Bride" | "Groom" | "Shared";
  relationship: string;
  wish: string;
  note: string;
  language: GuestLanguage;
}

/** The language a guest's invitation opens in; '' follows the app default. */
export type GuestLanguage = "" | "en" | "km";

export interface GuestRow {
  id: number;
  name: string;
  nickname: string;
  guest_group: string;
  tags: string[] | null;
  phone: string;
  email: string;
  party_size: number;
  plus_ones: number;
  children: number;
  side: "Bride" | "Groom" | "Shared";
  relationship: string;
  rsvp: "Pending" | "Confirmed" | "Declined";
  attending_count: number;
  checked_in: boolean;
  meal_choice: string;
  wish: string;
  note: string;
  language: GuestLanguage;
  table_id: number | null;
  invitation_token: string;
  responded_at: Date | string | null;
  disabled_at: Date | string | null;
}

const COLUMNS = `id, name, nickname, guest_group, tags, phone, email, party_size, plus_ones,
  children, side, relationship, rsvp, attending_count, checked_in, meal_choice, wish, note,
  language, table_id, invitation_token, responded_at, disabled_at`;
const MAX_PARTY_SIZE = 20;

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => [...part][0] ?? "")
    .join("")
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
    plusOnes: row.plus_ones,
    children: row.children,
    side: row.side,
    relationship: row.relationship,
    rsvp: row.rsvp,
    attendingCount: row.attending_count,
    checkedIn: row.checked_in,
    mealChoice: row.meal_choice,
    wish: row.wish,
    note: row.note,
    language: row.language,
    tableId: row.table_id,
    invitationToken: row.invitation_token,
    respondedAt: row.responded_at
      ? new Date(row.responded_at).toISOString()
      : undefined,
    disabledAt: row.disabled_at
      ? new Date(row.disabled_at).toISOString()
      : null,
  };
}

function text(
  value: unknown,
  field: string,
  max: number,
  required = false,
): string {
  const result =
    typeof value === "string"
      ? value.trim()
      : value === undefined || value === null
        ? ""
        : null;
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
  if (typeof body !== "object" || body === null) {
    throw new HttpError(400, "Guest details are required.");
  }
  const input = body as Record<string, unknown>;

  const partySize = Number(input["partySize"] ?? 1);
  if (
    !Number.isInteger(partySize) ||
    partySize < 1 ||
    partySize > MAX_PARTY_SIZE
  ) {
    throw new HttpError(
      400,
      `Party size must be a whole number from 1 to ${MAX_PARTY_SIZE}.`,
    );
  }

  const plusOnes = Number(input["plusOnes"] ?? 0);
  const children = Number(input["children"] ?? 0);
  if (
    !Number.isInteger(plusOnes) ||
    plusOnes < 0 ||
    !Number.isInteger(children) ||
    children < 0 ||
    plusOnes + children > partySize
  ) {
    throw new HttpError(
      400,
      "Plus-ones and children must be valid and not exceed party size.",
    );
  }

  const side = input["side"] ?? "Shared";
  if (side !== "Bride" && side !== "Groom" && side !== "Shared") {
    throw new HttpError(400, "Wedding side must be Bride, Groom, or Shared.");
  }

  const rawTags = input["tags"] ?? [];
  if (!Array.isArray(rawTags) || rawTags.length > 20) {
    throw new HttpError(400, "Tags must be a list of up to 20 items.");
  }
  const tags = [
    ...new Set(rawTags.map((tag) => text(tag, "Tag", 40)).filter(Boolean)),
  ];

  const email = text(input["email"], "Email", 254);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "Email is not valid.");
  }

  const language = input["language"] ?? "";
  if (language !== "" && language !== "en" && language !== "km") {
    throw new HttpError(400, "Language must be English, Khmer, or the app default.");
  }

  return {
    name: text(input["name"], "Name", 120, true),
    nickname: text(input["nickname"], "Nickname", 120),
    group: text(input["group"], "Group", 80),
    tags,
    phone: text(input["phone"], "Phone", 40),
    email,
    partySize,
    plusOnes,
    children,
    side,
    relationship: text(input["relationship"], "Relationship", 120),
    wish: text(input["wish"], "Wish", 500),
    note: text(input["note"], "Note", 500),
    language,
  };
}

function first<T>(rows: T[]): T {
  const row = rows[0];
  if (!row) {
    throw new Error("The database returned no row.");
  }
  return row;
}

export function listGuests(
  db: Db,
  weddingId: number,
  disabled = false,
): Promise<GuestRow[]> {
  return db.query<GuestRow>(
    `SELECT ${COLUMNS} FROM guests
      WHERE wedding_id = $1 AND disabled_at IS ${disabled ? "NOT " : ""}NULL
      ORDER BY id DESC`,
    [weddingId],
  );
}

export async function createGuest(
  db: Db,
  weddingId: number,
  input: GuestInput,
): Promise<GuestRow> {
  const rows = await db.query<GuestRow>(
    `INSERT INTO guests
       (wedding_id, name, nickname, guest_group, tags, phone, email, party_size, plus_ones,
        children, side, relationship, wish, note, invitation_token, language)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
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
      input.plusOnes,
      input.children,
      input.side,
      input.relationship,
      input.wish,
      input.note,
      randomUUID().replaceAll("-", ""),
      input.language,
    ],
  );
  return first(rows);
}

/** All or nothing: one bad row leaves the list unchanged. */
export function createGuests(
  db: Db,
  weddingId: number,
  inputs: GuestInput[],
): Promise<GuestRow[]> {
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
       party_size = $9, plus_ones = $10, children = $11, side = $12, relationship = $13,
       wish = $14, note = $15, language = $16,
       attending_count = LEAST(attending_count, $9)
     WHERE id = $1 AND wedding_id = $2 AND disabled_at IS NULL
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
      input.plusOnes,
      input.children,
      input.side,
      input.relationship,
      input.wish,
      input.note,
      input.language,
    ],
  );
  if (!rows.length) {
    throw new HttpError(404, "Guest not found.");
  }
  return first(rows);
}

export type GuestLabelKind = "group" | "tag";

export interface GuestLabelChange {
  kind: GuestLabelKind;
  from: string;
  /** The new name; empty removes the label from every guest. */
  to: string;
}

export function parseGuestLabelChange(body: unknown): GuestLabelChange {
  if (typeof body !== "object" || body === null) {
    throw new HttpError(400, "Label details are required.");
  }
  const input = body as Record<string, unknown>;
  const kind = input["kind"];
  if (kind !== "group" && kind !== "tag") {
    throw new HttpError(400, "Kind must be group or tag.");
  }
  const max = kind === "group" ? 80 : 40;
  const label = kind === "group" ? "Group" : "Tag";
  const from = text(input["from"], label, max, true);
  const to = text(input["to"], label, max);
  if (from === to) {
    throw new HttpError(400, "The new name is the same as the old one.");
  }
  return { kind, from, to };
}

/**
 * Renames a group or tag on every guest of the wedding (disabled ones too), or removes it
 * when `to` is empty. Renaming a tag onto one a guest already has merges the two.
 */
export function renameGuestLabel(
  db: Db,
  weddingId: number,
  change: GuestLabelChange,
): Promise<GuestRow[]> {
  if (change.kind === "group") {
    return db.query<GuestRow>(
      `UPDATE guests SET guest_group = $3
        WHERE wedding_id = $1 AND guest_group = $2
        RETURNING ${COLUMNS}`,
      [weddingId, change.from, change.to],
    );
  }
  return db.query<GuestRow>(
    `UPDATE guests SET tags = CASE
        WHEN $3 = '' OR tags ? $3 THEN tags - $2::text
        ELSE (tags - $2::text) || jsonb_build_array($3::text)
      END
      WHERE wedding_id = $1 AND tags ? $2
      RETURNING ${COLUMNS}`,
    [weddingId, change.from, change.to],
  );
}

export async function disableGuests(
  db: Db,
  weddingId: number,
  ids: number[],
): Promise<number> {
  if (!ids.length) {
    return 0;
  }
  const marks = ids.map((_, index) => `$${index + 2}`).join(", ");
  const rows = await db.query<{ id: number }>(
    `UPDATE guests SET disabled_at = now()
      WHERE wedding_id = $1 AND disabled_at IS NULL AND id IN (${marks})
      RETURNING id`,
    [weddingId, ...ids],
  );
  return rows.length;
}

export async function restoreGuest(
  db: Db,
  weddingId: number,
  id: number,
): Promise<GuestRow> {
  const rows = await db.query<GuestRow>(
    `UPDATE guests SET disabled_at = NULL
      WHERE id = $1 AND wedding_id = $2
      RETURNING ${COLUMNS}`,
    [id, weddingId],
  );
  if (!rows.length) {
    throw new HttpError(404, "Guest not found.");
  }
  return first(rows);
}

export async function toggleCheckIn(
  db: Db,
  weddingId: number,
  id: number,
): Promise<GuestRow> {
  const rows = await db.query<GuestRow>(
    `UPDATE guests SET checked_in = NOT checked_in
     WHERE id = $1 AND wedding_id = $2 AND disabled_at IS NULL AND rsvp = 'Confirmed'
     RETURNING ${COLUMNS}`,
    [id, weddingId],
  );
  if (rows.length) {
    return first(rows);
  }
  const exists = await db.query<{ id: number }>(
    "SELECT id FROM guests WHERE id = $1 AND wedding_id = $2 AND disabled_at IS NULL",
    [id, weddingId],
  );
  throw exists.length
    ? new HttpError(409, "Only confirmed guests can be checked in.")
    : new HttpError(404, "Guest not found.");
}
