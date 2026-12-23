import {
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { AdminSession, LayoutMode, ThemeMode } from '../app/core/auth.service';
import type { AppNotification } from '../app/core/notifications.service';
import {
  BudgetExpense,
  GiftRecord,
  Guest,
  InvitationSettings,
  NewBudgetExpense,
  NewGiftRecord,
  NewGuest,
  ProgramAgendaDay,
  NewWeddingEvent,
  WeddingEventRecord,
  WeddingPhoto,
} from '../app/core/wedding.models';
import {
  FREE_TEMPLATE_ID,
  InvitationTemplateId,
  StoreTemplate,
  TemplateOrder,
} from '../app/core/invitation-templates';
import {
  SEED_GIFTS,
  SEED_GUESTS,
  SEED_INVITATION,
  WEDDING_DETAILS,
} from '../app/core/wedding-seed-data';
import { DEMO_ACCOUNTS } from '../app/features/login/demo-accounts';

const CATALOGUE: Omit<StoreTemplate, 'owned'>[] = [
  {
    id: 'split',
    name: 'Split photo & paper',
    description: 'Your photo fills the card, with glowing gold lettering and a gold name plaque.',
    priceCents: 0,
    listPriceCents: 0,
  },
  {
    id: 'overlay',
    name: 'Photo overlay',
    description: 'A full photo cover with gold names inside a gold frame.',
    priceCents: 1299,
    listPriceCents: 1499,
  },
  {
    id: 'floral',
    name: 'Classic floral cream',
    description: 'Cream watercolour paper, green leaves and an arched photo.',
    priceCents: 999,
    listPriceCents: 1199,
  },
  {
    id: 'royal',
    name: 'Royal night gold',
    description: 'Deep navy with an ornate gold border and a round photo.',
    priceCents: 2549,
    listPriceCents: 2999,
  },
  {
    id: 'watercolor',
    name: 'Blush watercolor gold',
    description: 'Blush watercolor paper, delicate florals and Khmer-inspired gold details.',
    priceCents: 0,
    listPriceCents: 0,
  },
];
const MAX_PARTY_SIZE = 20;

/**
 * An in-memory stand-in for the backend API (`backend/`), for component tests. It follows the
 * same rules as the real endpoints with the sandbox payment provider; the backend's own tests
 * cover the server side. TestBed creates a fresh one for every test.
 */
@Injectable({ providedIn: 'root' })
export class FakeApi {
  session: AdminSession | null = null;
  private guests = structuredClone(SEED_GUESTS);
  private nextGuestId = Math.max(...this.guests.map((guest) => guest.id)) + 1;
  private budgetTotal = 0;
  private budgetExpenses: BudgetExpense[] = [];
  private nextBudgetExpenseId = 1;
  private events: WeddingEventRecord[] = [
    {
      id: 'seed-wedding',
      name: `${WEDDING_DETAILS.partnerOne} & ${WEDDING_DETAILS.partnerTwo}`,
      type: 'Wedding',
      time: '17:00',
      details: structuredClone(WEDDING_DETAILS),
      coverPhotoUrl: '/images/cover.jpg',
      venueAddress: WEDDING_DETAILS.venue,
      mapUrl: '',
      programAgenda: [
        {
          date: WEDDING_DETAILS.date,
          programs: [{ name: 'Welcome & family blessing', time: '09:00' }],
        },
      ],
      archived: false,
      managers: [],
    },
  ];
  private nextEventId = 1;
  private gifts = structuredClone(SEED_GIFTS);
  private invitationSettings: InvitationSettings = structuredClone(SEED_INVITATION);
  /** The invitation album (like the invitation_photos table); empty, like a new wedding's. */
  readonly photos: WeddingPhoto[] = [];
  private designImageCount = 0;
  private nextGiftId = Math.max(...this.gifts.map((gift) => gift.id)) + 1;
  readonly owned = new Set<InvitationTemplateId>([FREE_TEMPLATE_ID]);
  activeTemplateId: InvitationTemplateId = FREE_TEMPLATE_ID;
  readonly orders = new Map<number, TemplateOrder>();
  /** Reset emails the API "sent", newest last. */
  readonly sentResetEmails: { to: string; token: string; language: string }[] = [];
  /** Unused reset tokens and the account each one is for. */
  private readonly resetLinks = new Map<string, string>();
  /** Layouts the admin chose, by email (like the users.layout_mode column). */
  private readonly layoutModes = new Map<string, LayoutMode>();
  /** The bell's notifications, newest first (like the notifications table). */
  readonly notifications: AppNotification[] = [];
  /** Themes each user chose, by email (like the users.theme_mode column). */
  private readonly themeModes = new Map<string, ThemeMode>();
  /** New passwords set through a reset link, by email. */
  private readonly changedPasswords = new Map<string, string>();

  handle(request: HttpRequest<unknown>): Observable<HttpResponse<unknown>> {
    const route = `${request.method} ${request.urlWithParams}`;
    const body = (request.body ?? {}) as Record<string, unknown>;
    let match: RegExpMatchArray | null;

    // Same rule as the real API (requireJsonForWrites): every change must be sent as JSON.
    // A request without a body (e.g. a bare http.delete) has no JSON Content-Type → 415.
    const contentType = request.headers.get('Content-Type') ?? request.detectContentTypeHeader();
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      !contentType?.startsWith('application/json')
    ) {
      return fail(415, 'Send the request as JSON.');
    }

    if (route === 'POST /api/auth/login') {
      return this.login(String(body['email'] ?? ''), String(body['password'] ?? ''));
    }
    if (route === 'POST /api/auth/logout') {
      this.session = null;
      return reply(null, 204);
    }
    if (route === 'POST /api/auth/forgot-password') {
      const email = String(body['email'] ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return fail(400, 'Enter a valid email address.');
      }
      // Like the real API: the same answer either way, a link only for real accounts.
      if (DEMO_ACCOUNTS.some((account) => account.email === email)) {
        const token = `fake-reset-${this.resetLinks.size + 1}`;
        this.resetLinks.set(token, email);
        this.sentResetEmails.push({ to: email, token, language: String(body['language']) });
      }
      return reply(null, 204);
    }
    if (route === 'POST /api/auth/reset-password') {
      const password = String(body['password'] ?? '');
      if (password.length < 12) {
        return fail(400, 'Choose a password between 12 and 256 characters.');
      }
      const email = this.resetLinks.get(String(body['token'] ?? ''));
      if (!email) {
        return fail(400, 'This reset link is invalid or has expired. Please request a new one.');
      }
      this.resetLinks.delete(String(body['token']));
      this.changedPasswords.set(email, password);
      this.session = null;
      return reply(null, 204);
    }
    if ((match = route.match(/^GET \/api\/public\/invitations\/(\w+)$/))) {
      const guest = this.guests.find(
        (entry) => entry.invitationToken === match![1] && !entry.disabledAt,
      );
      return guest
        ? reply({
            templateId: this.activeTemplateId,
            settings: structuredClone(this.invitationSettings),
            photos: this.photos.map(({ id, url }) => ({ id, url })),
            event: (() => {
              const event = this.events.find((entry) => !entry.archived);
              return event
                ? {
                    time: event.time,
                    details: event.details,
                    coverPhotoUrl: event.coverPhotoUrl,
                    venueAddress: event.venueAddress,
                    mapUrl: event.mapUrl,
                    programAgenda: event.programAgenda,
                  }
                : null;
            })(),
            guest: {
              name: guest.name,
              partySize: guest.partySize,
              rsvp: guest.rsvp,
              attendingCount: guest.attendingCount,
              mealChoice: guest.mealChoice,
              language: guest.language ?? '',
            },
          })
        : fail(404, 'Invitation not found.');
    }
    if ((match = route.match(/^POST \/api\/public\/invitations\/(\w+)\/rsvp$/))) {
      const guest = this.guests.find(
        (entry) => entry.invitationToken === match![1] && !entry.disabledAt,
      );
      const status = body['status'];
      const attendees = Number(body['attendees']);
      const mealChoice = body['mealChoice'];
      if (
        !guest ||
        (status !== 'Confirmed' && status !== 'Declined') ||
        !Number.isInteger(attendees) ||
        attendees < 1 ||
        attendees > guest.partySize ||
        typeof mealChoice !== 'string'
      ) {
        return fail(400, 'Invalid invitation response.');
      }
      // Like the real API: the couple and planner hear about every reply.
      this.notifications.unshift({
        id: this.notifications.length + 1,
        kind: 'rsvp',
        data: {
          guestId: guest.id,
          guestName: guest.name,
          status,
          attendees: status === 'Confirmed' ? attendees : 0,
          changed: guest.rsvp !== 'Pending',
        },
        createdAt: new Date().toISOString(),
        read: false,
      });
      guest.rsvp = status;
      guest.attendingCount = status === 'Confirmed' ? attendees : 0;
      guest.mealChoice = status === 'Confirmed' ? mealChoice : '';
      guest.checkedIn = false;
      guest.respondedAt = new Date().toISOString();
      return reply(null, 204);
    }
    if (!this.session) {
      return fail(401, 'Please sign in.');
    }
    if (
      request.url.startsWith('/api/guests') &&
      this.session.role !== 'couple' &&
      this.session.role !== 'planner'
    ) {
      return fail(403, 'Your role cannot do this.');
    }
    if (
      request.url.startsWith('/api/events') &&
      this.session.role !== 'couple' &&
      this.session.role !== 'planner'
    ) {
      return fail(403, 'Your role cannot do this.');
    }
    if (
      request.url.startsWith('/api/gifts') &&
      this.session.role !== 'couple' &&
      this.session.role !== 'helper'
    ) {
      return fail(403, 'Your role cannot do this.');
    }
    if (
      request.url.startsWith('/api/budget') &&
      this.session.role !== 'couple' &&
      this.session.role !== 'planner'
    ) {
      return fail(403, 'Your role cannot do this.');
    }
    if (route === 'GET /api/auth/me') {
      return reply(this.session);
    }
    if (route === 'PUT /api/auth/me/layout') {
      const layoutMode = body['layoutMode'];
      if (this.session.role !== 'couple') {
        return fail(403, 'Your role cannot do this.');
      }
      if (layoutMode !== 'workspace' && layoutMode !== 'sidebar') {
        return fail(400, 'Choose the workspace or sidebar layout.');
      }
      this.layoutModes.set(this.session.email, layoutMode);
      this.session = { ...this.session, layoutMode };
      return reply(this.session);
    }
    if (route === 'GET /api/notifications' || route === 'POST /api/notifications/read') {
      if (this.session.role !== 'couple' && this.session.role !== 'planner') {
        return fail(403, 'Your role cannot do this.');
      }
      // Read state is shared here; the real API keeps it per person.
      if (route.startsWith('POST')) {
        const ids = body['all'] === true ? null : body['ids'];
        if (ids !== null && !Array.isArray(ids)) {
          return fail(400, 'Send the notification ids to mark as read, or all: true.');
        }
        for (const item of this.notifications) {
          if (ids === null || (ids as number[]).includes(item.id)) {
            item.read = true;
          }
        }
      }
      return reply({
        unread: this.notifications.filter((item) => !item.read).length,
        items: this.notifications,
      });
    }
    if (route === 'PUT /api/auth/me/theme') {
      const themeMode = body['themeMode'];
      if (themeMode !== 'system' && themeMode !== 'light' && themeMode !== 'dark') {
        return fail(400, 'Choose the system, light or dark theme.');
      }
      this.themeModes.set(this.session.email, themeMode);
      this.session = { ...this.session, themeMode };
      return reply(this.session);
    }
    if (route === 'GET /api/events') {
      return reply(this.events);
    }
    if (route === 'POST /api/events') {
      const details = parseWeddingEventInput(body);
      if (!details) {
        return fail(400, 'Invalid event details.');
      }
      const event = makeWeddingEvent(`fake-event-${this.nextEventId++}`, details);
      this.events.push(event);
      return reply(event, 201);
    }
    if ((match = route.match(/^PUT \/api\/events\/([^/?]+)$/))) {
      const index = this.events.findIndex((event) => event.id === decodeURIComponent(match![1]));
      const details = parseWeddingEventInput(body);
      if (index < 0) {
        return fail(404, 'Event not found.');
      }
      if (!details) {
        return fail(400, 'Invalid event details.');
      }
      this.events[index] = {
        ...makeWeddingEvent(this.events[index].id, details),
        archived: this.events[index].archived,
        managers: this.events[index].managers,
      };
      return reply(this.events[index]);
    }
    if ((match = route.match(/^PATCH \/api\/events\/([^/?]+)\/archive$/))) {
      const index = this.events.findIndex((event) => event.id === decodeURIComponent(match![1]));
      if (index < 0) {
        return fail(404, 'Event not found.');
      }
      if (typeof body['archived'] !== 'boolean') {
        return fail(400, 'Archived must be true or false.');
      }
      if (
        body['archived'] &&
        !this.events[index].archived &&
        this.events.filter((event) => !event.archived).length <= 1
      ) {
        return fail(409, 'Keep at least one active event.');
      }
      this.events[index] = { ...this.events[index], archived: body['archived'] };
      return reply(this.events[index]);
    }
    if ((match = route.match(/^POST \/api\/events\/([^/?]+)\/managers$/))) {
      const index = this.events.findIndex((event) => event.id === decodeURIComponent(match![1]));
      const email = typeof body['email'] === 'string' ? body['email'].trim().toLowerCase() : '';
      if (index < 0) {
        return fail(404, 'Event not found.');
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return fail(400, 'Enter a valid email address.');
      }
      if (this.events[index].managers.includes(email)) {
        return fail(409, 'That manager has already been added.');
      }
      this.events[index] = {
        ...this.events[index],
        managers: [...this.events[index].managers, email],
      };
      return reply(this.events[index]);
    }
    if ((match = route.match(/^DELETE \/api\/events\/([^/?]+)\/managers$/))) {
      const index = this.events.findIndex((event) => event.id === decodeURIComponent(match![1]));
      const email = typeof body['email'] === 'string' ? body['email'].trim().toLowerCase() : '';
      if (index < 0) {
        return fail(404, 'Event not found.');
      }
      this.events[index] = {
        ...this.events[index],
        managers: this.events[index].managers.filter((manager) => manager !== email),
      };
      return reply(this.events[index]);
    }
    if ((match = route.match(/^DELETE \/api\/events\/([^/?]+)$/))) {
      const index = this.events.findIndex((event) => event.id === decodeURIComponent(match![1]));
      if (index < 0) {
        return fail(404, 'Event not found.');
      }
      this.events.splice(index, 1);
      return reply(null, 204);
    }
    if (route === 'GET /api/budget') {
      return reply({ total: this.budgetTotal, expenses: this.budgetExpenses });
    }
    if (route === 'PUT /api/budget') {
      const total = body['total'];
      if (
        typeof total !== 'number' ||
        !Number.isFinite(total) ||
        total < 0 ||
        total > 999999999999.99 ||
        Math.abs(total * 100 - Math.round(total * 100)) > 0.000001
      ) {
        return fail(400, 'Total budget must be a valid amount.');
      }
      this.budgetTotal = total;
      return reply({ total });
    }
    if (route === 'POST /api/budget/expenses') {
      const details = parseBudgetExpense(body);
      return details
        ? reply(this.createBudgetExpense(details), 201)
        : fail(400, 'Invalid budget details.');
    }
    if ((match = route.match(/^PUT \/api\/budget\/expenses\/(\d+)$/))) {
      const index = this.budgetExpenses.findIndex((expense) => expense.id === Number(match![1]));
      const details = parseBudgetExpense(body);
      if (index < 0) {
        return fail(404, 'Budget item not found.');
      }
      if (!details) {
        return fail(400, 'Invalid budget details.');
      }
      this.budgetExpenses[index] = { ...details, id: this.budgetExpenses[index].id };
      return reply(this.budgetExpenses[index]);
    }
    if ((match = route.match(/^DELETE \/api\/budget\/expenses\/(\d+)$/))) {
      const index = this.budgetExpenses.findIndex((expense) => expense.id === Number(match![1]));
      if (index < 0) {
        return fail(404, 'Budget item not found.');
      }
      this.budgetExpenses.splice(index, 1);
      return reply(null, 204);
    }
    if (route === 'GET /api/gifts') {
      return reply(this.gifts);
    }
    if (route === 'GET /api/gifts/guests') {
      return reply(
        this.guests
          .filter((guest) => !guest.disabledAt)
          .map(({ id, name, group }) => ({ id, name, group })),
      );
    }
    if (route === 'POST /api/gifts') {
      const details = parseGiftInput(body);
      const normalized = details ? this.normalizeGift(details) : null;
      return normalized
        ? reply(this.createGift(normalized), 201)
        : fail(400, 'Invalid gift details.');
    }
    if ((match = route.match(/^PUT \/api\/gifts\/(\d+)$/))) {
      const index = this.gifts.findIndex((gift) => gift.id === Number(match![1]));
      const details = parseGiftInput(body);
      const normalized = details ? this.normalizeGift(details) : null;
      if (index < 0) {
        return fail(404, 'Gift not found.');
      }
      if (!normalized) {
        return fail(400, 'Invalid gift details.');
      }
      this.gifts[index] = { ...normalized, id: this.gifts[index].id };
      return reply(this.gifts[index]);
    }
    if ((match = route.match(/^PATCH \/api\/gifts\/(\d+)\/thank-you$/))) {
      const index = this.gifts.findIndex((gift) => gift.id === Number(match![1]));
      if (index < 0) {
        return fail(404, 'Gift not found.');
      }
      if (typeof body['thanked'] !== 'boolean') {
        return fail(400, 'Thank-you status must be true or false.');
      }
      this.gifts[index] = { ...this.gifts[index], thanked: body['thanked'] };
      return reply(this.gifts[index]);
    }
    if ((match = route.match(/^DELETE \/api\/gifts\/(\d+)$/))) {
      const index = this.gifts.findIndex((gift) => gift.id === Number(match![1]));
      if (index < 0) {
        return fail(404, 'Gift not found.');
      }
      this.gifts.splice(index, 1);
      return reply(null, 204);
    }
    if (route === 'GET /api/guests' || route === 'GET /api/guests?disabled=true') {
      const disabled = route.endsWith('?disabled=true');
      return reply(this.guests.filter((guest) => Boolean(guest.disabledAt) === disabled));
    }
    if (route === 'POST /api/guests') {
      const details = parseGuestInput(body);
      return details ? reply(this.createGuest(details), 201) : fail(400, 'Invalid guest details.');
    }
    if (route === 'POST /api/guests/import') {
      const entries = body['guests'];
      if (!Array.isArray(entries) || entries.length === 0 || entries.length > 200) {
        return fail(400, 'Send between 1 and 200 guests at a time.');
      }
      const parsedDetails = entries.map(parseGuestInput);
      const details = parsedDetails.filter((entry): entry is NewGuest => entry !== null);
      if (details.length !== entries.length) {
        return fail(400, 'Invalid guest details.');
      }
      const created = details.map((entry) => this.createGuest(entry));
      return reply(created, 201);
    }
    if (route === 'POST /api/guests/labels') {
      const kind = body['kind'];
      const from = typeof body['from'] === 'string' ? body['from'].trim() : '';
      const to = typeof body['to'] === 'string' ? body['to'].trim() : '';
      if ((kind !== 'group' && kind !== 'tag') || !from || from === to) {
        return fail(400, 'Invalid label change.');
      }
      const changed: Guest[] = [];
      this.guests = this.guests.map((guest) => {
        let next: Guest | null = null;
        if (kind === 'group' && guest.group === from) {
          next = { ...guest, group: to };
        } else if (kind === 'tag' && guest.tags.includes(from)) {
          const kept = guest.tags.filter((tag) => tag !== from);
          next = { ...guest, tags: !to || kept.includes(to) ? kept : [...kept, to] };
        }
        if (next) {
          changed.push(next);
          return next;
        }
        return guest;
      });
      return reply(changed);
    }
    if (route === 'POST /api/guests/bulk-delete') {
      const ids = body['ids'];
      if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500) {
        return fail(400, 'Send between 1 and 500 guest ids.');
      }
      let disabled = 0;
      this.guests = this.guests.map((guest) => {
        if (ids.includes(guest.id) && !guest.disabledAt) {
          disabled++;
          return { ...guest, disabledAt: new Date().toISOString() };
        }
        return guest;
      });
      return reply({ disabled });
    }
    if ((match = route.match(/^PUT \/api\/guests\/(\d+)$/))) {
      const index = this.guests.findIndex((guest) => guest.id === Number(match![1]));
      if (index < 0) {
        return fail(404, 'Guest not found.');
      }
      const current = this.guests[index];
      const details = parseGuestInput(body);
      if (!details) {
        return fail(400, 'Invalid guest details.');
      }
      const name = details.name.trim();
      const updated: Guest = {
        ...current,
        ...details,
        id: current.id,
        invitationToken: current.invitationToken,
        name,
        initials: name
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => part[0] ?? '')
          .join('')
          .toUpperCase(),
        rsvp: current.rsvp,
        attendingCount: current.attendingCount,
        checkedIn: current.checkedIn,
        mealChoice: current.mealChoice,
        respondedAt: current.respondedAt,
        tableId: current.tableId,
      };
      this.guests[index] = updated;
      return reply(updated);
    }
    if ((match = route.match(/^DELETE \/api\/guests\/(\d+)$/))) {
      const id = Number(match[1]);
      const index = this.guests.findIndex((guest) => guest.id === id && !guest.disabledAt);
      if (index < 0) {
        return fail(404, 'Guest not found.');
      }
      this.guests[index] = { ...this.guests[index], disabledAt: new Date().toISOString() };
      return reply(null, 204);
    }
    if ((match = route.match(/^POST \/api\/guests\/(\d+)\/restore$/))) {
      const index = this.guests.findIndex((guest) => guest.id === Number(match![1]));
      if (index < 0) {
        return fail(404, 'Guest not found.');
      }
      this.guests[index] = { ...this.guests[index], disabledAt: null };
      return reply(this.guests[index]);
    }
    if ((match = route.match(/^POST \/api\/guests\/(\d+)\/check-in$/))) {
      const index = this.guests.findIndex((guest) => guest.id === Number(match![1]));
      if (index < 0) {
        return fail(404, 'Guest not found.');
      }
      if (this.guests[index].rsvp !== 'Confirmed') {
        return fail(409, 'Only confirmed guests can be checked in.');
      }
      this.guests[index] = { ...this.guests[index], checkedIn: !this.guests[index].checkedIn };
      return reply(this.guests[index]);
    }
    if (route === 'GET /api/templates') {
      return reply(this.catalogue());
    }
    if (route === 'POST /api/orders') {
      return this.createOrder(body['templateId'] as InvitationTemplateId);
    }
    if ((match = route.match(/^(GET|POST) \/api\/orders\/(\d+)(\/simulate-payment)?$/))) {
      const order = this.orders.get(Number(match[2]));
      if (!order) {
        return fail(404, 'Order not found.');
      }
      if (match[3] && order.status === 'pending') {
        this.owned.add(order.templateId);
        Object.assign(order, { status: 'paid', qrString: null, paidAt: new Date().toISOString() });
      }
      return reply(order);
    }
    if (route === 'PUT /api/weddings/current/template') {
      const id = body['templateId'] as InvitationTemplateId;
      if (!this.templateOwned(id)) {
        return fail(403, 'Buy this template before using it.');
      }
      this.activeTemplateId = id;
      return reply(this.catalogue());
    }
    if (route === 'GET /api/weddings/current/photos') {
      return this.session ? reply(structuredClone(this.photos)) : fail(401, 'Sign in first.');
    }
    if (route === 'POST /api/weddings/current/design-images') {
      if (!this.session) {
        return fail(401, 'Sign in first.');
      }
      if (!String(body['name'] ?? '').trim() || !/^data:image\/(jpeg|png|webp);base64,/.test(String(body['dataUrl'] ?? ''))) {
        return fail(400, 'Send the photo as a JPG, PNG or WebP image.');
      }
      this.designImageCount += 1;
      return reply({ url: `/api/public/invitation-photos/fake-design-${this.designImageCount}` }, 201);
    }
    if (route === 'POST /api/weddings/current/photos') {
      const name = String(body['name'] ?? '').trim();
      const dataUrl = String(body['dataUrl'] ?? '');
      if (!this.session) {
        return fail(401, 'Sign in first.');
      }
      if (!name || !/^data:image\/(jpeg|png|webp);base64,/.test(dataUrl)) {
        return fail(400, 'Send the photo as a JPG, PNG or WebP image.');
      }
      if (this.photos.length >= 6) {
        return fail(409, 'The invitation album is full. Remove a photo before adding another.');
      }
      const id = Math.max(0, ...this.photos.map((photo) => photo.id)) + 1;
      const photo = { id, name, url: `/api/public/invitation-photos/fake-photo-${id}` };
      this.photos.push(photo);
      return reply(photo, 201);
    }
    if ((match = route.match(/^DELETE \/api\/weddings\/current\/photos\/(\d+)$/))) {
      const index = this.photos.findIndex((photo) => photo.id === Number(match![1]));
      if (index < 0) {
        return fail(404, 'Photo not found.');
      }
      this.photos.splice(index, 1);
      return reply(null, 204);
    }
    if (route === 'GET /api/weddings/current/invitation') {
      return reply(structuredClone(this.invitationSettings));
    }
    if (route === 'PUT /api/weddings/current/invitation') {
      const settings = structuredClone(body) as Partial<InvitationSettings>;
      // Like the API's 100 kb request limit.
      if (JSON.stringify(settings).length > 100_000) {
        return fail(413, 'The request could not be read.');
      }
      if ((settings as { coverPhotoUrl?: unknown }).coverPhotoUrl === null) {
        // Like the API: null means "use the event's cover photo".
        settings.coverPhotoUrl = this.events.find((entry) => !entry.archived)?.coverPhotoUrl ?? '';
      }
      this.invitationSettings = { ...this.invitationSettings, ...settings };
      return reply(structuredClone(this.invitationSettings));
    }
    return fail(404, `FakeApi has no route for ${route}`);
  }

  private login(email = '', password = '') {
    const account = DEMO_ACCOUNTS.find(
      (entry) =>
        entry.email ===
          String(email ?? '')
            .trim()
            .toLowerCase() &&
        (this.changedPasswords.get(entry.email) ?? entry.password) === String(password ?? ''),
    );
    if (!account) {
      return fail(401, 'That email and password do not match.');
    }
    this.session = {
      email: account.email,
      name: account.name,
      role: account.role,
      wedding: { id: 1, name: 'Simeng & Chanthy' },
      layoutMode: this.layoutModes.get(account.email) ?? 'workspace',
      themeMode: this.themeModes.get(account.email) ?? 'system',
    };
    return reply(this.session);
  }

  private catalogue() {
    return {
      templates: CATALOGUE.map((template) => ({
        ...template,
        owned: this.templateOwned(template.id),
      })),
      activeTemplateId: this.activeTemplateId,
    };
  }

  private templateOwned(id: InvitationTemplateId) {
    return (
      this.session?.role === 'couple' ||
      CATALOGUE.find((template) => template.id === id)?.priceCents === 0 ||
      this.owned.has(id)
    );
  }

  private createOrder(templateId: InvitationTemplateId) {
    const template = CATALOGUE.find((entry) => entry.id === templateId);
    if (!template) {
      return fail(404, 'That template is not available.');
    }
    if (this.templateOwned(templateId)) {
      return fail(409, 'You already own this template.');
    }
    const id = this.orders.size + 1;
    const reference = `VW-${String(id).padStart(8, '0')}`;
    const order: TemplateOrder = {
      id,
      reference,
      templateId,
      amountCents: template.priceCents,
      currency: 'USD',
      status: 'pending',
      qrString: `VOWS-SANDBOX|${reference}|${template.priceCents}|USD`,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      paidAt: null,
      testMode: true,
    };
    this.orders.set(id, order);
    return reply(order, 201);
  }

  private createGuest(details: NewGuest): Guest {
    const id = this.nextGuestId++;
    const name = details.name.trim();
    const guest: Guest = {
      ...details,
      id,
      invitationToken: `fakeguest${id.toString(16).padStart(16, '0')}`,
      name,
      initials: name
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0] ?? '')
        .join('')
        .toUpperCase(),
      attendingCount: 0,
      rsvp: 'Pending',
      checkedIn: false,
      mealChoice: '',
      tableId: null,
      disabledAt: null,
    };
    this.guests.unshift(guest);
    return guest;
  }

  private createGift(details: NewGiftRecord): GiftRecord {
    const gift = { ...details, id: this.nextGiftId++ };
    this.gifts.unshift(gift);
    return gift;
  }

  private createBudgetExpense(details: NewBudgetExpense): BudgetExpense {
    const expense = { ...details, id: this.nextBudgetExpenseId++ };
    this.budgetExpenses.push(expense);
    return expense;
  }

  private normalizeGift(details: NewGiftRecord): NewGiftRecord | null {
    if (details.guestId === null) {
      return details;
    }
    const guest = this.guests.find((entry) => entry.id === details.guestId);
    return guest ? { ...details, giverName: guest.name } : null;
  }
}

export const fakeApiInterceptor: HttpInterceptorFn = (request, next) =>
  request.url.startsWith('/api/') ? inject(FakeApi).handle(request) : next(request);

function parseWeddingEventInput(value: unknown): NewWeddingEvent | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const input = value as Record<string, unknown>;
  const fields = [
    'name',
    'type',
    'partnerOne',
    'partnerTwo',
    'date',
    'time',
    'venue',
    'city',
    'venueAddress',
    'mapUrl',
    'coverPhotoUrl',
  ] as const;
  if (!fields.every((field) => typeof input[field] === 'string')) {
    return null;
  }
  const name = String(input['name']).trim();
  const type = String(input['type']).trim();
  const partnerOne = String(input['partnerOne']).trim();
  const partnerTwo = String(input['partnerTwo']).trim();
  const date = String(input['date']);
  const time = String(input['time']);
  const venue = String(input['venue']).trim();
  const city = String(input['city']).trim();
  if (!name || !type || !partnerOne || !partnerTwo || !date || !time || !venue || !city) {
    return null;
  }
  const rsvpDeadline = input['rsvpDeadline'];
  if (rsvpDeadline !== undefined && typeof rsvpDeadline !== 'string') {
    return null;
  }
  const rawAgenda = input['programAgenda'] ?? [];
  if (!Array.isArray(rawAgenda) || rawAgenda.length > 30) {
    return null;
  }
  const programAgenda: ProgramAgendaDay[] = [];
  for (const rawDay of rawAgenda) {
    if (typeof rawDay !== 'object' || rawDay === null || Array.isArray(rawDay)) {
      return null;
    }
    const day = rawDay as Record<string, unknown>;
    const date = day['date'];
    const rawPrograms = day['programs'];
    if (
      typeof date !== 'string' ||
      !isValidISODate(date) ||
      !Array.isArray(rawPrograms) ||
      rawPrograms.length < 1 ||
      rawPrograms.length > 30
    ) {
      return null;
    }
    const programs: ProgramAgendaDay['programs'] = [];
    for (const rawProgram of rawPrograms) {
      if (typeof rawProgram !== 'object' || rawProgram === null || Array.isArray(rawProgram)) {
        return null;
      }
      const program = rawProgram as Record<string, unknown>;
      const name = program['name'];
      const time = program['time'];
      if (
        typeof name !== 'string' ||
        !name.trim() ||
        name.length > 160 ||
        typeof time !== 'string' ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
      ) {
        return null;
      }
      programs.push({ name: name.trim(), time });
    }
    programAgenda.push({ date, programs });
  }
  return {
    name,
    type,
    partnerOne,
    partnerTwo,
    date,
    time,
    venue,
    city,
    venueAddress: String(input['venueAddress']).trim(),
    mapUrl: String(input['mapUrl']).trim(),
    coverPhotoUrl: String(input['coverPhotoUrl']),
    programAgenda,
    rsvpDeadline: rsvpDeadline || date,
  };
}

function makeWeddingEvent(id: string, details: NewWeddingEvent): WeddingEventRecord {
  return {
    id,
    name: details.name,
    type: details.type,
    time: details.time,
    details: {
      partnerOne: details.partnerOne,
      partnerTwo: details.partnerTwo,
      date: details.date,
      venue: details.venue,
      city: details.city,
      rsvpDeadline: details.rsvpDeadline || details.date,
    },
    coverPhotoUrl: details.coverPhotoUrl,
    venueAddress: details.venueAddress,
    mapUrl: details.mapUrl,
    programAgenda: structuredClone(details.programAgenda),
    archived: false,
    managers: [],
  };
}

function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function parseGuestInput(value: unknown): NewGuest | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const input = value as Record<string, unknown>;
  const name = typeof input['name'] === 'string' ? input['name'].trim() : '';
  const partySize = Number(input['partySize'] ?? 1);
  const plusOnes = Number(input['plusOnes'] ?? 0);
  const children = Number(input['children'] ?? 0);
  const side = input['side'] ?? 'Shared';
  const tags = input['tags'] ?? [];
  if (
    !name ||
    !Number.isInteger(partySize) ||
    partySize < 1 ||
    partySize > MAX_PARTY_SIZE ||
    !Number.isInteger(plusOnes) ||
    plusOnes < 0 ||
    !Number.isInteger(children) ||
    children < 0 ||
    plusOnes + children > partySize ||
    (side !== 'Bride' && side !== 'Groom' && side !== 'Shared') ||
    !Array.isArray(tags) ||
    !tags.every((tag) => typeof tag === 'string')
  ) {
    return null;
  }
  const text = (key: string) => {
    const field = input[key];
    return typeof field === 'string' ? field.trim() : '';
  };
  return {
    name,
    group: text('group'),
    partySize,
    plusOnes,
    children,
    side,
    relationship: text('relationship'),
    nickname: text('nickname'),
    email: text('email'),
    phone: text('phone'),
    tags,
    wish: text('wish'),
    note: text('note'),
    language: input['language'] === 'en' || input['language'] === 'km' ? input['language'] : '',
  };
}

function parseBudgetExpense(value: unknown): NewBudgetExpense | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const input = value as Record<string, unknown>;
  const name = typeof input['name'] === 'string' ? input['name'].trim() : '';
  const category = typeof input['category'] === 'string' ? input['category'].trim() : '';
  const estimated = input['estimated'];
  const paid = input['paid'];
  const rawVendorId = input['vendorId'] ?? null;
  const vendorId = rawVendorId === null ? null : Number(rawVendorId);
  const vendorName = typeof input['vendorName'] === 'string' ? input['vendorName'].trim() : '';
  const dueDate = typeof input['dueDate'] === 'string' ? input['dueDate'] : '';
  const parsedDueDate = dueDate ? new Date(`${dueDate}T00:00:00.000Z`) : null;
  const notes = typeof input['notes'] === 'string' ? input['notes'].trim() : '';
  if (
    !name ||
    name.length > 160 ||
    !category ||
    category.length > 80 ||
    typeof estimated !== 'number' ||
    !Number.isFinite(estimated) ||
    estimated <= 0 ||
    estimated > 999999999999.99 ||
    Math.abs(estimated * 100 - Math.round(estimated * 100)) > 0.000001 ||
    typeof paid !== 'number' ||
    !Number.isFinite(paid) ||
    paid < 0 ||
    paid > 999999999999.99 ||
    Math.abs(paid * 100 - Math.round(paid * 100)) > 0.000001 ||
    (vendorId !== null &&
      (!Number.isInteger(vendorId) || vendorId <= 0 || vendorId > 2147483647)) ||
    vendorName.length > 120 ||
    (dueDate !== '' &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
        dueDate.startsWith('0000') ||
        !parsedDueDate ||
        Number.isNaN(parsedDueDate.getTime()) ||
        parsedDueDate.toISOString().slice(0, 10) !== dueDate)) ||
    notes.length > 1000
  ) {
    return null;
  }
  return { name, vendorId, vendorName, category, estimated, paid, dueDate, notes };
}

function parseGiftInput(value: unknown): NewGiftRecord | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const input = value as Record<string, unknown>;
  const type = input['type'];
  const currency = input['currency'];
  const guestId = input['guestId'] === null ? null : Number(input['guestId']);
  const amount = Number(input['amount']);
  const giverName = typeof input['giverName'] === 'string' ? input['giverName'].trim() : '';
  const receivedAt = typeof input['receivedAt'] === 'string' ? input['receivedAt'] : '';
  const item = typeof input['item'] === 'string' ? input['item'].trim() : '';
  const recordedBy = typeof input['recordedBy'] === 'string' ? input['recordedBy'].trim() : '';
  const notes = typeof input['notes'] === 'string' ? input['notes'].trim() : '';
  if (
    (type !== 'Cash' && type !== 'Gift') ||
    (currency !== 'USD' && currency !== 'KHR') ||
    (guestId !== null && (!Number.isInteger(guestId) || guestId <= 0)) ||
    !giverName ||
    !receivedAt ||
    typeof input['thanked'] !== 'boolean' ||
    (type === 'Cash' && (!Number.isFinite(amount) || amount <= 0)) ||
    (type === 'Gift' && !item)
  ) {
    return null;
  }
  return {
    guestId,
    giverName,
    type,
    amount: type === 'Cash' ? amount : 0,
    currency,
    item: type === 'Gift' ? item : '',
    receivedAt,
    recordedBy,
    thanked: input['thanked'],
    notes,
  };
}

function reply(body: unknown, status = 200) {
  return of(new HttpResponse({ body: structuredClone(body), status }));
}

function fail(status: number, error: string) {
  return throwError(() => new HttpErrorResponse({ status, error: { error } }));
}
