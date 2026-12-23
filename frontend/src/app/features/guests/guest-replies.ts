import { isPlatformBrowser } from '@angular/common';
import { Component, computed, inject, PLATFORM_ID, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { KM } from '../../core/i18n/km';
import { LocaleService } from '../../core/locale.service';
import { ToastService, type ToastTone } from '../../core/toast.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { Guest, RsvpStatus } from '../../core/wedding.models';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import {
  invitePath,
  ReminderLink,
  reminderLinks,
  reminderMessage,
} from '../../shared/utils/invitation-reminders';

type ReplyFilter = 'all' | RsvpStatus;
type SideFilter = 'all' | Guest['side'];
type GuestSort = 'name' | 'status' | 'recent';

/** Replies shown in the feed before "Show all". */
export const REPLY_FEED_SIZE = 6;
/** Pending guests first: they are the ones to follow up with. */
const STATUS_ORDER: Record<RsvpStatus, number> = { Pending: 0, Confirmed: 1, Declined: 2 };

/**
 * The Guests & RSVP page's "Replies & reminders" tab: the reply counts, the newest replies with
 * guests' wishes, and each guest's link and reminders, guests awaiting a reply first.
 */
@Component({
  selector: 'app-guest-replies',
  imports: [TranslatePipe, RouterLink],
  templateUrl: './guest-replies.html',
  styleUrl: './guest-replies.scss',
})
export class GuestReplies {
  private readonly data = inject(WeddingDataService);
  private readonly locale = inject(LocaleService);
  private readonly toast = inject(ToastService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Guests whose links work: a disabled guest's invitation no longer opens. */
  protected readonly guests = computed(() => this.data.guests().filter((guest) => !guest.disabledAt));
  protected readonly invitedCount = this.data.invitedCount;
  protected readonly attendingCount = this.data.confirmedCount;
  protected readonly pendingCount = this.data.pendingCount;
  protected readonly partyCounts = computed(() => {
    const counts: Record<ReplyFilter, number> = { all: 0, Pending: 0, Confirmed: 0, Declined: 0 };
    for (const guest of this.guests()) {
      counts.all += 1;
      counts[guest.rsvp] += 1;
    }
    return counts;
  });
  /** Children among the guests who are coming, for the caterer. */
  protected readonly attendingChildren = computed(() =>
    this.guests()
      .filter((guest) => guest.rsvp === 'Confirmed')
      .reduce((total, guest) => total + Math.min(guest.children, guest.attendingCount), 0),
  );

  // The follow-up list: search, filters and order. Starts on the guests still to answer.
  protected readonly search = signal('');
  protected readonly replyFilter = signal<ReplyFilter>('Pending');
  protected readonly sideFilter = signal<SideFilter>('all');
  protected readonly sort = signal<GuestSort>('status');
  protected readonly replyFilters: ReplyFilter[] = ['Pending', 'Confirmed', 'Declined', 'all'];
  protected readonly filteredGuests = computed(() => {
    const query = this.search().trim().toLowerCase();
    const reply = this.replyFilter();
    const side = this.sideFilter();
    const byName = (left: Guest, right: Guest) => left.name.localeCompare(right.name);
    const order: Record<GuestSort, (left: Guest, right: Guest) => number> = {
      name: byName,
      status: (left, right) => STATUS_ORDER[left.rsvp] - STATUS_ORDER[right.rsvp] || byName(left, right),
      recent: (left, right) =>
        (right.respondedAt ?? '').localeCompare(left.respondedAt ?? '') || byName(left, right),
    };
    return this.guests()
      .filter((guest) => reply === 'all' || guest.rsvp === reply)
      .filter((guest) => side === 'all' || guest.side === side)
      .filter(
        (guest) =>
          !query ||
          [guest.name, guest.nickname, guest.group, guest.email, guest.phone, guest.relationship]
            .filter(Boolean)
            .some((value) => value!.toLowerCase().includes(query)),
      )
      .sort(order[this.sort()]);
  });
  protected readonly isFiltered = computed(
    () => !!this.search().trim() || this.replyFilter() !== 'all' || this.sideFilter() !== 'all',
  );

  // The reply feed: newest RSVP replies, with wishes and meal choices.
  protected readonly replies = computed(() =>
    this.data.latestReplies().filter((guest) => !guest.disabledAt),
  );
  protected readonly showAllReplies = signal(false);
  protected readonly visibleReplies = computed(() =>
    this.showAllReplies() ? this.replies() : this.replies().slice(0, REPLY_FEED_SIZE),
  );

  protected readonly invitePath = invitePath;

  protected clearFilters(): void {
    this.search.set('');
    this.replyFilter.set('all');
    this.sideFilter.set('all');
  }

  protected async copyInvite(token: string): Promise<void> {
    if (!this.isBrowser || !navigator.clipboard) {
      this.notify('Clipboard access is unavailable. Open the invitation to copy its link.', 'danger');
      return;
    }
    try {
      await navigator.clipboard.writeText(this.inviteUrl(token));
      this.notify('Invitation link copied.');
    } catch (error) {
      console.error('Could not copy the invitation link.', error);
      this.notify('Could not copy the link. Open the invitation and copy its address instead.', 'danger');
    }
  }

  protected reminders(guest: Guest): ReminderLink[] {
    const url = this.inviteUrl(guest.invitationToken);
    const message = reminderMessage(
      guest,
      url,
      this.data.invitation(),
      this.data.coupleNames,
      this.locale.language(),
    );
    return reminderLinks(guest, url, message);
  }

  /** "Coming · 2 people · Fish", for the reply feed. */
  protected replySummary(guest: Guest): string {
    if (guest.rsvp === 'Declined') {
      return this.translate("Can't come");
    }
    const people =
      guest.attendingCount === 1
        ? this.translate('1 person')
        : `${guest.attendingCount} ${this.translate('people')}`;
    return [this.translate('Coming'), people, guest.mealChoice].filter(Boolean).join(' · ');
  }

  /** "5 minutes ago", in the app's language. */
  protected repliedAgo(iso: string | undefined): string {
    if (!iso) {
      return '';
    }
    const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
    const format = new Intl.RelativeTimeFormat(this.locale.language(), { numeric: 'auto' });
    const steps: [Intl.RelativeTimeFormatUnit, number][] = [
      ['day', 86400],
      ['hour', 3600],
      ['minute', 60],
    ];
    for (const [unit, size] of steps) {
      if (Math.abs(seconds) >= size) {
        return format.format(Math.round(seconds / size), unit);
      }
    }
    return format.format(0, 'minute');
  }

  private notify(message: string, tone: ToastTone = 'success'): void {
    this.toast.show(this.translate(message), tone);
  }

  private translate(text: string): string {
    return this.locale.language() === 'km' ? (KM[text] ?? text) : text;
  }

  /** Absolute invite URL in the browser; a relative path during server rendering. */
  private inviteUrl(token: string): string {
    const path = invitePath(token);
    return this.isBrowser ? new URL(path, window.location.origin).toString() : path;
  }
}
