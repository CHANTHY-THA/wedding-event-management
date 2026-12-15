import { DOCUMENT } from '@angular/common';
import {
  Component,
  DestroyRef,
  PendingTasks,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { WeddingDataService } from '../../core/wedding-data.service';
import { GuestLabelKind } from '../../core/wedding.models';
import { TranslatePipe } from '../pipes/translate.pipe';

export interface GuestLabelChangeEvent {
  kind: GuestLabelKind;
  from: string;
  /** Empty when the label was deleted. */
  to: string;
}

interface LabelRow {
  name: string;
  count: number;
}

/** Lists every group (or tag) in use, with rename and delete across all guests. */
@Component({
  selector: 'app-guest-label-manager',
  imports: [TranslatePipe],
  templateUrl: './guest-label-manager.html',
  styleUrl: './guest-label-manager.scss',
})
export class GuestLabelManager {
  private readonly data = inject(WeddingDataService);

  readonly kind = input.required<GuestLabelKind>();
  readonly closed = output<void>();
  readonly changed = output<GuestLabelChangeEvent>();

  protected readonly editing = signal<string | null>(null);
  protected readonly editValue = signal('');
  protected readonly confirmingDelete = signal<string | null>(null);
  protected readonly busy = signal<string | null>(null);
  protected readonly error = signal('');
  protected readonly closing = signal(false);
  private readonly document = inject(DOCUMENT);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly labels = computed<LabelRow[]>(() => {
    const counts = new Map<string, number>();
    for (const guest of this.data.allGuests()) {
      const values = this.kind() === 'group' ? [guest.group] : guest.tags;
      for (const value of values) {
        const name = value.trim();
        if (name && name !== 'New invitation') {
          counts.set(name, (counts.get(name) ?? 0) + 1);
        }
      }
    }
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  protected startEdit(name: string): void {
    this.error.set('');
    this.confirmingDelete.set(null);
    this.editing.set(name);
    this.editValue.set(name);
  }

  protected cancelEdit(): void {
    this.editing.set(null);
  }

  protected updateEditValue(event: Event): void {
    this.editValue.set((event.target as HTMLInputElement).value);
  }

  protected async saveEdit(from: string, event?: Event): Promise<void> {
    event?.preventDefault();
    const to = this.editValue().trim();
    if (!to || to === from) {
      this.editing.set(null);
      return;
    }
    if (await this.apply(from, to)) {
      this.editing.set(null);
    }
  }

  protected askDelete(name: string): void {
    this.error.set('');
    this.editing.set(null);
    this.confirmingDelete.set(name);
  }

  protected async confirmDelete(name: string): Promise<void> {
    if (await this.apply(name, '')) {
      this.confirmingDelete.set(null);
    }
  }

  protected close(): void {
    if (this.busy() || this.closing()) {
      return;
    }
    // Short exit animation; registered as a pending task so tests wait for it.
    this.closing.set(true);
    const reducedMotion =
      this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;
    const done = this.pendingTasks.add();
    let finished = false;
    // Don't emit on a destroyed component if the parent removes this first.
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
    const timer = setTimeout(() => finish(true), reducedMotion ? 0 : 160);
    this.destroyRef.onDestroy(() => finish(false));
  }

  private async apply(from: string, to: string): Promise<boolean> {
    this.busy.set(from);
    this.error.set('');
    try {
      await this.data.renameGuestLabel(this.kind(), from, to);
      this.changed.emit({ kind: this.kind(), from, to });
      return true;
    } catch (error) {
      console.error('Could not update label.', error);
      this.error.set('Could not save the change. Please try again.');
      return false;
    } finally {
      this.busy.set(null);
    }
  }
}
