import type { Db } from './db.js';
import type { SessionUser } from './auth/sessions.js';
import { HttpError } from './http.js';

export type NotificationKind = 'rsvp' | 'gift' | 'template-paid';

/** What each kind of notification carries, for the app to word in the user's language. */
export interface NotificationData {
  rsvp: {
    guestId: number;
    guestName: string;
    status: 'Confirmed' | 'Declined';
    attendees: number;
    /** The guest had answered before and changed their answer. */
    changed: boolean;
  };
  gift: {
    giftId: number;
    giverName: string;
    type: 'Cash' | 'Gift';
    amount: number;
    currency: 'USD' | 'KHR';
    item: string;
    recordedBy: string;
  };
  'template-paid': { templateId: string; templateName: string };
}

/** The bell shows this many, newest first; older ones still count while unread. */
const LIST_LIMIT = 30;

/** Notifications older than this are deleted, read or not, so the table stays small. */
export const NOTIFICATION_KEEP_DAYS = 90;
/** How often the servers run pruneNotifications (main.ts timer, worker.ts cron). */
export const NOTIFICATION_PRUNE_MS = 3_600_000;

/** Deletes notifications past NOTIFICATION_KEEP_DAYS; their read marks go with them (cascade). */
export async function pruneNotifications(db: Db): Promise<number> {
  const removed = await db.query<{ id: number }>(
    `DELETE FROM notifications
      WHERE created_at < now() - make_interval(days => $1)
      RETURNING id`,
    [NOTIFICATION_KEEP_DAYS],
  );
  return removed.length;
}

export async function createNotification<K extends NotificationKind>(
  db: Db,
  weddingId: number,
  kind: K,
  data: NotificationData[K],
  actorUserId: number | null = null,
): Promise<void> {
  await db.query(
    `INSERT INTO notifications (wedding_id, kind, data, actor_user_id) VALUES ($1, $2, $3, $4)`,
    [weddingId, kind, JSON.stringify(data), actorUserId],
  );
}

interface NotificationRow {
  id: number;
  kind: NotificationKind;
  data: unknown;
  created_at: Date;
  read: boolean;
}

/**
 * The user's notifications for their wedding, without the ones they caused themselves. Gifts
 * are private to the couple (and the helpers who record them), so planners never see them.
 */
export async function listNotifications(db: Db, user: SessionUser) {
  const visible = `n.wedding_id = $1 AND (n.actor_user_id IS NULL OR n.actor_user_id <> $2)
    ${user.role === 'couple' ? '' : `AND n.kind <> 'gift'`}`;
  const [rows, [count]] = await Promise.all([
    db.query<NotificationRow>(
      `SELECT n.id, n.kind, n.data, n.created_at, (r.user_id IS NOT NULL) AS read
         FROM notifications n
         LEFT JOIN notification_reads r ON r.notification_id = n.id AND r.user_id = $2
        WHERE ${visible}
        ORDER BY n.id DESC
        LIMIT ${LIST_LIMIT}`,
      [user.weddingId, user.userId],
    ),
    db.query<{ unread: number }>(
      `SELECT count(*)::int AS unread
         FROM notifications n
        WHERE ${visible}
          AND NOT EXISTS (
            SELECT 1 FROM notification_reads r WHERE r.notification_id = n.id AND r.user_id = $2
          )`,
      [user.weddingId, user.userId],
    ),
  ]);
  return {
    unread: count?.unread ?? 0,
    items: rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      // PGlite returns JSONB parsed, node-postgres too; a string would be a driver quirk.
      data: typeof row.data === 'string' ? JSON.parse(row.data) : row.data,
      createdAt: row.created_at.toISOString(),
      read: row.read,
    })),
  };
}

/** Marks some notifications read, or all of them when `ids` is 'all'. */
export async function markNotificationsRead(
  db: Db,
  user: SessionUser,
  ids: number[] | 'all',
): Promise<void> {
  if (ids !== 'all' && ids.length === 0) {
    return;
  }
  // Only the user's own wedding's notifications, so ids from elsewhere are ignored.
  await db.query(
    `INSERT INTO notification_reads (notification_id, user_id)
     SELECT n.id, $2 FROM notifications n
      WHERE n.wedding_id = $1 ${ids === 'all' ? '' : 'AND n.id = ANY($3::int[])'}
     ON CONFLICT DO NOTHING`,
    ids === 'all' ? [user.weddingId, user.userId] : [user.weddingId, user.userId, ids],
  );
}

/** Reads `{ ids: number[] }` or `{ all: true }` from a request body. */
export function parseReadRequest(body: unknown): number[] | 'all' {
  const input = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  if (input['all'] === true) {
    return 'all';
  }
  const ids = input['ids'];
  if (
    !Array.isArray(ids) ||
    ids.length > 100 ||
    !ids.every((id) => Number.isInteger(id) && id > 0 && id <= 2147483647)
  ) {
    throw new HttpError(400, 'Send the notification ids to mark as read, or all: true.');
  }
  return ids as number[];
}
