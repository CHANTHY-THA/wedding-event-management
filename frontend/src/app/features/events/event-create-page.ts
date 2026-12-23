import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { LocaleService } from '../../core/locale.service';
import { ToastService } from '../../core/toast.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { NewWeddingEvent } from '../../core/wedding.models';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

type EventDraftField = Exclude<keyof NewWeddingEvent, 'programAgenda'>;

function today(): string {
  const date = new Date();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function emptyDraft(): NewWeddingEvent {
  return {
    name: '',
    type: 'Wedding',
    partnerOne: '',
    partnerTwo: '',
    date: today(),
    time: '',
    venue: '',
    city: '',
    venueAddress: '',
    mapUrl: '',
    coverPhotoUrl: '/images/cover.jpg',
    programAgenda: [],
  };
}

@Component({
  selector: 'app-event-create-page',
  imports: [DatePipe, FormsModule, RouterLink, TranslatePipe],
  templateUrl: './event-create-page.html',
  styleUrl: './event-create-page.scss',
})
export class EventCreatePage {
  private readonly data = inject(WeddingDataService);
  private readonly auth = inject(AuthService);
  private readonly locale = inject(LocaleService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly session = this.auth.session;
  protected readonly language = this.locale.language;
  protected readonly draft = signal<NewWeddingEvent>(emptyDraft());
  protected readonly coverPhotoUrl = signal('/images/cover.jpg');
  protected readonly editingEvent = signal<string | null>(null);
  protected readonly isSaving = signal(false);
  protected readonly isReadingCover = signal(false);

  constructor() {
    const eventId = this.route.snapshot.queryParamMap.get('edit');
    if (eventId) {
      if (!this.data.eventsLoaded()) {
        this.toast.show(
          this.data.eventsError() || 'Could not load events. Please try again.',
          'danger',
        );
        void this.router.navigateByUrl('/events');
        return;
      }
      const event = this.data.events().find((entry) => entry.id === eventId);
      if (!event) {
        this.toast.show('Event not found.', 'danger');
        void this.router.navigateByUrl('/events');
        return;
      }
      this.editingEvent.set(event.id);
      this.coverPhotoUrl.set(event.coverPhotoUrl);
      this.draft.set({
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
        coverPhotoUrl: event.coverPhotoUrl,
        programAgenda: structuredClone(event.programAgenda),
        rsvpDeadline: event.details.rsvpDeadline,
      });
    }
  }

  protected toggleLanguage(): void {
    this.language.set(this.language() === 'en' ? 'km' : 'en');
  }

  protected closeForm(): void {
    void this.router.navigateByUrl('/events');
  }

  protected updateField(field: EventDraftField, event: Event): void {
    const target = event.target;
    if (
      !(target instanceof HTMLInputElement) &&
      !(target instanceof HTMLSelectElement) &&
      !(target instanceof HTMLTextAreaElement)
    ) {
      return;
    }
    this.draft.update((draft) => ({ ...draft, [field]: target.value }));
  }

  protected updateAgendaDate(dayIndex: number, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    this.draft.update((draft) => ({
      ...draft,
      programAgenda: draft.programAgenda.map((day, index) =>
        index === dayIndex ? { ...day, date: target.value } : day,
      ),
    }));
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
    this.draft.update((draft) => ({
      ...draft,
      programAgenda: draft.programAgenda.map((day, index) =>
        index === dayIndex
          ? {
              ...day,
              programs: day.programs.map((program, itemIndex) =>
                itemIndex === programIndex ? { ...program, [field]: target.value } : program,
              ),
            }
          : day,
      ),
    }));
  }

  protected addAgendaDay(): void {
    this.draft.update((draft) => ({
      ...draft,
      programAgenda:
        draft.programAgenda.length >= 30
          ? draft.programAgenda
          : [
              ...draft.programAgenda,
              { date: draft.date || today(), programs: [{ name: '', time: '' }] },
            ],
    }));
  }

  protected removeAgendaDay(dayIndex: number): void {
    this.draft.update((draft) => ({
      ...draft,
      programAgenda: draft.programAgenda.filter((_, index) => index !== dayIndex),
    }));
  }

  protected addAgendaProgram(dayIndex: number): void {
    this.draft.update((draft) => ({
      ...draft,
      programAgenda: draft.programAgenda.map((day, index) =>
        index === dayIndex && day.programs.length < 30
          ? { ...day, programs: [...day.programs, { name: '', time: '' }] }
          : day,
      ),
    }));
  }

  protected async chooseCoverPhoto(event: Event): Promise<void> {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    const file = target.files?.[0];
    if (!file) {
      return;
    }
    if (!/^image\/(?:jpeg|png|webp|gif|avif)$/.test(file.type)) {
      this.toast.show('Choose a PNG, JPG, WebP, GIF, or AVIF image.', 'danger');
      target.value = '';
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      this.toast.show('The image must be smaller than 10 MB.', 'danger');
      target.value = '';
      return;
    }

    this.isReadingCover.set(true);
    try {
      const coverPhotoUrl = await this.readCoverPhoto(file);
      this.coverPhotoUrl.set(coverPhotoUrl);
      this.draft.update((draft) => ({ ...draft, coverPhotoUrl }));
    } catch {
      this.toast.show('Could not read the cover photo. Please try another image.', 'danger');
    } finally {
      this.isReadingCover.set(false);
      target.value = '';
    }
  }

  protected removeCoverPhoto(): void {
    this.coverPhotoUrl.set('');
    this.draft.update((draft) => ({ ...draft, coverPhotoUrl: '' }));
  }

  private readCoverPhoto(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the cover photo.'));
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Could not read the cover photo.'));
        }
      };
      reader.readAsDataURL(file);
    });
  }

  protected async submit(): Promise<void> {
    if (this.isSaving() || this.isReadingCover()) {
      return;
    }
    this.isSaving.set(true);
    const editingEventId = this.editingEvent();
    try {
      if (editingEventId) {
        if (!await this.data.updateEvent(editingEventId, this.draft())) {
          this.toast.show('Event not found.', 'danger');
          return;
        }
        this.toast.show('Event updated');
        await this.router.navigateByUrl('/events');
      } else {
        const event = await this.data.createEvent(this.draft());
        this.toast.show('Event created');
        await this.router.navigateByUrl(this.auth.eventPath(event.id));
      }
    } catch {
      this.toast.show(
        editingEventId
          ? 'Could not update the event. Please try again.'
          : 'Could not create the event. Please try again.',
        'danger',
      );
    } finally {
      this.isSaving.set(false);
    }
  }
}
