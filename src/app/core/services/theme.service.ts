import { DOCUMENT } from '@angular/common';
import { Injectable, afterNextRender, inject, signal } from '@angular/core';
import { BrowserUiStorageService, ColorTheme } from './browser-ui-storage.service';

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
}

type DocumentWithVT = Document & {
  startViewTransition?: (updateCallback: () => void) => ViewTransitionLike;
};

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly storage = inject(BrowserUiStorageService);
  private readonly currentTheme = signal<ColorTheme>('light');
  readonly theme = this.currentTheme.asReadonly();

  constructor() {
    // Keep the server and hydration markup identical, then restore the preference.
    afterNextRender(() => this.apply(this.storage.readTheme()));
  }

  toggle(origin?: Event | HTMLElement | null): void {
    const theme = this.theme() === 'dark' ? 'light' : 'dark';
    const doc = this.document as DocumentWithVT;
    const win = this.document.defaultView;
    const reducedMotion =
      typeof win?.matchMedia === 'function' &&
      win.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!win || typeof doc.startViewTransition !== 'function' || reducedMotion) {
      this.apply(theme);
      this.storage.writeTheme(theme);
      return;
    }

    const { x, y } = this.resolveOrigin(origin, win);
    const maxRadius = Math.hypot(
      Math.max(x, win.innerWidth - x),
      Math.max(y, win.innerHeight - y),
    );
    const root = this.document.documentElement;

    try {
      root.dataset['themeTransition'] = 'true';
      const transition = doc.startViewTransition(() => {
        this.apply(theme);
        this.storage.writeTheme(theme);
      });

      transition.ready
        .then(() => {
          root.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${maxRadius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 420,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              pseudoElement: '::view-transition-new(root)',
            },
          );
        })
        .catch(() => {
          // Theme was already applied inside the transition callback.
        });

      transition.finished
        .catch(() => {
          // Ignore skipped transitions on rapid toggling.
        })
        .finally(() => {
          delete root.dataset['themeTransition'];
        });
    } catch {
      delete root.dataset['themeTransition'];
      this.apply(theme);
      this.storage.writeTheme(theme);
    }
  }

  private resolveOrigin(
    origin: Event | HTMLElement | null | undefined,
    win: Window,
  ): { x: number; y: number } {
    if (origin instanceof HTMLElement) {
      const rect = origin.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
    if (origin && 'currentTarget' in origin && origin.currentTarget instanceof HTMLElement) {
      const rect = origin.currentTarget.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }
    }
    if (origin && typeof MouseEvent !== 'undefined' && origin instanceof MouseEvent) {
      if (origin.clientX > 0 || origin.clientY > 0) {
        return { x: origin.clientX, y: origin.clientY };
      }
    }
    return { x: win.innerWidth / 2, y: win.innerHeight / 2 };
  }

  private apply(theme: ColorTheme): void {
    this.currentTheme.set(theme);
    this.document.documentElement.classList.toggle('dark', theme === 'dark');
  }
}
