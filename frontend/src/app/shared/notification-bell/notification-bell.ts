import { Component, ElementRef, HostListener, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { KM } from '../../core/i18n/km';
import { LocaleService } from '../../core/locale.service';
import { AppNotification, NotificationService } from '../../core/notifications.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { TranslatePipe } from '../pipes/translate.pipe';

const ICONS: Record<AppNotification['kind'], string> = {
  rsvp: 'M3 6h18v12H3zM3 7l9 6 9-6',
  gift: 'M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-1-3-5-4-5-1.5S10 7 12 7zM12 7c1-3 5-4 5-1.5S14 7 12 7z',
  'template-paid': 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
};

/** Where each kind of notification leads, as a page key of both layouts. */
const PAGES: Record<AppNotification['kind'], 'guests' | 'gifts' | 'templates'> = {
  rsvp: 'guests',
  gift: 'gifts',
  'template-paid': 'templates',
};

/** The bell between the dark-mode switch and the profile, with its list of notifications. */
@Component({
  selector: 'app-notification-bell',
  imports: [TranslatePipe],
  template: `
    @if (notifications.available()) {
      <button
        class="notification-bell"
        type="button"
        [class.has-unread]="notifications.unread() > 0"
        [attr.aria-label]="
          ('Notifications' | t) + (notifications.unread() ? ', ' + notifications.unread() + ' ' + ('unread' | t) : '')
        "
        [attr.title]="'Notifications' | t"
        [attr.aria-expanded]="open()"
        aria-controls="notification-panel"
        (click)="toggle()"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M18 16V11a6 6 0 0 0-12 0v5l-2 2h16zM10 20a2 2 0 0 0 4 0" />
        </svg>
        @if (notifications.unread()) {
          <span class="notification-count" aria-hidden="true">{{ badge() }}</span>
        }
      </button>
      @if (open()) {
        <section class="notification-panel" id="notification-panel" [attr.aria-label]="'Notifications' | t">
          <header class="notification-head">
            <h2>{{ 'Notifications' | t }}</h2>
            <button
              class="notification-read-all"
              type="button"
              [disabled]="!notifications.unread()"
              (click)="notifications.markAllRead()"
            >
              {{ 'Mark all as read' | t }}
            </button>
          </header>
          @if (notifications.items().length) {
            <ul class="notification-list">
              @for (item of notifications.items(); track item.id) {
                <li>
                  <button
                    class="notification-item"
                    type="button"
                    [class.unread]="!item.read"
                    [attr.data-kind]="item.kind"
                    (click)="openItem(item)"
                  >
                    <span class="notification-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24"><path [attr.d]="icons[item.kind]" /></svg>
                    </span>
                    <span class="notification-text">
                      @switch (item.kind) {
                        @case ('rsvp') {
                          <span class="notification-message">
                            <strong>{{ item.data.guestName }}</strong>
                            {{ rsvpPhrase(item.data) | t }}
                          </span>
                          @if (item.data.status === 'Confirmed') {
                            <small>{{ item.data.attendees }} {{ 'attending' | t }}</small>
                          }
                        }
                        @case ('gift') {
                          <span class="notification-message">
                            <strong>{{ item.data.giverName }}</strong>
                            {{ (item.data.type === 'Cash' ? 'gave a cash gift' : 'gave a gift') | t }}
                          </span>
                          <small>
                            {{
                              item.data.type === 'Cash'
                                ? locale.format(item.data.amount, item.data.currency)
                                : item.data.item
                            }}
                            · {{ 'Recorded by' | t }} {{ item.data.recordedBy }}
                          </small>
                        }
                        @case ('template-paid') {
                          <span class="notification-message">
                            {{ 'Payment received for' | t }}
                            <strong>{{ item.data.templateName | t }}</strong>
                          </span>
                          <small>{{ 'The design is ready to use.' | t }}</small>
                        }
                      }
                      <time [attr.datetime]="item.createdAt">{{ timeAgo(item.createdAt) }}</time>
                    </span>
                    @if (!item.read) {
                      <span class="notification-dot" aria-hidden="true"></span>
                      <span class="visually-hidden">{{ 'unread' | t }}</span>
                    }
                  </button>
                </li>
              }
            </ul>
          } @else {
            <div class="notification-empty">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18 16V11a6 6 0 0 0-12 0v5l-2 2h16zM10 20a2 2 0 0 0 4 0" />
              </svg>
              <p>{{ (notifications.loaded() ? 'No notifications yet' : 'Loading…') | t }}</p>
              <small>{{ 'Guest replies, gifts and payments will appear here.' | t }}</small>
            </div>
          }
        </section>
      }
    }
  `,
  styleUrl: './notification-bell.scss',
})
export class NotificationBell {
  protected readonly notifications = inject(NotificationService);
  protected readonly locale = inject(LocaleService);
  private readonly auth = inject(AuthService);
  private readonly data = inject(WeddingDataService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly icons = ICONS;
  protected readonly open = signal(false);
  /** "5 min ago" is worked out from this, refreshed whenever the list is opened. */
  private readonly now = signal(Date.now());

  protected badge(): string {
    const count = this.notifications.unread();
    return count > 99 ? '99+' : String(count);
  }

  protected toggle(): void {
    this.open.update((open) => !open);
    if (this.open()) {
      this.now.set(Date.now());
      void this.notifications.refresh();
    }
  }

  protected rsvpPhrase(data: { status: 'Confirmed' | 'Declined'; changed: boolean }): string {
    if (data.status === 'Confirmed') {
      return data.changed ? 'changed their reply to attending' : 'accepted the invitation';
    }
    return data.changed ? 'changed their reply to not attending' : 'declined the invitation';
  }

  protected timeAgo(iso: string): string {
    const t = (text: string) => this.translate(text);
    const minutes = Math.floor((this.now() - new Date(iso).getTime()) / 60_000);
    if (minutes < 1) {
      return t('Just now');
    }
    if (minutes < 60) {
      return `${minutes} ${t('min ago')}`;
    }
    const hours = Math.floor(minutes / 60);
    if (hours < 24) {
      return `${hours} ${t('h ago')}`;
    }
    const days = Math.floor(hours / 24);
    if (days < 7) {
      return `${days} ${t('d ago')}`;
    }
    return new Date(iso).toLocaleDateString(this.locale.language() === 'km' ? 'km-KH' : 'en-US', {
      day: 'numeric',
      month: 'short',
    });
  }

  protected async openItem(item: AppNotification): Promise<void> {
    this.open.set(false);
    void this.notifications.markRead([item.id]);
    await this.router.navigateByUrl(this.linkFor(item));
  }

  /** The related page in the user's layout: the event's tab, or the sidebar page. */
  private linkFor(item: AppNotification): string {
    const page = PAGES[item.kind];
    if (this.auth.layoutMode() === 'sidebar') {
      return `/${page}`;
    }
    const current = this.router.url.match(/^\/event\/([^/?#]+)/)?.[1];
    const fallback = this.data.events().find((event) => !event.archived)?.id;
    const eventId = current ?? (fallback ? encodeURIComponent(fallback) : null);
    return eventId ? `/event/${eventId}/${page}` : '/events';
  }

  /** Same as the `t` pipe, for text put together in code. */
  private translate(text: string): string {
    return this.locale.language() === 'km' ? (KM[text] ?? text) : text;
  }

  @HostListener('document:click', ['$event'])
  protected closeOutside(event: MouseEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  protected closeWithEscape(): void {
    this.open.set(false);
  }
}
