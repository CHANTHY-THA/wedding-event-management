import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { App } from '../../app';
import { routes } from '../../app.routes';
import { AuthService } from '../../core/auth.service';
import { ToastService } from '../../core/toast.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { fakeApiInterceptor } from '../../../testing/fake-api';
import { vi } from 'vitest';

describe('Saving the invitation template', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(withInterceptors([fakeApiInterceptor]))],
    }).compileComponents();
  });

  afterEach(() => TestBed.inject(AuthService).logout());

  /** A real 1×1 PNG. */
  const PNG_BYTES = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='),
    (char) => char.charCodeAt(0),
  );

  it('stores a chosen cover photo on the server, so guests can see it', async () => {
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const data = TestBed.inject(WeddingDataService);
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/templates');
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      for (let round = 0; round < 5; round++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        await fixture.whenStable();
        fixture.detectChanges();
      }
    };

    const input = root.querySelector<HTMLInputElement>('input[type="file"][aria-label="Cover photo"]')!;
    Object.defineProperty(input, 'files', {
      value: [new File([PNG_BYTES], 'Cover.png', { type: 'image/png' })],
    });
    input.dispatchEvent(new Event('change'));
    await settle();

    // The preview shows the stored image: an address every browser can load, not a blob: link.
    const coverUrl = '/api/public/invitation-photos/fake-design-1';
    expect(root.querySelector('.design-thumb img')?.getAttribute('src')).toBe(coverUrl);

    root.querySelector('#invitation-design-form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(data.invitation().coverPhotoUrl).toBe(coverUrl);
  });

  it("saves when the event's cover is a large uploaded photo", async () => {
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const data = TestBed.inject(WeddingDataService);
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/templates');
    await fixture.whenStable();

    // A cover uploaded on the event page is kept as a data: URL of a few hundred KB or more.
    const event = data.activeEvent()!;
    const bigCover = `data:image/jpeg;base64,${'A'.repeat(300_000)}`;
    await data.updateEvent(event.id, {
      name: event.name,
      type: event.type,
      partnerOne: event.details.partnerOne,
      partnerTwo: event.details.partnerTwo,
      date: event.details.date,
      time: event.time,
      venue: event.details.venue,
      city: event.details.city,
      venueAddress: event.venueAddress,
      mapUrl: event.mapUrl,
      coverPhotoUrl: bigCover,
      rsvpDeadline: event.details.rsvpDeadline,
      programAgenda: event.programAgenda,
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const toasts = TestBed.inject(ToastService).toasts;
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector('#invitation-design-form')!.dispatchEvent(new Event('submit'));
    for (let round = 0; round < 5 && !toasts().length; round++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      await fixture.whenStable();
    }

    expect(toasts().map((toast) => toast.message)).toEqual([
      'Invitation design and program agenda saved',
    ]);
    // The design follows the event's cover instead of storing a copy of the photo.
    // (The fake API, like the real one, refuses requests over 100 kb.)
    expect(data.invitation().coverPhotoUrl).toBe(bigCover);
  });

  it('offers section shortcuts, Edit / Preview, a full-screen preview, and tucks file paths away', async () => {
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/templates');
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;

    const sections = [...root.querySelectorAll<HTMLButtonElement>('.design-section-nav button')];
    expect(sections.map((button) => button.textContent?.trim())).toEqual([
      'Cover', 'Photos', 'Date and place', 'Extras', 'Wording', 'Gift', 'Music and links', 'Style',
      'Images',
    ]);
    // Every shortcut has a section to go to.
    for (const id of ['cover', 'photos', 'place', 'extras', 'wording', 'gift', 'music', 'style', 'images']) {
      expect(root.querySelector(`#design-section-${id}`)).toBeTruthy();
    }
    sections[5].click();
    fixture.detectChanges();
    expect(root.querySelector('.design-section-nav .is-active')?.textContent?.trim()).toBe('Gift');

    // Phones and tablets: Edit / Preview take turns, with Save always at hand.
    const layout = root.querySelector('.design-page-layout')!;
    const [editTab, previewTab] = root.querySelectorAll<HTMLButtonElement>('.design-pane-switch button');
    previewTab.click();
    fixture.detectChanges();
    expect(layout.classList).toContain('show-preview');
    expect(root.querySelector('.design-mobile-bar button[type="submit"]')).toBeTruthy();
    editTab.click();
    fixture.detectChanges();
    expect(layout.classList).not.toContain('show-preview');

    // The preview can fill the window; Esc brings the editor back.
    const previewPane = root.querySelector('.design-page-preview')!;
    root.querySelector<HTMLButtonElement>('.design-fullscreen-toggle')!.click();
    fixture.detectChanges();
    expect(previewPane.classList).toContain('is-fullscreen');
    expect(document.body.style.overflow).toBe('hidden');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(previewPane.classList).not.toContain('is-fullscreen');
    expect(document.body.style.overflow).toBe('');

    // Typed paths are for advanced use: inside a closed "Use a file path or link instead".
    const coverPath = root.querySelector('#design-cover')!;
    expect(coverPath.closest('details.design-advanced')?.hasAttribute('open')).toBe(false);
  });

  async function openEditor() {
    await TestBed.inject(AuthService).login('admin@vows.local', 'vows-admin');
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/templates');
    await fixture.whenStable();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      for (let round = 0; round < 5; round++) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        await fixture.whenStable();
        fixture.detectChanges();
      }
    };
    const type = (selector: string, value: string) => {
      const field = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { fixture, router, root, settle, type };
  }

  it('saves the call, directions, travel, meal and link settings guests see', async () => {
    const { root, settle, type } = await openEditor();
    type('#design-contact-phone', '+855 12 345 678');
    type('#design-directions-en', 'Turn left at the market.');
    type('#design-directions-km', 'បត់ឆ្វេង');
    type('#design-travel-en', 'Hotels nearby.');
    type('#design-travel-km', 'សណ្ឋាគារ');
    type('#design-live-stream', 'https://example.com/live');
    type('#design-video', 'https://example.com/video');
    type('#design-share-photos', 'https://example.com/photos');
    const meal = root.querySelector<HTMLInputElement>('#design-section-extras ~ .design-toggle input')!;
    expect(meal.checked).toBe(true);
    meal.checked = false;
    meal.dispatchEvent(new Event('change'));

    root.querySelector('#invitation-design-form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(TestBed.inject(WeddingDataService).invitation()).toMatchObject({
      contactPhone: '+855 12 345 678',
      directionsEnglish: 'Turn left at the market.',
      directionsKhmer: 'បត់ឆ្វេង',
      travelInfoEnglish: 'Hotels nearby.',
      travelInfoKhmer: 'សណ្ឋាគារ',
      liveStreamUrl: 'https://example.com/live',
      videoUrl: 'https://example.com/video',
      sharePhotosUrl: 'https://example.com/photos',
      askMealPreference: false,
    });
  });

  it('shows unsaved changes, and asks before leaving them behind', async () => {
    const { router, root, settle, type } = await openEditor();
    const unsaved = () => root.querySelector('.design-unsaved');
    expect(unsaved()).toBeNull();
    expect(root.querySelector('.has-changes')).toBeNull();

    type('#design-name-one', 'Dara');
    expect(unsaved()?.textContent).toContain('Unsaved changes');
    expect(root.querySelectorAll('button.has-changes').length).toBeGreaterThan(0);

    // "Cancel": stay on the page, changes kept.
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await router.navigateByUrl('/guests');
    await settle();
    expect(confirm).toHaveBeenCalledWith('You have unsaved changes. Leave without saving them?');
    expect(router.url).toBe('/templates');
    expect(root.querySelector<HTMLInputElement>('#design-name-one')!.value).toBe('Dara');

    // Saved: nothing to lose, so no question.
    confirm.mockClear();
    root.querySelector('#invitation-design-form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(unsaved()).toBeNull();
    await router.navigateByUrl('/guests');
    await settle();
    expect(confirm).not.toHaveBeenCalled();
    expect(router.url).toBe('/guests');
    confirm.mockRestore();
  });

  it('leaves without saving when the couple agrees', async () => {
    const { router, settle, type } = await openEditor();
    type('#design-name-one', 'Dara');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await router.navigateByUrl('/guests');
    await settle();
    expect(router.url).toBe('/guests');
    // The changes were dropped, not saved.
    expect(TestBed.inject(WeddingDataService).invitation().nameOne).not.toBe('Dara');
    confirm.mockRestore();
  });
});
