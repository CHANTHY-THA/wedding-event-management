import { HttpClient } from '@angular/common/http';
import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  DestroyRef,
  Injectable,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { NotificationSound } from './notification-sound.service';

/** Same kinds and data as the API (backend/src/notifications.ts). */
export type AppNotification =
  | NotificationBase<
      'rsvp',
      {
        guestId: number;
        guestName: string;
        status: 'Confirmed' | 'Declined';
        attendees: number;
        changed: boolean;
      }
    >
  | NotificationBase<
      'gift',
      {
        giftId: number;
        giverName: string;
        type: 'Cash' | 'Gift';
        amount: number;
        currency: 'USD' | 'KHR';
        item: string;
        recordedBy: string;
      }
    >
  | NotificationBase<'template-paid', { templateId: string; templateName: string }>;

interface NotificationBase<K extends string, D> {
  id: number;
  kind: K;
  data: D;
  createdAt: string;
  read: boolean;
}

interface NotificationList {
  unread: number;
  items: AppNotification[];
}

/**
 * How often the bell asks for news while the page is open and visible. A minute keeps the load
 * (and the database's awake time) low; opening the bell or returning to the tab asks at once.
 */
export const NOTIFICATION_POLL_MS = 60_000;

/** While the tab is in the background the bell still checks, but only every five minutes. */
export const NOTIFICATION_BACKGROUND_POLL_MS = 300_000;

const TITLE_COUNT = /^\(\d+\+?\) /;

/**
 * The bell's notifications: guest replies, gifts recorded by helpers, paid templates. Only the
 * couple and the planner get them. The list is fetched on sign-in, every
 * NOTIFICATION_POLL_MS while the tab is visible (NOTIFICATION_BACKGROUND_POLL_MS while it is
 * hidden), as soon as the tab comes back, and when the bell is opened. A check that finds
 * something new plays one soft chime, and the unread count is shown in the tab title.
 */
@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);
  private readonly sound = inject(NotificationSound);

  readonly items = signal<AppNotification[]>([]);
  readonly unread = signal(0);
  readonly loaded = signal(false);
  /** Same rule as the API: only the couple and the planner receive notifications. */
  readonly available = computed(() => {
    const role = this.auth.role();
    return role === 'couple' || role === 'planner';
  });

  private timer: ReturnType<typeof setInterval> | null = null;
  private lastFetch = 0;
  /** Newest id seen so far; null until the first list after sign-in, which never chimes. */
  private newestSeen: number | null = null;

  constructor() {
    effect(() => {
      // Signing in, out, or as someone else starts over.
      const email = this.auth.session()?.email;
      const available = this.available();
      untracked(() => (available && email ? this.start() : this.stop()));
    });
    if (this.isBrowser) {
      effect(() => this.showCountInTitle(this.unread()));
      // The router sets each page's title just after NavigationEnd, so add the count after it.
      inject(Router)
        .events.pipe(filter((event) => event instanceof NavigationEnd))
        .subscribe(() => setTimeout(() => this.showCountInTitle(untracked(this.unread))));
      const refreshWhenBack = () => {
        if (document.visibilityState === 'visible' && this.timer) {
          void this.refresh();
        }
      };
      document.addEventListener('visibilitychange', refreshWhenBack);
      inject(DestroyRef).onDestroy(() => {
        document.removeEventListener('visibilitychange', refreshWhenBack);
        this.stop();
      });
    }
  }

  /** Fetches the latest list. Failures keep what is shown; the next poll tries again. */
  async refresh(): Promise<void> {
    if (!this.available()) {
      return;
    }
    this.lastFetch = Date.now();
    try {
      const list = await firstValueFrom(this.http.get<NotificationList>('/api/notifications'));
      this.chimeIfNew(list.items);
      this.show(list);
    } catch {
      // Offline or signed out meanwhile: nothing to update.
    }
  }

  async markRead(ids: number[]): Promise<void> {
    const unread = ids.filter((id) => this.items().some((item) => item.id === id && !item.read));
    if (!unread.length) {
      return;
    }
    // Shown as read at once; the server's answer then confirms the count.
    this.items.update((items) =>
      items.map((item) => (unread.includes(item.id) ? { ...item, read: true } : item)),
    );
    this.unread.update((count) => Math.max(0, count - unread.length));
    await this.send({ ids: unread });
  }

  async markAllRead(): Promise<void> {
    if (!this.unread()) {
      return;
    }
    this.items.update((items) => items.map((item) => ({ ...item, read: true })));
    this.unread.set(0);
    await this.send({ all: true });
  }

  private async send(body: object): Promise<void> {
    try {
      this.show(
        await firstValueFrom(this.http.post<NotificationList>('/api/notifications/read', body)),
      );
    } catch {
      // Not saved: the next refresh shows them unread again.
    }
  }

  /** One chime per check, and only for unread items newer than anything seen before. */
  private chimeIfNew(items: AppNotification[]): void {
    const newest = items.reduce((max, item) => Math.max(max, item.id), 0);
    const before = this.newestSeen;
    this.newestSeen = Math.max(before ?? 0, newest);
    if (before !== null && items.some((item) => !item.read && item.id > before)) {
      this.sound.play();
    }
  }

  private showCountInTitle(count: number): void {
    const base = this.document.title.replace(TITLE_COUNT, '');
    const title = count > 0 ? `(${count > 99 ? '99+' : count}) ${base}` : base;
    if (title !== this.document.title) {
      this.document.title = title;
    }
  }

  private show(list: NotificationList): void {
    this.items.set(list.items);
    this.unread.set(list.unread);
    this.loaded.set(true);
  }

  private start(): void {
    this.stop();
    void this.refresh();
    if (this.isBrowser) {
      this.timer = setInterval(() => {
        const visible = document.visibilityState === 'visible';
        // A little slack so timer jitter does not push the check to the sixth minute.
        const waited = Date.now() - this.lastFetch;
        const due = visible || waited >= NOTIFICATION_BACKGROUND_POLL_MS - 5_000;
        if (due) {
          void this.refresh();
        }
      }, NOTIFICATION_POLL_MS);
    }
  }

  private stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.newestSeen = null;
    this.lastFetch = 0;
    this.items.set([]);
    this.unread.set(0);
    this.loaded.set(false);
  }
}
