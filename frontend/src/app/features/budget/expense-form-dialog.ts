import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ToastService } from '../../core/toast.service';
import { WeddingDataService } from '../../core/wedding-data.service';
import { BudgetExpense, NewBudgetExpense } from '../../core/wedding.models';
import { BUDGET_CATEGORIES, isValidExpense } from '../../shared/utils/budget';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

type TextField = 'name' | 'category' | 'dueDate' | 'notes';
type AmountField = 'estimated' | 'paid';

/** Add a new budget item, or edit/delete an existing one when `expense` is set. */
@Component({
  selector: 'app-expense-form-dialog',
  imports: [TranslatePipe, FormsModule],
  templateUrl: './expense-form-dialog.html',
})
export class ExpenseFormDialog {
  private readonly data = inject(WeddingDataService);
  private readonly toast = inject(ToastService);

  readonly expense = input<BudgetExpense | null>(null);
  readonly closed = output<void>();

  protected readonly categories = BUDGET_CATEGORIES;
  protected readonly vendors = this.data.vendors;
  protected readonly isEditing = computed(() => this.expense() !== null);
  protected readonly confirmingDelete = signal(false);
  protected readonly isSaving = signal(false);
  protected readonly actionError = signal('');
  protected readonly draft = linkedSignal<NewBudgetExpense>(() => {
    const expense = this.expense();
    if (expense) {
      const { id: _id, ...details } = expense;
      return details;
    }
    return {
      name: '',
      vendorId: null,
      vendorName: '',
      category: BUDGET_CATEGORIES[0],
      estimated: 0,
      paid: 0,
      dueDate: '',
      notes: '',
    };
  });
  protected readonly hasUnlistedVendor = computed(() => {
    const vendorId = this.draft().vendorId;
    return vendorId !== null && !this.vendors().some((vendor) => vendor.id === vendorId);
  });
  protected readonly isValid = computed(() => isValidExpense(this.draft()));

  protected updateText(field: TextField, event: Event): void {
    const target = event.target;
    if (!(
      target instanceof HTMLInputElement ||
      target instanceof HTMLSelectElement ||
      target instanceof HTMLTextAreaElement
    )) {
      return;
    }
    this.draft.update((draft) => ({ ...draft, [field]: target.value }));
  }

  protected updateAmount(field: AmountField, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    const amount = target.value === '' ? 0 : Number(target.value);
    this.draft.update((draft) => ({ ...draft, [field]: amount }));
  }

  protected updateVendor(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) {
      return;
    }
    const vendorId = target.value ? Number(target.value) : null;
    this.draft.update((draft) => ({
      ...draft,
      vendorId,
      vendorName: this.data.findVendor(vendorId)?.name ?? '',
    }));
  }

  protected markFullyPaid(): void {
    this.draft.update((draft) => ({ ...draft, paid: draft.estimated }));
  }

  protected close(): void {
    if (!this.isSaving()) {
      this.closed.emit();
    }
  }

  protected async submit(): Promise<void> {
    const draft = this.draft();
    const details: NewBudgetExpense = {
      ...draft,
      name: draft.name.trim(),
      notes: draft.notes.trim(),
    };
    if (!isValidExpense(details)) {
      return;
    }

    const expense = this.expense();
    this.isSaving.set(true);
    this.actionError.set('');
    try {
      if (expense) {
        await this.data.updateExpense({ ...details, id: expense.id });
        this.toast.show(`${details.name} saved`);
      } else {
        await this.data.addExpense(details);
        this.toast.show(`${details.name} added to the budget`);
      }
      this.closed.emit();
    } catch {
      this.actionError.set('Could not save budget item. Please try again.');
      this.toast.show('Could not save budget item. Please try again.', 'danger');
    } finally {
      this.isSaving.set(false);
    }
  }

  protected async delete(): Promise<void> {
    const expense = this.expense();
    if (!expense) {
      return;
    }
    if (!this.confirmingDelete()) {
      this.confirmingDelete.set(true);
      return;
    }
    this.isSaving.set(true);
    this.actionError.set('');
    try {
      await this.data.removeExpense(expense.id);
      this.toast.show(`${expense.name} removed from the budget`, 'info');
      this.closed.emit();
    } catch {
      this.actionError.set('Could not delete budget item. Please try again.');
      this.toast.show('Could not delete budget item. Please try again.', 'danger');
    } finally {
      this.isSaving.set(false);
    }
  }
}
