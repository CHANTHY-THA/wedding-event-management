import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  GALLERY_SHARE_CODE,
  SEED_INVITATION,
  SEED_PHOTOS,
  SEED_SCHEDULE,
  SEED_SHARED_PHOTOS,
  SEED_TABLES,
  SEED_TASKS,
  SEED_VENDORS,
  WEDDING_DETAILS,
  WEDDING_MEALS,
} from './wedding-seed-data';
import { amountDue, summarizeByCategory, upcomingPayments } from '../shared/utils/budget';
import {
  BudgetData,
  BudgetExpense,
  GiftRecord,
  Guest,
  GuestLabelKind,
  GuestRsvp,
  GiftGuestOption,
  InvitationSettings,
  NewBudgetExpense,
  NewGiftRecord,
  NewGuest,
  NewScheduleItem,
  NewVendor,
  NewWeddingEvent,
  NewWeddingTask,
  ScheduleItem,
  SeatingTable,
  SharedPhoto,
  Vendor,
  WeddingDetails,
  WeddingEventRecord,
  WeddingPhoto,
  WeddingTask,
} from './wedding.models';

/** Data kept per event while switching between events. */
interface WeddingWorkspace {
  guests: Guest[];
  disabledGuests: Guest[];
  schedule: ScheduleItem[];
  vendors: Vendor[];
  tables: SeatingTable[];
  galleryOpen: boolean;
  sharedPhotos: SharedPhoto[];
  tasks: WeddingTask[];
}

/** Next free numeric id for a list of records. */
function nextId(records: { id: number }[]): number {
  return Math.max(0, ...records.map((record) => record.id)) + 1;
}

export const MAX_GALLERY_PHOTOS = 6;
/** The invitation design's images, stored on the server (see `uploadDesignImage`). */
export const DESIGN_IMAGE_FIELDS = [
  'coverPhotoUrl',
  'backgroundImageUrl',
  'locationImageUrl',
  'giftQrKhr',
  'giftQrUsd',
] as const;
/** Most photos one guest can add in a single upload from their phone. */
export const MAX_SHARED_UPLOAD = 10;

@Injectable({ providedIn: 'root' })
export class WeddingDataService {
  private readonly http = inject(HttpClient);

  readonly events = signal<WeddingEventRecord[]>([
    {
      id: 'seed-wedding',
      name: `${WEDDING_DETAILS.partnerOne} & ${WEDDING_DETAILS.partnerTwo}`,
      type: 'Wedding',
      time: '17:00',
      details: structuredClone(WEDDING_DETAILS),
      coverPhotoUrl: '/images/cover.jpg',
      venueAddress: WEDDING_DETAILS.venue,
      mapUrl: '',
      programAgenda: [],
      archived: false,
      managers: [],
    },
  ]);
  readonly activeEventId = signal('seed-wedding');
  readonly activeEvent = computed(
    () => this.events().find((event) => event.id === this.activeEventId()) ?? null,
  );
  private readonly workspaceStates = new Map<string, WeddingWorkspace>();
  readonly eventsLoading = signal(false);
  readonly eventsError = signal('');
  readonly eventsLoaded = signal(false);
  private eventsLoadPromise: Promise<void> | null = null;
  private eventsLoadGeneration = 0;

  /** Guests come from the API; the list starts empty until loadGuests() finishes. */
  readonly guests = signal<Guest[]>([]);
  readonly disabledGuests = signal<Guest[]>([]);
  readonly allGuests = computed(() => [...this.guests(), ...this.disabledGuests()]);
  readonly guestsLoading = signal(false);
  readonly guestsError = signal('');
  private guestsLoaded = false;
  private guestsLoadPromise: Promise<void> | null = null;

  readonly schedule = signal<ScheduleItem[]>(structuredClone(SEED_SCHEDULE));
  /**
   * The invitation album, saved on the server for the whole wedding (like the invitation
   * design), so it stays the same when switching events. Guests see these photos too.
   */
  readonly photos = signal<WeddingPhoto[]>([]);
  readonly photosError = signal('');
  private photosLoadPromise: Promise<void> | null = null;
  private readonly photosLoaded = signal(false);
  /** No photos uploaded yet: the album shows the sample photos instead. */
  readonly usingSamplePhotos = computed(() => this.photosLoaded() && !this.photos().length);
  /** What the album shows: the couple's photos, or the samples until they add some. */
  readonly albumPhotos = computed(() => (this.usingSamplePhotos() ? SEED_PHOTOS : this.photos()));
  readonly meals = WEDDING_MEALS;
  get details(): WeddingDetails {
    return this.activeEvent()?.details ?? WEDDING_DETAILS;
  }
  get coupleNames(): string {
    return `${this.details.partnerOne} & ${this.details.partnerTwo}`;
  }
  readonly invitation = signal<InvitationSettings>(structuredClone(SEED_INVITATION));
  readonly invitationLoading = signal(false);
  readonly invitationError = signal('');
  private invitationLoaded = false;
  private invitationLoadPromise: Promise<void> | null = null;
  private invitationLoadGeneration = 0;

  readonly budgetTotal = signal(0);
  readonly expenses = signal<BudgetExpense[]>([]);
  readonly budgetLoading = signal(false);
  readonly budgetError = signal('');
  readonly budgetLoaded = signal(false);
  private budgetLoadPromise: Promise<void> | null = null;
  private budgetLoadGeneration = 0;
  readonly budgetCategories = computed(() => summarizeByCategory(this.expenses()));
  readonly budgetPlanned = computed(() =>
    this.expenses().reduce((total, expense) => total + expense.estimated, 0),
  );
  readonly budgetSpent = computed(() =>
    this.expenses().reduce((total, expense) => total + expense.paid, 0),
  );
  readonly budgetDue = computed(() =>
    this.expenses().reduce((total, expense) => total + amountDue(expense), 0),
  );
  readonly upcomingPayments = computed(() => upcomingPayments(this.expenses()));
  readonly nextPayment = computed(
    () => this.upcomingPayments().find((expense) => expense.dueDate) ?? null,
  );

  readonly vendors = signal<Vendor[]>(structuredClone(SEED_VENDORS));
  readonly tables = signal<SeatingTable[]>(structuredClone(SEED_TABLES));
  readonly gifts = signal<GiftRecord[]>([]);
  readonly giftGuests = signal<GiftGuestOption[]>([]);
  readonly giftsLoading = signal(false);
  readonly giftsError = signal('');
  private giftsLoaded = false;
  private giftsLoadPromise: Promise<void> | null = null;
  private giftsLoadGeneration = 0;

  readonly galleryShareCode = GALLERY_SHARE_CODE;
  readonly galleryOpen = signal(true);
  readonly sharedPhotos = signal<SharedPhoto[]>(structuredClone(SEED_SHARED_PHOTOS));
  /** What guests see: newest first, without photos the couple hid. */
  readonly visibleSharedPhotos = computed(() =>
    this.sharedPhotos()
      .filter((photo) => !photo.hidden)
      .sort((left, right) => right.uploadedAt.localeCompare(left.uploadedAt) || right.id - left.id),
  );

  readonly tasks = signal<WeddingTask[]>(structuredClone(SEED_TASKS));
  readonly openTaskCount = computed(() => this.tasks().filter((task) => !task.done).length);

  readonly invitedCount = computed(() =>
    this.guests().reduce((total, guest) => total + guest.partySize, 0),
  );
  readonly confirmedCount = computed(() =>
    this.guests()
      .filter((guest) => guest.rsvp === 'Confirmed')
      .reduce((total, guest) => total + guest.attendingCount, 0),
  );
  readonly pendingCount = computed(() =>
    this.guests()
      .filter((guest) => guest.rsvp === 'Pending')
      .reduce((total, guest) => total + guest.partySize, 0),
  );
  /** Invited seats that will not be filled: declined parties plus unused seats of confirmed ones. */
  readonly declinedCount = computed(
    () => this.invitedCount() - this.confirmedCount() - this.pendingCount(),
  );
  readonly latestReplies = computed(() =>
    this.guests()
      .filter((guest) => guest.respondedAt)
      .sort((left, right) => right.respondedAt!.localeCompare(left.respondedAt!)),
  );
  readonly checkedInCount = computed(() =>
    this.guests()
      .filter((guest) => guest.checkedIn)
      .reduce((total, guest) => total + guest.attendingCount, 0),
  );

  constructor() {
    this.workspaceStates.set(this.activeEventId(), this.captureWorkspace());
  }

  ensureEventsLoaded(): Promise<void> {
    if (this.eventsLoaded()) {
      return Promise.resolve();
    }
    if (!this.eventsLoadPromise) {
      const request = this.fetchEvents(this.eventsLoadGeneration);
      this.eventsLoadPromise = request;
      void request.finally(() => {
        if (this.eventsLoadPromise === request) {
          this.eventsLoadPromise = null;
        }
      });
    }
    return this.eventsLoadPromise;
  }

  async loadEvents(): Promise<void> {
    this.eventsLoadGeneration += 1;
    this.eventsLoaded.set(false);
    this.eventsLoadPromise = null;
    await this.ensureEventsLoaded();
  }

  private async fetchEvents(generation: number): Promise<void> {
    this.eventsLoading.set(true);
    this.eventsError.set('');
    try {
      const events = await firstValueFrom(this.http.get<WeddingEventRecord[]>('/api/events'));
      if (generation !== this.eventsLoadGeneration) {
        return;
      }

      const activeId = this.activeEventId();
      // Captured even when no event is selected yet (after signing out and in again): guests
      // that arrived before the events belong to the event opened below.
      const currentWorkspace = this.captureWorkspace();
      this.events.set(events);
      if (activeId && events.some((event) => event.id === activeId && !event.archived)) {
        this.workspaceStates.set(activeId, currentWorkspace);
        this.activeEventId.set('');
        this.activateEvent(activeId);
      } else {
        const firstActiveEvent = events.find((event) => !event.archived);
        this.activeEventId.set('');
        if (firstActiveEvent) {
          // First load: the data already on screen (e.g. guests that arrived before the
          // events did) belongs to this event. Without this it was swapped for an empty
          // workspace, and the dashboard showed 0 guests until the Guests page re-fetched.
          if (!this.workspaceStates.has(firstActiveEvent.id)) {
            this.workspaceStates.set(firstActiveEvent.id, currentWorkspace);
          }
          this.activateEvent(firstActiveEvent.id);
        } else {
          this.resetEventWorkspace();
        }
      }
      this.eventsLoaded.set(true);
    } catch {
      if (generation === this.eventsLoadGeneration) {
        this.eventsError.set('Could not load events. Please try again.');
        this.events.set([]);
        this.resetEventWorkspace();
      }
    } finally {
      if (generation === this.eventsLoadGeneration) {
        this.eventsLoading.set(false);
      }
    }
  }

  clearEvents(): void {
    this.eventsLoadGeneration += 1;
    this.events.set([]);
    this.eventsLoaded.set(false);
    this.eventsLoading.set(false);
    this.eventsError.set('');
    this.eventsLoadPromise = null;
    this.resetEventWorkspace();
  }

  private resetEventWorkspace(): void {
    this.workspaceStates.clear();
    this.activeEventId.set('');
    this.applyWorkspace(this.emptyWorkspace());
  }

  async createEvent(details: NewWeddingEvent): Promise<WeddingEventRecord> {
    await this.ensureEventsLoaded();
    if (!this.eventsLoaded()) {
      throw new Error('Events could not be loaded. Please try again.');
    }
    const input = this.normalizeEventDetails(details);
    const event = await firstValueFrom(this.http.post<WeddingEventRecord>('/api/events', input));
    this.events.update((events) => [...events, event]);
    this.workspaceStates.set(event.id, this.emptyWorkspace());
    this.activateEvent(event.id);
    return event;
  }

  async updateEvent(id: string, details: NewWeddingEvent): Promise<boolean> {
    const current = this.events().find((event) => event.id === id);
    if (!current) {
      return false;
    }

    const updated = await firstValueFrom(
      this.http.put<WeddingEventRecord>(
        `/api/events/${encodeURIComponent(id)}`,
        this.normalizeEventDetails(details),
      ),
    );
    this.events.update((events) => events.map((event) => (event.id === id ? updated : event)));
    if (id === this.activeEventId()) {
      this.invitation.update((invitation) => ({
        ...invitation,
        nameOne: updated.details.partnerOne,
        nameTwo: updated.details.partnerTwo,
        coverPhotoUrl: details.coverPhotoUrl,
        ceremonyTime: updated.time,
        venueAddress: updated.venueAddress,
        mapUrl: updated.mapUrl,
      }));
    }
    return true;
  }

  async addEventManager(id: string, email: string): Promise<boolean> {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return false;
    }
    const event = this.events().find((entry) => entry.id === id);
    if (!event || event.managers.includes(normalizedEmail)) {
      return false;
    }
    const updated = await firstValueFrom(
      this.http.post<WeddingEventRecord>(`/api/events/${encodeURIComponent(id)}/managers`, {
        email: normalizedEmail,
      }),
    );
    this.replaceEvent(updated);
    return true;
  }

  async removeEventManager(id: string, email: string): Promise<boolean> {
    const event = this.events().find((entry) => entry.id === id);
    if (!event?.managers.includes(email)) {
      return false;
    }
    const updated = await firstValueFrom(
      this.http.request<WeddingEventRecord>(
        'DELETE',
        `/api/events/${encodeURIComponent(id)}/managers`,
        { body: { email } },
      ),
    );
    this.replaceEvent(updated);
    return true;
  }

  private replaceEvent(updated: WeddingEventRecord): void {
    this.events.update((events) =>
      events.map((event) => (event.id === updated.id ? updated : event)),
    );
  }

  private normalizeEventDetails(details: NewWeddingEvent): NewWeddingEvent {
    const name = details.name.trim();
    const type = details.type.trim();
    const partnerOne = details.partnerOne.trim();
    const partnerTwo = details.partnerTwo.trim();
    const venue = details.venue.trim();
    const city = details.city.trim();
    if (
      !name ||
      !type ||
      !partnerOne ||
      !partnerTwo ||
      !venue ||
      !city ||
      !details.date ||
      !details.time
    ) {
      throw new Error('All event fields are required.');
    }
    return {
      ...details,
      name,
      type,
      partnerOne,
      partnerTwo,
      venue,
      city,
      venueAddress: details.venueAddress.trim(),
      mapUrl: details.mapUrl.trim(),
      programAgenda: details.programAgenda.map((day) => ({
        date: day.date,
        programs: day.programs.map((program) => ({
          name: program.name.trim(),
          time: program.time,
        })),
      })),
      rsvpDeadline: details.rsvpDeadline || details.date,
    };
  }

  activateEvent(id: string): boolean {
    const event = this.events().find((entry) => entry.id === id && !entry.archived);
    if (!event) {
      return false;
    }
    if (id === this.activeEventId()) {
      return true;
    }

    this.workspaceStates.set(this.activeEventId(), this.captureWorkspace());
    this.activeEventId.set(id);
    this.applyWorkspace(this.workspaceStates.get(id) ?? this.emptyWorkspace());
    return true;
  }

  async archiveEvent(id: string): Promise<boolean> {
    const openEvents = this.events().filter((event) => !event.archived);
    if (openEvents.length <= 1 || !openEvents.some((event) => event.id === id)) {
      return false;
    }

    const updated = await firstValueFrom(
      this.http.patch<WeddingEventRecord>(`/api/events/${encodeURIComponent(id)}/archive`, {
        archived: true,
      }),
    );
    this.replaceEvent(updated);
    if (id === this.activeEventId()) {
      const nextEvent = openEvents.find((event) => event.id !== id);
      if (nextEvent) {
        this.activateEvent(nextEvent.id);
      }
    }
    return true;
  }

  async restoreEvent(id: string): Promise<boolean> {
    if (!this.events().some((event) => event.id === id && event.archived)) {
      return false;
    }
    const updated = await firstValueFrom(
      this.http.patch<WeddingEventRecord>(`/api/events/${encodeURIComponent(id)}/archive`, {
        archived: false,
      }),
    );
    this.replaceEvent(updated);
    if (!this.activeEventId()) {
      this.activateEvent(id);
    }
    return true;
  }

  async deleteEvent(id: string): Promise<boolean> {
    const event = this.events().find((entry) => entry.id === id);
    if (!event) {
      return false;
    }
    const remainingActive = this.events().filter((entry) => !entry.archived && entry.id !== id);
    // The API only accepts changes sent as JSON (requireJsonForWrites), so send an empty JSON
    // body; without it the browser sends no Content-Type and the server answers 415.
    await firstValueFrom(
      this.http.delete<void>(`/api/events/${encodeURIComponent(id)}`, { body: {} }),
    );

    if (id === this.activeEventId()) {
      const nextEvent = remainingActive[0];
      this.workspaceStates.set(id, this.captureWorkspace());
      if (nextEvent) {
        this.activeEventId.set(nextEvent.id);
        this.applyWorkspace(this.workspaceStates.get(nextEvent.id) ?? this.emptyWorkspace());
      } else {
        this.activeEventId.set('');
        this.applyWorkspace(this.emptyWorkspace());
      }
    }
    this.events.update((events) => events.filter((entry) => entry.id !== id));
    this.workspaceStates.delete(id);
    return true;
  }

  private captureWorkspace(): WeddingWorkspace {
    return {
      guests: this.guests(),
      disabledGuests: this.disabledGuests(),
      schedule: this.schedule(),
      vendors: this.vendors(),
      tables: this.tables(),
      galleryOpen: this.galleryOpen(),
      sharedPhotos: this.sharedPhotos(),
      tasks: this.tasks(),
    };
  }

  private emptyWorkspace(): WeddingWorkspace {
    return {
      guests: [],
      disabledGuests: [],
      schedule: [],
      vendors: [],
      tables: [],
      galleryOpen: true,
      sharedPhotos: [],
      tasks: [],
    };
  }

  private applyWorkspace(workspace: WeddingWorkspace): void {
    this.guests.set(workspace.guests);
    this.disabledGuests.set(workspace.disabledGuests);
    this.schedule.set(workspace.schedule);
    this.vendors.set(workspace.vendors);
    this.tables.set(workspace.tables);
    this.galleryOpen.set(workspace.galleryOpen);
    this.sharedPhotos.set(workspace.sharedPhotos);
    this.tasks.set(workspace.tasks);
  }

  async ensureInvitationLoaded(): Promise<void> {
    if (this.invitationLoaded) {
      return;
    }
    if (!this.invitationLoadPromise) {
      const request = this.fetchInvitationSettings(this.invitationLoadGeneration);
      this.invitationLoadPromise = request;
      void request.finally(() => {
        if (this.invitationLoadPromise === request) {
          this.invitationLoadPromise = null;
        }
      });
    }
    await this.invitationLoadPromise;
  }

  private async fetchInvitationSettings(generation: number): Promise<void> {
    this.invitationLoading.set(true);
    this.invitationError.set('');
    try {
      const saved = await firstValueFrom(
        this.http.get<Partial<InvitationSettings>>('/api/weddings/current/invitation'),
      );
      if (generation !== this.invitationLoadGeneration) {
        return;
      }
      this.invitation.set({
        ...structuredClone(SEED_INVITATION),
        ...saved,
        dressCodeColors: [...(saved.dressCodeColors ?? SEED_INVITATION.dressCodeColors)],
      });
      this.invitationLoaded = true;
    } catch {
      if (generation === this.invitationLoadGeneration) {
        this.invitationError.set('Could not load invitation design. Please try again.');
      }
    } finally {
      if (generation === this.invitationLoadGeneration) {
        this.invitationLoading.set(false);
      }
    }
  }

  clearInvitation(): void {
    this.invitationLoadGeneration += 1;
    this.invitation.set(structuredClone(SEED_INVITATION));
    this.invitationLoaded = false;
    this.invitationLoadPromise = null;
    this.invitationLoading.set(false);
    this.invitationError.set('');
  }

  // ---- Guests (backed by the API) -------------------------------------------------------

  /** Loads the guest list once; pages that show guest numbers call this. */
  async ensureGuestsLoaded(): Promise<void> {
    if (!this.guestsLoaded) {
      await this.loadGuests();
    }
  }

  /**
   * Fetches the active guest list. Callers at the same moment share one request.
   * `silent` refreshes data that is already on screen without showing a loading state
   * (used when re-opening a page). Disabled guests are fetched only when someone opens
   * that list (`loadDisabledGuests`).
   */
  loadGuests(options: { silent?: boolean } = {}): Promise<void> {
    if (this.guestsLoadPromise) {
      return this.guestsLoadPromise;
    }
    const request = this.fetchGuests(options.silent ?? false);
    this.guestsLoadPromise = request;
    void request.finally(() => {
      if (this.guestsLoadPromise === request) {
        this.guestsLoadPromise = null;
      }
    });
    return request;
  }

  private async fetchGuests(silent: boolean): Promise<void> {
    if (!silent) {
      this.guestsLoading.set(true);
    }
    this.guestsError.set('');
    try {
      this.guests.set(await firstValueFrom(this.http.get<Guest[]>('/api/guests')));
      this.guestsLoaded = true;
    } catch {
      // A failed background refresh keeps the list on screen; only report a real load failure.
      if (!silent || !this.guestsLoaded) {
        this.guestsError.set('Could not load guests. Please try again.');
      }
    } finally {
      if (!silent) {
        this.guestsLoading.set(false);
      }
    }
  }

  async loadDisabledGuests(): Promise<void> {
    this.guestsLoading.set(true);
    this.guestsError.set('');
    this.disabledGuests.set([]);
    try {
      this.disabledGuests.set(
        await firstValueFrom(this.http.get<Guest[]>('/api/guests?disabled=true')),
      );
    } catch {
      this.guestsError.set('Could not load guests. Please try again.');
    } finally {
      this.guestsLoading.set(false);
    }
  }

  /** Call on logout so the next account never sees this one's guests. */
  clearGuests(): void {
    this.guests.set([]);
    this.disabledGuests.set([]);
    this.guestsLoaded = false;
    this.guestsLoadPromise = null;
    this.guestsError.set('');
  }

  ensureGiftsLoaded(): Promise<void> {
    if (this.giftsLoaded) {
      return Promise.resolve();
    }
    if (!this.giftsLoadPromise) {
      const request = this.fetchGifts(this.giftsLoadGeneration);
      this.giftsLoadPromise = request;
      void request.finally(() => {
        if (this.giftsLoadPromise === request) {
          this.giftsLoadPromise = null;
        }
      });
    }
    return this.giftsLoadPromise!;
  }

  async loadGifts(): Promise<void> {
    this.giftsLoadGeneration += 1;
    this.giftsLoaded = false;
    this.giftsLoadPromise = null;
    await this.ensureGiftsLoaded();
  }

  private async fetchGifts(generation: number): Promise<void> {
    this.giftsLoading.set(true);
    this.giftsError.set('');
    try {
      const [gifts, giftGuests] = await Promise.all([
        firstValueFrom(this.http.get<GiftRecord[]>('/api/gifts')),
        firstValueFrom(this.http.get<GiftGuestOption[]>('/api/gifts/guests')),
      ]);
      if (generation !== this.giftsLoadGeneration) {
        return;
      }
      this.gifts.set(gifts);
      this.giftGuests.set(giftGuests);
      this.giftsLoaded = true;
    } catch {
      if (generation === this.giftsLoadGeneration) {
        this.giftsError.set('Could not load gifts. Please try again.');
      }
    } finally {
      if (generation === this.giftsLoadGeneration) {
        this.giftsLoading.set(false);
      }
    }
  }

  clearGifts(): void {
    this.giftsLoadGeneration += 1;
    this.gifts.set([]);
    this.giftGuests.set([]);
    this.giftsLoaded = false;
    this.giftsError.set('');
    this.giftsLoading.set(false);
    this.giftsLoadPromise = null;
  }

  ensureBudgetLoaded(): Promise<void> {
    if (this.budgetLoaded()) {
      return Promise.resolve();
    }
    if (!this.budgetLoadPromise) {
      const request = this.fetchBudget(this.budgetLoadGeneration);
      this.budgetLoadPromise = request;
      void request.finally(() => {
        if (this.budgetLoadPromise === request) {
          this.budgetLoadPromise = null;
        }
      });
    }
    return this.budgetLoadPromise!;
  }

  async loadBudget(): Promise<void> {
    this.budgetLoadGeneration += 1;
    this.budgetLoaded.set(false);
    this.budgetLoadPromise = null;
    await this.ensureBudgetLoaded();
  }

  private async fetchBudget(generation: number): Promise<void> {
    this.budgetLoading.set(true);
    this.budgetError.set('');
    try {
      const budget = await firstValueFrom(this.http.get<BudgetData>('/api/budget'));
      if (generation !== this.budgetLoadGeneration) {
        return;
      }
      this.budgetTotal.set(budget.total);
      this.expenses.set(budget.expenses);
      this.budgetLoaded.set(true);
    } catch {
      if (generation === this.budgetLoadGeneration) {
        this.budgetError.set('Could not load budget. Please try again.');
      }
    } finally {
      if (generation === this.budgetLoadGeneration) {
        this.budgetLoading.set(false);
      }
    }
  }

  clearBudget(): void {
    this.budgetLoadGeneration += 1;
    this.budgetTotal.set(0);
    this.expenses.set([]);
    this.budgetLoaded.set(false);
    this.budgetLoading.set(false);
    this.budgetError.set('');
    this.budgetLoadPromise = null;
  }

  async addGuest(details: NewGuest): Promise<Guest> {
    const created = await firstValueFrom(this.http.post<Guest>('/api/guests', details));
    this.guests.update((guests) => [created, ...guests]);
    return created;
  }

  async addGuests(details: NewGuest[]): Promise<void> {
    if (!details.length) {
      return;
    }
    const created = await firstValueFrom(
      this.http.post<Guest[]>('/api/guests/import', { guests: details }),
    );
    this.guests.update((guests) =>
      [...created, ...guests].sort((left, right) => right.id - left.id),
    );
  }

  async updateGuest(updated: Guest): Promise<void> {
    const saved = await firstValueFrom(this.http.put<Guest>(`/api/guests/${updated.id}`, updated));
    this.guests.update((guests) => guests.map((guest) => (guest.id === saved.id ? saved : guest)));
    this.gifts.update((gifts) =>
      gifts.map((gift) => (gift.guestId === saved.id ? { ...gift, giverName: saved.name } : gift)),
    );
  }

  /** Renames a group or tag on every guest (active and disabled); an empty `to` removes it. */
  async renameGuestLabel(kind: GuestLabelKind, from: string, to: string): Promise<void> {
    const changed = await firstValueFrom(
      this.http.post<Guest[]>('/api/guests/labels', { kind, from, to }),
    );
    const byId = new Map(changed.map((guest) => [guest.id, guest]));
    const merge = (guests: Guest[]) => guests.map((guest) => byId.get(guest.id) ?? guest);
    this.guests.update(merge);
    this.disabledGuests.update(merge);
  }

  async disableGuests(ids: ReadonlySet<number>): Promise<void> {
    if (!ids.size) {
      return;
    }
    await firstValueFrom(
      this.http.post<{ disabled: number }>('/api/guests/bulk-delete', { ids: [...ids] }),
    );
    const disabledAt = new Date().toISOString();
    const disabledGuests = this.guests()
      .filter((guest) => ids.has(guest.id))
      .map((guest) => ({ ...guest, disabledAt }));
    this.disabledGuests.update((guests) => [
      ...disabledGuests.filter((disabled) => !guests.some((guest) => guest.id === disabled.id)),
      ...guests,
    ]);
    this.guests.update((guests) => guests.filter((guest) => !ids.has(guest.id)));
  }

  async restoreGuest(id: number): Promise<void> {
    const restored = await firstValueFrom(this.http.post<Guest>(`/api/guests/${id}/restore`, {}));
    this.guests.update((guests) =>
      [...guests.filter((guest) => guest.id !== id), restored].sort(
        (left, right) => right.id - left.id,
      ),
    );
    this.disabledGuests.update((guests) => guests.filter((guest) => guest.id !== id));
  }

  async toggleCheckIn(id: number): Promise<void> {
    const saved = await firstValueFrom(this.http.post<Guest>(`/api/guests/${id}/check-in`, {}));
    this.guests.update((guests) => guests.map((guest) => (guest.id === saved.id ? saved : guest)));
  }

  /**
   * Still local only: a new token is not saved to the server yet, so a reset here is lost on
   * reload. Convert it together with the public invitation page.
   */
  resetInvitationToken(id: number): string | null {
    const guest = this.guests().find((entry) => entry.id === id);
    if (!guest) {
      return null;
    }

    const invitationToken = crypto.randomUUID().replaceAll('-', '');
    this.guests.update((guests) =>
      guests.map((entry) => (entry.id === id ? { ...entry, invitationToken } : entry)),
    );
    return invitationToken;
  }

  /** Still local only: converted together with the public invitation page. */
  updateRsvp(token: string, response: GuestRsvp): boolean {
    const guest = this.findGuestByToken(token);
    if (
      !guest ||
      !Number.isInteger(response.attendees) ||
      response.attendees < 1 ||
      response.attendees > guest.partySize
    ) {
      return false;
    }

    this.guests.update((guests) =>
      guests.map((entry) =>
        entry.invitationToken === token
          ? {
              ...entry,
              rsvp: response.status,
              attendingCount: response.status === 'Confirmed' ? response.attendees : 0,
              checkedIn: false,
              respondedAt: new Date().toISOString(),
              mealChoice: response.status === 'Confirmed' ? response.mealChoice : '',
              tableId: response.status === 'Confirmed' ? entry.tableId : null,
            }
          : entry,
      ),
    );
    return true;
  }

  findGuestByToken(token: string): Guest | undefined {
    return this.guests().find((guest) => guest.invitationToken === token);
  }

  // ---- Local-only planning data; gifts use the API further down ---------------------------

  toggleTask(id: number): void {
    this.tasks.update((tasks) =>
      tasks.map((task) => (task.id === id ? { ...task, done: !task.done } : task)),
    );
  }

  addTask(task: NewWeddingTask): void {
    this.tasks.update((tasks) => [
      ...tasks,
      { ...task, done: false, id: Math.max(0, ...tasks.map((entry) => entry.id)) + 1 },
    ]);
  }

  updateTask(updated: WeddingTask): void {
    this.tasks.update((tasks) =>
      tasks.map((entry) => (entry.id === updated.id ? { ...updated } : entry)),
    );
  }

  removeTask(id: number): void {
    this.tasks.update((tasks) => tasks.filter((entry) => entry.id !== id));
  }

  addScheduleItem(item: NewScheduleItem): void {
    this.schedule.update((items) => [
      ...items,
      { ...item, id: Math.max(0, ...items.map((entry) => entry.id)) + 1 },
    ]);
  }

  updateScheduleItem(updated: ScheduleItem): void {
    this.schedule.update((items) =>
      items.map((entry) => (entry.id === updated.id ? { ...updated } : entry)),
    );
  }

  removeScheduleItem(id: number): void {
    this.schedule.update((items) => items.filter((entry) => entry.id !== id));
  }

  async setBudgetTotal(total: number): Promise<void> {
    const saved = await firstValueFrom(this.http.put<{ total: number }>('/api/budget', { total }));
    this.budgetTotal.set(saved.total);
  }

  async addExpense(expense: NewBudgetExpense): Promise<BudgetExpense> {
    const created = await firstValueFrom(
      this.http.post<BudgetExpense>('/api/budget/expenses', expense),
    );
    this.expenses.update((expenses) => [...expenses, created]);
    return created;
  }

  async updateExpense(updated: BudgetExpense): Promise<void> {
    const saved = await firstValueFrom(
      this.http.put<BudgetExpense>(`/api/budget/expenses/${updated.id}`, updated),
    );
    this.expenses.update((expenses) =>
      expenses.map((entry) => (entry.id === saved.id ? saved : entry)),
    );
  }

  async removeExpense(id: number): Promise<void> {
    await firstValueFrom(this.http.delete<void>(`/api/budget/expenses/${id}`, { body: {} }));
    this.expenses.update((expenses) => expenses.filter((entry) => entry.id !== id));
  }

  findVendor(id: number | null): Vendor | undefined {
    return id === null ? undefined : this.vendors().find((vendor) => vendor.id === id);
  }

  addVendor(vendor: NewVendor): Vendor {
    const created = { ...vendor, id: nextId(this.vendors()) };
    this.vendors.update((vendors) => [...vendors, created]);
    return created;
  }

  updateVendor(updated: Vendor): void {
    this.vendors.update((vendors) =>
      vendors.map((entry) => (entry.id === updated.id ? { ...updated } : entry)),
    );
  }

  /** Removes a vendor and unlinks it from budget items and schedule events. */
  async removeVendor(id: number): Promise<void> {
    await this.ensureBudgetLoaded();
    if (!this.budgetLoaded()) {
      throw new Error('Budget items must load before a vendor can be removed.');
    }
    const linkedExpenses = this.expenses().filter((expense) => expense.vendorId === id);
    await Promise.all(
      linkedExpenses.map((expense) =>
        this.updateExpense({ ...expense, vendorId: null, vendorName: '' }),
      ),
    );
    this.vendors.update((vendors) => vendors.filter((entry) => entry.id !== id));
    this.schedule.update((items) =>
      items.map((item) =>
        item.vendorIds.includes(id)
          ? { ...item, vendorIds: item.vendorIds.filter((vendorId) => vendorId !== id) }
          : item,
      ),
    );
  }

  addTable(name: string, capacity: number): void {
    this.tables.update((tables) => [...tables, { id: nextId(tables), name, capacity }]);
  }

  updateTable(updated: SeatingTable): void {
    this.tables.update((tables) =>
      tables.map((entry) => (entry.id === updated.id ? { ...updated } : entry)),
    );
  }

  /** Removes a table; its parties go back to the unseated list. */
  removeTable(id: number): void {
    this.tables.update((tables) => tables.filter((entry) => entry.id !== id));
    this.guests.update((guests) =>
      guests.map((guest) => (guest.tableId === id ? { ...guest, tableId: null } : guest)),
    );
  }

  seatGuest(guestId: number, tableId: number | null): void {
    this.guests.update((guests) =>
      guests.map((guest) => (guest.id === guestId ? { ...guest, tableId } : guest)),
    );
  }

  async addGift(gift: NewGiftRecord): Promise<GiftRecord> {
    const created = await firstValueFrom(this.http.post<GiftRecord>('/api/gifts', gift));
    this.gifts.update((gifts) => [...gifts, created]);
    return created;
  }

  async updateGift(updated: GiftRecord): Promise<void> {
    const saved = await firstValueFrom(
      this.http.put<GiftRecord>(`/api/gifts/${updated.id}`, updated),
    );
    this.gifts.update((gifts) => gifts.map((entry) => (entry.id === saved.id ? saved : entry)));
  }

  async removeGift(id: number): Promise<void> {
    await firstValueFrom(this.http.delete<void>(`/api/gifts/${id}`, { body: {} }));
    this.gifts.update((gifts) => gifts.filter((entry) => entry.id !== id));
  }

  async setGiftThanked(id: number, thanked: boolean): Promise<void> {
    const saved = await firstValueFrom(
      this.http.patch<GiftRecord>(`/api/gifts/${id}/thank-you`, { thanked }),
    );
    this.gifts.update((gifts) => gifts.map((gift) => (gift.id === saved.id ? saved : gift)));
  }

  async updateInvitation(changes: Partial<InvitationSettings>): Promise<void> {
    await this.ensureInvitationLoaded();
    if (!this.invitationLoaded) {
      throw new Error(this.invitationError() || 'Invitation design could not be loaded.');
    }
    const updated = { ...this.invitation(), ...changes };
    // A photo kept inside the page (data: URL) can only be the event's own cover, copied in for
    // the preview. Too large to store with the design, it is saved as "use the event's cover".
    const body: Record<string, unknown> = updated.coverPhotoUrl.startsWith('data:')
      ? { ...updated, coverPhotoUrl: null }
      : { ...updated };
    // Older versions kept chosen images as blob: links, which only worked in that browser tab.
    for (const field of DESIGN_IMAGE_FIELDS) {
      if (typeof body[field] === 'string' && (body[field] as string).startsWith('blob:')) {
        body[field] = '';
      }
    }
    const saved = await firstValueFrom(
      this.http.put<Partial<InvitationSettings>>('/api/weddings/current/invitation', body),
    );
    this.invitation.set({
      ...structuredClone(SEED_INVITATION),
      ...saved,
      dressCodeColors: [...(saved.dressCodeColors ?? SEED_INVITATION.dressCodeColors)],
    });
    this.invitationLoaded = true;
    this.invitationError.set('');
  }

  addSharedPhotos(urls: string[], uploaderName: string): void {
    const uploadedAt = new Date().toISOString();
    this.sharedPhotos.update((photos) => {
      let id = nextId(photos);
      return [
        ...photos,
        ...urls.map((url) => ({ id: id++, url, uploaderName, uploadedAt, hidden: false })),
      ];
    });
  }

  toggleSharedPhotoHidden(id: number): void {
    this.sharedPhotos.update((photos) =>
      photos.map((photo) => (photo.id === id ? { ...photo, hidden: !photo.hidden } : photo)),
    );
  }

  removeSharedPhoto(id: number): string | undefined {
    const photo = this.sharedPhotos().find((entry) => entry.id === id);
    this.sharedPhotos.update((photos) => photos.filter((entry) => entry.id !== id));
    return photo?.url;
  }

  // ---- Invitation album (backed by the API) ---------------------------------------------

  /** Loads the album once; the couple and planner get it at sign-in. */
  ensurePhotosLoaded(): Promise<void> {
    if (this.photosLoaded()) {
      return Promise.resolve();
    }
    this.photosLoadPromise ??= this.fetchPhotos().finally(() => (this.photosLoadPromise = null));
    return this.photosLoadPromise;
  }

  private async fetchPhotos(): Promise<void> {
    this.photosError.set('');
    try {
      this.photos.set(
        await firstValueFrom(this.http.get<WeddingPhoto[]>('/api/weddings/current/photos')),
      );
      this.photosLoaded.set(true);
    } catch {
      this.photosError.set('Could not load the invitation photos. Please try again.');
    }
  }

  /** Saves one photo (already shrunk, as a data URL) and adds it to the album. */
  async addPhoto(name: string, dataUrl: string): Promise<WeddingPhoto> {
    const photo = await firstValueFrom(
      this.http.post<WeddingPhoto>('/api/weddings/current/photos', { name, dataUrl }),
    );
    this.photos.update((photos) => [...photos, photo]);
    return photo;
  }

  async removePhoto(id: number): Promise<void> {
    await firstValueFrom(
      this.http.delete<void>(`/api/weddings/current/photos/${id}`, { body: {} }),
    );
    this.photos.update((photos) => photos.filter((photo) => photo.id !== id));
  }

  /**
   * Saves an image for the invitation design (already shrunk, as a data URL) and returns its
   * public address, to put in the design. The design itself is saved with its Save button.
   */
  async uploadDesignImage(name: string, dataUrl: string): Promise<string> {
    const { url } = await firstValueFrom(
      this.http.post<{ url: string }>('/api/weddings/current/design-images', { name, dataUrl }),
    );
    return url;
  }

  /** Call on logout so the next account never sees this one's photos. */
  clearPhotos(): void {
    this.photos.set([]);
    this.photosLoaded.set(false);
    this.photosLoadPromise = null;
    this.photosError.set('');
  }
}
