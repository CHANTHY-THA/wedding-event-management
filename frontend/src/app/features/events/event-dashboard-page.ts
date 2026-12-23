import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { ToastService } from '../../core/toast.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { AccountMenu } from '../../shared/account-menu/account-menu';
import { BudgetPage } from '../budget/budget-page';
import { GiftsPage } from '../gifts/gifts-page';
import { GuestsPage } from '../guests/guests-page';
import { TemplatesPage } from '../templates/templates-page';
import { EventOverview } from './event-overview';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/** The sidebar layout's page for each top-tabs view. */
const SIDEBAR_PAGES: Record<string, string> = {
  dashboard: '/dashboard',
  guests: '/guests',
  budget: '/budget',
  gifts: '/gifts',
  templates: '/templates',
  addTemplate: '/templates',
};

@Component({
  selector: 'app-event-dashboard-page',
  imports: [
    BudgetPage,
    AccountMenu,
    EventOverview,
    GiftsPage,
    GuestsPage,
    RouterLink,
    TemplatesPage,
    TranslatePipe,
  ],
  templateUrl: './event-dashboard-page.html',
})
export class EventDashboardPage {
  private readonly data = inject(WeddingDataService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);

  protected readonly currentView: string = this.route.snapshot.data['page'] ?? 'dashboard';
  protected readonly event = this.data.activeEvent;

  constructor() {
    const id = this.route.snapshot.paramMap.get('eventId');
    const currentEvent = this.event();
    if (id && currentEvent?.id !== id) {
      const activated = this.data.activateEvent(id);
      if (!activated) {
        this.toast.show('Event not found or archived.', 'danger');
        void this.router.navigateByUrl('/events');
        return;
      }
    }
    // Someone using the sidebar layout who opens an /event/… link (a bookmark, a shared link)
    // gets the same page in their own layout, with this event selected.
    if (this.auth.layoutMode() === 'sidebar') {
      void this.router.navigateByUrl(SIDEBAR_PAGES[this.currentView] ?? '/dashboard', {
        replaceUrl: true,
      });
    }
  }
}
