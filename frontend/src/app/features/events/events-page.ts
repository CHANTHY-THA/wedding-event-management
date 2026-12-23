import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { ToastService } from '../../core/toast.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { WeddingEventRecord } from '../../core/wedding.models';
import { AccountMenu } from '../../shared/account-menu/account-menu';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-events-page',
  imports: [AccountMenu, DatePipe, RouterLink, TranslatePipe],
  templateUrl: './events-page.html',
  styleUrl: './events-page.scss',
})
export class EventsPage {
  private readonly data = inject(WeddingDataService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);

  protected readonly showingArchived = signal(false);
  protected readonly eventsLoading = this.data.eventsLoading;
  protected readonly eventsError = this.data.eventsError;
  protected readonly isMutating = signal(false);
  protected readonly activeMenuId = signal<string | null>(null);
  protected readonly managerEventId = signal<string | null>(null);
  protected readonly deleteEventId = signal<string | null>(null);
  protected readonly managerEmail = signal('');
  protected readonly managerEvent = computed(
    () => this.data.events().find((event) => event.id === this.managerEventId()) ?? null,
  );
  protected readonly eventToDelete = computed(
    () => this.data.events().find((event) => event.id === this.deleteEventId()) ?? null,
  );
  /** Opening an event follows the chosen layout (see AuthService.eventPath). */
  protected readonly eventPath = (event: WeddingEventRecord) => this.auth.eventPath(event.id);
  protected readonly events = computed(() =>
    this.data.events().filter((event) => event.archived === this.showingArchived()),
  );
  constructor() {
    void this.data.ensureEventsLoaded();
  }

  protected retryEvents(): void {
    void this.data.loadEvents();
  }

  protected openCreate(): void {
    void this.router.navigateByUrl('/events/create');
  }

  protected openEvent(event: WeddingEventRecord): void {
    if (!this.data.activateEvent(event.id)) {
      this.toast.show('This event is archived. Restore it to continue.', 'info');
      return;
    }
    void this.router.navigateByUrl(this.auth.eventPath(event.id));
  }

  protected selectEvent(event: WeddingEventRecord): void {
    if (!event.archived) {
      this.data.activateEvent(event.id);
    }
  }

  protected async toggleArchive(event: WeddingEventRecord): Promise<void> {
    this.isMutating.set(true);
    try {
      if (event.archived) {
        if (await this.data.restoreEvent(event.id)) {
          this.toast.show('Event restored');
          this.showingArchived.set(false);
        }
      } else if (await this.data.archiveEvent(event.id)) {
        this.toast.show('Event archived', 'info');
      } else {
        this.toast.show('Keep at least one active event.', 'danger');
      }
    } catch {
      this.toast.show('Could not update the event. Please try again.', 'danger');
    } finally {
      this.isMutating.set(false);
      this.activeMenuId.set(null);
    }
  }

  protected toggleMenu(id: string): void {
    this.activeMenuId.update((current) => (current === id ? null : id));
  }

  protected editEvent(event: WeddingEventRecord): void {
    this.activeMenuId.set(null);
    void this.router.navigateByUrl(`/events/create?edit=${encodeURIComponent(event.id)}`);
  }

  protected openManagers(event: WeddingEventRecord): void {
    this.activeMenuId.set(null);
    this.managerEmail.set('');
    this.managerEventId.set(event.id);
  }

  protected updateManagerEmail(event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) {
      this.managerEmail.set(target.value);
    }
  }

  protected async addManager(): Promise<void> {
    const event = this.managerEvent();
    if (!event || this.isMutating()) {
      return;
    }
    this.isMutating.set(true);
    try {
      if (!await this.data.addEventManager(event.id, this.managerEmail())) {
        this.toast.show('Enter a valid, unique email address.', 'danger');
        return;
      }
      this.managerEmail.set('');
      this.toast.show('Manager added');
    } catch {
      this.toast.show('Could not add the manager. Please try again.', 'danger');
    } finally {
      this.isMutating.set(false);
    }
  }

  protected async removeManager(event: WeddingEventRecord, email: string): Promise<void> {
    if (this.isMutating()) {
      return;
    }
    this.isMutating.set(true);
    try {
      if (await this.data.removeEventManager(event.id, email)) {
        this.toast.show('Manager removed', 'info');
      }
    } catch {
      this.toast.show('Could not remove the manager. Please try again.', 'danger');
    } finally {
      this.isMutating.set(false);
    }
  }

  protected requestDelete(event: WeddingEventRecord): void {
    this.activeMenuId.set(null);
    this.deleteEventId.set(event.id);
  }

  protected async confirmDelete(): Promise<void> {
    const event = this.eventToDelete();
    if (!event || this.isMutating()) {
      return;
    }
    this.isMutating.set(true);
    try {
      if (!await this.data.deleteEvent(event.id)) {
        this.toast.show('Event not found.', 'danger');
        return;
      }
      this.deleteEventId.set(null);
      this.toast.show('Event deleted', 'info');
    } catch {
      this.toast.show('Could not delete the event. Please try again.', 'danger');
    } finally {
      this.isMutating.set(false);
    }
  }
}
