import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from '../app';
import { routes } from '../app.routes';
import { AuthService } from '../core/auth.service';
import { THEME_STORAGE_KEY, ThemeService } from '../core/theme.service';
import { FakeApi, fakeApiInterceptor } from '../../testing/fake-api';

describe('Theme mode', () => {
  beforeEach(async () => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(withInterceptors([fakeApiInterceptor]))],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(AuthService).logout();
    localStorage.removeItem(THEME_STORAGE_KEY);
    localStorage.removeItem('vows.locale');
    delete document.documentElement.dataset['theme'];
  });

  async function render(url: string) {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { router, root, settle };
  }

  const theme = () => document.documentElement.dataset['theme'];

  it('follows the device until a theme is chosen', async () => {
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    await render('/events');
    expect(theme()).toBe('system');
  });

  it('lets a non-admin choose a theme from the account menu and keeps it on their account', async () => {
    const auth = TestBed.inject(AuthService);
    await auth.login('planner@vows.local', 'vows-planner');
    const { root, settle } = await render('/events');

    (root.querySelector('.profile-avatar') as HTMLButtonElement).click();
    await settle();
    const dark = root.querySelector<HTMLButtonElement>('.theme-menu-options button[title="Dark"]')!;
    dark.click();
    await settle();

    expect(theme()).toBe('dark');
    expect(dark.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(TestBed.inject(FakeApi).session?.themeMode).toBe('dark');

    // A fresh browser picks the theme up from the account when signing in.
    auth.logout();
    localStorage.removeItem(THEME_STORAGE_KEY);
    TestBed.inject(ThemeService).mode.set('system');
    await auth.login('planner@vows.local', 'vows-planner');
    await settle();
    expect(theme()).toBe('dark');
  });

  it('switches light and dark in one click with the button beside the profile', async () => {
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const { root, settle } = await render('/events');
    const toggle = () => root.querySelector<HTMLButtonElement>('.profile-menu-wrap .theme-toggle')!;

    // The device is light here, so 'system' shows light and the button offers dark.
    expect(toggle().getAttribute('aria-label')).toBe('Switch to dark mode');
    toggle().click();
    await settle();
    expect(theme()).toBe('dark');
    expect(toggle().getAttribute('aria-label')).toBe('Switch to light mode');
    expect(TestBed.inject(FakeApi).session?.themeMode).toBe('dark');

    toggle().click();
    await settle();
    expect(theme()).toBe('light');
  });

  it('puts the profile and the switch top right in the sidebar layout too', async () => {
    await TestBed.inject(AuthService).login('helper@vows.local', 'vows-helper');
    const { root, settle } = await render('/gifts');

    expect(root.querySelector('.sidebar')).toBeTruthy();
    expect(root.querySelector('.sidebar .profile-avatar')).toBeNull();
    root.querySelector<HTMLButtonElement>('.main-topbar .theme-toggle')!.click();
    await settle();
    expect(theme()).toBe('dark');
    expect(TestBed.inject(FakeApi).session?.themeMode).toBe('dark');

    // Sign-out moved into the profile menu with everything else.
    root.querySelector<HTMLButtonElement>('.main-topbar .profile-avatar')!.click();
    await settle();
    root.querySelector<HTMLButtonElement>('.account-menu-logout')!.click();
    await settle();
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
  });

  it('keeps guest pages light whatever the planner chose', async () => {
    const auth = TestBed.inject(AuthService);
    await auth.login('admin@vows.local', 'vows-admin');
    const { router, settle } = await render('/events');
    await TestBed.inject(ThemeService).switchTo('dark');
    await settle();
    expect(theme()).toBe('dark');

    await router.navigateByUrl('/invite/fakeguest0000000000000001');
    await settle();
    expect(theme()).toBe('light');
    // The planner's own choice is unchanged.
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    await router.navigateByUrl('/events');
    await settle();
    expect(theme()).toBe('dark');
  });
});
