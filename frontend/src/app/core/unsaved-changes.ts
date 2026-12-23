import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';
import { KM } from './i18n/km';
import { LocaleService } from './locale.service';

export const UNSAVED_CHANGES_QUESTION = 'You have unsaved changes. Leave without saving them?';

/**
 * Knows whether an open editor has changes that are not saved yet, so leaving the page (another
 * page of the app, a reload, or closing the tab) asks first. Editors register a check while open.
 */
@Injectable({ providedIn: 'root' })
export class UnsavedChanges {
  private readonly window = inject(DOCUMENT).defaultView;
  private readonly locale = inject(LocaleService);
  private readonly checks = new Set<() => boolean>();

  constructor() {
    // Reloading or closing the tab: the browser shows its own "Leave site?" question.
    this.window?.addEventListener('beforeunload', (event) => {
      if (this.hasUnsaved()) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
  }

  /** Adds an editor's "has unsaved changes?" check; call the returned function when it closes. */
  register(check: () => boolean): () => void {
    this.checks.add(check);
    return () => this.checks.delete(check);
  }

  hasUnsaved(): boolean {
    return [...this.checks].some((check) => check());
  }

  /** True when there is nothing to lose, or the person agrees to drop their changes. */
  confirmLeave(): boolean {
    const question =
      this.locale.language() === 'km'
        ? (KM[UNSAVED_CHANGES_QUESTION] ?? UNSAVED_CHANGES_QUESTION)
        : UNSAVED_CHANGES_QUESTION;
    return !this.hasUnsaved() || !!this.window?.confirm(question);
  }
}

/** On a route whose page has an editor: asks before leaving it with unsaved changes. */
export const unsavedChangesGuard: CanDeactivateFn<unknown> = () =>
  inject(UnsavedChanges).confirmLeave();
