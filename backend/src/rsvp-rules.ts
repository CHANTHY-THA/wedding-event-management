// Server-side RSVP rules: deadline, payload checks, wish cleaning.

const CAMBODIA_OFFSET = '+07:00';
const MAX_MEAL_LENGTH = 100;
const MAX_WISH_LENGTH = 500;

export interface RsvpInput {
  status: 'Confirmed' | 'Declined';
  attendees: number;
  mealChoice: string;
  /** null means the client sent no wish, so the stored one must stay as it is. */
  wish: string | null;
}

export type ParsedRsvp = { ok: true; value: RsvpInput } | { ok: false; error: string };

/** True once the RSVP deadline day has ended in Cambodia time. */
export function isRsvpClosed(rsvpDeadline: string | null | undefined, now = Date.now()): boolean {
  if (!rsvpDeadline) {
    return false;
  }
  const end = new Date(`${rsvpDeadline}T23:59:59${CAMBODIA_OFFSET}`).getTime();
  return !Number.isNaN(end) && now > end;
}

/** Removes control characters, trims, and cuts to a number of whole characters. */
function clean(value: string, maxLength: number): string {
  const stripped = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  return [...stripped].slice(0, maxLength).join('');
}

/**
 * Checks and cleans an RSVP body. A declined reply always stores 0 attendees and no meal,
 * whatever the client sent, so old and new versions of the page both work.
 */
export function parseRsvpBody(body: unknown, partySize: number): ParsedRsvp {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, error: 'Invalid request' };
  }
  const input = body as Record<string, unknown>;
  if (input['status'] !== 'Confirmed' && input['status'] !== 'Declined') {
    return { ok: false, error: 'Invalid status' };
  }

  const attending = input['status'] === 'Confirmed';
  let attendees = 0;
  if (attending) {
    attendees = Number(input['attendees']);
    if (!Number.isInteger(attendees) || attendees < 1 || attendees > partySize) {
      return { ok: false, error: 'Invalid attendee count' };
    }
  }

  const meal = typeof input['mealChoice'] === 'string' ? input['mealChoice'] : '';
  const wish = typeof input['wish'] === 'string' ? clean(input['wish'], MAX_WISH_LENGTH) : null;

  return {
    ok: true,
    value: {
      status: input['status'],
      attendees,
      mealChoice: attending ? clean(meal, MAX_MEAL_LENGTH) : '',
      wish,
    },
  };
}