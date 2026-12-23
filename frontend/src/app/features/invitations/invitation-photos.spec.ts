import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from '../../app';
import { routes } from '../../app.routes';
import { AuthService } from '../../core/auth.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { SEED_PHOTOS } from '../../core/wedding-seed-data';
import { FakeApi, fakeApiInterceptor } from '../../../testing/fake-api';

/** A real 1×1 PNG. */
const PNG_BYTES = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='),
  (char) => char.charCodeAt(0),
);

describe('Invitation album photos (Template page)', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(withInterceptors([fakeApiInterceptor]))],
    }).compileComponents();
  });

  afterEach(() => TestBed.inject(AuthService).logout());

  async function render(saved = [{ id: 1, name: 'Angkor.jpg', url: '/saved/angkor.jpg' }]) {
    const api = TestBed.inject(FakeApi);
    api.photos.splice(0, api.photos.length, ...saved);
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/templates');
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      // Shrinking reads the file in the background; give it a moment, then render.
      for (let round = 0; round < 5; round++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        await fixture.whenStable();
        fixture.detectChanges();
      }
    };
    return { api, root, settle };
  }

  it('loads the saved album at sign-in and saves new photos for guests', async () => {
    const { api, root, settle } = await render();
    const names = () =>
      [...root.querySelectorAll('.photo-manager-item figcaption span')].map((el) => el.textContent);
    expect(names()).toEqual(['Angkor.jpg']);
    expect(root.querySelector('app-invitation-album .album-help')?.textContent).toContain('Photos you can still add: 5');

    const input = root.querySelector<HTMLInputElement>('.photo-upload-button input')!;
    Object.defineProperty(input, 'files', {
      value: [new File([PNG_BYTES], 'Beach.png', { type: 'image/png' })],
    });
    input.dispatchEvent(new Event('change'));
    await settle();

    expect(names()).toEqual(['Angkor.jpg', 'Beach.png']);
    expect(root.querySelector('app-invitation-album .status-message')?.textContent).toContain(
      'Added 1 photo to the invitation.',
    );
    // Saved on the server, so the guest's invitation shows it too.
    expect(api.photos.map((photo) => photo.name)).toEqual(['Angkor.jpg', 'Beach.png']);
  });

  it('shows the sample photos until the couple adds their own', async () => {
    const { root, settle } = await render([]);
    const items = () => [...root.querySelectorAll('.photo-manager-item')];
    expect(items()).toHaveLength(SEED_PHOTOS.length);
    expect(root.querySelector('.photo-sample-note')?.textContent).toContain('sample photos');
    // Samples are labelled, and cannot be removed: they are not the couple's.
    expect(root.querySelectorAll('.photo-manager-item .photo-sample-tag')).toHaveLength(
      SEED_PHOTOS.length,
    );
    expect(root.querySelector('.photo-manager-item .photo-remove')).toBeNull();
    expect(root.querySelector('app-invitation-album .album-help')?.textContent).toContain('Photos you can still add: 6');

    const input = root.querySelector<HTMLInputElement>('.photo-upload-button input')!;
    Object.defineProperty(input, 'files', {
      value: [new File([PNG_BYTES], 'Ours.png', { type: 'image/png' })],
    });
    input.dispatchEvent(new Event('change'));
    await settle();
    // The first photo of their own replaces all the samples.
    expect(items().map((item) => item.querySelector('span')?.textContent)).toEqual(['Ours.png']);
    expect(root.querySelector('.photo-sample-note')).toBeNull();
  });

  it('removes a photo from the server, and the samples come back', async () => {
    const { api, root, settle } = await render();
    root.querySelector<HTMLButtonElement>('.photo-manager-item .photo-remove')!.click();
    await settle();
    // A stray click asks first: Cancel keeps the photo.
    expect(root.querySelector('.photo-confirm')?.textContent).toContain('Remove this photo?');
    root.querySelector<HTMLButtonElement>('.photo-confirm-no')!.click();
    await settle();
    expect(root.querySelector('.photo-confirm')).toBeNull();
    expect(api.photos).toHaveLength(1);

    root.querySelector<HTMLButtonElement>('.photo-manager-item .photo-remove')!.click();
    await settle();
    root.querySelector<HTMLButtonElement>('.photo-confirm-yes')!.click();
    await settle();
    expect(api.photos).toEqual([]);
    expect(TestBed.inject(WeddingDataService).photos()).toEqual([]);
    expect(root.querySelector('.photo-sample-note')).toBeTruthy();
  });

  it('never shows a negative number of photos left', async () => {
    const { api, root, settle } = await render();
    // More photos than the album allows (an older album, or a lower limit later).
    for (let id = 2; id <= 8; id++) {
      api.photos.push({ id, name: `p${id}.jpg`, url: `/saved/${id}.jpg` });
    }
    TestBed.inject(WeddingDataService).photos.set(structuredClone(api.photos));
    await settle();
    expect(root.querySelector('app-invitation-album .album-help')?.textContent).toContain('Photos you can still add: 0');
    expect(root.querySelector('.album-count')?.textContent).toContain('8 / 6');
    // A full album has no "Add photo" tile.
    expect(root.querySelector('.photo-add-tile')).toBeNull();
  });

  it('adds photos dropped on the album', async () => {
    const { api, root, settle } = await render();
    expect(root.querySelector('.album-count')?.textContent).toContain('1 / 6');
    const files = [new File([PNG_BYTES], 'Dropped.png', { type: 'image/png' })];
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files } });
    root.querySelector('app-invitation-album .album')!.dispatchEvent(drop);
    await settle();
    expect(api.photos.map((photo) => photo.name)).toEqual(['Angkor.jpg', 'Dropped.png']);
    expect(root.querySelector('.album-count')?.textContent).toContain('2 / 6');
  });

  it('opens a photo in the viewer', async () => {
    const { root, settle } = await render();
    expect(root.querySelector('app-invitation-album .lightbox')).toBeNull();
    root.querySelector<HTMLButtonElement>('.photo-manager-item .photo-open')!.click();
    await settle();
    expect(root.querySelector('app-invitation-album .lightbox')).toBeTruthy();
  });

  it('is no longer on the Invitations page, nor in its design dialog', async () => {
    const { root, settle } = await render();
    expect(root.querySelector('app-invitation-album')).toBeTruthy();
    await TestBed.inject(Router).navigateByUrl('/invitations');
    await settle();
    expect(root.querySelector('app-invitation-album')).toBeNull();
    const edit = [...root.querySelectorAll<HTMLButtonElement>('button')].find((button) =>
      button.textContent?.includes('Edit invitation design'),
    )!;
    edit.click();
    await settle();
    expect(root.querySelector('app-invitation-design-dialog')).toBeTruthy();
    expect(root.querySelector('app-invitation-album')).toBeNull();
  });
});
