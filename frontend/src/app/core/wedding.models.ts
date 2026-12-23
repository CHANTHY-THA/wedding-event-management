export type RsvpStatus = 'Confirmed' | 'Pending' | 'Declined';

/** The language a guest's invitation opens in; '' follows the app default. */
export type GuestLanguage = '' | 'en' | 'km';

/** Guest labels that can be renamed or removed across the whole list. */
export type GuestLabelKind = 'group' | 'tag';

export interface Guest {
  id: number;
  invitationToken: string;
  name: string;
  group: string;
  initials: string;
  partySize: number;
  attendingCount: number;
  plusOnes: number;
  children: number;
  side: 'Bride' | 'Groom' | 'Shared';
  relationship: string;
  nickname?: string;
  email: string;
  phone: string;
  tags: string[];
  rsvp: RsvpStatus;
  checkedIn: boolean;
  mealChoice: string;
  wish?: string;
  note?: string;
  language?: GuestLanguage;
  /** ISO timestamp of the latest RSVP response, if any. */
  respondedAt?: string;
  /** ISO timestamp when this guest was disabled, or null while active. */
  disabledAt?: string | null;
  /** Seating table the party sits at, or null while unseated. */
  tableId: number | null;
}

export interface NewGuest {
  name: string;
  group: string;
  partySize: number;
  plusOnes: number;
  children: number;
  side: Guest['side'];
  relationship: string;
  nickname?: string;
  email: string;
  phone: string;
  tags: string[];
  wish?: string;
  note?: string;
  language?: GuestLanguage;
}

export interface GuestRsvp {
  status: Exclude<RsvpStatus, 'Pending'>;
  attendees: number;
  mealChoice: string;
  wish?: string;
}

export interface PublicInvitation {
  templateId: string;
  settings: Partial<InvitationSettings>;
  /** The couple's album; missing from older API versions. */
  photos?: { id: number; url: string }[];
  event: {
    time: string;
    details: WeddingDetails;
    coverPhotoUrl: string;
    venueAddress: string;
    mapUrl: string;
    programAgenda: ProgramAgendaDay[];
  } | null;
  guest: Pick<
    Guest,
    'name' | 'partySize' | 'rsvp' | 'attendingCount' | 'mealChoice' | 'wish' | 'language'
  >;
}

export interface ScheduleItem {
  id: number;
  title: string;
  type: string;
  date: string;
  time: string;
  endTime: string;
  location: string;
  responsible: string;
  /** Vendors working on this moment (photographer, florist, band...). */
  vendorIds: number[];
}

export type NewScheduleItem = Omit<ScheduleItem, 'id'>;

export interface ScheduleDay {
  date: string;
  items: ScheduleItem[];
}

export interface WeddingPhoto {
  id: number;
  name: string;
  url: string;
}

export interface WeddingMeal {
  name: string;
  description: string;
  dietary: string;
}

export interface WeddingDetails {
  partnerOne: string;
  partnerTwo: string;
  /** ISO date (yyyy-mm-dd) of the main wedding day. */
  date: string;
  venue: string;
  city: string;
  rsvpDeadline: string;
}

export interface ProgramAgendaItem {
  name: string;
  time: string;
}

export interface ProgramAgendaDay {
  date: string;
  programs: ProgramAgendaItem[];
}

export interface WeddingEventRecord {
  id: string;
  name: string;
  type: string;
  time: string;
  details: WeddingDetails;
  coverPhotoUrl: string;
  venueAddress: string;
  mapUrl: string;
  programAgenda: ProgramAgendaDay[];
  archived: boolean;
  managers: string[];
}

export interface NewWeddingEvent {
  name: string;
  type: string;
  partnerOne: string;
  partnerTwo: string;
  date: string;
  time: string;
  venue: string;
  city: string;
  venueAddress: string;
  mapUrl: string;
  coverPhotoUrl: string;
  programAgenda: ProgramAgendaDay[];
  rsvpDeadline?: string;
}

export interface BudgetCategory {
  name: string;
  spent: number;
  planned: number;
}

export interface BudgetExpense {
  id: number;
  name: string;
  vendorId: number | null;
  vendorName?: string;
  category: string;
  /** Expected total cost of the item. */
  estimated: number;
  /** Amount paid so far; the payment status is derived from this and `estimated`. */
  paid: number;
  /** ISO date (yyyy-mm-dd) the next payment is due, or '' when no date is set. */
  dueDate: string;
  notes: string;
}

export type NewBudgetExpense = Omit<BudgetExpense, 'id'>;

export interface BudgetData {
  total: number;
  expenses: BudgetExpense[];
}

export type PaymentStatus = 'Unpaid' | 'Partly paid' | 'Paid';

export interface WeddingTask {
  id: number;
  title: string;
  /** Person responsible: a family member, helper or planner. */
  owner: string;
  /** ISO date (yyyy-mm-dd) the task should be finished by. */
  dueDate: string;
  done: boolean;
  notes: string;
}

export type NewWeddingTask = Omit<WeddingTask, 'id' | 'done'>;

export type Currency = 'USD' | 'KHR';

export type GiftType = 'Cash' | 'Gift';

/** A wedding gift or cash envelope. Sensitive: only the couple and family helpers see these. */
export interface GiftRecord {
  id: number;
  /** Guest party who gave it, or null for someone not on the guest list. */
  guestId: number | null;
  guestGroup?: string;
  giverName: string;
  type: GiftType;
  /** Cash amount in `currency`; 0 for gifts in kind. */
  amount: number;
  currency: Currency;
  /** Description of a gift in kind, e.g. "Silver tea set". */
  item: string;
  /** ISO date (yyyy-mm-dd) it was received. */
  receivedAt: string;
  recordedBy: string;
  thanked: boolean;
  notes: string;
}

export type NewGiftRecord = Omit<GiftRecord, 'id' | 'guestGroup'>;

export interface GiftGuestOption {
  id: number;
  name: string;
  group: string;
}

export interface SeatingTable {
  id: number;
  name: string;
  capacity: number;
}

export type ContractStatus = 'Not started' | 'Sent' | 'Signed';

export interface Vendor {
  id: number;
  name: string;
  service: string;
  contactPerson: string;
  phone: string;
  email: string;
  contractStatus: ContractStatus;
  notes: string;
}

export type NewVendor = Omit<Vendor, 'id'>;

export type UserRole = 'couple' | 'planner' | 'staff' | 'helper';

/** A photo a guest shared through the QR code gallery. */
export interface SharedPhoto {
  id: number;
  url: string;
  /** Name the guest typed, or '' if they stayed anonymous. */
  uploaderName: string;
  /** ISO timestamp of the upload. */
  uploadedAt: string;
  /** Hidden photos stay in the admin view but are not shown to guests. */
  hidden: boolean;
}

/** What the couple can change on the guest invitation card. */
export interface InvitationSettings {
  /** Names as printed on the card (often in Khmer script), in the order shown. */
  nameOne: string;
  nameTwo: string;
  /** Optional Latin-script names for guests viewing the invitation in English. */
  nameOneEnglish: string;
  nameTwoEnglish: string;
  /**
   * Cover photo. A path to a file in `public/` (e.g. `/images/cover.jpg`) survives reloads;
   * '' or a missing file falls back to the first pre-wedding photo.
   */
  coverPhotoUrl: string;
  /** Optional image shown behind the invitation's content sections. */
  backgroundImageUrl: string;
  /** Start of the main ceremony (HH:mm); the countdown runs to this time. */
  ceremonyTime: string;
  /** Lunar calendar date written out, e.g. "ថ្ងៃសៅរ៍ ១២កើត ខែបុស្ស ...". Optional. */
  lunarDate: string;
  /** Full venue address shown under the location. */
  venueAddress: string;
  /** Google Maps (or similar) link; shown as a QR code and a button. */
  mapUrl: string;
  /** Optional venue layout or map image shown with the location details. */
  locationImageUrl: string;
  /** Optional titles in the invitation's two supported languages. */
  invitationHeading: string;
  invitationMessage: string;
  invitationMessageEnglish: string;
  programTitleKhmer: string;
  programTitleEnglish: string;
  programSubtitleKhmer: string;
  programSubtitleEnglish: string;
  thankYouHeading: string;
  thankYouMessage: string;
  thankYouMessageEnglish: string;
  /**
   * Bank QR images (e.g. ABA KHQR) for gifts in riel and dollars. Like the music, a path to a
   * file in `public/` (e.g. `/gifts/khqr-riel.png`) survives reloads. '' or a missing file hides
   * that tab, and the whole section when neither loads.
   */
  giftQrKhr: string;
  giftQrUsd: string;
  giftAccountName: string;
  /**
   * Background music, started when the guest taps "Open invitation". A path such as
   * `/music/wedding-song.mp3` (a file in `public/`) survives reloads; uploads only last
   * for this browser session. '' hides the music button.
   */
  musicUrl: string;
  /** Start music after the guest opens the invitation instead of waiting for a manual tap. */
  autoPlayMusic: boolean;
  /** Dress code colours as hex values, shown as swatches; empty hides the row. */
  dressCodeColors: string[];
  telegramUrl: string;
  facebookUrl: string;
  tiktokUrl: string;
  /** Invitation appearance controls. */
  titleFont: 'template' | 'serif' | 'sans' | 'script';
  titleColor: string;
  accentColor: string;
  bodyColor: string;
  textShadow: boolean;
  fallingRoses: boolean;
  showNamesOnCover: boolean;
  galleryLayout: 'grid' | 'carousel';

  contactPhone: string;
  directionsKhmer: string;
  directionsEnglish: string;
  travelInfoKhmer: string;
  travelInfoEnglish: string;
  askMealPreference: boolean;
  liveStreamUrl: string;
  videoUrl: string;
  sharePhotosUrl: string;
}
