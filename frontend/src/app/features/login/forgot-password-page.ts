import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { LocaleService } from '../../core/locale.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { AuthLayout } from './auth-layout';

/** "Forgot your password?": asks for the account email and has the API send a reset link. */
@Component({
  selector: 'app-forgot-password-page',
  imports: [TranslatePipe, FormsModule, RouterLink, AuthLayout],
  templateUrl: './forgot-password-page.html',
  styleUrl: './auth-form.scss',
})
export class ForgotPasswordPage {
  private readonly auth = inject(AuthService);
  private readonly locale = inject(LocaleService);

  protected readonly email = signal(
    inject(ActivatedRoute).snapshot.queryParamMap.get('email')?.trim() ?? '',
  );
  protected readonly errorMessage = signal('');
  protected readonly submitting = signal(false);
  /** The address the link was sent to, once the request went through. */
  protected readonly sentTo = signal<string | null>(null);

  protected async submit(): Promise<void> {
    if (this.submitting()) {
      return;
    }
    const email = this.email().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.errorMessage.set('Enter a valid email address.');
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set('');
    const result = await this.auth.requestPasswordReset(email, this.locale.language());
    this.submitting.set(false);

    if (result.ok) {
      this.sentTo.set(email);
    } else {
      this.errorMessage.set(result.message);
    }
  }

  protected tryAgain(): void {
    this.sentTo.set(null);
  }
}
