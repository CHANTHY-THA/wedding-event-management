import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from '../app';
import { routes } from '../app.routes';
import { AuthService } from '../core/auth.service';
import { homePathFor } from '../core/permissions';
import { FakeApi, fakeApiInterceptor } from '../../testing/fake-api';

describe('Layout mode', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(withInterceptors([fakeApiInterceptor]))],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(AuthService).logout();
    localStorage.removeItem('vows.locale');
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
    const button = (selector: string, text: string) =>
      [...root.querySelectorAll<HTMLButtonElement>(selector)].find(
        (element) => element.textContent?.trim() === text,
      );
    return { router, root, settle, button };
  }

  it('starts in the sidebar layout only when that layout is chosen', () => {
    expect(homePathFor('couple')).toBe('/events');
    expect(homePathFor('couple', 'sidebar')).toBe('/dashboard');
    // Roles without the event list land on their own page in either layout.
    expect(homePathFor('staff', 'sidebar')).toBe('/check-in');
    expect(homePathFor('helper', 'sidebar')).toBe('/gifts');
  });

  it('lets the admin switch from top tabs to the sidebar and back', async () => {
    const auth = TestBed.inject(AuthService);
    await auth.login('admin@vows.local', 'vows-admin');
    const { router, root, settle, button } = await render('/events');

    (root.querySelector('.profile-avatar') as HTMLButtonElement).click();
    await settle();
    expect(button('.layout-menu-options button', 'Top tabs')?.getAttribute('aria-pressed')).toBe(
      'true',
    );

    button('.layout-menu-options button', 'Sidebar')!.click();
    await settle();
    expect(router.url).toBe('/dashboard');
    expect(root.querySelector('.sidebar')).toBeTruthy();
    // Its Dashboard is the same event dashboard as the top-tabs layout's.
    const dashboard = root.querySelector('.main-inner .event-dashboard')!;
    expect(dashboard.querySelectorAll('.summary-card')).toHaveLength(5);
    expect(dashboard.querySelectorAll('.chart-card')).toHaveLength(3);
    expect(dashboard.querySelector('.dashboard-title-row h1')?.textContent?.trim()).toBeTruthy();
    // The sidebar layout has the same profile menu, top right.
    (root.querySelector('.main-topbar .profile-avatar') as HTMLButtonElement).click();
    await settle();
    expect(button('.layout-menu-options button', 'Sidebar')?.getAttribute('aria-pressed')).toBe(
      'true',
    );

    // The choice is saved for the account: the next sign-in opens the sidebar layout.
    auth.logout();
    await auth.login('admin@vows.local', 'vows-admin');
    expect(auth.homePath()).toBe('/dashboard');

    await router.navigateByUrl('/dashboard');
    await settle();
    // Still open from before: the sidebar layout stayed on screen.
    if (!root.querySelector('.account-menu')) {
      (root.querySelector('.main-topbar .profile-avatar') as HTMLButtonElement).click();
      await settle();
    }
    button('.layout-menu-options button', 'Top tabs')!.click();
    await settle();
    expect(router.url).toBe('/events');
    expect(TestBed.inject(FakeApi).session?.layoutMode).toBe('workspace');
  });

  it('opens an event in the layout the admin chose', async () => {
    const auth = TestBed.inject(AuthService);
    await auth.login('admin@vows.local', 'vows-admin');
    const { router, root, settle } = await render('/events');
    const openFirstEvent = async () => {
      root.querySelector<HTMLButtonElement>('.event-card .manage-event-button')!.click();
      await settle();
    };

    // Top tabs: the event's own dashboard.
    expect(root.querySelector('.event-card-link')?.getAttribute('href')).toBe('/event/seed-wedding');
    await openFirstEvent();
    expect(router.url).toBe('/event/seed-wedding');

    // Sidebar: the sidebar layout's Dashboard, showing that event.
    expect(await auth.setLayoutMode('sidebar')).toBe(true);
    await router.navigateByUrl('/events');
    await settle();
    expect(root.querySelector('.event-card-link')?.getAttribute('href')).toBe('/dashboard');
    await openFirstEvent();
    expect(router.url).toBe('/dashboard');
    expect(root.querySelector('.sidebar')).toBeTruthy();
    expect(root.querySelector('.main-inner .event-dashboard .summary-grid')).toBeTruthy();

    // An /event/… link (a bookmark) opens the same page in the sidebar layout.
    await router.navigateByUrl('/event/seed-wedding/guests');
    await settle();
    expect(router.url).toBe('/guests');
  });

  it('hides the switch from roles that are not the admin', async () => {
    await TestBed.inject(AuthService).login('planner@vows.local', 'vows-planner');
    const { router, root, settle } = await render('/events');

    (root.querySelector('.profile-avatar') as HTMLButtonElement).click();
    await settle();
    expect(root.querySelector('.account-menu')).toBeTruthy();
    expect(root.querySelector('.account-menu-layout')).toBeNull();

    await router.navigateByUrl('/guests');
    await settle();
    expect(root.querySelector('.sidebar')).toBeTruthy();
    (root.querySelector('.main-topbar .profile-avatar') as HTMLButtonElement).click();
    await settle();
    expect(root.querySelector('.account-menu')).toBeTruthy();
    expect(root.querySelector('.account-menu-layout')).toBeNull();
  });
});
