import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from '../../app';
import { routes } from '../../app.routes';
import { AuthService } from '../../core/auth.service';
import { FakeApi, fakeApiInterceptor } from '../../../testing/fake-api';

describe('Forgot and reset password', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(withInterceptors([fakeApiInterceptor]))],
    }).compileComponents();
  });

  afterEach(() => {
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
    const type = (selector: string, value: string) => {
      const input = root.querySelector(selector) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new root.ownerDocument.defaultView!.Event('input', { bubbles: true }));
    };
    const submit = async () => {
      (root.querySelector('.login-submit') as HTMLButtonElement).click();
      await settle();
    };
    return { fixture, router, root, settle, type, submit };
  }

  it('opens the forgot-password form from the login page with the typed email', async () => {
    const { root, router, settle, type } = await render('/login');
    type('#login-email', 'planner@vows.local');
    await settle();

    (root.querySelector('a.forgot-password') as HTMLAnchorElement).click();
    await settle();

    expect(router.url).toBe('/forgot-password?email=planner@vows.local');
    expect(root.querySelector('h1')?.textContent).toContain('Forgot your password?');
    expect((root.querySelector('#forgot-email') as HTMLInputElement).value).toBe(
      'planner@vows.local',
    );
  });

  it('sends a link to a real account and gives the same answer for an unknown one', async () => {
    const api = TestBed.inject(FakeApi);
    const { root, settle, type, submit } = await render('/forgot-password');

    type('#forgot-email', 'Admin@Vows.local');
    await submit();
    expect(root.querySelector('h1')?.textContent).toContain('Check your email');
    expect(root.querySelector('.sent-to')?.textContent).toContain('Admin@Vows.local');
    expect(api.sentResetEmails).toEqual([
      { to: 'admin@vows.local', token: 'fake-reset-1', language: 'en' },
    ]);

    // "Try again" goes back to the form.
    (root.querySelector('.signup-prompt button') as HTMLButtonElement).click();
    await settle();
    type('#forgot-email', 'nobody@vows.local');
    await submit();
    expect(root.querySelector('h1')?.textContent).toContain('Check your email');
    expect(api.sentResetEmails).toHaveLength(1);
  });

  it('asks for a valid email before sending anything', async () => {
    const { root, type, submit } = await render('/forgot-password');
    type('#forgot-email', 'not-an-email');
    await submit();

    expect(root.querySelector('.form-error')?.textContent).toContain('Enter a valid email');
    expect(TestBed.inject(FakeApi).sentResetEmails).toEqual([]);
  });

  it('sets a new password from the emailed link, then signs in with it', async () => {
    const api = TestBed.inject(FakeApi);
    await TestBed.inject(AuthService).requestPasswordReset('helper@vows.local', 'en');
    const token = api.sentResetEmails[0].token;

    const { root, router, type, submit } = await render(`/reset-password#token=${token}`);
    expect(root.querySelector('h1')?.textContent).toContain('Choose a new password');

    type('#reset-password', 'short');
    type('#reset-confirmation', 'short');
    await submit();
    expect(root.querySelector('.form-error')?.textContent).toContain('at least 12 characters');

    type('#reset-password', 'a-brand-new-password');
    type('#reset-confirmation', 'a-different-password');
    await submit();
    expect(root.querySelector('.form-error')?.textContent).toContain('do not match');

    type('#reset-confirmation', 'a-brand-new-password');
    await submit();
    expect(router.url).toBe('/login');

    const auth = TestBed.inject(AuthService);
    expect((await auth.login('helper@vows.local', 'vows-helper')).ok).toBe(false);
    expect((await auth.login('helper@vows.local', 'a-brand-new-password')).ok).toBe(true);
    auth.logout();
  });

  it('explains when a link is missing or already used', async () => {
    const missing = await render('/reset-password');
    expect(missing.root.querySelector('h1')?.textContent).toContain('This link no longer works');
    expect(missing.root.querySelector('a.login-submit')?.getAttribute('href')).toBe(
      '/forgot-password',
    );

    const used = await render('/reset-password#token=not-a-real-token');
    used.type('#reset-password', 'a-brand-new-password');
    used.type('#reset-confirmation', 'a-brand-new-password');
    await used.submit();
    expect(used.root.querySelector('h1')?.textContent).toContain('This link no longer works');
  });
});
