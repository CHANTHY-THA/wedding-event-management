import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService, LayoutMode } from '../../core/auth.service';
import { LayoutSwitcher } from '../../core/layout-switcher.service';
import { LocaleService } from '../../core/locale.service';
import { ToastService } from '../../core/toast.service';
import { TranslatePipe } from '../pipes/translate.pipe';

@Component({
  selector: 'app-account-menu',
  imports: [TranslatePipe],
  template: `
    <div class="profile-menu-wrap">
      <button
        class="profile-avatar"
        type="button"
        [attr.aria-label]="'Account menu' | t"
        [attr.aria-expanded]="menuOpen()"
        aria-controls="account-menu"
        (click)="menuOpen.update((open) => !open)"
      >
        {{ profileInitials() }}
      </button>
      @if (menuOpen()) {
        <section class="account-menu" id="account-menu" aria-label="Account options">
          <div class="account-menu-identity">
            <span class="account-menu-avatar" aria-hidden="true">{{ profileInitials() }}</span>
            <div>
              <strong>{{ session()?.name ?? 'Planner access' }}</strong>
              <small>{{ session()?.email ?? '' }}</small>
            </div>
          </div>
          <div class="account-menu-language">
            <span class="language-menu-label">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M3 12h18M12 3a14 14 0 0 1 0 18m0-18a14 14 0 0 0 0 18" />
              </svg>
              {{ 'Language' | t }}
            </span>
            <div class="language-menu-options" role="group" [attr.aria-label]="'Language' | t">
              <button
                type="button"
                lang="km"
                [class.selected]="language() === 'km'"
                [attr.aria-pressed]="language() === 'km'"
                (click)="language.set('km')"
              >ខ្មែរ</button>
              <button
                type="button"
                [class.selected]="language() === 'en'"
                [attr.aria-pressed]="language() === 'en'"
                (click)="language.set('en')"
              >EN</button>
            </div>
          </div>
          <div class="account-menu-currency">
            <span class="currency-menu-label">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M15.5 8.5c-.7-.6-1.6-.9-2.7-.9-1.7 0-2.8.8-2.8 2s1 1.8 2.8 2.1c1.7.3 2.7.8 2.7 2.1s-1.2 2.2-3 2.2c-1.2 0-2.2-.4-3-1.1M12.5 6v12" />
              </svg>
              {{ 'Currency' | t }}
            </span>
            <div class="currency-menu-options" role="group" [attr.aria-label]="'Currency' | t">
              <button
                type="button"
                [class.selected]="currency() === 'USD'"
                [attr.aria-pressed]="currency() === 'USD'"
                aria-label="USD"
                (click)="currency.set('USD')"
              >USD</button>
              <button
                type="button"
                [class.selected]="currency() === 'KHR'"
                [attr.aria-pressed]="currency() === 'KHR'"
                aria-label="KHR"
                (click)="currency.set('KHR')"
              >KHR</button>
            </div>
          </div>
          @if (layout.canChange()) {
            <div class="account-menu-layout">
              <span class="layout-menu-label">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M9 4v16" />
                </svg>
                {{ 'Layout' | t }}
              </span>
              <div class="layout-menu-options" role="group" [attr.aria-label]="'Layout' | t">
                <button
                  type="button"
                  [class.selected]="layout.mode() === 'workspace'"
                  [attr.aria-pressed]="layout.mode() === 'workspace'"
                  [disabled]="layout.saving()"
                  (click)="switchLayout('workspace')"
                >{{ 'Top tabs' | t }}</button>
                <button
                  type="button"
                  [class.selected]="layout.mode() === 'sidebar'"
                  [attr.aria-pressed]="layout.mode() === 'sidebar'"
                  [disabled]="layout.saving()"
                  (click)="switchLayout('sidebar')"
                >{{ 'Sidebar' | t }}</button>
              </div>
            </div>
          }
          <button class="account-menu-logout" type="button" (click)="logout()">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M10 17l5-5-5-5m5 5H3m8-9h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-8" />
            </svg>
            {{ 'Logout' | t }}
          </button>
        </section>
      }
    </div>
  `,
  styleUrl: './account-menu.scss',
})
export class AccountMenu {
  private readonly auth = inject(AuthService);
  private readonly locale = inject(LocaleService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  protected readonly layout = inject(LayoutSwitcher);

  protected readonly session = this.auth.session;
  protected readonly language = this.locale.language;
  protected readonly currency = this.locale.currency;
  protected readonly menuOpen = signal(false);
  protected readonly profileInitials = computed(() =>
    (this.session()?.name ?? 'P')
      .split(/\s+/)
      .filter((part) => part !== '&')
      .slice(0, 2)
      .map((part) => part[0] ?? '')
      .join('')
      .toUpperCase(),
  );

  protected async switchLayout(mode: LayoutMode): Promise<void> {
    this.menuOpen.set(false);
    await this.layout.switchTo(mode);
  }

  protected logout(): void {
    this.menuOpen.set(false);
    this.auth.logout();
    void this.router.navigateByUrl('/login');
    this.toast.show('You have signed out', 'info');
  }
}
