import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService, LayoutMode } from './auth.service';
import { ToastService } from './toast.service';

/** Switches the admin between the workspace and sidebar layouts, from either layout's menu. */
@Injectable({ providedIn: 'root' })
export class LayoutSwitcher {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly mode = this.auth.layoutMode;
  readonly canChange = this.auth.canChangeLayout;
  readonly saving = signal(false);

  async switchTo(mode: LayoutMode): Promise<void> {
    if (this.saving() || mode === this.mode() || !this.canChange()) {
      return;
    }
    this.saving.set(true);
    const saved = await this.auth.setLayoutMode(mode);
    this.saving.set(false);
    if (!saved) {
      this.toast.show('Could not change the layout. Please try again.', 'danger');
      return;
    }
    // The two layouts live on different pages, so open the new layout's first page.
    await this.router.navigateByUrl(this.auth.homePath());
    this.toast.show(mode === 'sidebar' ? 'Switched to the sidebar layout' : 'Switched to the top tabs layout');
  }
}
