import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ToastService } from '../../core/toast.service';
import { UnsavedChanges } from '../../core/unsaved-changes';
import { WeddingDataService } from '../../core/wedding-data.service';
import { InvitationSettings, NewWeddingEvent, ProgramAgendaDay } from '../../core/wedding.models';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { checkPhotoFiles, shrinkPhoto } from '../../shared/utils/photos';
import { InvitationAlbum } from './invitation-album';

type SelectField = 'titleFont' | 'galleryLayout';
type BooleanField =
  | 'autoPlayMusic'
  | 'textShadow'
  | 'fallingRoses'
  | 'showNamesOnCover'
  | 'askMealPreference';
type TextField = Exclude<
  {
    [Key in keyof InvitationSettings]: InvitationSettings[Key] extends string ? Key : never;
  }[keyof InvitationSettings],
  SelectField
>;

const MAX_DRESS_CODE_COLORS = 6;
const MAX_AGENDA_DAYS = 30;
const MAX_AGENDA_PROGRAMS_PER_DAY = 30;
type ImageField =
  'coverPhotoUrl' | 'backgroundImageUrl' | 'locationImageUrl' | 'giftQrKhr' | 'giftQrUsd';

/** The Template page's sections, in page order, for the jump-to-section bar. */
const DESIGN_SECTIONS = [
  { id: 'cover', label: 'Cover' },
  { id: 'photos', label: 'Photos' },
  { id: 'place', label: 'Date and place' },
  { id: 'extras', label: 'Extras' },
  { id: 'wording', label: 'Wording' },
  { id: 'gift', label: 'Gift' },
  { id: 'music', label: 'Music and links' },
  { id: 'style', label: 'Style' },
  { id: 'images', label: 'Images' },
] as const;
type DesignSectionId = (typeof DESIGN_SECTIONS)[number]['id'];

const ACCEPTED_AUDIO_TYPES = ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/ogg', 'audio/wav'];
const MAX_AUDIO_BYTES = 15_000_000;

/** Edit everything shown on the guest invitation card. */
@Component({
  selector: 'app-invitation-design-dialog',
  host: { '(document:keydown.escape)': 'previewFullscreen.set(false)' },
  imports: [FormsModule, InvitationAlbum, NgTemplateOutlet, RouterLink, TranslatePipe],
  templateUrl: './invitation-design-dialog.html',
  styleUrls: ['./invitation-design-dialog.scss', './invitation-design-page.scss'],
})
export class InvitationDesignDialog {
  private readonly data = inject(WeddingDataService);
  private readonly toast = inject(ToastService);

  readonly closed = output<void>();
  readonly mode = input<'dialog' | 'page'>('dialog');

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  /** Template page: the jump-to-section bar, and the section being read (highlighted there). */
  protected readonly sections = DESIGN_SECTIONS;
  protected readonly activeSection = signal<DesignSectionId>('cover');
  /** Template page on a phone or tablet: the editor and preview take turns on the screen. */
  protected readonly mobilePane = signal<'edit' | 'preview'>('edit');
  private jumpingUntil = 0;
  /** Template page: the live preview fills the window, to see the invitation at full size. */
  protected readonly previewFullscreen = signal(false);

  constructor() {
    afterNextRender(() => {
      this.followSections();
      this.fitToScreen();
    });
    this.destroyRef.onDestroy(this.unsavedChanges.register(() => this.isDirty()));
    // The page behind a full-screen preview must not scroll along with it.
    effect(() => {
      document.body.style.overflow = this.previewFullscreen() ? 'hidden' : '';
    });
    this.destroyRef.onDestroy(() => (document.body.style.overflow = ''));
    // On a phone the bar scrolls sideways: keep the current section's button in view.
    effect(() => {
      const index = DESIGN_SECTIONS.findIndex(({ id }) => id === this.activeSection());
      const nav = this.host.nativeElement.querySelector<HTMLElement>('.design-section-nav');
      const button = nav?.children[index] as HTMLElement | undefined;
      if (nav && button && nav.scrollWidth > nav.clientWidth) {
        const left = button.offsetLeft - (nav.clientWidth - button.offsetWidth) / 2;
        nav.scrollTo?.({ left, behavior: 'smooth' });
      }
    });
  }

  protected goToSection(id: DesignSectionId): void {
    this.mobilePane.set('edit');
    this.activeSection.set(id);
    // Keep the tapped section highlighted while the page glides there.
    this.jumpingUntil = Date.now() + 1000;
    // After the editor is shown again (it is hidden while the preview shows on a phone).
    setTimeout(() => {
      const root = this.host.nativeElement;
      const heading = root.querySelector<HTMLElement>(`#design-section-${id}`);
      const box = root.querySelector<HTMLElement>('.design-page-controls');
      const nav = root.querySelector<HTMLElement>('.design-section-nav');
      if (!heading) {
        return;
      }
      if (box && box.scrollHeight > box.clientHeight + 1) {
        // On a computer the editor box scrolls on its own: move only it, never the page, so the
        // title and the section bar stay where they are.
        const top =
          heading.getBoundingClientRect().top -
          box.getBoundingClientRect().top +
          box.scrollTop -
          (nav?.offsetHeight ?? 0) -
          16;
        box.scrollTo?.({ top, behavior: 'smooth' });
      } else {
        heading.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  /**
   * Template page on a computer: the editor and preview fill the screen from where they start
   * down to the bottom (less a margin), whatever the header above them is.
   */
  private fitToScreen(): void {
    if (this.mode() !== 'page') {
      return;
    }
    const layout = this.host.nativeElement.querySelector<HTMLElement>('.design-page-layout');
    const view = this.host.nativeElement.ownerDocument.defaultView;
    if (!layout || !view) {
      return;
    }
    const measure = () => {
      const top = layout.getBoundingClientRect().top + view.scrollY;
      // The space the page keeps below the panels: every surrounding box's bottom padding,
      // border and margin, up to the page itself.
      let bottom = 0;
      for (let box = layout.parentElement; box && box !== document.body; box = box.parentElement) {
        const style = view.getComputedStyle(box);
        bottom +=
          parseFloat(style.paddingBottom) +
          parseFloat(style.borderBottomWidth) +
          parseFloat(style.marginBottom);
      }
      layout.style.setProperty('--design-top', `${Math.round(top)}px`);
      layout.style.setProperty('--design-bottom', `${Math.ceil(bottom)}px`);
    };
    measure();
    view.addEventListener('resize', measure, { passive: true });
    this.destroyRef.onDestroy(() => view.removeEventListener('resize', measure));
  }

  /** What a path box shows: blank for a stored upload or an old blob: link, else the path. */
  protected pathValue(url: string): string {
    return url.startsWith('blob:') || url.startsWith('/api/public/') || url.startsWith('data:')
      ? ''
      : url;
  }

  protected showPane(pane: 'edit' | 'preview'): void {
    this.mobilePane.set(pane);
    setTimeout(() =>
      this.host.nativeElement
        .querySelector('.design-page-layout')
        ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }),
    );
  }

  /**
   * Highlights the section being read as the couple scrolls: the last one whose heading has
   * reached the section bar. Listens to every scroll (the editor box scrolls on a computer, the
   * whole page on a phone), at most once a frame.
   */
  private followSections(): void {
    if (this.mode() !== 'page') {
      return;
    }
    const root = this.host.nativeElement;
    let frame = 0;
    const update = () => {
      frame = 0;
      const nav = root.querySelector('.design-section-nav');
      if (!nav || Date.now() < this.jumpingUntil) {
        return;
      }
      const line = nav.getBoundingClientRect().bottom + 72;
      let current: DesignSectionId = DESIGN_SECTIONS[0].id;
      for (const { id } of DESIGN_SECTIONS) {
        const heading = root.querySelector(`#design-section-${id}`);
        if (heading && heading.getBoundingClientRect().top <= line) {
          current = id;
        }
      }
      // At the very end the last sections cannot reach the bar: take the last one on screen.
      const box = root.querySelector('.design-page-controls');
      const scroller =
        box && box.scrollHeight > box.clientHeight + 1 ? box : document.scrollingElement;
      if (scroller && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) {
        for (const { id } of DESIGN_SECTIONS) {
          const top = root.querySelector(`#design-section-${id}`)?.getBoundingClientRect().top;
          if (top !== undefined && top < window.innerHeight - 120) {
            current = id;
          }
        }
      }
      this.activeSection.set(current);
    };
    const onScroll = () => (frame ||= requestAnimationFrame(update));
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    this.destroyRef.onDestroy(() => {
      document.removeEventListener('scroll', onScroll, { capture: true });
      cancelAnimationFrame(frame);
    });
  }

  protected readonly draft = linkedSignal<InvitationSettings>(() => ({
    ...this.data.invitation(),
  }));
  protected readonly agenda = linkedSignal<ProgramAgendaDay[]>(() =>
    structuredClone(this.data.activeEvent()?.programAgenda ?? []),
  );
  protected readonly isSaving = signal(false);
  /** Changes not saved yet: shown by the Save buttons, and asked about before leaving. */
  protected readonly isDirty = computed(
    () =>
      JSON.stringify(this.draft()) !== JSON.stringify(this.data.invitation()) ||
      (this.mode() === 'page' &&
        JSON.stringify(this.agenda()) !==
          JSON.stringify(this.data.activeEvent()?.programAgenda ?? [])),
  );
  private readonly unsavedChanges = inject(UnsavedChanges);
  protected readonly previewToken = computed(
    () => this.data.guests()[0]?.invitationToken ?? '',
  );
  protected readonly previewNameOne = computed(
    () => this.draft().nameOneEnglish || this.draft().nameOne || this.data.details.partnerOne,
  );
  protected readonly previewNameTwo = computed(
    () => this.draft().nameTwoEnglish || this.draft().nameTwo || this.data.details.partnerTwo,
  );
  protected readonly previewProgramTitle = computed(
    () =>
      this.draft().programTitleEnglish ||
      this.draft().programTitleKhmer ||
      'Wedding programme',
  );
  protected readonly previewMessage = computed(
    () =>
      this.draft().invitationMessageEnglish ||
      this.draft().invitationMessage ||
      'We would be delighted to celebrate with you.',
  );
  protected readonly previewFontFamily = computed(() => {
    switch (this.draft().titleFont) {
      case 'serif':
        return "Georgia, 'Times New Roman', serif";
      case 'sans':
        return 'Arial, sans-serif';
      case 'script':
        return 'cursive';
      default:
        return '';
    }
  });
  protected readonly activeTab = signal<'invitation' | 'example'>('invitation');
  protected readonly uploadError = signal('');

  protected closeOnBackdrop(): void {
    if (this.mode() === 'dialog') {
      this.requestClose();
    }
  }

  /** Closes the dialog, asking first when there are unsaved changes. */
  protected requestClose(): void {
    if (!this.isDirty() || this.unsavedChanges.confirmLeave()) {
      this.closed.emit();
    }
  }

  protected stopBackdrop(event: MouseEvent): void {
    if (this.mode() === 'dialog') {
      event.stopPropagation();
    }
  }

  protected selectTab(tab: 'invitation' | 'example'): void {
    this.activeTab.set(tab);
  }

  protected updateText(field: TextField, event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      this.draft.update((draft) => ({ ...draft, [field]: target.value }));
    }
  }

  protected updateBoolean(field: BooleanField, event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) {
      this.draft.update((draft) => ({ ...draft, [field]: target.checked }));
    }
  }

  protected updateTitleFont(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) {
      return;
    }
    const titleFont = target.value;
    switch (titleFont) {
      case 'template':
      case 'serif':
      case 'sans':
      case 'script':
        this.draft.update((draft) => ({ ...draft, titleFont }));
        break;
    }
  }

  protected updateGalleryLayout(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) {
      return;
    }
    const galleryLayout = target.value;
    switch (galleryLayout) {
      case 'grid':
      case 'carousel':
        this.draft.update((draft) => ({ ...draft, galleryLayout }));
        break;
    }
  }

  /** The image being uploaded: its picker shows "Saving…" until the image is stored. */
  protected readonly uploadingField = signal<ImageField | null>(null);

  /**
   * Shrinks the chosen image and stores it on the server, so guests can see it; the design then
   * points to it once saved with the Save button.
   */
  protected async chooseImage(field: ImageField, event: Event): Promise<void> {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.files?.length) {
      return;
    }
    const { accepted, errors } = checkPhotoFiles(Array.from(input.files), 1);
    input.value = '';
    this.uploadError.set(errors.join(' '));
    const file = accepted[0];
    if (!file || this.uploadingField()) {
      return;
    }
    this.uploadingField.set(field);
    try {
      const url = await this.data.uploadDesignImage(file.name, await shrinkPhoto(file));
      this.draft.update((draft) => ({ ...draft, [field]: url }));
    } catch (error) {
      this.uploadError.set(imageUploadError(file.name, error));
    } finally {
      this.uploadingField.set(null);
    }
  }

  protected chooseMusic(event: Event): void {
    const input = event.target;
    const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
    if (!file || !(input instanceof HTMLInputElement)) {
      return;
    }
    input.value = '';
    if (!ACCEPTED_AUDIO_TYPES.includes(file.type)) {
      this.uploadError.set(`${file.name}: choose an MP3, M4A, OGG, or WAV file.`);
      return;
    }
    if (file.size > MAX_AUDIO_BYTES) {
      this.uploadError.set(`${file.name}: the file must be 15 MB or smaller.`);
      return;
    }
    this.uploadError.set('');
    this.draft.update((draft) => ({ ...draft, musicUrl: URL.createObjectURL(file) }));
  }

  protected readonly maxColors = MAX_DRESS_CODE_COLORS;

  protected setColor(index: number, event: Event): void {
    const target = event.target;
    if (target instanceof HTMLInputElement) {
      this.draft.update((draft) => ({
        ...draft,
        dressCodeColors: draft.dressCodeColors.map((color, i) =>
          i === index ? target.value : color,
        ),
      }));
    }
  }

  protected addColor(): void {
    this.draft.update((draft) => ({
      ...draft,
      dressCodeColors: [...draft.dressCodeColors, '#c5a065'].slice(0, MAX_DRESS_CODE_COLORS),
    }));
  }

  protected removeColor(index: number): void {
    this.draft.update((draft) => ({
      ...draft,
      dressCodeColors: draft.dressCodeColors.filter((_, i) => i !== index),
    }));
  }

  protected updateAgendaDate(dayIndex: number, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    this.agenda.update((days) =>
      days.map((day, index) => (index === dayIndex ? { ...day, date: target.value } : day)),
    );
  }

  protected updateAgendaProgram(
    dayIndex: number,
    programIndex: number,
    field: 'name' | 'time',
    event: Event,
  ): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    this.agenda.update((days) =>
      days.map((day, index) =>
        index === dayIndex
          ? {
              ...day,
              programs: day.programs.map((program, itemIndex) =>
                itemIndex === programIndex ? { ...program, [field]: target.value } : program,
              ),
            }
          : day,
      ),
    );
  }

  protected addAgendaDay(): void {
    if (this.agenda().length >= MAX_AGENDA_DAYS) {
      return;
    }
    const eventDate = this.data.activeEvent()?.details.date ?? '';
    this.agenda.update((days) => [
      ...days,
      { date: eventDate, programs: [{ name: '', time: '' }] },
    ]);
  }

  protected removeAgendaDay(dayIndex: number): void {
    this.agenda.update((days) => days.filter((_, index) => index !== dayIndex));
  }

  protected addAgendaProgram(dayIndex: number): void {
    this.agenda.update((days) =>
      days.map((day, index) =>
        index === dayIndex && day.programs.length < MAX_AGENDA_PROGRAMS_PER_DAY
          ? { ...day, programs: [...day.programs, { name: '', time: '' }] }
          : day,
      ),
    );
  }

  protected removeAgendaProgram(dayIndex: number, programIndex: number): void {
    this.agenda.update((days) =>
      days.map((day, index) =>
        index === dayIndex && day.programs.length > 1
          ? { ...day, programs: day.programs.filter((_, itemIndex) => itemIndex !== programIndex) }
          : day,
      ),
    );
  }

  protected clear(field: ImageField | 'musicUrl'): void {
    this.draft.update((draft) => ({ ...draft, [field]: '' }));
  }

  protected async save(): Promise<void> {
    if (this.isSaving() || this.uploadingField()) {
      return;
    }
    this.isSaving.set(true);
    const draft = this.draft();
    const trimmed = Object.fromEntries(
      Object.entries(draft).map(([key, value]) => [
        key,
        typeof value === 'string' ? value.trim() : value,
      ]),
    ) as unknown as InvitationSettings;
    try {
      if (this.mode() === 'page') {
        const activeEvent = this.data.activeEvent();
        if (!activeEvent) {
          throw new Error('No active event is available to save the program agenda.');
        }
        const eventDetails: NewWeddingEvent = {
          name: activeEvent.name,
          type: activeEvent.type,
          partnerOne: activeEvent.details.partnerOne,
          partnerTwo: activeEvent.details.partnerTwo,
          date: activeEvent.details.date,
          time: activeEvent.time,
          venue: activeEvent.details.venue,
          city: activeEvent.details.city,
          venueAddress: activeEvent.venueAddress,
          mapUrl: activeEvent.mapUrl,
          coverPhotoUrl: activeEvent.coverPhotoUrl,
          rsvpDeadline: activeEvent.details.rsvpDeadline,
          programAgenda: structuredClone(this.agenda()),
        };
        const updated = await this.data.updateEvent(activeEvent.id, eventDetails);
        if (!updated) {
          throw new Error('The active event could not be updated.');
        }
      }

      await this.data.updateInvitation({
        ...trimmed,
        ceremonyTime: trimmed.ceremonyTime || '09:00',
      });
      this.toast.show(
        this.mode() === 'page'
          ? 'Invitation design and program agenda saved'
          : 'Invitation design saved',
      );
      if (this.mode() === 'dialog') {
        this.closed.emit();
      }
    } catch (error) {
      this.toast.show(saveErrorMessage(error), 'danger');
    } finally {
      this.isSaving.set(false);
    }
  }
}

/** Why the design could not be saved, in words the couple can act on. */
function saveErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 413) {
      return 'The invitation is too large to save. Use smaller photos and try again.';
    }
    const message: unknown = error.error?.error;
    if (error.status >= 400 && error.status < 500 && typeof message === 'string' && message) {
      return message;
    }
    return 'Could not save invitation changes.';
  }
  return error instanceof Error ? error.message : 'Could not save invitation changes.';
}

/** Why a design image could not be stored, in words the couple can act on. */
function imageUploadError(name: string, error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 413) {
      return `${name}: this image is too large. Try a smaller copy.`;
    }
    const message: unknown = error.error?.error;
    if (error.status >= 400 && error.status < 500 && typeof message === 'string' && message) {
      return `${name}: ${message}`;
    }
  } else if (error instanceof Error && error.message.startsWith(name)) {
    return error.message;
  }
  return `${name}: could not be uploaded. Please try again.`;
}
