import { isPlatformBrowser } from '@angular/common';
import { Component, effect, inject, PLATFORM_ID, signal } from '@angular/core';
import { WeddingDataService } from '../../core/wedding-data.service';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/**
 * Warns on the Template page when the saved design's cover, gift QR codes or music cannot be
 * loaded (a file that was removed or never uploaded), since guests would not see or hear it.
 */
@Component({
  selector: 'app-design-file-warnings',
  imports: [TranslatePipe],
  template: `
    @if (coverMissing()) {
      <p class="design-file-warning" role="status">
        {{
          'Your cover photo could not be loaded, so guests see the first pre-wedding photo instead. Upload the cover again in the Cover section.'
            | t
        }}
      </p>
    }
    @if (missingGiftQrs()) {
      <p class="design-file-warning" role="status">
        {{
          missingGiftQrs() === 1
            ? ('A gift QR code could not be loaded. Upload it again in the Gift section.' | t)
            : ('The gift QR codes could not be loaded. Upload them again in the Gift section.' | t)
        }}
      </p>
    }
    @if (musicMissing()) {
      <p class="design-file-warning" role="status">
        {{ 'The background music could not be loaded. Choose the song again in the Music section.' | t }}
      </p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 8px;
    }
    :host:empty {
      display: none;
    }
    .design-file-warning {
      margin: 0 0 12px;
      padding: 9px 12px;
      border-radius: var(--radius-md);
      background: var(--color-danger-soft);
      color: var(--color-danger);
      font-size: 13px;
      line-height: 1.5;
    }
  `,
})
export class DesignFileWarnings {
  private readonly invitation = inject(WeddingDataService).invitation;
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly coverMissing = signal(false);
  protected readonly missingGiftQrs = signal(0);
  protected readonly musicMissing = signal(false);

  constructor() {
    effect((onCleanup) => {
      const url = this.invitation().coverPhotoUrl;
      this.coverMissing.set(false);
      if (url && this.isBrowser) {
        onCleanup(probeImage(url, () => this.coverMissing.set(true)));
      }
    });

    effect((onCleanup) => {
      const { giftQrKhr, giftQrUsd } = this.invitation();
      this.missingGiftQrs.set(0);
      if (this.isBrowser) {
        const stops = [giftQrKhr, giftQrUsd]
          .filter(Boolean)
          .map((url) => probeImage(url, () => this.missingGiftQrs.update((count) => count + 1)));
        onCleanup(() => stops.forEach((stop) => stop()));
      }
    });

    effect((onCleanup) => {
      const url = this.invitation().musicUrl;
      this.musicMissing.set(false);
      if (!url || !this.isBrowser) {
        return;
      }
      const probe = new Audio();
      const missing = () => this.musicMissing.set(true);
      probe.addEventListener('error', missing);
      probe.preload = 'metadata';
      probe.src = url;
      onCleanup(() => {
        probe.removeEventListener('error', missing);
        probe.removeAttribute('src');
      });
    });
  }
}

/** Loads an image in the background and calls `onMissing` if it fails; returns a stop function. */
function probeImage(url: string, onMissing: () => void): () => void {
  let active = true;
  const image = new Image();
  image.onerror = () => active && onMissing();
  image.src = url;
  return () => (active = false);
}
