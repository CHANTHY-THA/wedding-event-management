import { Location } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService, MIN_PASSWORD_LENGTH } from '../../core/auth.service';
import { ToastService } from '../../core/toast.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { AuthLayout } from './auth-layout';

/** Opened from the emailed link (`/reset-password#token=…`): sets a new password. */
@Component({
  selector: 'app-reset-password-page',
  imports: [TranslatePipe, FormsModule, RouterLink, AuthLayout],
  templateUrl: './reset-password-page.html',
  styleUrl: './auth-form.scss',
})
export class ResetPasswordPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  /** Read once, then removed from the address bar so it is not left in history or shared. */
  private readonly token = new URLSearchParams(
    inject(ActivatedRoute).snapshot.fragment ?? '',
  ).get('token');

  protected readonly minLength = MIN_PASSWORD_LENGTH;
  protected readonly password = signal('');
  protected readonly confirmation = signal('');
  protected readonly showPassword = signal(false);
  protected readonly errorMessage = signal('');
  protected readonly submitting = signal(false);
  /** The link is missing, used or expired: only a new one can help. */
  protected readonly invalidLink = signal(!this.token);

  constructor() {
    if (this.token) {
      inject(Location).replaceState('/reset-password');
    }
  }

  protected async submit(): Promise<void> {
    if (this.submitting() || !this.token) {
      return;
    }
    if (this.password().length < MIN_PASSWORD_LENGTH) {
      this.errorMessage.set(`Choose a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (this.password() !== this.confirmation()) {
      this.errorMessage.set('The two passwords do not match.');
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set('');
    const result = await this.auth.resetPassword(this.token, this.password());
    this.submitting.set(false);

    if (result.ok) {
      await this.router.navigateByUrl('/login');
      this.toast.show('Your password has been changed. Log in with your new password.');
      return;
    }
    if (result.invalidLink) {
      this.invalidLink.set(true);
    }
    this.errorMessage.set(result.message);
  }
}
