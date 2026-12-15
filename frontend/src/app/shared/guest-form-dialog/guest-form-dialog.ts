import { DOCUMENT } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  PendingTasks,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ToastService } from '../../core/toast.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { Guest, GuestLabelKind, GuestLanguage, NewGuest } from '../../core/wedding.models';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { GuestLabelChangeEvent, GuestLabelManager } from './guest-label-manager';

/**
 * The form asks for name, nickname, group, tags, phone, invited guests (party size), note and
 * invitation language. The other guest fields (side, email, plus-ones...) are not shown, but are
 * kept as they are when a guest is edited, and get these defaults for a new guest.
 */
const EMPTY_GUEST: NewGuest = {
  name: '',
  group: '',
  partySize: 1,
  plusOnes: 0,
  children: 0,
  side: 'Shared',
  relationship: '',
  nickname: '',
  email: '',
  phone: '',
  tags: [],
  wish: '',
  note: '',
  language: '',
};

/** Old default group for guests saved without one; not offered as a real group. */
const PLACEHOLDER_GROUP = 'New invitation';

/** Length of the closing animation; keep in step with `guest-form-out` in the stylesheet. */
const EXIT_DURATION_MS = 180;

/** Invited guests per invitation; the server accepts 1–20. */
const MIN_PARTY = 1;
const MAX_PARTY = 20;

/** Select value that switches a picker to free-text entry. */
const CUSTOM_OPTION = '__custom__';

const LANGUAGES: readonly { value: GuestLanguage; label: string }[] = [
  { value: '', label: 'App default' },
  { value: 'km', label: 'Khmer' },
  { value: 'en', label: 'English' },
];

@Component({
  selector: 'app-guest-form-dialog',
  imports: [TranslatePipe, GuestLabelManager],
  templateUrl: './guest-form-dialog.html',
  styleUrl: './guest-form-dialog.scss',
})
export class GuestFormDialog {
  private readonly data = inject(WeddingDataService);
  private readonly toast = inject(ToastService);
  private readonly document = inject(DOCUMENT);

  readonly closed = output<void>();
  readonly added = output<void>();
  readonly guest = input<Guest | null>(null);

  protected readonly CUSTOM_OPTION = CUSTOM_OPTION;
  protected readonly MIN_PARTY = MIN_PARTY;
  protected readonly MAX_PARTY = MAX_PARTY;
  protected readonly LANGUAGES = LANGUAGES;

  protected readonly draft = signal<NewGuest>({ ...EMPTY_GUEST });
  protected readonly isEditing = computed(() => this.guest() !== null);
  protected readonly isSaving = signal(false);
  protected readonly customGroup = signal(false);
  protected readonly customTag = signal(false);
  protected readonly tagInput = signal('');
  protected readonly managing = signal<GuestLabelKind | null>(null);
  /** True while the exit animation plays, just before the dialog is removed. */
  protected readonly closing = signal(false);
  protected readonly nameError = signal(false);
  protected readonly shake = signal(false);
  protected readonly guestsLoading = this.data.guestsLoading;
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly pendingTasks = inject(PendingTasks);
  private readonly destroyRef = inject(DestroyRef);

  /** Groups already used by any guest, plus this guest's own. */
  protected readonly groupOptions = computed(() =>
    uniqueSorted([...this.data.allGuests().map((guest) => guest.group), this.draft().group]).filter(
      (group) => group !== PLACEHOLDER_GROUP,
    ),
  );
  /** Tags used by any guest that this guest doesn't have yet. */
  protected readonly tagOptions = computed(() => {
    const chosen = new Set(this.draft().tags);
    return uniqueSorted(this.data.allGuests().flatMap((guest) => guest.tags)).filter(
      (tag) => !chosen.has(tag),
    );
  });

  constructor() {
    // The page behind stops scrolling via a global CSS rule while any dialog is open
    // (html:has(.modal-backdrop) in styles/_base.scss).
    effect(() => {
      const guest = this.guest();
      this.customGroup.set(false);
      this.customTag.set(false);
      this.tagInput.set('');
      this.draft.set(
        guest
          ? {
              name: guest.name,
              group: guest.group === PLACEHOLDER_GROUP ? '' : guest.group,
              partySize: guest.partySize,
              plusOnes: guest.plusOnes,
              children: guest.children,
              side: guest.side,
              relationship: guest.relationship,
              nickname: guest.nickname ?? '',
              email: guest.email,
              phone: guest.phone,
              tags: [...guest.tags],
              wish: guest.wish ?? '',
              note: guest.note ?? '',
              language: guest.language ?? '',
            }
          : { ...EMPTY_GUEST },
      );
    });
  }

  protected stepPartySize(delta: number): void {
    this.applyPartySize(this.draft().partySize + delta);
  }

  protected setPartySize(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.applyPartySize(Number(input.value));
    // Show the clamped value (e.g. typing 50 becomes 20).
    input.value = String(this.draft().partySize);
  }

  /**
   * Sets the invited count (1–20). Older guests may still carry plus-ones / children from the
   * previous form; the server requires plusOnes + children ≤ partySize, so lower them to fit.
   */
  private applyPartySize(value: number): void {
    const partySize = Number.isFinite(value)
      ? Math.min(MAX_PARTY, Math.max(MIN_PARTY, Math.round(value)))
      : MIN_PARTY;
    this.draft.update((draft) => {
      const plusOnes = Math.min(draft.plusOnes, partySize);
      const children = Math.min(draft.children, partySize - plusOnes);
      return { ...draft, partySize, plusOnes, children };
    });
  }

  protected updateText(
    field: 'name' | 'nickname' | 'group' | 'note' | 'phone',
    event: Event,
  ): void {
    const value = (event.target as HTMLInputElement | HTMLTextAreaElement).value;
    this.draft.update((draft) => ({ ...draft, [field]: value }));
    if (field === 'name' && value.trim()) {
      this.nameError.set(false);
    }
  }

  protected pickGroup(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    const custom = value === CUSTOM_OPTION;
    this.customGroup.set(custom);
    this.draft.update((draft) => ({ ...draft, group: custom ? '' : value }));
  }

  protected backToGroupList(): void {
    this.customGroup.set(false);
    this.draft.update((draft) => ({ ...draft, group: '' }));
  }

  /** Picking a tag adds it as a chip; the select goes back to its placeholder. */
  protected pickTag(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const value = select.value;
    select.value = '';
    if (value === CUSTOM_OPTION) {
      this.customTag.set(true);
    } else if (value) {
      this.addTags([value]);
    }
  }

  protected updateTagInput(event: Event): void {
    this.tagInput.set((event.target as HTMLInputElement).value);
  }

  /** Adds the typed tag(s), comma separated, without submitting the form. */
  protected addTypedTag(event?: Event): void {
    event?.preventDefault();
    this.addTags(this.tagInput().split(','));
    this.tagInput.set('');
    this.customTag.set(false);
  }

  protected cancelTypedTag(): void {
    this.tagInput.set('');
    this.customTag.set(false);
  }

  protected removeTag(tag: string): void {
    this.draft.update((draft) => ({ ...draft, tags: draft.tags.filter((t) => t !== tag) }));
  }

  protected setLanguage(language: GuestLanguage): void {
    this.draft.update((draft) => ({ ...draft, language }));
  }

  /** Enter in a text field moves to the next field instead of submitting the form. */
  protected focusNext(event: Event, nextId: string): void {
    event.preventDefault();
    this.document.getElementById(nextId)?.focus();
  }

  /**
   * On touch screens the on-screen keyboard can cover the focused field; once the keyboard
   * has opened (and the visible area has shrunk), scroll the field into the middle.
   */
  protected revealField(event: FocusEvent): void {
    const target = event.target;
    const view = this.document.defaultView;
    if (
      !(target instanceof HTMLElement) ||
      !target.matches('input, textarea') ||
      !view?.matchMedia?.('(pointer: coarse)').matches
    ) {
      return;
    }
    view.setTimeout(() => target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
  }

  /** Keeps this form in step when a group or tag is renamed or deleted in the manager. */
  protected onLabelChanged({ kind, from, to }: GuestLabelChangeEvent): void {
    this.draft.update((draft) => {
      if (kind === 'group') {
        return draft.group === from ? { ...draft, group: to } : draft;
      }
      if (!draft.tags.includes(from)) {
        return draft;
      }
      const kept = draft.tags.filter((tag) => tag !== from);
      return { ...draft, tags: !to || kept.includes(to) ? kept : [...kept, to] };
    });
  }

  protected close(): void {
    if (!this.isSaving() && !this.managing()) {
      this.dismiss();
    }
  }

  /** Plays the exit animation, then tells the parent to remove the dialog. */
  private dismiss(): void {
    if (this.closing()) {
      return;
    }
    this.closing.set(true);
    const reducedMotion =
      this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;
    // Registered as a pending task so tests (and SSR) wait for the dialog to finish closing.
    const done = this.pendingTasks.add();
    let finished = false;
    // If the parent removes the dialog first (e.g. navigating away), don't emit on a
    // destroyed component; just release the pending task.
    const finish = (emit: boolean) => {
      if (finished) {
        return;
      }
      finished = true;
      clearTimeout(timer);
      done();
      if (emit) {
        this.closed.emit();
      }
    };
    const timer = setTimeout(() => finish(true), reducedMotion ? 0 : EXIT_DURATION_MS);
    this.destroyRef.onDestroy(() => finish(false));
  }

  /** Handles the native form submit; preventDefault stops the browser reloading the page. */
  protected async submit(event?: Event): Promise<void> {
    event?.preventDefault();
    if (this.isSaving()) {
      return;
    }
    if (this.tagInput().trim()) {
      this.addTypedTag();
    }

    const draft = this.draft();
    const name = draft.name.trim();
    if (!name) {
      // Explain instead of a silently disabled button: message, shake, and focus the field.
      this.nameError.set(true);
      this.shake.set(true);
      this.nameInput()?.nativeElement.focus();
      return;
    }

    const details: NewGuest = {
      ...draft,
      name,
      group: draft.group.trim(),
      nickname: draft.nickname?.trim() ?? '',
      phone: draft.phone.trim(),
      note: draft.note?.trim() ?? '',
    };
    const existing = this.guest();
    this.isSaving.set(true);
    try {
      if (existing) {
        await this.data.updateGuest({
          ...existing,
          ...details,
          initials: name
            .split(/\s+/)
            .slice(0, 2)
            .map((part) => part[0])
            .join('')
            .toUpperCase(),
        });
      } else {
        await this.data.addGuest(details);
      }
    } catch (error) {
      console.error('Could not save guest details.', error);
      this.toast.show('Could not save guest details. Please try again.', 'danger');
      return;
    } finally {
      this.isSaving.set(false);
    }

    this.toast.show(existing ? `${name} updated` : `${name} added to the guest list`);
    this.added.emit();
    this.dismiss();
  }

  private addTags(values: string[]): void {
    const tags = values.map((tag) => tag.trim()).filter(Boolean);
    if (tags.length) {
      this.draft.update((draft) => ({ ...draft, tags: [...new Set([...draft.tags, ...tags])] }));
    }
  }
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
}
