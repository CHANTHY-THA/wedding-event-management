import { randomUUID } from 'node:crypto';
import type { Db } from './db.js';
import { HttpError } from './http.js';

export interface NewWeddingEvent {
  name: string;
  type: string;
  partnerOne: string;
  partnerTwo: string;
  date: string;
  time: string;
  venue: string;
  city: string;
  venueAddress: string;
  mapUrl: string;
  coverPhotoUrl: string;
  programAgenda: ProgramAgendaDay[];
  rsvpDeadline?: string;
}

export interface ProgramAgendaDay {
  date: string;
  programs: { name: string; time: string }[];
}

export interface WeddingEvent {
  id: string;
  name: string;
  type: string;
  time: string;
  details: {
    partnerOne: string;
    partnerTwo: string;
    date: string;
    venue: string;
    city: string;
    rsvpDeadline: string;
  };
  coverPhotoUrl: string;
  venueAddress: string;
  mapUrl: string;
  programAgenda: ProgramAgendaDay[];
  archived: boolean;
  managers: string[];
}

interface WeddingEventRow {
  id: string;
  name: string;
  type: string;
  time: string;
  partnerOne: string;
  partnerTwo: string;
  date: string;
  rsvpDeadline: string;
  venue: string;
  city: string;
  coverPhotoUrl: string;
  venueAddress: string;
  mapUrl: string;
  archived: boolean;
  managers: string[];
}

interface AgendaDayRow {
  eventId: string;
  dayIndex: number;
  date: string;
}

interface AgendaProgramRow {
  eventId: string;
  dayIndex: number;
  programIndex: number;
  name: string;
  time: string;
}

const MAX_COVER_PHOTO_LENGTH = 14_000_000;
const EVENT_COLUMNS = `id, name, type, time, partner_one AS "partnerOne",
  partner_two AS "partnerTwo", event_date::text AS date,
  rsvp_deadline::text AS "rsvpDeadline", venue, city, cover_photo_url AS "coverPhotoUrl",
  venue_address AS "venueAddress", map_url AS "mapUrl", archived, managers`;

function first<T>(rows: T[]): T {
  const row = rows[0];
  if (!row) {
    throw new Error('The database returned no event.');
  }
  return row;
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpError(400, 'Event details are required.');
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string, maxLength: number, required = false): string {
  if (value !== undefined && value !== null && typeof value !== 'string') {
    throw new HttpError(400, `${field} must be text.`);
  }
  const result = typeof value === 'string' ? value.trim() : '';
  if (required && !result) {
    throw new HttpError(400, `${field} is required.`);
  }
  if (result.length > maxLength) {
    throw new HttpError(400, `${field} is too long.`);
  }
  return result;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function parseCoverPhoto(value: unknown): string {
  const coverPhotoUrl = text(value, 'Cover photo', MAX_COVER_PHOTO_LENGTH);
  if (!coverPhotoUrl) {
    return '';
  }
  if (coverPhotoUrl.startsWith('data:')) {
    if (!/^data:image\/(?:jpeg|png|webp|gif|avif);base64,[A-Za-z0-9+/]+={0,2}$/.test(coverPhotoUrl)) {
      throw new HttpError(400, 'Cover photo must be a supported image.');
    }
    return coverPhotoUrl;
  }
  if (coverPhotoUrl.startsWith('blob:')) {
    throw new HttpError(400, 'Upload the cover photo again before saving.');
  }
  if (!coverPhotoUrl.startsWith('/') && !validHttpUrl(coverPhotoUrl)) {
    throw new HttpError(400, 'Cover photo must be a valid image URL.');
  }
  return coverPhotoUrl;
}

function parseProgramAgenda(value: unknown): ProgramAgendaDay[] {
  if (!Array.isArray(value) || value.length > 30) {
    throw new HttpError(400, 'Program agenda must contain up to 30 days.');
  }
  return value.map((entry, dayIndex) => {
    const day = object(entry);
    const date = text(day['date'], `Agenda day ${dayIndex + 1} date`, 10, true);
    if (!validDate(date)) {
      throw new HttpError(400, `Agenda day ${dayIndex + 1} must have a valid date.`);
    }
    const programs = day['programs'];
    if (!Array.isArray(programs) || programs.length < 1 || programs.length > 30) {
      throw new HttpError(400, `Agenda day ${dayIndex + 1} must have 1 to 30 programs.`);
    }
    return {
      date,
      programs: programs.map((program, programIndex) => {
        const item = object(program);
        const name = text(
          item['name'],
          `Agenda day ${dayIndex + 1} program ${programIndex + 1} name`,
          160,
          true,
        );
        const time = text(
          item['time'],
          `Agenda day ${dayIndex + 1} program ${programIndex + 1} time`,
          5,
          true,
        );
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
          throw new HttpError(400, 'Program time must be a valid time.');
        }
        return { name, time };
      }),
    };
  });
}

export function parseWeddingEvent(value: unknown): NewWeddingEvent {
  const input = object(value);
  const date = text(input['date'], 'Event date', 10, true);
  const rsvpDeadline = text(input['rsvpDeadline'], 'RSVP deadline', 10) || date;
  const time = text(input['time'], 'Event time', 5, true);
  if (!validDate(date)) {
    throw new HttpError(400, 'Event date must be a valid calendar date.');
  }
  if (!validDate(rsvpDeadline)) {
    throw new HttpError(400, 'RSVP deadline must be a valid calendar date.');
  }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new HttpError(400, 'Event time must be a valid time.');
  }

  const mapUrl = text(input['mapUrl'], 'Map link', 2048);
  if (mapUrl && !validHttpUrl(mapUrl)) {
    throw new HttpError(400, 'Map link must use HTTP or HTTPS.');
  }

  return {
    name: text(input['name'], 'Event name', 160, true),
    type: text(input['type'], 'Event type', 80, true),
    partnerOne: text(input['partnerOne'], 'Partner one', 120, true),
    partnerTwo: text(input['partnerTwo'], 'Partner two', 120, true),
    date,
    rsvpDeadline,
    time,
    venue: text(input['venue'], 'Venue', 160, true),
    city: text(input['city'], 'City', 120, true),
    venueAddress: text(input['venueAddress'], 'Venue address', 500),
    mapUrl,
    coverPhotoUrl: parseCoverPhoto(input['coverPhotoUrl']),
    programAgenda: parseProgramAgenda(input['programAgenda'] ?? []),
  };
}

function toWeddingEvent(
  row: WeddingEventRow,
  programAgenda: ProgramAgendaDay[],
): WeddingEvent {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    time: row.time,
    details: {
      partnerOne: row.partnerOne,
      partnerTwo: row.partnerTwo,
      date: row.date,
      venue: row.venue,
      city: row.city,
      rsvpDeadline: row.rsvpDeadline,
    },
    coverPhotoUrl: row.coverPhotoUrl,
    venueAddress: row.venueAddress,
    mapUrl: row.mapUrl,
    programAgenda,
    archived: row.archived,
    managers: row.managers,
  };
}

async function loadProgramAgendas(
  db: Db,
  weddingId: number,
  eventIds: string[],
): Promise<Map<string, ProgramAgendaDay[]>> {
  const agendas = new Map<string, ProgramAgendaDay[]>();
  if (!eventIds.length) {
    return agendas;
  }
  // Independent reads: run them together (one round trip instead of two on a remote database).
  const [days, programs] = await Promise.all([
    db.query<AgendaDayRow>(
      `SELECT event_id AS "eventId", day_index AS "dayIndex", event_date::text AS date
         FROM wedding_event_agenda_days
        WHERE wedding_id = $1 AND event_id = ANY($2::text[])
        ORDER BY event_id, day_index`,
      [weddingId, eventIds],
    ),
    db.query<AgendaProgramRow>(
      `SELECT event_id AS "eventId", day_index AS "dayIndex",
              program_index AS "programIndex", name, time
         FROM wedding_event_agenda_items
        WHERE wedding_id = $1 AND event_id = ANY($2::text[])
        ORDER BY event_id, day_index, program_index`,
      [weddingId, eventIds],
    ),
  ]);
  for (const day of days) {
    const agenda = agendas.get(day.eventId) ?? [];
    agenda.push({ date: day.date, programs: [] });
    agendas.set(day.eventId, agenda);
  }

  for (const program of programs) {
    const day = agendas.get(program.eventId)?.[program.dayIndex];
    if (!day) {
      throw new Error('An event agenda program has no agenda day.');
    }
    day.programs.push({ name: program.name, time: program.time });
  }
  return agendas;
}

async function saveProgramAgenda(
  db: Db,
  weddingId: number,
  eventId: string,
  programAgenda: ProgramAgendaDay[],
): Promise<void> {
  await db.query(
    'DELETE FROM wedding_event_agenda_days WHERE wedding_id = $1 AND event_id = $2',
    [weddingId, eventId],
  );
  if (!programAgenda.length) {
    return;
  }
  const json = JSON.stringify(programAgenda);
  await db.query(
    `INSERT INTO wedding_event_agenda_days (wedding_id, event_id, day_index, event_date)
     SELECT $1, $2, (day.ordinality - 1)::integer, (day.value->>'date')::date
       FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS day(value, ordinality)`,
    [weddingId, eventId, json],
  );
  await db.query(
    `INSERT INTO wedding_event_agenda_items
       (wedding_id, event_id, day_index, program_index, name, time)
     SELECT $1, $2, (day.ordinality - 1)::integer, (program.ordinality - 1)::integer,
            program.value->>'name', program.value->>'time'
       FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS day(value, ordinality)
       CROSS JOIN LATERAL jsonb_array_elements(day.value->'programs')
         WITH ORDINALITY AS program(value, ordinality)`,
    [weddingId, eventId, json],
  );
}

async function findWeddingEvent(
  db: Db,
  weddingId: number,
  id: string,
): Promise<WeddingEvent> {
  const rows = await db.query<WeddingEventRow>(
    `SELECT ${EVENT_COLUMNS} FROM wedding_events WHERE wedding_id = $1 AND id = $2`,
    [weddingId, id],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Event not found.');
  }
  const row = first(rows);
  const agendas = await loadProgramAgendas(db, weddingId, [id]);
  return toWeddingEvent(row, agendas.get(id) ?? []);
}

export async function listWeddingEvents(db: Db, weddingId: number): Promise<WeddingEvent[]> {
  const rows = await db.query<WeddingEventRow>(
    `SELECT ${EVENT_COLUMNS}
       FROM wedding_events
      WHERE wedding_id = $1
      ORDER BY created_at, id`,
    [weddingId],
  );
  const agendas = await loadProgramAgendas(
    db,
    weddingId,
    rows.map((row) => row.id),
  );
  return rows.map((row) => toWeddingEvent(row, agendas.get(row.id) ?? []));
}

export async function createWeddingEvent(
  db: Db,
  weddingId: number,
  input: NewWeddingEvent,
): Promise<WeddingEvent> {
  const id = randomUUID();
  await db.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO wedding_events
         (wedding_id, id, name, type, partner_one, partner_two, event_date, rsvp_deadline,
          time, venue, city, venue_address, map_url, cover_photo_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        weddingId,
        id,
        input.name,
        input.type,
        input.partnerOne,
        input.partnerTwo,
        input.date,
        input.rsvpDeadline ?? input.date,
        input.time,
        input.venue,
        input.city,
        input.venueAddress,
        input.mapUrl,
        input.coverPhotoUrl,
      ],
    );
    await saveProgramAgenda(tx, weddingId, id, input.programAgenda);
  });
  return findWeddingEvent(db, weddingId, id);
}

export async function updateWeddingEvent(
  db: Db,
  weddingId: number,
  id: string,
  input: NewWeddingEvent,
): Promise<WeddingEvent> {
  await db.transaction(async (tx) => {
    const rows = await tx.query<{ id: string }>(
      `UPDATE wedding_events SET
         name = $3, type = $4, partner_one = $5, partner_two = $6, event_date = $7,
         rsvp_deadline = $8, time = $9, venue = $10, city = $11, venue_address = $12,
         map_url = $13, cover_photo_url = $14, updated_at = now()
       WHERE wedding_id = $1 AND id = $2
       RETURNING id`,
      [
        weddingId,
        id,
        input.name,
        input.type,
        input.partnerOne,
        input.partnerTwo,
        input.date,
        input.rsvpDeadline ?? input.date,
        input.time,
        input.venue,
        input.city,
        input.venueAddress,
        input.mapUrl,
        input.coverPhotoUrl,
      ],
    );
    if (!rows.length) {
      throw new HttpError(404, 'Event not found.');
    }
    await saveProgramAgenda(tx, weddingId, id, input.programAgenda);
  });
  return findWeddingEvent(db, weddingId, id);
}

export async function setWeddingEventArchived(
  db: Db,
  weddingId: number,
  id: string,
  archived: boolean,
): Promise<WeddingEvent> {
  return db.transaction(async (tx) => {
    const event = await findWeddingEvent(tx, weddingId, id);
    if (event.archived === archived) {
      return event;
    }
    if (archived) {
      const activeEvents = await tx.query<{ id: string }>(
        `SELECT id FROM wedding_events
          WHERE wedding_id = $1 AND archived = FALSE
          ORDER BY id FOR UPDATE`,
        [weddingId],
      );
      if (activeEvents.length <= 1) {
        throw new HttpError(409, 'Keep at least one active event.');
      }
    }
    await tx.query(
      `UPDATE wedding_events SET archived = $3, updated_at = now()
        WHERE wedding_id = $1 AND id = $2`,
      [weddingId, id, archived],
    );
    return findWeddingEvent(tx, weddingId, id);
  });
}

export async function deleteWeddingEvent(
  db: Db,
  weddingId: number,
  id: string,
): Promise<void> {
  const rows = await db.query<{ id: string }>(
    'DELETE FROM wedding_events WHERE wedding_id = $1 AND id = $2 RETURNING id',
    [weddingId, id],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Event not found.');
  }
}

export async function addWeddingEventManager(
  db: Db,
  weddingId: number,
  id: string,
  value: unknown,
): Promise<WeddingEvent> {
  const email = text(value, 'Manager email', 254, true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'Enter a valid email address.');
  }
  const rows = await db.query<{ id: string }>(
    `UPDATE wedding_events SET managers = array_append(managers, $3), updated_at = now()
      WHERE wedding_id = $1 AND id = $2 AND NOT ($3 = ANY(managers))
      RETURNING id`,
    [weddingId, id, email],
  );
  if (!rows.length) {
    const event = await findWeddingEvent(db, weddingId, id);
    if (event.managers.includes(email)) {
      throw new HttpError(409, 'That manager has already been added.');
    }
  }
  return findWeddingEvent(db, weddingId, id);
}

export async function removeWeddingEventManager(
  db: Db,
  weddingId: number,
  id: string,
  value: unknown,
): Promise<WeddingEvent> {
  const email = text(value, 'Manager email', 254, true).toLowerCase();
  const rows = await db.query<{ id: string }>(
    `UPDATE wedding_events SET managers = array_remove(managers, $3), updated_at = now()
      WHERE wedding_id = $1 AND id = $2
      RETURNING id`,
    [weddingId, id, email],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Event not found.');
  }
  return findWeddingEvent(db, weddingId, id);
}
