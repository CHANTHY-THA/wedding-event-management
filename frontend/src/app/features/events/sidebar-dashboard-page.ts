import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { WeddingDataService } from '../../core/wedding-data.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { EventOverview } from './event-overview';

/** The sidebar layout's Dashboard: the same event dashboard as the top-tabs layout. */
@Component({
  selector: 'app-sidebar-dashboard-page',
  imports: [EventOverview, RouterLink, TranslatePipe],
  template: `
    <div class="event-dashboard event-dashboard-embedded">
      @if (data.activeEvent()) {
        <app-event-overview />
      } @else if (!data.eventsLoading()) {
        <div class="dashboard-no-event">
          <p>{{ 'No event selected yet.' | t }}</p>
          <a class="update-event-button" routerLink="/events">{{ 'Your events' | t }}</a>
        </div>
      }
    </div>
  `,
})
export class SidebarDashboardPage {
  protected readonly data = inject(WeddingDataService);
}
