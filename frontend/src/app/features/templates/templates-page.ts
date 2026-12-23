import { CurrencyPipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { InvitationTemplateId, StoreTemplate } from '../../core/invitation-templates';
import { TemplateStoreService } from '../../core/template-store.service';
import { ToastService } from '../../core/toast.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { InvitationDesignDialog } from '../invitations/invitation-design-dialog';
import { DesignFileWarnings } from './design-file-warnings';
import { TemplateCheckoutDialog } from './template-checkout-dialog';

@Component({
  selector: 'app-templates-page',
  imports: [
    CurrencyPipe,
    RouterLink,
    DesignFileWarnings,
    InvitationDesignDialog,
    TemplateCheckoutDialog,
    TranslatePipe,
  ],
  templateUrl: './templates-page.html',
  styleUrl: './templates-page.scss',
})
export class TemplatesPage {
  private readonly store = inject(TemplateStoreService);
  private readonly data = inject(WeddingDataService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly toast = inject(ToastService);

  readonly mode = input<'editor' | 'catalog'>('editor');
  protected readonly templates = this.store.templates;
  protected readonly active = this.store.active;
  protected readonly activeName = computed(() => this.store.activeTemplate()?.name ?? '');
  protected readonly loadError = this.store.loadError;
  protected readonly isLoading = this.store.isLoading;
  protected readonly guestsError = this.data.guestsError;
  protected readonly previewToken = computed(() => this.data.guests()[0]?.invitationToken ?? '');
  protected readonly previewFrames = computed(() => {
    const token = this.previewToken();
    return new Map<InvitationTemplateId, SafeResourceUrl>(
      this.templates().map((template) => [
        template.id,
        // `thumb=1` skips the opening screen (golden frame, curtain…) and the "Preview" ribbon,
        // so each card shows its own design's cover instead of the same opening on every card.
        this.sanitizer.bypassSecurityTrustResourceUrl(
          `/invite/${token}?template=${template.id}&thumb=1`,
        ),
      ]),
    );
  });

  protected readonly checkoutTemplate = signal<StoreTemplate | null>(null);

  constructor() {
    void this.store.load();
    void this.data.ensureGuestsLoaded();
  }

  /** The promotion's discount as a whole percentage, or 0 when there is none. */
  protected discountPercent(template: StoreTemplate): number {
    const { priceCents, listPriceCents } = template;
    if (!priceCents || listPriceCents <= priceCents) {
      return 0;
    }
    return Math.round(((listPriceCents - priceCents) / listPriceCents) * 100);
  }

  /** What the promotion saves, in dollars. */
  protected savings(template: StoreTemplate): number {
    return Math.max(0, template.listPriceCents - template.priceCents) / 100;
  }

  protected reload(): void {
    void this.store.load();
  }

  protected reloadGuests(): void {
    void this.data.loadGuests();
  }

  protected async useTemplate(template: StoreTemplate): Promise<void> {
    if (await this.store.use(template.id)) {
      this.toast.show('Your invitation now uses this template');
    } else {
      this.toast.show('Could not change the template. Please try again.', 'danger');
    }
  }
}
