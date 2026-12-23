import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { App } from '../app';
import { routes } from '../app.routes';
import { AuthService } from '../core/auth.service';
import { NotificationSound, SOUND_STORAGE_KEY } from '../core/notification-sound.service';
import {
  NOTIFICATION_BACKGROUND_POLL_MS,
  NOTIFICATION_POLL_MS,
  NotificationService,
} from '../core/notifications.service';
import { FakeApi, fakeApiInterceptor } from '../../testing/fake-api';

describe('Notifications', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(withInterceptors([fakeApiInterceptor]))],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(AuthService).logout();
    localStorage.removeItem('vows.theme');
    localStorage.removeItem('vows.locale');
    localStorage.removeItem(SOUND_STORAGE_KEY);
    vi.restoreAllMocks();
    vi.useRealTimers();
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
    const bell = () => root.querySelector<HTMLButtonElement>('.notification-bell');
    return { router, root, settle, bell };
  }

  /** A guest who has not answered yet replies from their invitation link (Phanit & Wife). */
  const guestReplies = (status: 'Confirmed' | 'Declined') =>
    firstValueFrom(
      TestBed.inject(HttpClient).post('/api/public/invitations/d0385b2a9e6147fc/rsvp', {
        status,
        attendees: 1,
        mealChoice: '',
      }),
    );

  it('sits between the dark-mode switch and the profile', async () => {
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const { root } = await render('/events');
    const row = [...root.querySelector('.profile-menu-wrap')!.children].map((el) => el.className || el.tagName);
    expect(row.slice(0, 3)).toEqual([
      'theme-toggle',
      'APP-NOTIFICATION-BELL',
      'profile-avatar',
    ]);
  });

  it('shows a guest reply, opens the guest list and marks it read', async () => {
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const { router, root, settle, bell } = await render('/events');
    expect(root.querySelector('.notification-count')).toBeNull();

    await guestReplies('Confirmed');
    bell()!.click();
    await settle();

    expect(root.querySelector('.notification-count')?.textContent?.trim()).toBe('1');
    expect(bell()!.getAttribute('aria-label')).toBe('Notifications, 1 unread');
    const item = root.querySelector<HTMLButtonElement>('.notification-item')!;
    expect(item.classList).toContain('unread');
    expect(item.textContent).toContain('Phanit & Wife');
    expect(item.textContent).toContain('accepted the invitation');
    expect(item.textContent).toContain('1 attending');
    expect(item.textContent).toContain('Just now');

    item.click();
    await settle();
    expect(router.url).toBe('/event/seed-wedding/guests');
    expect(root.querySelector('.notification-panel')).toBeNull();
    expect(root.querySelector('.notification-count')).toBeNull();
    expect(TestBed.inject(FakeApi).notifications[0].read).toBe(true);
  });

  it('words a changed reply and marks everything read at once', async () => {
    await TestBed.inject(AuthService).login('planner@vows.local', 'vows-planner');
    await guestReplies('Confirmed');
    await guestReplies('Declined');
    const { root, settle, bell } = await render('/events');

    bell()!.click();
    await settle();
    expect(root.querySelector('.notification-count')?.textContent?.trim()).toBe('2');
    expect(root.querySelector('.notification-item')?.textContent).toContain(
      'changed their reply to not attending',
    );

    root.querySelector<HTMLButtonElement>('.notification-read-all')!.click();
    await settle();
    expect(root.querySelector('.notification-count')).toBeNull();
    expect(root.querySelectorAll('.notification-item.unread')).toHaveLength(0);
    expect(TestBed.inject(FakeApi).notifications.every((item) => item.read)).toBe(true);
  });

  it('shows an empty list, and closes when clicking elsewhere', async () => {
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const { root, settle, bell } = await render('/events');

    bell()!.click();
    await settle();
    expect(root.querySelector('.notification-empty')?.textContent).toContain('No notifications yet');

    // Opening the profile menu closes the list, so only one is open.
    root.querySelector<HTMLButtonElement>('.profile-avatar')!.click();
    await settle();
    expect(root.querySelector('.notification-panel')).toBeNull();
    expect(root.querySelector('.account-menu')).toBeTruthy();
  });

  it('is not shown to roles that receive no notifications', async () => {
    await TestBed.inject(AuthService).login('helper@vows.local', 'vows-helper');
    const { root } = await render('/gifts');
    expect(root.querySelector('.main-topbar .theme-toggle')).toBeTruthy();
    expect(root.querySelector('.notification-bell')).toBeNull();
  });

  it('chimes once for new replies, never for what was already there', async () => {
    const play = vi.spyOn(TestBed.inject(NotificationSound), 'play').mockImplementation(() => {});
    await guestReplies('Confirmed');
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const { settle } = await render('/events');
    const notifications = TestBed.inject(NotificationService);
    await settle();
    expect(notifications.unread()).toBe(1);
    expect(play).not.toHaveBeenCalled();

    await notifications.refresh();
    expect(play).not.toHaveBeenCalled();

    await guestReplies('Declined');
    await notifications.refresh();
    expect(play).toHaveBeenCalledTimes(1);
    await notifications.refresh();
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('shows the unread count in the tab title', async () => {
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const { settle } = await render('/events');
    expect(document.title).not.toMatch(/^\(\d+\)/);

    await guestReplies('Confirmed');
    await TestBed.inject(NotificationService).refresh();
    await settle();
    expect(document.title).toMatch(/^\(1\) \S/);

    await TestBed.inject(NotificationService).markAllRead();
    await settle();
    expect(document.title).not.toMatch(/^\(\d+\)/);
  });

  it('has a sound switch in the profile menu, on until turned off', async () => {
    const sound = TestBed.inject(NotificationSound);
    vi.spyOn(sound, 'play').mockImplementation(() => {});
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const { root, settle } = await render('/events');
    root.querySelector<HTMLButtonElement>('.profile-avatar')!.click();
    await settle();

    const [on, off] = root.querySelectorAll<HTMLButtonElement>('.sound-menu-options button');
    expect(sound.enabled()).toBe(true);
    expect(on.getAttribute('aria-pressed')).toBe('true');

    off.click();
    await settle();
    expect(sound.enabled()).toBe(false);
    expect(localStorage.getItem(SOUND_STORAGE_KEY)).toBe('off');
    expect(off.getAttribute('aria-pressed')).toBe('true');
  });

  it('checks every minute while visible and every five minutes while hidden', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const notifications = TestBed.inject(NotificationService);
    const refresh = vi.spyOn(notifications, 'refresh');
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    TestBed.tick();
    expect(refresh).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(NOTIFICATION_POLL_MS);
    expect(refresh).toHaveBeenCalledTimes(2);

    visibility.mockReturnValue('hidden');
    vi.advanceTimersByTime(NOTIFICATION_BACKGROUND_POLL_MS - NOTIFICATION_POLL_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(NOTIFICATION_POLL_MS);
    expect(refresh).toHaveBeenCalledTimes(3);
  });
});
