import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ToastService } from '../../core/toast.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { InvitationSettings, NewWeddingEvent, ProgramAgendaDay } from '../../core/wedding.models';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { checkPhotoFiles } from '../../shared/utils/photos';

type SelectField = 'titleFont' | 'galleryLayout';
type BooleanField = 'autoPlayMusic' | 'textShadow' | 'fallingRoses' | 'showNamesOnCover';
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

const ACCEPTED_AUDIO_TYPES = ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/ogg', 'audio/wav'];
const MAX_AUDIO_BYTES = 15_000_000;

/** Edit everything shown on the guest invitation card. */
@Component({
  selector: 'app-invitation-design-dialog',
  imports: [FormsModule, NgTemplateOutlet, RouterLink, TranslatePipe],
  templateUrl: './invitation-design-dialog.html',
  styleUrl: './invitation-design-dialog.scss',
})
export class InvitationDesignDialog {
  private readonly data = inject(WeddingDataService);
  private readonly toast = inject(ToastService);

  readonly closed = output<void>();
  readonly mode = input<'dialog' | 'page'>('dialog');

  protected readonly draft = linkedSignal<InvitationSettings>(() => ({
    ...this.data.invitation(),
  }));
  protected readonly agenda = linkedSignal<ProgramAgendaDay[]>(() =>
    structuredClone(this.data.activeEvent()?.programAgenda ?? []),
  );
  protected readonly isSaving = signal(false);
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

  protected chooseImage(field: ImageField, event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || !input.files?.length) {
      return;
    }
    const { accepted, errors } = checkPhotoFiles(Array.from(input.files), 1);
    input.value = '';
    this.uploadError.set(errors.join(' '));
    if (accepted.length) {
      this.draft.update((draft) => ({ ...draft, [field]: URL.createObjectURL(accepted[0]) }));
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
    if (this.isSaving()) {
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
      this.toast.show(
        error instanceof Error ? error.message : 'Could not save invitation changes.',
        'danger',
      );
    } finally {
      this.isSaving.set(false);
    }
  }
}
