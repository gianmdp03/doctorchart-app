import { Component, inject } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideMoon, lucideSun } from '@ng-icons/lucide';
import { ThemeService } from '../../../core/services/theme.service';

@Component({
  selector: 'app-theme-toggle',
  imports: [NgIcon],
  providers: [provideIcons({ lucideMoon, lucideSun })],
  template: `
    <button type="button" (click)="themeService.toggle($event)"
      [attr.aria-pressed]="themeService.theme() === 'dark'"
      [attr.aria-label]="themeService.theme() === 'dark' ? 'Activar modo claro' : 'Activar modo oscuro'"
      [title]="themeService.theme() === 'dark' ? 'Activar modo claro' : 'Activar modo oscuro'">
      <ng-icon [name]="themeService.theme() === 'dark' ? 'lucideSun' : 'lucideMoon'" aria-hidden="true" />
      <span>{{ themeService.theme() === 'dark' ? 'Modo claro' : 'Modo oscuro' }}</span>
    </button>
  `,
  styles: `
    :host { display: inline-flex; }
    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.45rem;
      min-height: 44px;
      padding: 0.5rem 0.85rem;
      border-radius: var(--dc-radius-control);
      border: 1px solid transparent;
      background: var(--dc-tonal-btn);
      color: var(--dc-text);
      font: inherit;
      font-size: 0.8125rem;
      font-weight: 600;
      cursor: pointer;
      transition: background-color var(--dc-dur-fast) ease, transform var(--dc-dur-fast) var(--dc-ease-out);
    }
    button:hover { background: var(--dc-tonal-btn-hover); }
    button:active { background: var(--dc-tonal-btn-active); transform: scale(0.985); }
    button:focus-visible { outline: 2.5px solid var(--dc-focus); outline-offset: 2px; }
    ng-icon { font-size: 1.05rem; }
    @media (max-width: 600px) { span { display: none; } button { min-width: 44px; padding-inline: 0.65rem; } }
  `,
})
export class ThemeToggleComponent {
  readonly themeService = inject(ThemeService);
}
