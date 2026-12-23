import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { Injectable, PLATFORM_ID, effect, inject, signal } from '@angular/core';

export const SOUND_STORAGE_KEY = 'vows.notificationSound';

/**
 * The soft chime for new notifications, made with the Web Audio API (no sound file to load).
 * On by default; the choice is kept on this device. Browsers only allow sound after the person
 * has clicked or typed on the page, so the audio is unlocked on their first interaction.
 */
@Injectable({ providedIn: 'root' })
export class NotificationSound {
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);
  private context: AudioContext | null = null;

  readonly enabled = signal(this.readSaved());

  constructor() {
    effect(() => this.save(this.enabled()));
    if (this.isBrowser) {
      const unlock = () => {
        this.audio()?.resume().catch(() => undefined);
        for (const type of ['pointerdown', 'keydown']) {
          this.document.removeEventListener(type, unlock);
        }
      };
      for (const type of ['pointerdown', 'keydown']) {
        this.document.addEventListener(type, unlock);
      }
    }
  }

  /** Two quick, quiet notes. Does nothing when muted or when the browser blocks sound. */
  play(): void {
    if (!this.enabled()) {
      return;
    }
    const audio = this.audio();
    if (!audio || audio.state !== 'running') {
      return;
    }
    const start = audio.currentTime + 0.01;
    [880, 1318.5].forEach((frequency, index) => {
      const at = start + index * 0.13;
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.type = 'sine';
      tone.frequency.value = frequency;
      volume.gain.setValueAtTime(0.0001, at);
      volume.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
      tone.connect(volume).connect(audio.destination);
      tone.start(at);
      tone.stop(at + 0.34);
    });
  }

  private audio(): AudioContext | null {
    if (!this.isBrowser || typeof AudioContext !== 'function') {
      return null;
    }
    this.context ??= new AudioContext();
    return this.context;
  }

  private readSaved(): boolean {
    if (!this.isBrowser) {
      return true;
    }
    try {
      return localStorage.getItem(SOUND_STORAGE_KEY) !== 'off';
    } catch {
      return true;
    }
  }

  private save(enabled: boolean): void {
    if (!this.isBrowser) {
      return;
    }
    try {
      localStorage.setItem(SOUND_STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
      // Storage can be unavailable; the choice still applies until the page reloads.
    }
  }
}
