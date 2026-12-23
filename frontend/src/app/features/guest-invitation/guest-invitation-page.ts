import { DatePipe, DOCUMENT, NgTemplateOutlet, isPlatformBrowser } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, firstValueFrom, of, tap } from 'rxjs';
import { FREE_TEMPLATE_ID, isTemplateId } from '../../core/invitation-templates';
import { loadInvitationFonts } from '../../core/fonts';
import { LocaleService } from '../../core/locale.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { SEED_INVITATION, SEED_PHOTOS } from '../../core/wedding-seed-data';
import { Currency, GuestRsvp, PublicInvitation, ScheduleDay } from '../../core/wedding.models';
import { LanguageToggle } from '../../shared/language-toggle/language-toggle';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { LightboxPhoto, PhotoLightbox } from '../../shared/photo-lightbox/photo-lightbox';
import { QrCode } from '../../shared/qr-code/qr-code';
import { colorName } from '../../shared/utils/color-names';
import {
  englishTime,
  khmerClockTime,
  khmerDate,
  khmerMonth,
  khmerShortTime,
  khmerTime,
  khmerWeekday,
  toKhmerDigits,
} from '../../shared/utils/khmer-date';
import { DomSanitizer, Title } from '@angular/platform-browser';

interface Petal {
  left: number;
  delay: number;
  duration: number;
  size: number;
  drift: number;
}

/** Spread-out but fixed petal positions, so server and browser render the same markup. */
const PETALS: Petal[] = Array.from({ length: 18 }, (_, index) => ({
  left: (index * 37) % 100,
  delay: (index * 1.7) % 12,
  duration: 11 + ((index * 5) % 9),
  size: 9 + ((index * 7) % 9),
  drift: ((index % 5) - 2) * 30,
}));

/** Photos shown before the guest taps "Show all photos". */
const ALBUM_PREVIEW_COUNT = 6;

const CALENDAR_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CALENDAR_WEEKDAYS_KM = ['អា', 'ច', 'អ', 'ពុ', 'ព្រ', 'សុ', 'ស'];
const CALENDAR_MONTHS_KM = [
  'មករា',
  'កុម្ភៈ',
  'មីនា',
  'មេសា',
  'ឧសភា',
  'មិថុនា',
  'កក្កដា',
  'សីហា',
  'កញ្ញា',
  'តុលា',
  'វិច្ឆិកា',
  'ធ្នូ',
];

/** "2026-12-25T02:00:00.000Z" -> "20261225T020000Z", the format calendars expect. */
const toCalendarStamp = (ms: number): string =>
  new Date(ms)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

/** Escapes text for an .ics file. */
const icsEscape = (text: string): string =>
  text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** How long the calendar entry lasts. Change this to match your programme. */
const CALENDAR_DURATION_HOURS = 4;

/** Longest wish a guest can leave. */
const WISH_MAX_LENGTH = 500;

/** The live button shows from 30 minutes before the ceremony until this many hours after it starts. */
const LIVE_WINDOW_HOURS = 8;

/** Only web links or site paths can become buttons; anything else is dropped. */
/**
 * The "lat,lng" in a Google Maps link (…/@11.05,103.2,15z, ?q=11.05,103.2 or !3d11.05!4d103.2),
 * or '' when the link has none (such as a maps.app.goo.gl short link).
 */
export const mapCoordinates = (url: string | undefined): string => {
  let text = url ?? '';
  try {
    text = decodeURIComponent(text);
  } catch {
    // A stray % in the link: read it as typed.
  }
  const pin = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  const pair =
    pin ??
    text.match(/(?:@|[?&](?:q|query|ll)=)(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)/);
  return pair ? `${pair[1]},${pair[2]}` : '';
};

const safeLink = (url: string | undefined): string => {
  const value = (url ?? '').trim();
  return /^(https?:\/\/|\/(?!\/))/i.test(value) ? value : '';
};

/** How long the free design waits, with no touch or movement, before hiding its controls. */
const CONTROLS_IDLE_MS = 3000;

/** Public, token-addressed invitation and RSVP form (`/invite/:token`). */

@Component({
  selector: 'app-guest-invitation-page',
  imports: [
    TranslatePipe,
    DatePipe,
    FormsModule,
    LanguageToggle,
    NgTemplateOutlet,
    PhotoLightbox,
    QrCode,
  ],
  templateUrl: './guest-invitation-page.html',
})
export class GuestInvitationPage {
  private readonly wedding = inject(WeddingDataService);
  private readonly locale = inject(LocaleService);
  private readonly http = inject(HttpClient);
  private readonly document = inject(DOCUMENT);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly titleService = inject(Title);
  private readonly sanitizer = inject(DomSanitizer);

  private readonly route = inject(ActivatedRoute);

  protected readonly token = this.route.snapshot.paramMap.get('token') ?? '';
  protected readonly invitationLoading = signal(true);
  protected readonly invitationLoadError = signal('');
  private readonly invitationData = toSignal(
    this.http
      .get<PublicInvitation>(`/api/public/invitations/${encodeURIComponent(this.token)}`)
      .pipe(
        tap(() => this.invitationLoading.set(false)),
        catchError((error: unknown) => {
          this.invitationLoading.set(false);
          this.invitationLoadError.set(
            error instanceof HttpErrorResponse && error.status === 404
              ? 'Invitation not found'
              : 'Could not load invitation. Please try again.',
          );
          return of(null);
        }),
      ),
    { initialValue: null },
  );
  private readonly chosenTemplate = computed(() => {
    const templateId = this.invitationData()?.templateId;
    return templateId && isTemplateId(templateId) ? templateId : FREE_TEMPLATE_ID;
  });
  /** `?template=<id>` previews a design from the template store; otherwise the couple's chosen one. */
  private readonly previewTemplate = this.route.snapshot.queryParamMap.get('template');
  protected readonly template = computed(() =>
    isTemplateId(this.previewTemplate) ? this.previewTemplate : this.chosenTemplate(),
  );
  /**
   * `?thumb=1`: drawn as a small card in the template catalogue. It starts opened, so the card
   * shows the template's own cover, and has no "Preview" ribbon or music button.
   */
  protected readonly isThumbnail = this.route.snapshot.queryParamMap.get('thumb') === '1';
  /** Previewing a design guests do not see; marked so the link is not shared by mistake. */
  protected readonly isPreview = computed(
    () =>
      !this.isThumbnail &&
      isTemplateId(this.previewTemplate) &&
      this.previewTemplate !== this.chosenTemplate(),
  );
  protected readonly guest = computed(() => this.invitationData()?.guest ?? null);
  /**
   * The free design ("Split photo & paper"): a full-photo cover in gold Khmer lettering, then
   * one scrolling sheet on a fixed cream stage with its own sections and a bottom menu.
   */
  protected readonly isSplit = computed(() => this.template() === 'split');
  protected get details() {
    return this.invitationData()?.event?.details ?? this.wedding.details;
  }
  protected readonly settings = computed(() => {
    const invitation = this.invitationData();
    const saved = invitation?.settings ?? {};
    const event = invitation?.event;
    return {
      ...structuredClone(SEED_INVITATION),
      nameOne: saved.nameOne ?? event?.details.partnerOne ?? SEED_INVITATION.nameOne,
      nameTwo: saved.nameTwo ?? event?.details.partnerTwo ?? SEED_INVITATION.nameTwo,
      coverPhotoUrl: saved.coverPhotoUrl ?? event?.coverPhotoUrl ?? SEED_INVITATION.coverPhotoUrl,
      ceremonyTime: saved.ceremonyTime ?? event?.time ?? SEED_INVITATION.ceremonyTime,
      venueAddress: saved.venueAddress ?? event?.venueAddress ?? SEED_INVITATION.venueAddress,
      mapUrl: saved.mapUrl ?? event?.mapUrl ?? SEED_INVITATION.mapUrl,
      ...saved,
      dressCodeColors: [...(saved.dressCodeColors ?? SEED_INVITATION.dressCodeColors)],
    };
  });
  protected readonly scheduleDays = computed<ScheduleDay[]>(() => {
    const invitation = this.invitationData();
    const venue = invitation?.event?.details.venue ?? '';
    return (invitation?.event?.programAgenda ?? []).map((day, dayIndex) => ({
      date: day.date,
      items: day.programs.map((program, programIndex) => ({
        id: dayIndex * 100 + programIndex,
        title: program.name,
        time: program.time,
        endTime: '',
        location: venue,
        type: '',
        responsible: '',
        vendorIds: [],
        date: day.date,
      })),
    }));
  });
  /**
   * The couple's own album, from the server (never the signed-in visitor's local data). Until
   * they upload photos, the sample photos are shown; nothing is shown while still loading.
   */
  protected readonly photos = computed(() => {
    const invitation = this.invitationData();
    if (!invitation) {
      return [];
    }
    return invitation.photos?.length ? invitation.photos : SEED_PHOTOS;
  });
  protected readonly meals = this.wedding.meals;
  protected readonly petals = PETALS;
  protected readonly isKhmer = computed(() => this.locale.language() === 'km');
  protected readonly nameOne = computed(() =>
    this.isKhmer()
      ? this.settings().nameOne
      : this.settings().nameOneEnglish || this.details.partnerOne,
  );
  protected readonly nameTwo = computed(() =>
    this.isKhmer()
      ? this.settings().nameTwo
      : this.settings().nameTwoEnglish || this.details.partnerTwo,
  );

  /** The cover file that failed to load (not added yet); the first gallery photo is used instead. */
  private readonly failedCoverUrl = signal('');
  protected readonly coverPhoto = computed(() => {
    const cover = this.settings().coverPhotoUrl;
    return (cover && cover !== this.failedCoverUrl() ? cover : '') || this.photos()[0]?.url || '';
  });
  private readonly failedBackgroundUrl = signal('');
  protected readonly backgroundImageUrl = computed(() => {
    const url = this.settings().backgroundImageUrl;
    return url && url !== this.failedBackgroundUrl() ? url : '';
  });
  private readonly failedLocationImageUrl = signal('');
  protected readonly locationImageUrl = computed(() => {
    const url = this.settings().locationImageUrl;
    return url && url !== this.failedLocationImageUrl() ? url : '';
  });
  /** A second photo for the event card, so it differs from the cover where possible. */
  protected readonly eventPhoto = computed(() => this.photos()[1]?.url || this.coverPhoto());
  protected readonly dateText = computed(() =>
    this.isKhmer() ? khmerDate(this.details.date) : '',
  );
  protected readonly timeText = computed(() =>
    this.isKhmer()
      ? khmerTime(this.settings().ceremonyTime)
      : englishTime(this.settings().ceremonyTime),
  );
  /**
   * The free design's cover in Khmer, when the couple set a lunar date: the lunar date, then
   * "ត្រូវនឹងថ្ងៃទី៨ ខែមករា ឆ្នាំ២០២៨ វេលាម៉ោង ៥:០០ ល្ងាច". Otherwise null (the usual date and time).
   */
  protected readonly coverDateLines = computed(() => {
    const lunar = this.settings().lunarDate?.trim();
    if (!this.isSplit() || !this.isKhmer() || !lunar) {
      return null;
    }
    const [year, month, day] = this.details.date.split('-').map(Number);
    const solar = `ត្រូវនឹងថ្ងៃទី${toKhmerDigits(day)} ខែ${khmerMonth(month)} ឆ្នាំ${toKhmerDigits(year)}`;
    return [lunar, `${solar} វេលា${khmerClockTime(this.settings().ceremonyTime)}`];
  });
  /** "24 . 10 . 2026 | 9:00 AM", the numeric line under the date (Western digits, as printed cards do). */
  protected readonly numericDate = computed(() => {
    const [year, month, day] = this.details.date.split('-');
    return `${day} . ${month} . ${year} | ${englishTime(this.settings().ceremonyTime)}`;
  });
  /** The free design's date card: the month, then weekday · day · time, then the year. */
  protected readonly dateCard = computed(() => {
    const date = this.details.date;
    const [year, month, day] = date.split('-').map(Number);
    if (this.isKhmer()) {
      return {
        month: `ខែ${khmerMonth(month)}`,
        weekday: `ថ្ងៃ${khmerWeekday(date)}`,
        day: toKhmerDigits(day),
        time: khmerShortTime(this.settings().ceremonyTime),
        year: toKhmerDigits(year),
      };
    }
    const at = new Date(`${date}T12:00:00Z`);
    const format = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(at);
    return {
      month: format({ month: 'long' }),
      weekday: format({ weekday: 'long' }),
      day: String(day),
      time: englishTime(this.settings().ceremonyTime),
      year: String(year),
    };
  });
  /** "ថ្ងៃសៅរ៍ ទី១៤ ខែកុម្ភៈ ឆ្នាំ២០២៦ វេលាម៉ោង ៥ : ០០ ពេលល្ងាច", or the English equivalent. */
  protected readonly dateTimeLine = computed(() =>
    this.isKhmer()
      ? `${this.dateText()} វេលា${this.timeText()}`
      : `${this.agendaDay(this.details.date)}, ${this.timeText()}`,
  );
  /** A Google map of the venue, embedded without an API key (left out of catalogue previews). */
  protected readonly mapEmbedUrl = computed(() => {
    // A map link with coordinates puts the pin on the exact spot; otherwise search the address.
    const place =
      mapCoordinates(this.settings().mapUrl) ||
      (this.settings().venueAddress || this.details.venue || '').trim();
    if (!place || this.isThumbnail) {
      return null;
    }
    return this.sanitizer.bypassSecurityTrustResourceUrl(
      `https://www.google.com/maps?q=${encodeURIComponent(place)}&z=15&output=embed`,
    );
  });
  /** The couple's map link, or a Google Maps search for the venue. */
  protected readonly mapLink = computed(() => {
    const place = (this.settings().venueAddress || this.details.venue || '').trim();
    return (
      safeLink(this.settings().mapUrl) ||
      (place ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}` : '')
    );
  });
  /** The free design's bottom menu: each item scrolls to its section. */
  protected readonly splitNav = computed(() => [
    { id: 'invitation-home', label: 'Home', icon: 'home' },
    { id: 'welcome-title', label: 'Wedding date', icon: 'calendar' },
    { id: 'location-title', label: 'Venue', icon: 'pin' },
    ...(this.photos().length
      ? [{ id: 'story-title', label: 'Our wedding album', icon: 'camera' }]
      : []),
    ...(this.activeGift() ? [{ id: 'gift-title', label: 'Wedding gift', icon: 'qr' }] : []),
    { id: 'rsvp-title', label: 'Will you join us?', icon: 'chat' },
  ]);
  /** The menu item of the section in view. */
  protected readonly activeSection = signal('invitation-home');

  protected readonly weddingCalendar = computed(() => {
    const [year, month, weddingDay] = this.details.date.split('-').map(Number);
    const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const weekCount = Math.ceil((firstWeekday + daysInMonth) / 7);
    const title = this.isKhmer()
      ? `ខែ${CALENDAR_MONTHS_KM[month - 1]} ${toKhmerDigits(year)}`
      : new Intl.DateTimeFormat('en-US', {
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }).format(new Date(Date.UTC(year, month - 1, 1)));

    return {
      title,
      weekdays: this.isKhmer() ? CALENDAR_WEEKDAYS_KM : CALENDAR_WEEKDAYS,
      days: Array.from({ length: weekCount * 7 }, (_, index) => {
        const day = index - firstWeekday + 1;
        return day < 1 || day > daysInMonth
          ? null
          : {
              label: this.isKhmer() ? toKhmerDigits(day) : String(day),
              selected: day === weddingDay,
            };
      }),
    };
  });

  private readonly now = signal(Date.now());
  private readonly countdownTarget = computed(() =>
    new Date(`${this.details.date}T${this.settings().ceremonyTime}:00+07:00`).getTime(),
  );

  /** Days, hours, minutes and seconds until the ceremony starts (zeros once it has begun). */
  protected readonly countdown = computed(() => {
    // ✏️ EDIT 2: uses countdownTarget() instead of building a local-time Date.
    //            The NaN guard avoids showing "NaN" if the date or time is missing or invalid.
    const target = this.countdownTarget();
    let seconds = Number.isNaN(target) ? 0 : Math.max(0, Math.floor((target - this.now()) / 1000));
    const days = Math.floor(seconds / 86_400);
    seconds -= days * 86_400;
    const parts = [
      { value: days, label: 'Days' },
      { value: Math.floor(seconds / 3600), label: 'Hours' },
      { value: Math.floor((seconds % 3600) / 60), label: 'Minutes' },
      { value: seconds % 60, label: 'Seconds' },
    ];
    // ✏️ EDIT 3: Khmer digits when the page is in Khmer, Western digits otherwise.
    return parts.map((part) => {
      const text = String(part.value).padStart(2, '0');
      return {
        ...part,
        text: this.isKhmer() ? text.replace(/\d/g, (digit) => '០១២៣៤៥៦៧៨៩'[+digit]) : text,
      };
    });
  });

  /** ✏️ EDIT 4: true once the ceremony start time has passed. Replaces the earlier
   *  "every value is zero" version, which only matched the exact final second. */
  protected readonly isCountdownFinished = computed(() => {
    const target = this.countdownTarget();
    return !Number.isNaN(target) && this.now() >= target;
  });

  /** True once the RSVP deadline day has ended (Cambodia time). */
  protected readonly isRsvpClosed = computed(() => {
    const deadline = this.details.rsvpDeadline;
    return !!deadline && this.now() > new Date(`${deadline}T23:59:59+07:00`).getTime();
  });

  /** Khmer text first for Khmer readers, English first otherwise; falls back to the other. */
  private pickByLanguage(khmer: string, english: string): string {
    return (this.isKhmer() ? khmer || english : english || khmer) || '';
  }

  // Features 1 and 9: directions, travel info and a call button
  protected readonly directionsText = computed(() =>
    this.pickByLanguage(this.settings().directionsKhmer, this.settings().directionsEnglish),
  );
  protected readonly travelText = computed(() =>
    this.pickByLanguage(this.settings().travelInfoKhmer, this.settings().travelInfoEnglish),
  );
  protected readonly phoneHref = computed(() => {
    const phone = this.settings().contactPhone.replace(/[^\d+]/g, '');
    return phone ? `tel:${phone}` : '';
  });
  /** Free design's thank-you: the couple's own message in the guest's language. */
  protected readonly thanksMessage = computed(() =>
    this.isKhmer() ? this.settings().thankYouMessage : this.settings().thankYouMessageEnglish,
  );
  /** True when that message already apologises, so the built-in apology is not said twice. */
  protected readonly thanksMessageApologises = computed(() =>
    /អភ័យទោស|ខន្តី|forgive|apolog/i.test(this.thanksMessage()),
  );

  /** Free design: with no directions, the card only offers the call button, so say that. */
  protected readonly gettingThereTitle = computed(() =>
    this.isSplit() && !this.directionsText() && !this.travelText()
      ? 'Contact the couple'
      : 'Getting there',
  );
  protected dressColorName(color: string): string {
    return colorName(color, this.isKhmer() ? 'km' : 'en');
  }
  protected readonly hasGettingThere = computed(
    () => !!(this.directionsText() || this.travelText() || this.phoneHref()),
  );

  // Feature 5: the live button only appears around the ceremony
  protected readonly isLiveWindow = computed(() => {
    const start = this.countdownTarget();
    if (Number.isNaN(start)) {
      return false;
    }
    const now = this.now();
    return now >= start - 30 * 60_000 && now <= start + LIVE_WINDOW_HOURS * 3_600_000;
  });
  protected readonly liveUrl = computed(() =>
    this.isLiveWindow() ? safeLink(this.settings().liveStreamUrl) : '',
  );

  // Feature 6: links shown after the wedding
  protected readonly videoUrl = computed(() => safeLink(this.settings().videoUrl));
  protected readonly sharePhotosUrl = computed(() => safeLink(this.settings().sharePhotosUrl));

  /** Event data for calendar apps. Uses English names so the entry reads the same for everyone. */
  private readonly calendarEvent = computed(() => {
    const startMs = this.countdownTarget();
    if (Number.isNaN(startMs)) {
      return null;
    }
    const { nameOneEnglish, nameTwoEnglish, venueAddress, mapUrl } = this.settings();
    return {
      title: `${nameOneEnglish || this.details.partnerOne} & ${nameTwoEnglish || this.details.partnerTwo} – Wedding`,
      start: toCalendarStamp(startMs),
      end: toCalendarStamp(startMs + CALENDAR_DURATION_HOURS * 3_600_000),
      location: [this.details.venue, venueAddress].filter(Boolean).join(', '),
      description: mapUrl ? `Venue location: ${mapUrl}` : '',
    };
  });

  protected readonly googleCalendarUrl = computed(() => {
    const event = this.calendarEvent();
    if (!event) {
      return '';
    }
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: event.title,
      dates: `${event.start}/${event.end}`,
      details: event.description,
      location: event.location,
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  });

  /** The tab the guest picked; until then the free design opens on USD, the others on riel. */
  protected readonly giftCurrency = signal<Currency | null>(null);
  /** QR image URLs that failed to load (file not added yet); their tabs are hidden. */
  private readonly failedGiftUrls = signal<ReadonlySet<string>>(new Set());
  /** QR images to check up front, so a missing file never shows as a broken image. */
  protected readonly giftQrUrls = computed(() =>
    [this.settings().giftQrKhr, this.settings().giftQrUsd].filter(Boolean),
  );
  protected readonly giftOptions = computed(() => {
    const { giftQrKhr, giftQrUsd } = this.settings();
    const failed = this.failedGiftUrls();
    return [
      { currency: 'KHR' as Currency, url: giftQrKhr, label: 'Riel', symbol: '៛' },
      { currency: 'USD' as Currency, url: giftQrUsd, label: 'Dollar', symbol: '$' },
    ].filter((option) => option.url && !failed.has(option.url));
  });
  /** The chosen tab, or the first one that has a QR image. */
  protected readonly activeGift = computed(
    () =>
      this.giftOptions().find(
        (option) => option.currency === (this.giftCurrency() ?? (this.isSplit() ? 'USD' : 'KHR')),
      ) ??
      this.giftOptions()[0] ??
      null,
  );
  protected readonly hasGiftQr = computed(() => this.giftOptions().length > 0);
  protected readonly hasSocialLinks = computed(() => {
    const { telegramUrl, facebookUrl, tiktokUrl } = this.settings();
    return !!(telegramUrl || facebookUrl || tiktokUrl);
  });

  private readonly music = viewChild<ElementRef<HTMLAudioElement>>('music');
  protected readonly isPlaying = signal(false);
  /** The music URL that failed to load (missing file, bad format); a new URL is tried again. */
  private readonly failedMusicUrl = signal('');
  protected readonly hasMusic = computed(() => {
    const url = this.settings().musicUrl;
    return !!url && url !== this.failedMusicUrl();
  });
  /** The opening screen; tapping it counts as the user gesture browsers need before playing sound. */
  protected readonly isOpened = signal(this.isThumbnail);
  protected readonly showScrollToTop = signal(false);

  protected readonly lightboxIndex = signal<number | null>(null);
  protected readonly lightboxPhotos = computed<LightboxPhoto[]>(() =>
    this.photos().map((photo, index) => ({ url: photo.url, alt: `Wedding photo ${index + 1}` })),
  );

  protected readonly showAllPhotos = signal(false);
  protected readonly visiblePhotos = computed(() =>
    this.showAllPhotos() ? this.photos() : this.photos().slice(0, ALBUM_PREVIEW_COUNT),
  );
  protected readonly hasHiddenPhotos = computed(
    () => !this.showAllPhotos() && this.photos().length > ALBUM_PREVIEW_COUNT,
  );

  protected readonly attendeeOptions = computed(() =>
    Array.from({ length: this.guest()?.partySize ?? 0 }, (_, index) => index + 1),
  );
  protected readonly attendees = signal(1);
  protected readonly mealChoice = signal(this.meals[0].name);
  protected readonly submitted = signal(false);
  /** The free design asks for the answer first, then sends it with one button. */
  protected readonly rsvpChoice = signal<GuestRsvp['status'] | null>(null);
  protected readonly repliedStatus = signal<GuestRsvp['status'] | null>(null);
  protected readonly error = signal('');
  protected readonly submitting = signal(false);
  protected readonly wishMaxLength = WISH_MAX_LENGTH;
  protected readonly wish = signal('');
  /** Photos wider than tall; they span the full gallery row instead of sharing it. */
  protected readonly landscapeIds = signal<ReadonlySet<number>>(new Set());

  constructor() {
    effect(() => {
      const label = this.isKhmer() ? 'មង្គលការ' : 'Wedding Invitation';
      this.titleService.setTitle(`${this.nameOne()} & ${this.nameTwo()} – ${label}`);
    });

    effect(() => {
      const guest = this.guest();
      if (guest) {
        this.attendees.set(guest.rsvp === 'Confirmed' ? guest.attendingCount : guest.partySize);
        if (guest.mealChoice) {
          this.mealChoice.set(guest.mealChoice);
        }
        this.wish.set(guest.wish ?? '');
        if (guest.rsvp === 'Confirmed' || guest.rsvp === 'Declined') {
          this.repliedStatus.set(guest.rsvp);
          this.submitted.set(true);
        }
      }
    });
    loadInvitationFonts(this.document);
    this.applyGuestLanguage();
    if (this.isBrowser) {
      const timer = setInterval(() => this.now.set(Date.now()), 1000);
      inject(DestroyRef).onDestroy(() => clearInterval(timer));
    }
    this.onWindowScroll();
    if (this.isBrowser) {
      // Start the idle timer once the free design is known (the template loads with the data).
      effect(() => {
        if (this.isSplit()) {
          untracked(() => this.onActivity());
        }
      });
      inject(DestroyRef).onDestroy(() => clearTimeout(this.idleTimer));
    }
  }

  /** The free design's controls fade out after a few quiet seconds, for a clean view. */
  protected readonly controlsIdle = signal(false);
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private lastActivity = 0;

  /** Mouse moves fire constantly: they restart the timer at most a few times a second. */
  @HostListener('window:pointermove')
  protected onPointerMove(): void {
    if (this.controlsIdle() || Date.now() - this.lastActivity >= 200) {
      this.onActivity();
    }
  }

  /** Any touch, scroll or key brings the controls back and restarts the timer. */
  @HostListener('window:pointerdown')
  @HostListener('window:keydown')
  @HostListener('window:wheel')
  protected onActivity(): void {
    if (!this.isBrowser || !this.isSplit() || this.isThumbnail) {
      return;
    }
    if (this.controlsIdle()) {
      this.controlsIdle.set(false);
    }
    this.lastActivity = Date.now();
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.controlsIdle.set(true), CONTROLS_IDLE_MS);
  }

  /**
   * Opens the invitation in the language the couple chose for this guest. The visitor can
   * still switch; if they don't, their own language comes back when they leave the page
   * (so a planner previewing a guest's link keeps their app language).
   */
  private applyGuestLanguage(): void {
    const previous = this.locale.language();
    let applied: 'en' | 'km' | null = null;
    effect(() => {
      const language = this.guest()?.language;
      if (applied === null && (language === 'en' || language === 'km')) {
        applied = language;
        untracked(() => this.locale.language.set(language));
      }
    });
    inject(DestroyRef).onDestroy(() => {
      if (applied !== null && this.locale.language() === applied) {
        this.locale.language.set(previous);
      }
    });
  }

  @HostListener('window:scroll')
  protected onWindowScroll(): void {
    this.onActivity();
    this.showScrollToTop.set(this.isBrowser && (this.document.defaultView?.scrollY ?? 0) > 400);
    if (this.isSplit() && this.isBrowser) {
      // The last section whose heading has passed the upper part of the screen.
      const line = (this.document.defaultView?.innerHeight ?? 800) * 0.45;
      let active = 'invitation-home';
      for (const item of this.splitNav()) {
        const top = this.document.getElementById(item.id)?.getBoundingClientRect().top;
        if (top !== undefined && top < line) {
          active = item.id;
        }
      }
      this.activeSection.set(active);
    }
  }

  protected scrollToSection(id: string): void {
    if (id === 'invitation-home') {
      this.scrollToTop();
      return;
    }
    this.document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /** "ថ្ងៃសៅរ៍ ទី១៤ ខែកុម្ភៈ ឆ្នាំ២០២៦", or "Saturday, 14 February 2026". */
  /** "ថ្ងៃសៅរ៍ ទី៨ ខែមករា ឆ្នាំ២០២៨" (the day without a leading zero), for the free design's agenda. */
  protected splitAgendaDay(date: string): string {
    if (!this.isKhmer()) {
      return this.agendaDay(date);
    }
    const [year, month, day] = date.split('-').map(Number);
    return `ថ្ងៃ${khmerWeekday(date)} ទី${toKhmerDigits(day)} ខែ${khmerMonth(month)} ឆ្នាំ${toKhmerDigits(year)}`;
  }

  /** The RSVP deadline: "ទី១៥ ខែធ្នូ ឆ្នាំ២០២៧" in Khmer, or "15 December 2027". */
  protected replyByDate(date: string): string {
    const [year, month, day] = date.split('-').map(Number);
    if (this.isKhmer()) {
      return `ទី${toKhmerDigits(day)} ខែ${khmerMonth(month)} ឆ្នាំ${toKhmerDigits(year)}`;
    }
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(Date.UTC(year, month - 1, day));
  }

  protected agendaDay(date: string): string {
    if (this.isKhmer()) {
      return khmerDate(date);
    }
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${date}T12:00:00Z`));
  }

  /** "វេលាម៉ោង ៤ : ០០ ពេលព្រឹក", or "4:00 AM". */
  protected agendaTime(time: string): string {
    if (!/^\d{1,2}:\d{2}/.test(time)) {
      return time;
    }
    if (!this.isKhmer()) {
      return englishTime(time);
    }
    // The free design writes times as on its cover: "វេលាម៉ោង ៥:០០ ល្ងាច".
    return `វេលា${this.isSplit() ? khmerClockTime(time) : khmerTime(time)}`;
  }

  protected scrollToTop(): void {
    this.document.defaultView?.scrollTo({ top: 0, behavior: 'smooth' });
  }

  protected reload(): void {
    this.document.location.reload();
  }

  /** Reveals the card and starts the music in the same tap, which browsers allow. */
  protected openInvitation(): void {
    if (this.isOpened()) {
      return;
    }
    this.isOpened.set(true);
    if (this.template() === 'watercolor' && this.isBrowser) {
      requestAnimationFrame(() =>
        this.document.getElementById('welcome-title')?.scrollIntoView({ behavior: 'smooth' }),
      );
    }
    if (this.hasMusic() && this.settings().autoPlayMusic) {
      void this.playMusic();
    }
  }

  protected toggleMusic(): void {
    const audio = this.music()?.nativeElement;
    if (!audio) {
      return;
    }
    if (audio.paused) {
      void this.playMusic();
    } else {
      audio.pause();
      this.isPlaying.set(false);
    }
  }

  protected onMusicError(): void {
    this.failedMusicUrl.set(this.settings().musicUrl);
    this.isPlaying.set(false);
  }

  private async playMusic(): Promise<void> {
    const audio = this.music()?.nativeElement;
    if (!audio) {
      return;
    }
    try {
      await audio.play();
      this.isPlaying.set(true);
    } catch {
      // Blocked or unplayable: the play button stays available for another try.
      this.isPlaying.set(false);
    }
  }

  protected onCoverError(url: string): void {
    this.failedCoverUrl.set(url);
  }

  protected onBackgroundImageError(url: string): void {
    this.failedBackgroundUrl.set(url);
  }

  protected onLocationImageError(url: string): void {
    this.failedLocationImageUrl.set(url);
  }

  protected onGiftQrError(url: string): void {
    this.failedGiftUrls.update((urls) => new Set(urls).add(url));
  }

  protected async downloadGiftQr(): Promise<void> {
    const gift = this.activeGift();
    if (!gift) {
      return;
    }
    try {
      const blob = await (await fetch(gift.url)).blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = this.document.createElement('a');
      link.href = objectUrl;
      link.download = `wedding-gift-qr-${gift.currency.toLowerCase()}.png`;
      link.click();
      URL.revokeObjectURL(objectUrl);
    } catch {
      window.open(gift.url, '_blank', 'noopener');
    }
  }

  protected downloadIcs(): void {
    const event = this.calendarEvent();
    if (!event) {
      return;
    }
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Wedding Invitation//EN',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:${this.token}@wedding-invitation`,
      `DTSTAMP:${toCalendarStamp(Date.now())}`,
      `DTSTART:${event.start}`,
      `DTEND:${event.end}`,
      `SUMMARY:${icsEscape(event.title)}`,
      `LOCATION:${icsEscape(event.location)}`,
      `DESCRIPTION:${icsEscape(event.description)}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const link = this.document.createElement('a');
    link.href = objectUrl;
    link.download = 'wedding-invitation.ics';
    link.click();
    URL.revokeObjectURL(objectUrl);
  }

  /** One more or one fewer guest, kept between 1 and the number invited. */
  protected changeAttendees(step: number): void {
    const invited = this.guest()?.partySize ?? 1;
    this.attendees.update((count) => Math.min(invited, Math.max(1, count + step)));
  }

  protected async respond(status: GuestRsvp['status']): Promise<void> {
    const guest = this.guest();
    if (!guest || this.submitting()) {
      return;
    }

    const attending = status === 'Confirmed';
    // The free design does not ask for a meal.
    const askMeal = this.settings().askMealPreference && !this.isSplit();
    const response: GuestRsvp = {
      status,
      attendees: attending ? Number(this.attendees()) : 0,
      mealChoice: attending && askMeal ? this.mealChoice() : '',
      wish: this.wish().trim().slice(0, WISH_MAX_LENGTH),
    };
    if (
      attending &&
      (!Number.isInteger(response.attendees) ||
        response.attendees < 1 ||
        response.attendees > guest.partySize)
    ) {
      this.error.set('Choose an attending guest count within your invitation limit.');
      return;
    }

    this.submitting.set(true);
    try {
      await firstValueFrom(
        this.http.post<void>(
          `/api/public/invitations/${encodeURIComponent(this.token)}/rsvp`,
          response,
        ),
      );
      this.error.set('');
      this.submitted.set(true);
      this.repliedStatus.set(status);
    } catch (error) {
      const code = error instanceof HttpErrorResponse ? error.status : 0;
      this.error.set(
        code === 403
          ? 'RSVP is now closed. Please contact the couple.'
          : code === 429
            ? 'Too many attempts. Please wait a minute and try again.'
            : 'Could not save your response. Please try again.',
      );
    } finally {
      this.submitting.set(false);
    }
  }

  protected detectOrientation(photoId: number, event: Event): void {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.naturalWidth) {
      return;
    }
    const isLandscape = image.naturalWidth > image.naturalHeight;
    if (isLandscape !== this.landscapeIds().has(photoId)) {
      this.landscapeIds.update((ids) => {
        const next = new Set(ids);
        if (isLandscape) {
          next.add(photoId);
        } else {
          next.delete(photoId);
        }
        return next;
      });
    }
  }
}
