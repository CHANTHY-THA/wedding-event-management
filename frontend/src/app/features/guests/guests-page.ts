import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Component, OnInit, computed, inject, PLATFORM_ID, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { ToastService } from '../../core/toast.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { Guest } from '../../core/wedding.models';
import { GuestFormDialog } from '../../shared/guest-form-dialog/guest-form-dialog';
import { GuestInviteDialog } from './guest-invite-dialog';
import { GuestReplies } from './guest-replies';
import { GuestTicketDialog } from './guest-ticket-dialog';
import { guestsToCsv, parseGuestCsv } from '../../shared/utils/guest-csv';
import { filterGuests, RsvpFilter } from '../../shared/utils/guests';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

const MAX_CSV_BYTES = 2_000_000;
const MAX_GUESTS_PER_IMPORT = 200;
const MAX_GUESTS_PER_DELETE = 500;
type GuestListFilter = RsvpFilter | 'disabled';
/** The page's tabs: `?tab=replies` opens "Replies & reminders", anything else the guest list. */
export type GuestsTab = 'list' | 'replies';
const tabFrom = (value: string | null): GuestsTab => (value === 'replies' ? 'replies' : 'list');

@Component({
  selector: 'app-guests-page',
  imports: [
    TranslatePipe,
    FormsModule,
    GuestFormDialog,
    GuestInviteDialog,
    GuestReplies,
    GuestTicketDialog,
  ],
  templateUrl: './guests-page.html',
  styleUrls: ['./guests-page.scss', './guests-tabs.scss'],
})
export class GuestsPage implements OnInit {
  private readonly data = inject(WeddingDataService);
  private readonly toast = inject(ToastService);
  private readonly document = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  /** The open tab, kept in the address so it survives a reload and can be linked to. */
  protected readonly tab = toSignal(
    this.route.queryParamMap.pipe(map((params) => tabFrom(params.get('tab')))),
    { initialValue: tabFrom(this.route.snapshot.queryParamMap.get('tab')) },
  );
  /** Parties still to answer, shown on the "Replies & reminders" tab. */
  protected readonly awaitingCount = computed(
    () => this.data.guests().filter((guest) => !guest.disabledAt && guest.rsvp === 'Pending').length,
  );

  protected readonly invitedCount = this.data.invitedCount;
  protected readonly guests = this.data.guests;
  protected readonly disabledGuests = this.data.disabledGuests;
  protected readonly loading = this.data.guestsLoading;
  protected readonly loadError = this.data.guestsError;

  protected readonly searchTerm = signal('');
  protected readonly statusFilter = signal<GuestListFilter>('all');
  protected readonly groupFilter = signal('');
  protected readonly tagFilter = signal('');
  protected readonly pageSize = signal(10);
  protected readonly currentPage = signal(1);
  protected readonly isGuestFormOpen = signal(false);
  protected readonly editingGuest = signal<Guest | null>(null);
  protected readonly inviteDialogGuest = signal<Guest | null>(null);
  protected readonly ticketGuest = signal<Guest | null>(null);
  protected readonly disablePrompt = signal<Guest[] | null>(null);
  protected readonly isDisabling = signal(false);
  protected readonly restoringGuestIds = signal<ReadonlySet<number>>(new Set());
  protected readonly selectedGuestIds = signal<ReadonlySet<number>>(new Set());
  protected readonly activeMenuGuest = signal<Guest | null>(null);
  protected readonly menuPosition = signal<{ top: number; left: number } | null>(null);
  protected readonly csvMessage = signal('');
  protected readonly isImporting = signal(false);
  protected readonly guestList = computed(() =>
    this.statusFilter() === 'disabled' ? this.disabledGuests() : this.guests(),
  );
  protected readonly groups = computed(() =>
    [
      ...new Set(
        this.guestList()
          .map((guest) => guest.group)
          .filter(Boolean),
      ),
    ].sort((a, b) => a.localeCompare(b)),
  );
  protected readonly tags = computed(() =>
    [...new Set(this.guestList().flatMap((guest) => guest.tags))].sort((a, b) =>
      a.localeCompare(b),
    ),
  );
  protected readonly filteredGuests = computed(() => {
    const filter = this.statusFilter();
    const rsvpFilter: RsvpFilter = filter === 'disabled' ? 'all' : filter;
    return filterGuests(this.guestList(), this.searchTerm(), rsvpFilter).filter(
      (guest) =>
        (!this.groupFilter() || guest.group === this.groupFilter()) &&
        (!this.tagFilter() || guest.tags.includes(this.tagFilter())),
    );
  });
  protected readonly pageCount = computed(() =>
    Math.max(1, Math.ceil(this.filteredGuests().length / this.pageSize())),
  );
  protected readonly effectivePage = computed(() => Math.min(this.currentPage(), this.pageCount()));
  protected readonly visibleGuests = computed(() => {
    const start = (this.effectivePage() - 1) * this.pageSize();
    return this.filteredGuests().slice(start, start + this.pageSize());
  });
  protected readonly selectedCount = computed(() => this.selectedGuestIds().size);
  /** What "Export CSV" downloads: the ticked guests, or else everything matching the filters. */
  protected readonly exportGuests = computed(() => {
    const selected = this.selectedGuestIds();
    return selected.size
      ? this.guestList().filter((guest) => selected.has(guest.id))
      : this.filteredGuests();
  });
  protected readonly allVisibleSelected = computed(
    () =>
      this.visibleGuests().length > 0 &&
      this.visibleGuests().every((guest) => this.selectedGuestIds().has(guest.id)),
  );

  ngOnInit(): void {
    if (this.isBrowser) {
      // Already loaded (at sign-in or an earlier visit): show it at once and refresh quietly.
      void (this.guests().length ? this.data.loadGuests({ silent: true }) : this.data.loadGuests());
    }
  }

  protected selectTab(tab: GuestsTab): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: tab === 'replies' ? 'replies' : null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** Left and right arrow keys move between the tabs, as in any tab list. */
  protected moveTab(event: KeyboardEvent): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }
    event.preventDefault();
    const next: GuestsTab = this.tab() === 'list' ? 'replies' : 'list';
    this.selectTab(next);
    this.document.getElementById(`guests-tab-${next}`)?.focus();
  }

  protected retryLoad(): void {
    void (this.statusFilter() === 'disabled'
      ? this.data.loadDisabledGuests()
      : this.data.loadGuests());
  }

  protected resetFilters(): void {
    this.searchTerm.set('');
    this.statusFilter.set('all');
    this.groupFilter.set('');
    this.tagFilter.set('');
    this.currentPage.set(1);
  }

  protected setSearchTerm(value: string): void {
    this.searchTerm.set(value);
    this.currentPage.set(1);
  }

  protected setGroupFilter(value: string): void {
    this.groupFilter.set(value);
    this.currentPage.set(1);
  }

  protected setTagFilter(value: string): void {
    this.tagFilter.set(value);
    this.currentPage.set(1);
  }

  protected setStatusFilter(value: GuestListFilter): void {
    this.statusFilter.set(value);
    this.selectedGuestIds.set(new Set());
    this.currentPage.set(1);
    this.closeMenu();
    if (value === 'disabled') {
      void this.data.loadDisabledGuests();
    }
  }

  protected openAddForm(): void {
    this.editingGuest.set(null);
    this.isGuestFormOpen.set(true);
    this.closeMenu();
  }

  protected openEditForm(guest: Guest): void {
    this.editingGuest.set(guest);
    this.isGuestFormOpen.set(true);
    this.closeMenu();
  }

  protected toggleGuestSelection(id: number, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    this.selectedGuestIds.update((ids) => {
      const next = new Set(ids);
      if (target.checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  protected toggleVisibleSelection(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    this.selectedGuestIds.update((ids) => {
      const next = new Set(ids);
      for (const guest of this.visibleGuests()) {
        if (target.checked) {
          next.add(guest.id);
        } else {
          next.delete(guest.id);
        }
      }
      return next;
    });
  }

  protected requestDisable(guest?: Guest): void {
    const guests = guest
      ? [guest]
      : this.guests().filter((entry) => this.selectedGuestIds().has(entry.id));
    if (guests.length > MAX_GUESTS_PER_DELETE) {
      this.toast.show(`Disable up to ${MAX_GUESTS_PER_DELETE} guests at a time.`, 'danger');
      return;
    }
    if (guests.length) {
      this.disablePrompt.set(guests);
      this.closeMenu();
    }
  }

  protected async confirmDisable(): Promise<void> {
    const guests = this.disablePrompt();
    if (!guests?.length || this.isDisabling()) {
      return;
    }
    const ids = new Set(guests.map((guest) => guest.id));
    this.isDisabling.set(true);
    try {
      await this.data.disableGuests(ids);
    } catch {
      this.toast.show('Could not disable guests. Please try again.', 'danger');
      return;
    } finally {
      this.isDisabling.set(false);
    }
    this.selectedGuestIds.update((selected) => new Set([...selected].filter((id) => !ids.has(id))));
    this.disablePrompt.set(null);
    this.toast.show(
      `${guests.length} ${guests.length === 1 ? 'guest' : 'guests'} disabled`,
      'info',
    );
  }

  protected closeDisablePrompt(): void {
    if (!this.isDisabling()) {
      this.disablePrompt.set(null);
    }
  }

  protected async restoreGuest(guest: Guest): Promise<void> {
    if (this.restoringGuestIds().has(guest.id)) {
      return;
    }
    this.restoringGuestIds.update((ids) => new Set(ids).add(guest.id));
    try {
      await this.data.restoreGuest(guest.id);
    } catch {
      this.toast.show('Could not restore guest. Please try again.', 'danger');
      return;
    } finally {
      this.restoringGuestIds.update((ids) => {
        const next = new Set(ids);
        next.delete(guest.id);
        return next;
      });
    }
    this.toast.show(`${guest.name} restored`, 'info');
  }

  protected toggleRowMenu(guest: Guest, event: MouseEvent): void {
    if (this.activeMenuGuest()?.id === guest.id) {
      this.closeMenu();
      return;
    }
    const button = event.currentTarget;
    const view = this.document.defaultView;
    if (!(button instanceof HTMLButtonElement) || !view) {
      return;
    }
    const rect = button.getBoundingClientRect();
    const menuHeight = 100;
    this.menuPosition.set({
      top:
        rect.bottom + menuHeight + 6 <= view.innerHeight
          ? rect.bottom + 6
          : Math.max(8, rect.top - menuHeight - 6),
      left: Math.max(8, Math.min(rect.right - 205, view.innerWidth - 213)),
    });
    this.activeMenuGuest.set(guest);
  }

  protected closeMenu(): void {
    this.activeMenuGuest.set(null);
    this.menuPosition.set(null);
  }

  protected openTicket(guest: Guest): void {
    this.ticketGuest.set(guest);
    this.closeMenu();
  }

  protected invitationPath(guest: Guest): string {
    return `/invite/${encodeURIComponent(guest.invitationToken)}`;
  }

  protected inviteGuest(guest: Guest): void {
    this.closeMenu();
    this.inviteDialogGuest.set(guest);
  }

  protected reminderHref(guest: Guest, channel: 'email' | 'sms' | 'whatsapp'): string {
    const invite = this.invitationUrl(guest);
    const text = `You're invited to ${this.data.coupleNames}'s wedding. RSVP here: ${invite}`;
    const subject = `Your wedding invitation from ${this.data.coupleNames}`;
    switch (channel) {
      case 'email':
        return `mailto:${guest.email ? encodeURIComponent(guest.email) : ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
      case 'sms':
        return `sms:${encodeURIComponent(guest.phone)}?body=${encodeURIComponent(text)}`;
      case 'whatsapp':
        return `https://wa.me/?text=${encodeURIComponent(text)}`;
    }
  }

  protected async copyInvitationLink(guest: Guest): Promise<void> {
    if (!this.isBrowser || !navigator.clipboard) {
      this.toast.show('Clipboard access is unavailable in this browser.', 'danger');
      return;
    }
    try {
      await navigator.clipboard.writeText(this.invitationUrl(guest));
      this.toast.show('Invitation link copied', 'info');
      this.closeMenu();
    } catch (error) {
      console.error('Could not copy the guest invitation link.', error);
      this.toast.show('Could not copy the invitation link. Please try again.', 'danger');
    }
  }

  private invitationUrl(guest: Guest): string {
    const path = this.invitationPath(guest);
    const origin = this.document.location?.origin;
    return origin ? new URL(path, origin).toString() : path;
  }

  protected goToPage(page: number): void {
    this.currentPage.set(Math.max(1, Math.min(this.pageCount(), page)));
  }

  protected setPageSize(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) {
      return;
    }
    this.pageSize.set(Number(target.value));
    this.currentPage.set(1);
  }

  protected async toggleCheckIn(id: number): Promise<void> {
    try {
      await this.data.toggleCheckIn(id);
    } catch {
      this.toast.show('Could not update check-in. Please try again.', 'danger');
    }
  }

  /** Downloads the ticked guests (or all guests matching the filters) as a CSV for Excel. */
  protected exportCsv(): void {
    const guests = this.exportGuests();
    if (!guests.length) {
      this.toast.show('No guests to export.', 'danger');
      return;
    }
    const origin = this.document.defaultView?.location.origin ?? '';
    // A byte-order mark makes Excel read the file as UTF-8, so Khmer names stay readable.
    const blob = new Blob(['﻿', guestsToCsv(guests, origin)], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = this.document.createElement('a');
    link.href = url;
    link.download = `guests-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    this.toast.show(`${guests.length} guests exported`, 'info');
  }

  protected async importCsv(event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.files?.length) {
      return;
    }
    const file = input.files[0];
    input.value = '';
    if (!file.name.toLowerCase().endsWith('.csv')) {
      this.csvMessage.set('Choose a CSV file to import guest records.');
      return;
    }
    if (file.size > MAX_CSV_BYTES) {
      this.csvMessage.set(
        'The CSV is larger than 2 MB. Split it into smaller files and try again.',
      );
      return;
    }

    let contents: string;
    try {
      contents = await file.text();
    } catch (error) {
      console.error('Could not read the selected guest CSV.', error);
      this.csvMessage.set('The CSV could not be read. Please choose the file again.');
      return;
    }

    const result = parseGuestCsv(contents);
    if (!result.ok) {
      this.csvMessage.set(result.error);
      return;
    }

    const { guests, skipped } = result;
    if (guests.length > MAX_GUESTS_PER_IMPORT) {
      this.csvMessage.set(
        `Import up to ${MAX_GUESTS_PER_IMPORT} valid guest rows at a time. Split the CSV and try again.`,
      );
      return;
    }
    if (guests.length) {
      this.isImporting.set(true);
      this.csvMessage.set('Importing guests…');
      try {
        await this.data.addGuests(guests);
      } catch {
        this.csvMessage.set('Could not save the imported guests. Please try again.');
        return;
      } finally {
        this.isImporting.set(false);
      }
      this.resetFilters();
      this.selectedGuestIds.set(new Set());
    }
    this.csvMessage.set(
      guests.length
        ? `Imported ${guests.length} ${guests.length === 1 ? 'party' : 'parties'}${skipped ? `; skipped ${skipped} invalid ${skipped === 1 ? 'row' : 'rows'}.` : '.'}`
        : 'No valid guest rows found. Check names and party-size values in your CSV.',
    );
  }
}
