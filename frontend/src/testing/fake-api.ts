import {
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { AdminSession } from '../app/core/auth.service';
import { Guest, NewGuest } from '../app/core/wedding.models';
import {
  FREE_TEMPLATE_ID,
  InvitationTemplateId,
  StoreTemplate,
  TemplateOrder,
} from '../app/core/invitation-templates';
import { SEED_GUESTS } from '../app/core/wedding-seed-data';
import { DEMO_ACCOUNTS } from '../app/features/login/demo-accounts';

const CATALOGUE: Omit<StoreTemplate, 'owned'>[] = [
  {
    id: 'split',
    name: 'Split photo & paper',
    description: 'Your photo beside a cream panel with gold lettering.',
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
  readonly owned = new Set<InvitationTemplateId>([FREE_TEMPLATE_ID]);
  activeTemplateId: InvitationTemplateId = FREE_TEMPLATE_ID;
  readonly orders = new Map<number, TemplateOrder>();

  handle(request: HttpRequest<unknown>): Observable<HttpResponse<unknown>> {
    const route = `${request.method} ${request.urlWithParams}`;
    const body = (request.body ?? {}) as Record<string, unknown>;
    let match: RegExpMatchArray | null;

    if (route === 'POST /api/auth/login') {
      return this.login(String(body['email'] ?? ''), String(body['password'] ?? ''));
    }
    if (route === 'POST /api/auth/logout') {
      this.session = null;
      return reply(null, 204);
    }
    if ((match = route.match(/^GET \/api\/public\/invitations\/(\w+)$/))) {
      return this.guests.some((guest) => guest.invitationToken === match![1] && !guest.disabledAt)
        ? reply({ templateId: this.activeTemplateId })
        : fail(404, 'Invitation not found.');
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
    if (route === 'GET /api/auth/me') {
      return reply(this.session);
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
    return fail(404, `FakeApi has no route for ${route}`);
  }

  private login(email = '', password = '') {
    const account = DEMO_ACCOUNTS.find(
      (entry) =>
        entry.email ===
          String(email ?? '')
            .trim()
            .toLowerCase() && entry.password === String(password ?? ''),
    );
    if (!account) {
      return fail(401, 'That email and password do not match.');
    }
    this.session = {
      email: account.email,
      name: account.name,
      role: account.role,
      wedding: { id: 1, name: 'Simeng & Chanthy' },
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
    return CATALOGUE.find((template) => template.id === id)?.priceCents === 0 || this.owned.has(id);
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
}

export const fakeApiInterceptor: HttpInterceptorFn = (request, next) =>
  request.url.startsWith('/api/') ? inject(FakeApi).handle(request) : next(request);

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
  };
}

function reply(body: unknown, status = 200) {
  return of(new HttpResponse({ body: structuredClone(body), status }));
}

function fail(status: number, error: string) {
  return throwError(() => new HttpErrorResponse({ status, error: { error } }));
}
