import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { MAX_GALLERY_PHOTOS, WeddingDataService } from '../../core/wedding-data.service';
import { LightboxPhoto, PhotoLightbox } from '../../shared/photo-lightbox/photo-lightbox';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { checkPhotoFiles, shrinkPhoto } from '../../shared/utils/photos';

/**
 * The invitation album: add and remove the couple's pre-wedding photos. Each photo is saved on
 * the server straight away (not with the design's Save button), so every guest sees it. Until
 * the couple adds one, the album shows the sample photos.
 */
@Component({
  selector: 'app-invitation-album',
  imports: [PhotoLightbox, TranslatePipe],
  host: { '(document:keydown.escape)': 'confirmingId.set(null)' },
  templateUrl: './invitation-album.html',
  styleUrl: './invitation-album.scss',
})
export class InvitationAlbum {
  private readonly data = inject(WeddingDataService);

  protected readonly maxPhotos = MAX_GALLERY_PHOTOS;
  /** The couple's photos, or the sample photos until they upload some (as guests see it). */
  protected readonly photos = this.data.albumPhotos;
  protected readonly usingSamplePhotos = this.data.usingSamplePhotos;
  protected readonly photosError = this.data.photosError;
  protected readonly ownPhotoCount = computed(() => this.data.photos().length);
  /** Counts only the couple's own photos: the samples make way as soon as one is added. */
  protected readonly remainingPhotoSlots = computed(() =>
    Math.max(0, MAX_GALLERY_PHOTOS - this.ownPhotoCount()),
  );

  /** Photos still being shrunk and saved: each shows a placeholder tile. */
  private readonly pendingCount = signal(0);
  protected readonly pendingSlots = computed(() => Array.from({ length: this.pendingCount() }));
  protected readonly isUploadingPhotos = computed(() => this.pendingCount() > 0);
  protected readonly removingPhotoId = signal<number | null>(null);
  /** The photo whose "Remove this photo?" question is showing. */
  protected readonly confirmingId = signal<number | null>(null);
  protected readonly photoMessage = signal('');
  protected readonly isDragging = signal(false);

  protected readonly lightboxIndex = signal<number | null>(null);
  protected readonly lightboxPhotos = computed<LightboxPhoto[]>(() =>
    this.photos().map((photo) => ({ url: photo.url, alt: `Pre-wedding photo: ${photo.name}` })),
  );

  constructor() {
    // Normally loaded at sign-in; this covers opening the page directly.
    void this.data.ensurePhotosLoaded();
  }

  protected onFilesChosen(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.files?.length) {
      return;
    }
    const files = Array.from(input.files);
    input.value = '';
    void this.addFiles(files);
  }

  protected onDragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = this.remainingPhotoSlots() ? 'copy' : 'none';
    this.isDragging.set(true);
  }

  protected onDragLeave(event: DragEvent): void {
    // Moving between tiles fires dragleave too: only stop when the pointer leaves the album.
    const next = event.relatedTarget;
    if (!(next instanceof Node) || !(event.currentTarget as Node).contains(next)) {
      this.isDragging.set(false);
    }
  }

  protected onDrop(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) {
      return;
    }
    event.preventDefault();
    this.isDragging.set(false);
    void this.addFiles(Array.from(event.dataTransfer.files));
  }

  private async addFiles(files: File[]): Promise<void> {
    if (!files.length || this.isUploadingPhotos()) {
      return;
    }
    const remaining = this.remainingPhotoSlots();
    if (remaining <= 0) {
      this.photoMessage.set(
        'The invitation gallery is full. Remove a photo before adding another.',
      );
      return;
    }
    const { accepted: toAdd, errors } = checkPhotoFiles(files, remaining);
    if (!toAdd.length) {
      this.photoMessage.set(errors.join(' '));
      return;
    }

    // One at a time: each is shrunk in the browser, then saved, so guests see it too.
    this.confirmingId.set(null);
    this.photoMessage.set('');
    this.pendingCount.set(toAdd.length);
    let added = 0;
    for (const file of toAdd) {
      try {
        await this.data.addPhoto(file.name, await shrinkPhoto(file));
        added += 1;
      } catch (error) {
        errors.push(photoUploadError(file.name, error));
      } finally {
        this.pendingCount.update((count) => Math.max(0, count - 1));
      }
    }
    const summary = added
      ? `Added ${added} ${added === 1 ? 'photo' : 'photos'} to the invitation.`
      : 'No photos were added.';
    this.photoMessage.set([summary, ...errors].join(' '));
  }

  protected async removePhoto(id: number): Promise<void> {
    if (this.removingPhotoId() !== null) {
      return;
    }
    this.removingPhotoId.set(id);
    try {
      await this.data.removePhoto(id);
      this.photoMessage.set('Photo removed from the invitation gallery.');
    } catch {
      this.photoMessage.set('Could not remove the photo. Please try again.');
    } finally {
      this.removingPhotoId.set(null);
      this.confirmingId.set(null);
    }
  }
}

/** Why one photo could not be saved, in words the couple can act on. */
function photoUploadError(name: string, error: unknown): string {
  const status = error instanceof HttpErrorResponse ? error.status : 0;
  if (status === 409) {
    return 'The invitation gallery is full. Remove a photo before adding another.';
  }
  if (status === 413) {
    return `${name}: this photo is too large. Try a smaller copy.`;
  }
  if (status === 400) {
    return `${name}: choose a JPG, PNG, or WebP image.`;
  }
  if (error instanceof Error && error.message.startsWith(name)) {
    return error.message;
  }
  return `${name}: could not be saved. Please try again.`;
}
