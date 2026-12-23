import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from '../app';
import { routes } from '../app.routes';
import { AuthService } from '../core/auth.service';
import { FakeApi, fakeApiInterceptor } from '../../testing/fake-api';
import { SIDEBAR_STORAGE_KEY } from './dashboard-layout/dashboard-layout';

describe('Sidebar collapse', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(withInterceptors([fakeApiInterceptor]))],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(AuthService).logout();
    localStorage.removeItem(SIDEBAR_STORAGE_KEY);
  });

  async function render() {
    TestBed.inject(FakeApi);
    // Helpers use the sidebar layout and may open the gift book.
    await TestBed.inject(AuthService).login('helper@vows.local', 'vows-helper');
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/gifts');
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { root, settle };
  }

  it('shrinks to icons only, keeps the names for screen readers, and remembers it', async () => {
    const { root, settle } = await render();
    const shell = root.querySelector('.app-shell')!;
    const button = root.querySelector<HTMLButtonElement>('.sidebar-collapse')!;
    const giftsLink = () => root.querySelector<HTMLAnchorElement>('.nav-link[href="/gifts"]')!;
    expect(shell.classList).not.toContain('sidebar-collapsed');
    expect(button.getAttribute('aria-label')).toBe('Collapse sidebar');
    expect(giftsLink().getAttribute('aria-label')).toBeNull();

    button.click();
    await settle();
    expect(shell.classList).toContain('sidebar-collapsed');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('Expand sidebar');
    expect(giftsLink().getAttribute('aria-label')).toBe('Gifts');
    expect(giftsLink().dataset['label']).toBe('Gifts');
    expect(localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('collapsed');

    button.click();
    await settle();
    expect(shell.classList).not.toContain('sidebar-collapsed');
    expect(localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('expanded');
  });

  it('opens collapsed when that was the last choice on this device', async () => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, 'collapsed');
    const { root } = await render();
    expect(root.querySelector('.app-shell')!.classList).toContain('sidebar-collapsed');
  });
});
