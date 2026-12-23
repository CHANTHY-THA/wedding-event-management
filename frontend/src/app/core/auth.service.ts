import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import type { Language } from './locale.service';
import { ROLE_LABELS, homePathFor } from './permissions';
import { WeddingDataService } from './wedding-data.service';
import { UserRole } from './wedding.models';

export interface AdminSession {
  email: string;
  name: string;
  role: UserRole;
  wedding: { id: number; name: string };
  /** Missing from older API versions; treated as 'workspace'. */
  layoutMode?: LayoutMode;
  /** Missing from older API versions; the browser's saved choice is kept then. */
  themeMode?: ThemeMode;
}

/** The planner app's colours. 'system' follows the device's light or dark setting. */
export type ThemeMode = 'system' | 'light' | 'dark';

/**
 * How the planner app is navigated:
 * - 'workspace': choose an event, then tabs across the top (/events, /event/:id). The default.
 * - 'sidebar': one menu down the left side (/dashboard, /guests, /budget...).
 */
export type LayoutMode = 'workspace' | 'sidebar';

export type LoginResult = { ok: true } | { ok: false; message: string };
export type PasswordResetResult = { ok: true } | { ok: false; message: string; invalidLink?: true };

/** Same rule as the API (backend/src/auth/passwords.ts). */
export const MIN_PASSWORD_LENGTH = 12;

/**
 * The signed-in planner account. The API keeps the session in an HttpOnly cookie, so page
 * scripts never see the token; this service only mirrors who the server says is signed in.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly weddingData = inject(WeddingDataService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private loaded: Promise<void> | null = null;

  readonly session = signal<AdminSession | null>(null);
  readonly isAuthenticated = computed(() => this.session() !== null);
  readonly role = computed(() => this.session()?.role ?? null);
  readonly roleLabel = computed(() => {
    const role = this.role();
    return role ? ROLE_LABELS[role] : '';
  });
  readonly layoutMode = computed<LayoutMode>(() => this.session()?.layoutMode ?? 'workspace');
  /** Only the couple (admin) role may switch layouts; the API enforces the same rule. */
  readonly canChangeLayout = computed(() => this.role() === 'couple');

  /** The first page this user should see, given their role and layout. */
  homePath(): string {
    const role = this.role();
    return role ? homePathFor(role, this.layoutMode()) : '/login';
  }

  /**
   * Where opening an event leads: its own dashboard in the top-tabs layout, or the sidebar
   * layout's Dashboard (which shows the selected event). Select the event first.
   */
  eventPath(eventId: string): string {
    return this.layoutMode() === 'sidebar' ? '/dashboard' : `/event/${encodeURIComponent(eventId)}`;
  }

  /** Saves the admin's own layout. Returns false when the server refused or was unreachable. */
  async setLayoutMode(layoutMode: LayoutMode): Promise<boolean> {
    try {
      const session = await firstValueFrom(
        this.http.put<AdminSession>('/api/auth/me/layout', { layoutMode }),
      );
      this.session.set(session);
      return true;
    } catch {
      return false;
    }
  }

  /** Saves the signed-in user's own theme. Returns false when the server refused or was unreachable. */
  async setThemeMode(themeMode: ThemeMode): Promise<boolean> {
    try {
      const session = await firstValueFrom(
        this.http.put<AdminSession>('/api/auth/me/theme', { themeMode }),
      );
      this.session.set(session);
      return true;
    } catch {
      return false;
    }
  }

  /** Asks the server who is signed in, once per page load. Guards wait for this. */
  ensureLoaded(): Promise<void> {
    this.loaded ??= this.isBrowser ? this.fetchSession() : Promise.resolve();
    return this.loaded;
  }

  async login(email: string, password: string): Promise<LoginResult> {
    try {
      const session = await firstValueFrom(
        this.http.post<AdminSession>('/api/auth/login', { email, password }),
      );
      this.session.set(session);
      this.loaded = Promise.resolve();
      await this.loadAccountData(session);
      return { ok: true };
    } catch (error) {
      return { ok: false, message: loginErrorMessage(error) };
    }
  }

  /**
   * Asks the API to email a reset link. The API answers the same whether or not the account
   * exists, so success here only means the request was accepted.
   */
  async requestPasswordReset(email: string, language: Language): Promise<PasswordResetResult> {
    try {
      await firstValueFrom(this.http.post('/api/auth/forgot-password', { email, language }));
      return { ok: true };
    } catch (error) {
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      if (status === 400) {
        return { ok: false, message: 'Enter a valid email address.' };
      }
      return { ok: false, message: commonErrorMessage(status) };
    }
  }

  /** Sets a new password with the token from the emailed link. */
  async resetPassword(token: string, password: string): Promise<PasswordResetResult> {
    try {
      await firstValueFrom(this.http.post('/api/auth/reset-password', { token, password }));
      // The API signed this user out everywhere, this browser included.
      if (this.session()) {
        this.clearSession();
      }
      return { ok: true };
    } catch (error) {
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      if (status === 400) {
        const message = error instanceof HttpErrorResponse ? String(error.error?.error ?? '') : '';
        return message.includes('characters')
          ? { ok: false, message: `Choose a password of at least ${MIN_PASSWORD_LENGTH} characters.` }
          : { ok: false, message: 'This reset link is invalid or has expired.', invalidLink: true };
      }
      return { ok: false, message: commonErrorMessage(status) };
    }
  }

  logout(): void {
    this.clearSession();
    // The cookie is cleared by the server; if that fails, the session still expires on its own.
    this.http.post('/api/auth/logout', {}).subscribe({ error: () => undefined });
  }

  private clearSession(): void {
    this.session.set(null);
    this.weddingData.clearEvents();
    this.weddingData.clearGuests();
    this.weddingData.clearBudget();
    this.weddingData.clearGifts();
    this.weddingData.clearInvitation();
    this.weddingData.clearPhotos();
  }

  private async fetchSession(): Promise<void> {
    try {
      const session = await firstValueFrom(this.http.get<AdminSession>('/api/auth/me'));
      this.session.set(session);
      await this.loadAccountData(session);
    } catch {
      // Not signed in (401) or the API is unreachable: treat both as signed out.
      this.session.set(null);
    }
  }

  private async loadAccountData(session: AdminSession): Promise<void> {
    const requests: Promise<void>[] = [];
    if (session.role === 'couple' || session.role === 'planner') {
      requests.push(this.weddingData.ensureEventsLoaded());
      requests.push(this.weddingData.ensureGuestsLoaded());
      requests.push(this.weddingData.ensureBudgetLoaded());
      requests.push(this.weddingData.ensureInvitationLoaded());
      requests.push(this.weddingData.ensurePhotosLoaded());
    }
    if (session.role === 'couple' || session.role === 'helper') {
      requests.push(this.weddingData.ensureGiftsLoaded());
    }
    await Promise.all(requests);
  }
}

function loginErrorMessage(error: unknown): string {
  const status = error instanceof HttpErrorResponse ? error.status : 0;
  if (status === 401) {
    return 'That email and password do not match an admin account.';
  }
  return commonErrorMessage(status);
}

function commonErrorMessage(status: number): string {
  if (status === 429) {
    return 'Too many attempts. Please wait a few minutes and try again.';
  }
  return 'Could not reach the server. Please try again.';
}