import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  Injectable,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { AuthService, ThemeMode } from './auth.service';
import { ToastService } from './toast.service';

/** Also read by the script in index.html, which applies the theme before the app starts. */
export const THEME_STORAGE_KEY = 'vows.theme';
export const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark'];

/** The theme switch's buttons, for the account menu and the sidebar. Icons are 24×24 lines. */
export const THEME_OPTIONS: readonly {
  mode: ThemeMode;
  label: string;
  icon: string;
  /** The sun's centre, drawn as a circle. */
  circle?: true;
}[] = [
  { mode: 'system', label: 'System', icon: 'M3 5h18v11H3zM8 20h8M12 16v4' },
  {
    mode: 'light',
    label: 'Light',
    icon: 'M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
    circle: true,
  },
  { mode: 'dark', label: 'Dark', icon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z' },
];

/**
 * The planner app's colour theme. The choice is saved to the signed-in user's account and
 * remembered in this browser, so the login page and the first paint use it too.
 *
 * Styles read it through `color-scheme` on <html> (see styles/_base.scss): 'system' sets
 * `light dark`, so the browser itself follows the device setting as it changes.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly document = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly mode = signal<ThemeMode>(this.readSaved() ?? 'system');
  readonly saving = signal(false);

  /**
   * Pages for guests (the invitation, photo sharing) keep the couple's design in light colours:
   * the planner's theme is not the guest's. Template previews show these pages in an iframe.
   */
  private readonly onGuestPage = toSignal(
    inject(Router).events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => isGuestPage(event.urlAfterRedirects)),
    ),
    { initialValue: this.isBrowser && isGuestPage(this.document.location.pathname) },
  );

  /** The device's own setting, which 'system' follows; kept current as it changes. */
  private readonly deviceDark = signal(false);

  /** What the planner sees right now, with 'system' resolved to the device's setting. */
  readonly isDark = computed(
    () => this.mode() === 'dark' || (this.mode() === 'system' && this.deviceDark()),
  );

  constructor() {
    if (this.isBrowser && typeof matchMedia === 'function') {
      const query = matchMedia('(prefers-color-scheme: dark)');
      this.deviceDark.set(query.matches);
      query.addEventListener('change', (event) => this.deviceDark.set(event.matches));
    }
    // The account's choice wins over this browser's, e.g. after choosing on another device.
    effect(() => {
      const fromAccount = this.auth.session()?.themeMode;
      if (fromAccount && THEME_MODES.includes(fromAccount)) {
        untracked(() => this.mode.set(fromAccount));
      }
    });
    effect(() => this.save(this.mode()));
    effect(() => this.apply(this.onGuestPage() ? 'light' : this.mode()));
  }

  /** The one-click switch beside the profile: to the opposite of what is shown now. */
  toggle(): Promise<void> {
    return this.switchTo(this.isDark() ? 'light' : 'dark');
  }

  /** Applies the theme at once, then saves it for the signed-in user. */
  async switchTo(mode: ThemeMode): Promise<void> {
    if (this.saving() || mode === this.mode()) {
      return;
    }
    const previous = this.mode();
    this.mode.set(mode);
    if (!this.auth.isAuthenticated()) {
      return;
    }
    this.saving.set(true);
    const saved = await this.auth.setThemeMode(mode);
    this.saving.set(false);
    if (!saved) {
      this.mode.set(previous);
      this.toast.show('Could not change the theme. Please try again.', 'danger');
    }
  }

  private apply(mode: ThemeMode): void {
    if (this.isBrowser) {
      this.document.documentElement.dataset['theme'] = mode;
    }
  }

  private save(mode: ThemeMode): void {
    if (!this.isBrowser) {
      return;
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // Storage can be unavailable; the theme still applies until the page reloads.
    }
  }

  private readSaved(): ThemeMode | null {
    if (!this.isBrowser) {
      return null;
    }
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY) as ThemeMode | null;
      return saved && THEME_MODES.includes(saved) ? saved : null;
    } catch {
      return null;
    }
  }
}

/** Same paths as the check in index.html. */
function isGuestPage(url: string): boolean {
  return /^\/(invite|share)\//.test(url);
}
