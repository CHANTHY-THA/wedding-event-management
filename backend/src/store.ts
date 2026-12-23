import { randomBytes } from "node:crypto";
import type { Db } from "./db.js";
import { HttpError } from "./http.js";
import { listWeddingEvents } from "./events.js";
import { listInvitationPhotos, pruneDesignImages } from "./invitation-photos.js";
import { createNotification, type NotificationData } from "./notifications.js";
import type {
  Currency,
  PaymentCheck,
  PaymentProvider,
} from "./payments/provider.js";
import { expandMapLink } from "./map-links.js";

export type OrderStatus = "pending" | "paid" | "expired" | "failed" | "review";
type InvitationSettingValue = string | boolean | string[];
type InvitationSettings = Record<string, InvitationSettingValue>;

interface OrderRow {
  id: number;
  reference: string;
  wedding_id: number;
  template_id: string;
  amount_cents: number;
  currency: Currency;
  status: OrderStatus;
  provider_ref: string | null;
  qr_string: string | null;
  expires_at: Date;
  paid_at: Date | null;
}

/** A payment that turns up this long after its QR expired still unlocks the template. */
const LATE_PAYMENT_HOURS = 24;

/** The catalogue as a wedding member sees it, and the design its guests see. */
export async function listTemplates(db: Db, weddingId: number, canUsePremium = false) {
  const templates = await db.query<{
    id: string;
    name: string;
    description: string;
    priceCents: number;
    listPriceCents: number;
    owned: boolean;
  }>(
    `SELECT t.id, t.name, t.description, t.price_cents AS "priceCents",
            t.list_price_cents AS "listPriceCents",
            ($2::boolean OR t.price_cents = 0 OR e.template_id IS NOT NULL) AS owned
       FROM templates t
       LEFT JOIN entitlements e ON e.template_id = t.id AND e.wedding_id = $1
      WHERE t.on_sale OR e.template_id IS NOT NULL
      ORDER BY t.sort_order, t.id`,
    [weddingId, canUsePremium],
  );
  const [wedding] = await db.query<{ active_template_id: string }>(
    "SELECT active_template_id FROM weddings WHERE id = $1",
    [weddingId],
  );
  return { templates, activeTemplateId: wedding.active_template_id };
}

/** Starts a purchase: reserves a reference, then asks the provider for a QR with the amount. */
export async function createOrder(
  db: Db,
  provider: PaymentProvider,
  ttlMinutes: number,
  buyer: { weddingId: number; userId: number; canUsePremium?: boolean },
  templateId: string,
): Promise<OrderRow> {
  const { templates } = await listTemplates(db, buyer.weddingId, buyer.canUsePremium);
  const template = templates.find((entry) => entry.id === templateId);
  if (!template) {
    throw new HttpError(404, "That template is not available.");
  }
  if (template.owned) {
    throw new HttpError(409, "You already own this template.");
  }

  const order = await insertOrder(
    db,
    provider.name,
    ttlMinutes,
    buyer,
    template,
  );
  try {
    const payment = await provider.createPayment({
      reference: order.reference,
      amountCents: order.amount_cents,
      currency: order.currency,
      expiresAt: order.expires_at,
    });
    const [updated] = await db.query<OrderRow>(
      "UPDATE orders SET provider_ref = $2, qr_string = $3 WHERE id = $1 RETURNING *",
      [order.id, payment.providerRef, payment.qrString],
    );
    await logEvent(db, order.id, "created", {
      providerRef: payment.providerRef,
    });
    return updated;
  } catch (error) {
    await db.query(`UPDATE orders SET status = 'failed' WHERE id = $1`, [
      order.id,
    ]);
    await logEvent(db, order.id, "create-failed", { message: String(error) });
    throw new HttpError(
      502,
      "The payment service is not available. Please try again.",
    );
  }
}

export async function findOrder(
  db: Db,
  orderId: number,
  weddingId: number,
): Promise<OrderRow> {
  const [order] = await db.query<OrderRow>(
    "SELECT * FROM orders WHERE id = $1 AND wedding_id = $2",
    [orderId, weddingId],
  );
  if (!order) {
    throw new HttpError(404, "Order not found.");
  }
  return order;
}

/**
 * Asks the provider about an unsettled order and records the answer: paid (template granted),
 * failed, or expired once its QR has run out. Settled orders are returned unchanged.
 */
export async function refreshOrder(
  db: Db,
  provider: PaymentProvider,
  order: OrderRow,
): Promise<OrderRow> {
  const lateLimit = order.expires_at.getTime() + LATE_PAYMENT_HOURS * 3_600_000;
  const checkable =
    order.provider_ref &&
    (order.status === "pending" ||
      (order.status === "expired" && Date.now() < lateLimit));
  if (!checkable) {
    return order;
  }

  const check = await provider.checkPayment(order.provider_ref!);
  if (check.status === "paid") {
    await settleOrder(db, order, check);
  } else if (check.status === "failed") {
    await db.query(
      `UPDATE orders SET status = 'failed' WHERE id = $1 AND status = 'pending'`,
      [order.id],
    );
    await logEvent(db, order.id, "failed", check.raw ?? {});
  } else if (
    order.status === "pending" &&
    order.expires_at.getTime() <= Date.now()
  ) {
    await db.query(
      `UPDATE orders SET status = 'expired' WHERE id = $1 AND status = 'pending'`,
      [order.id],
    );
  }
  return (
    await db.query<OrderRow>("SELECT * FROM orders WHERE id = $1", [order.id])
  )[0];
}

/**
 * Grants the template if the payment matches the order exactly. Runs in one transaction, and
 * the status check in the UPDATE means a payment seen twice (polling and callback) grants once.
 */
async function settleOrder(
  db: Db,
  order: OrderRow,
  check: Extract<PaymentCheck, { status: "paid" }>,
) {
  await db.transaction(async (tx) => {
    if (
      check.amountCents !== order.amount_cents ||
      check.currency !== order.currency
    ) {
      const [held] = await tx.query(
        `UPDATE orders SET status = 'review' WHERE id = $1 AND status IN ('pending', 'expired') RETURNING id`,
        [order.id],
      );
      if (held) {
        await logEvent(tx, order.id, "amount-mismatch", {
          expected: {
            amountCents: order.amount_cents,
            currency: order.currency,
          },
          received: {
            amountCents: check.amountCents,
            currency: check.currency,
          },
          raw: check.raw ?? null,
        });
      }
      return;
    }
    const [paid] = await tx.query(
      `UPDATE orders SET status = 'paid', paid_at = now()
        WHERE id = $1 AND status IN ('pending', 'expired') RETURNING id`,
      [order.id],
    );
    if (!paid) {
      return;
    }
    await tx.query(
      `INSERT INTO entitlements (wedding_id, template_id, order_id) VALUES ($1, $2, $3)
       ON CONFLICT (wedding_id, template_id) DO NOTHING`,
      [order.wedding_id, order.template_id, order.id],
    );
    await logEvent(tx, order.id, "paid", check.raw ?? {});
    // Payment can be confirmed later by the sweep, after the buyer left: tell every manager,
    // the buyer included.
    const [template] = await tx.query<{ name: string }>(
      "SELECT name FROM templates WHERE id = $1",
      [order.template_id],
    );
    await createNotification(tx, order.wedding_id, "template-paid", {
      templateId: order.template_id,
      templateName: template?.name ?? order.template_id,
    });
  });
}

/** Re-checks every order that could still be paid. Run on a timer by the server. */
export async function sweepOrders(
  db: Db,
  provider: PaymentProvider,
): Promise<void> {
  const orders = await db.query<OrderRow>(
    `SELECT * FROM orders
      WHERE status = 'pending'
         OR (status = 'expired' AND expires_at > now() - make_interval(hours => $1))`,
    [LATE_PAYMENT_HOURS],
  );
  for (const order of orders) {
    try {
      await refreshOrder(db, provider, order);
    } catch (error) {
      console.error(`Could not check order ${order.reference}:`, error);
    }
  }
}

/** Shows an owned template to the wedding's guests. */
export async function setActiveTemplate(
  db: Db,
  weddingId: number,
  templateId: string,
  canUsePremium = false,
): Promise<void> {
  const { templates } = await listTemplates(db, weddingId, canUsePremium);
  if (
    !templates.some((template) => template.id === templateId && template.owned)
  ) {
    throw new HttpError(403, "Buy this template before using it.");
  }
  await db.query("UPDATE weddings SET active_template_id = $2 WHERE id = $1", [
    weddingId,
    templateId,
  ]);
}

/** Invitation design settings are wedding-scoped and shared by every public guest link. */
export async function getInvitationSettings(
  db: Db,
  weddingId: number,
): Promise<InvitationSettings> {
  const [row] = await db.query<{ settings: InvitationSettings }>(
    'SELECT invitation_settings AS settings FROM weddings WHERE id = $1',
    [weddingId],
  );
  if (!row) {
    throw new HttpError(404, "Wedding not found.");
  }
  return withEventCover(db, weddingId, row.settings);
}

/**
 * Saves the changed settings. A `coverPhotoUrl` of null means "use the event's cover photo":
 * the setting is dropped, so the invitation follows the event's cover (as guests see it)
 * instead of storing a copy of that photo.
 */
export async function saveInvitationSettings(
  db: Db,
  weddingId: number,
  value: unknown,
): Promise<InvitationSettings> {
  const { settings, removed } = parseInvitationSettings(value);
  // A short Google Maps link becomes the full one, so the invitation map shows the exact pin.
  if (typeof settings.mapUrl === "string" && settings.mapUrl) {
    settings.mapUrl = await expandMapLink(settings.mapUrl);
  }
  const [row] = await db.query<{ settings: InvitationSettings }>(
    `UPDATE weddings
        SET invitation_settings = (invitation_settings - $3::text[]) || $2::jsonb
      WHERE id = $1 RETURNING invitation_settings AS settings`,
    [weddingId, JSON.stringify(settings), removed],
  );
  if (!row) {
    throw new HttpError(404, "Wedding not found.");
  }
  // Images replaced or removed in this save are not needed any more.
  await pruneDesignImages(db, weddingId, row.settings);
  return withEventCover(db, weddingId, row.settings);
}

/** Without a cover of its own, the invitation shows the event's cover, as on the guest page. */
async function withEventCover(
  db: Db,
  weddingId: number,
  settings: InvitationSettings,
): Promise<InvitationSettings> {
  if (settings["coverPhotoUrl"] !== undefined) {
    return settings;
  }
  const event = (await listWeddingEvents(db, weddingId)).find((item) => !item.archived);
  return event ? { ...settings, coverPhotoUrl: event.coverPhotoUrl } : settings;
}

/** What a guest's invitation page needs from the server. Public, so it reveals nothing else. */
export async function findInvitation(db: Db, token: string) {
  const [invitation] = await db.query<{
    templateId: string;
    weddingId: number;
    settings: InvitationSettings;
    name: string;
    partySize: number;
    rsvp: "Pending" | "Confirmed" | "Declined";
    attendingCount: number;
    mealChoice: string;
    wish: string;
    language: "" | "en" | "km";
  }>(
    `SELECT w.id AS "weddingId", w.active_template_id AS "templateId",
            w.invitation_settings AS settings, g.name, g.party_size AS "partySize",
            g.rsvp, g.attending_count AS "attendingCount", g.meal_choice AS "mealChoice", g.wish,
            g.language
       FROM guests g JOIN weddings w ON w.id = g.wedding_id
      WHERE g.invitation_token = $1 AND g.disabled_at IS NULL`,
    [token],
  );
  if (!invitation) {
    throw new HttpError(404, "Invitation not found.");
  }
  const [events, photos] = await Promise.all([
    listWeddingEvents(db, invitation.weddingId),
    listInvitationPhotos(db, invitation.weddingId),
  ]);
  const event = events.find((item) => !item.archived);
  return {
    templateId: invitation.templateId,
    settings: invitation.settings,
    // The album: addresses only (each photo loads from its own public URL), without names.
    photos: photos.map(({ id, url }) => ({ id, url })),
    event: event
      ? {
          time: event.time,
          details: event.details,
          coverPhotoUrl: event.coverPhotoUrl,
          venueAddress: event.venueAddress,
          mapUrl: event.mapUrl,
          programAgenda: event.programAgenda,
        }
      : null,
    guest: {
      name: invitation.name,
      partySize: invitation.partySize,
      rsvp: invitation.rsvp,
      attendingCount: invitation.attendingCount,
      mealChoice: invitation.mealChoice,
      wish: invitation.wish,
      language: invitation.language,
    },
  };
}

const INVITATION_STRING_FIELDS = new Set([
  "nameOne",
  "nameTwo",
  "nameOneEnglish",
  "nameTwoEnglish",
  "coverPhotoUrl",
  "backgroundImageUrl",
  "ceremonyTime",
  "lunarDate",
  "venueAddress",
  "mapUrl",
  "locationImageUrl",
  "invitationHeading",
  "invitationMessage",
  "invitationMessageEnglish",
  "programTitleKhmer",
  "programTitleEnglish",
  "programSubtitleKhmer",
  "programSubtitleEnglish",
  "thankYouHeading",
  "thankYouMessage",
  "thankYouMessageEnglish",
  "giftQrKhr",
  "giftQrUsd",
  "giftAccountName",
  "musicUrl",
  "telegramUrl",
  "facebookUrl",
  "tiktokUrl",
  "titleColor",
  "accentColor",
  "bodyColor",
  "contactPhone",
  "directionsKhmer",
  "directionsEnglish",
  "travelInfoKhmer",
  "travelInfoEnglish",
  "liveStreamUrl",
  "videoUrl",
  "sharePhotosUrl",
]);
const INVITATION_BOOLEAN_FIELDS = new Set([
  "autoPlayMusic",
  "textShadow",
  "fallingRoses",
  "showNamesOnCover",
  "askMealPreference",
]);
const INVITATION_ENUM_FIELDS: Record<string, readonly string[]> = {
  titleFont: ["template", "serif", "sans", "script"],
  galleryLayout: ["grid", "carousel"],
};

/**
 * Settings that earlier versions saved but that no longer exist. Couples' editors may still
 * send them back: they are accepted and deleted from the stored settings.
 */
const RETIRED_INVITATION_FIELDS = new Set(["openingStyle"]);

function parseInvitationSettings(value: unknown): {
  settings: InvitationSettings;
  removed: string[];
} {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new HttpError(400, "Invitation settings must be an object.");
  }
  const input = value as Record<string, unknown>;
  const settings: InvitationSettings = {};
  const removed: string[] = [];
  for (const [key, entry] of Object.entries(input)) {
    if (
      (key === "coverPhotoUrl" && entry === null) ||
      RETIRED_INVITATION_FIELDS.has(key)
    ) {
      removed.push(key);
    } else if (INVITATION_STRING_FIELDS.has(key)) {
      if (typeof entry !== "string" || entry.length > 5000) {
        throw new HttpError(400, `Invitation setting ${key} is invalid.`);
      }
      settings[key] = entry;
    } else if (INVITATION_BOOLEAN_FIELDS.has(key)) {
      if (typeof entry !== "boolean") {
        throw new HttpError(400, `Invitation setting ${key} is invalid.`);
      }
      settings[key] = entry;
    } else if (key === "dressCodeColors") {
      if (
        !Array.isArray(entry) ||
        entry.length > 20 ||
        !entry.every(
          (color) => typeof color === "string" && /^#[\da-fA-F]{6}$/.test(color),
        )
      ) {
        throw new HttpError(400, "Invitation dress-code colors are invalid.");
      }
      settings[key] = entry;
    } else if (INVITATION_ENUM_FIELDS[key]) {
      if (
        typeof entry !== "string" ||
        !INVITATION_ENUM_FIELDS[key].includes(entry)
      ) {
        throw new HttpError(400, `Invitation setting ${key} is invalid.`);
      }
      settings[key] = entry;
    } else {
      throw new HttpError(400, `Unknown invitation setting: ${key}.`);
    }
  }
  return { settings, removed };
}

/** Saves the RSVP submitted by the holder of a guest's private invitation link. */
export async function saveInvitationRsvp(
  db: Db,
  token: string,
  input: unknown,
): Promise<void> {
  if (typeof input !== "object" || input === null) {
    throw new HttpError(400, "A response is required.");
  }
  const body = input as Record<string, unknown>;
  const status = body["status"];
  const attendees = body["attendees"];
  const mealChoice = body["mealChoice"];
  const wish = body["wish"];
  if (status !== "Confirmed" && status !== "Declined") {
    throw new HttpError(400, "Choose whether you can attend.");
  }

  if (typeof attendees !== "number" || !Number.isInteger(attendees) || attendees < 0) {
    throw new HttpError(400, "Choose a valid guest count.");
  }
  if (typeof mealChoice !== "string" || mealChoice.trim().length > 100) {
    throw new HttpError(400, "Choose a valid meal preference.");
  }
  if (wish !== undefined && (typeof wish !== "string" || wish.trim().length > 500)) {
    throw new HttpError(400, "The wish is invalid.");
  }

  const [guest] = await db.query<{
    id: number;
    wedding_id: number;
    name: string;
    party_size: number;
    rsvp: string;
  }>(
    `SELECT id, wedding_id, name, party_size, rsvp FROM guests
      WHERE invitation_token = $1 AND disabled_at IS NULL`,
    [token],
  );
  if (!guest) {
    throw new HttpError(404, "Invitation not found.");
  }
  if (attendees > guest.party_size) {
    throw new HttpError(400, "The guest count exceeds this invitation.");
  }

  const notice: NotificationData["rsvp"] = {
    guestId: guest.id,
    guestName: guest.name,
    status,
    attendees: status === "Confirmed" ? attendees : 0,
    changed: guest.rsvp !== "Pending",
  };
  // One statement, so the guest waits for no extra round trip to the database: the reply is
  // saved and the couple's notification written together, or neither when the update misses.
  const updated = await db.query<{ id: number }>(
    `WITH updated AS (
       UPDATE guests
          SET rsvp = $2,
              attending_count = CASE WHEN $2 = 'Confirmed' THEN $3 ELSE 0 END,
              meal_choice = CASE WHEN $2 = 'Confirmed' THEN $4 ELSE '' END,
              checked_in = false,
              responded_at = now(),
              wish = COALESCE($5, wish)
        WHERE invitation_token = $1 AND disabled_at IS NULL AND party_size >= $3
        RETURNING wedding_id
     )
     INSERT INTO notifications (wedding_id, kind, data)
     SELECT wedding_id, 'rsvp', $6::jsonb FROM updated
     RETURNING id`,
    [token, status, attendees, mealChoice.trim(), wish, JSON.stringify(notice)],
  );
  if (!updated.length) {
    throw new HttpError(409, "This invitation changed. Please reload and try again.");
  }
}

/** The order as the buyer's browser sees it. */
export function orderView(order: OrderRow, provider: PaymentProvider) {
  return {
    id: order.id,
    reference: order.reference,
    templateId: order.template_id,
    amountCents: order.amount_cents,
    currency: order.currency,
    status: order.status,
    // Only an open order can still be paid, so only it needs its QR.
    qrString: order.status === "pending" ? order.qr_string : null,
    expiresAt: order.expires_at.toISOString(),
    paidAt: order.paid_at?.toISOString() ?? null,
    testMode: provider.testMode,
  };
}

async function insertOrder(
  db: Db,
  providerName: string,
  ttlMinutes: number,
  buyer: { weddingId: number; userId: number },
  template: { id: string; priceCents: number },
): Promise<OrderRow> {
  // References are random, so a clash is very unlikely; try again on the rare one.
  for (let attempt = 0; attempt < 5; attempt++) {
    const reference = `VW-${randomBytes(4).toString("hex").toUpperCase()}`;
    const [order] = await db.query<OrderRow>(
      `INSERT INTO orders (reference, wedding_id, template_id, created_by, amount_cents, currency,
                           provider, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'USD', $6, now() + make_interval(mins => $7))
       ON CONFLICT (reference) DO NOTHING
       RETURNING *`,
      [
        reference,
        buyer.weddingId,
        template.id,
        buyer.userId,
        template.priceCents,
        providerName,
        ttlMinutes,
      ],
    );
    if (order) {
      return order;
    }
  }
  throw new HttpError(500, "Could not create the order. Please try again.");
}

async function logEvent(
  db: Db,
  orderId: number,
  kind: string,
  payload: unknown,
): Promise<void> {
  await db.query(
    "INSERT INTO payment_events (order_id, kind, payload) VALUES ($1, $2, $3::jsonb)",
    [orderId, kind, JSON.stringify(payload)],
  );
}
