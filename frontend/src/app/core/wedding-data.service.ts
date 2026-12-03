import { HttpClient } from '@angular/common/http';
import { isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  BUDGET_TOTAL,
  GALLERY_SHARE_CODE,
  SEED_EXPENSES,
  SEED_GIFTS,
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
  BudgetExpense,
  GiftRecord,
  Guest,
  GuestRsvp,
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

interface WeddingWorkspace {
  guests: Guest[];
  disabledGuests: Guest[];
  schedule: ScheduleItem[];
  photos: WeddingPhoto[];
  invitation: InvitationSettings;
  budgetTotal: number;
  expenses: BudgetExpense[];
  vendors: Vendor[];
  tables: SeatingTable[];
  gifts: GiftRecord[];
  galleryOpen: boolean;
  sharedPhotos: SharedPhoto[];
  tasks: WeddingTask[];
}

/** Next free numeric id for a list of records. */
function nextId(records: { id: number }[]): number {
  return Math.max(0, ...records.map((record) => record.id)) + 1;
}

export const MAX_GALLERY_PHOTOS = 6;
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
      archived: false,
      managers: [],
    },
  ]);
  readonly activeEventId = signal('seed-wedding');
  readonly activeEvent = computed(
    () => this.events().find((event) => event.id === this.activeEventId()) ?? null,
  );
  private readonly workspaceStates = new Map<string, WeddingWorkspace>();

  /** Guests come from the API; the list starts empty until loadGuests() finishes. */
  readonly guests = signal<Guest[]>([]);
  readonly disabledGuests = signal<Guest[]>([]);
  readonly allGuests = computed(() => [...this.guests(), ...this.disabledGuests()]);
  readonly guestsLoading = signal(false);
  readonly guestsError = signal('');
  private guestsLoaded = false;

  readonly schedule = signal<ScheduleItem[]>(structuredClone(SEED_SCHEDULE));
  readonly photos = signal<WeddingPhoto[]>(structuredClone(SEED_PHOTOS));
  /** Photo files that failed to load (not added to the folder yet). */
  private readonly missingPhotoUrls = signal<ReadonlySet<string>>(new Set());
  /** Photos that actually exist; guests and the album only ever see these. */
  readonly availablePhotos = computed(() =>
    this.photos().filter((photo) => !this.missingPhotoUrls().has(photo.url)),
  );
  readonly meals = WEDDING_MEALS;
  get details(): WeddingDetails {
    return this.activeEvent()?.details ?? WEDDING_DETAILS;
  }
  get coupleNames(): string {
    return `${this.details.partnerOne} & ${this.details.partnerTwo}`;
  }
  readonly invitation = signal<InvitationSettings>(structuredClone(SEED_INVITATION));

  readonly budgetTotal = signal(BUDGET_TOTAL);
  readonly expenses = signal<BudgetExpense[]>(structuredClone(SEED_EXPENSES));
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
  readonly gifts = signal<GiftRecord[]>(structuredClone(SEED_GIFTS));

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
    if (!isPlatformBrowser(inject(PLATFORM_ID))) {
      return;
    }
    // Check each photo file once, up front, so a missing file never shows as a broken image.
    const checked = new Set<string>();
    effect(() => {
      for (const { url } of this.photos()) {
        if (checked.has(url) || url.startsWith('blob:')) {
          continue;
        }
        checked.add(url);
        const probe = new Image();
        probe.onerror = () => this.markPhotoMissing(url);
        probe.src = url;
      }
    });
  }

  createEvent(details: NewWeddingEvent): WeddingEventRecord {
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

    const event: WeddingEventRecord = {
      id: crypto.randomUUID(),
      name,
      type,
      time: details.time,
      details: {
        partnerOne,
        partnerTwo,
        date: details.date,
        venue,
        city,
        rsvpDeadline: details.rsvpDeadline || details.date,
      },
      coverPhotoUrl: details.coverPhotoUrl,
      venueAddress: details.venueAddress.trim(),
      mapUrl: details.mapUrl.trim(),
      archived: false,
      managers: [],
    };
    this.events.update((events) => [...events, event]);
    this.workspaceStates.set(event.id, this.emptyWorkspace(event.details));
    this.activateEvent(event.id);
    return event;
  }

  updateEvent(id: string, details: NewWeddingEvent): boolean {
    const current = this.events().find((event) => event.id === id);
    if (!current) {
      return false;
    }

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

    const updated: WeddingEventRecord = {
      ...current,
      name,
      type,
      time: details.time,
      details: {
        partnerOne,
        partnerTwo,
        date: details.date,
        venue,
        city,
        rsvpDeadline: details.rsvpDeadline || details.date,
      },
      coverPhotoUrl: details.coverPhotoUrl,
      venueAddress: details.venueAddress.trim(),
      mapUrl: details.mapUrl.trim(),
    };
    this.events.update((events) => events.map((event) => (event.id === id ? updated : event)));
    if (id === this.activeEventId()) {
      this.invitation.update((invitation) => ({
        ...invitation,
        nameOne: partnerOne,
        nameTwo: partnerTwo,
        coverPhotoUrl: details.coverPhotoUrl,
        ceremonyTime: details.time,
        venueAddress: details.venueAddress.trim(),
        mapUrl: details.mapUrl.trim(),
      }));
    }
    return true;
  }

  addEventManager(id: string, email: string): boolean {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return false;
    }
    const event = this.events().find((entry) => entry.id === id);
    if (!event || event.managers.includes(normalizedEmail)) {
      return false;
    }
    this.events.update((events) =>
      events.map((entry) =>
        entry.id === id ? { ...entry, managers: [...entry.managers, normalizedEmail] } : entry,
      ),
    );
    return true;
  }

  removeEventManager(id: string, email: string): boolean {
    const event = this.events().find((entry) => entry.id === id);
    if (!event?.managers.includes(email)) {
      return false;
    }
    this.events.update((events) =>
      events.map((entry) =>
        entry.id === id
          ? { ...entry, managers: entry.managers.filter((manager) => manager !== email) }
          : entry,
      ),
    );
    return true;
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
    this.applyWorkspace(this.workspaceStates.get(id) ?? this.emptyWorkspace(event.details));
    return true;
  }

  archiveEvent(id: string): boolean {
    const openEvents = this.events().filter((event) => !event.archived);
    if (openEvents.length <= 1 || !openEvents.some((event) => event.id === id)) {
      return false;
    }

    this.events.update((events) =>
      events.map((event) => (event.id === id ? { ...event, archived: true } : event)),
    );
    if (id === this.activeEventId()) {
      const nextEvent = openEvents.find((event) => event.id !== id);
      if (nextEvent) {
        this.activateEvent(nextEvent.id);
      }
    }
    return true;
  }

  restoreEvent(id: string): boolean {
    if (!this.events().some((event) => event.id === id && event.archived)) {
      return false;
    }
    this.events.update((events) =>
      events.map((event) => (event.id === id ? { ...event, archived: false } : event)),
    );
    return true;
  }

  deleteEvent(id: string): boolean {
    const event = this.events().find((entry) => entry.id === id);
    if (!event) {
      return false;
    }
    const remainingActive = this.events().filter((entry) => !entry.archived && entry.id !== id);

    if (id === this.activeEventId()) {
      const nextEvent = remainingActive[0];
      this.workspaceStates.set(id, this.captureWorkspace());
      if (nextEvent) {
        this.activeEventId.set(nextEvent.id);
        this.applyWorkspace(
          this.workspaceStates.get(nextEvent.id) ?? this.emptyWorkspace(nextEvent.details),
        );
      } else {
        this.activeEventId.set('');
        this.applyWorkspace(this.emptyWorkspace(WEDDING_DETAILS));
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
      photos: this.photos(),
      invitation: this.invitation(),
      budgetTotal: this.budgetTotal(),
      expenses: this.expenses(),
      vendors: this.vendors(),
      tables: this.tables(),
      gifts: this.gifts(),
      galleryOpen: this.galleryOpen(),
      sharedPhotos: this.sharedPhotos(),
      tasks: this.tasks(),
    };
  }

  private emptyWorkspace(details: WeddingDetails): WeddingWorkspace {
    return {
      guests: [],
      disabledGuests: [],
      schedule: [],
      photos: [],
      invitation: {
        ...structuredClone(SEED_INVITATION),
        nameOne: details.partnerOne,
        nameTwo: details.partnerTwo,
        coverPhotoUrl: '/images/cover.jpg',
      },
      budgetTotal: 0,
      expenses: [],
      vendors: [],
      tables: [],
      gifts: [],
      galleryOpen: true,
      sharedPhotos: [],
      tasks: [],
    };
  }

  private applyWorkspace(workspace: WeddingWorkspace): void {
    this.guests.set(workspace.guests);
    this.disabledGuests.set(workspace.disabledGuests);
    this.schedule.set(workspace.schedule);
    this.photos.set(workspace.photos);
    this.invitation.set(workspace.invitation);
    this.budgetTotal.set(workspace.budgetTotal);
    this.expenses.set(workspace.expenses);
    this.vendors.set(workspace.vendors);
    this.tables.set(workspace.tables);
    this.gifts.set(workspace.gifts);
    this.galleryOpen.set(workspace.galleryOpen);
    this.sharedPhotos.set(workspace.sharedPhotos);
    this.tasks.set(workspace.tasks);
  }

  /** Hides a photo whose file could not be loaded. */
  markPhotoMissing(url: string): void {
    this.missingPhotoUrls.update((urls) => new Set(urls).add(url));
  }

  // ---- Guests (backed by the API) -------------------------------------------------------

  /** Loads the guest list once; pages that show guest numbers call this. */
  async ensureGuestsLoaded(): Promise<void> {
    if (!this.guestsLoaded) {
      await this.loadGuests();
    }
  }

  async loadGuests(): Promise<void> {
    this.guestsLoading.set(true);
    this.guestsError.set('');
    try {
      const [guests, disabledGuests] = await Promise.all([
        firstValueFrom(this.http.get<Guest[]>('/api/guests')),
        firstValueFrom(this.http.get<Guest[]>('/api/guests?disabled=true')),
      ]);
      this.guests.set(guests);
      this.disabledGuests.set(disabledGuests);
      this.guestsLoaded = true;
    } catch {
      this.guestsError.set('Could not load guests. Please try again.');
    } finally {
      this.guestsLoading.set(false);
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
    this.guestsError.set('');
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

  // ---- Everything below is still local data ----------------------------------------------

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

  setBudgetTotal(total: number): void {
    if (Number.isFinite(total) && total >= 0) {
      this.budgetTotal.set(total);
    }
  }

  addExpense(expense: NewBudgetExpense): void {
    this.expenses.update((expenses) => [
      ...expenses,
      { ...expense, id: Math.max(0, ...expenses.map((entry) => entry.id)) + 1 },
    ]);
  }

  updateExpense(updated: BudgetExpense): void {
    this.expenses.update((expenses) =>
      expenses.map((entry) => (entry.id === updated.id ? { ...updated } : entry)),
    );
  }

  removeExpense(id: number): void {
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
  removeVendor(id: number): void {
    this.vendors.update((vendors) => vendors.filter((entry) => entry.id !== id));
    this.expenses.update((expenses) =>
      expenses.map((expense) =>
        expense.vendorId === id ? { ...expense, vendorId: null } : expense,
      ),
    );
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

  addGift(gift: NewGiftRecord): void {
    this.gifts.update((gifts) => [...gifts, { ...gift, id: nextId(gifts) }]);
  }

  updateGift(updated: GiftRecord): void {
    this.gifts.update((gifts) =>
      gifts.map((entry) => (entry.id === updated.id ? { ...updated } : entry)),
    );
  }

  removeGift(id: number): void {
    this.gifts.update((gifts) => gifts.filter((entry) => entry.id !== id));
  }

  toggleGiftThanked(id: number): void {
    this.gifts.update((gifts) =>
      gifts.map((gift) => (gift.id === id ? { ...gift, thanked: !gift.thanked } : gift)),
    );
  }

  updateInvitation(changes: Partial<InvitationSettings>): void {
    this.invitation.update((settings) => ({ ...settings, ...changes }));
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

  addPhotos(photos: Omit<WeddingPhoto, 'id'>[]): void {
    this.photos.update((current) => [
      ...current,
      ...photos.map((photo, index) => ({
        ...photo,
        id: Math.max(0, ...current.map((entry) => entry.id)) + index + 1,
      })),
    ]);
  }

  removePhoto(id: number): string | undefined {
    const photo = this.photos().find((entry) => entry.id === id);
    if (photo) {
      this.photos.update((photos) => photos.filter((entry) => entry.id !== id));
    }
    return photo?.url;
  }
}
