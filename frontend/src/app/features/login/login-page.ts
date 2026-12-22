import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { homePathFor } from '../../core/permissions';
import { ToastService } from '../../core/toast.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { AuthLayout } from './auth-layout';

@Component({
  selector: 'app-login-page',
  imports: [TranslatePipe, FormsModule, RouterLink, AuthLayout],
  templateUrl: './login-page.html',
  styleUrl: './auth-form.scss',
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);

  protected readonly showPassword = signal(false);
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly errorMessage = signal('');
  protected readonly submitting = signal(false);
  /** Carries a typed email over to the forgot-password form, so it need not be typed twice. */
  protected readonly forgotPasswordParams = computed(() => {
    const email = this.email().trim();
    return email.includes('@') ? { email } : {};
  });

  protected notifyProvider(provider: string): void {
    this.toast.show(`${provider} sign-in is not configured yet.`, 'info');
  }

  protected notifyUnavailable(feature: string): void {
    this.toast.show(`${feature} is not available yet.`, 'info');
  }

  protected async submit(): Promise<void> {
    if (this.submitting()) {
      return;
    }
    const email = this.email().trim();
    if (!email || !this.password()) {
      this.errorMessage.set('Enter your email and password.');
      return;
    }
    if (!email.includes('@')) {
      this.errorMessage.set('Phone sign-in is not available yet. Use your account email.');
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set('');
    const result = await this.auth.login(email, this.password());
    this.submitting.set(false);

    if (!result.ok) {
      this.errorMessage.set(result.message);
      this.password.set('');
      return;
    }
    await this.router.navigateByUrl(this.safeReturnUrl());
    this.toast.show(`Welcome back, ${this.auth.session()?.name ?? 'admin'}`);
  }

  /** Only follow in-app paths so `returnUrl` cannot send the admin to another site. */
  private safeReturnUrl(): string {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    if (returnUrl?.startsWith('/') && !returnUrl.startsWith('//')) {
      return returnUrl;
    }
    const role = this.auth.role();
    return role ? homePathFor(role) : '/';
  }
}