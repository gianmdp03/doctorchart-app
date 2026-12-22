import { Component, input } from '@angular/core';
import { PublicBookingForm } from '../../core/models/booking-publication.model';
import { BookingPortalIdentity } from './bookings.models';

export function isBookingPortalValid(form: PublicBookingForm, draft: BookingPortalIdentity): boolean {
  if (!/^[0-9]{5,8}$/.test(draft.document.trim())) return false;
  const email = draft.email.trim();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
  return form.questions.every(question => !question.required || (draft.answers[question.key]?.trim().length ?? 0) > 0);
}

export function bookingPortalIntake(form: PublicBookingForm, draft: BookingPortalIdentity) {
  return {
    document: draft.document.trim(),
    email: draft.email.trim(),
    formVersion: form.version,
    answers: Object.fromEntries(form.questions
      .map(question => [question.key, draft.answers[question.key]?.trim() ?? ''])
      .filter(([, answer]) => answer !== '')),
  };
}

@Component({
  selector: 'app-booking-portal-fields',
  template: `
    <label class="portal-field">
      <span>DNI del solicitante</span>
      <input name="portalDocument" [id]="idPrefix() + '-document'" inputmode="numeric"
        [value]="draft().document" (input)="draft().document = $any($event.target).value"
        required pattern="[0-9]{5,8}" maxlength="8" autocomplete="off"
        placeholder="Ej.: 34123456" />
    </label>
    <label class="portal-field">
      <span>Email</span>
      <input name="portalEmail" [id]="idPrefix() + '-email'" type="email"
        [value]="draft().email" (input)="draft().email = $any($event.target).value"
        required maxlength="254" autocomplete="email" spellcheck="false"
        placeholder="nombre@correo.com" />
    </label>
    <p class="portal-hint">Con ese DNI y correo el solicitante puede consultar el turno en Mis turnos.</p>
    @if (form().questions.length) {
      <p class="questions-title">Información administrativa</p>
      @for (question of form().questions; track question.key) {
        <label class="portal-field">
          <span>{{ question.label }}{{ question.required ? '' : ' (opcional)' }}</span>
          <input [name]="'portal-' + question.key"
            [value]="draft().answers[question.key] ?? ''"
            (input)="draft().answers[question.key] = $any($event.target).value"
            [required]="question.required" maxlength="240" />
        </label>
      }
    }
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 16px 20px;
      margin-top: 16px;
    }
    @media (min-width: 640px) {
      :host {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @container booking-form (min-width: 40rem) {
      :host {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    .portal-field {
      display: grid;
      gap: 6px;
      font-weight: 600;
      min-width: 0;
      font-size: .8125rem;
      color: var(--dc-text);
    }
    input {
      box-sizing: border-box;
      width: 100%;
      min-height: var(--dc-control-height);
      border: 1px solid var(--dc-control-line);
      border-radius: var(--dc-radius-control);
      padding: 8px 12px;
      background: var(--dc-paper);
      color: var(--dc-text);
      font: inherit;
      font-size: .9rem;
      font-weight: 400;
      transition: border-color var(--dc-motion) var(--dc-ease), box-shadow var(--dc-motion) var(--dc-ease);
    }
    input::placeholder {
      color: var(--dc-text-muted);
    }
    input:focus-visible {
      outline: none;
      border-color: var(--dc-brand);
      box-shadow: 0 0 0 3px var(--dc-brand-soft);
    }
    .portal-hint {
      grid-column: 1 / -1;
      margin: -4px 0 0;
      color: var(--dc-text-secondary);
      font-size: .8125rem;
      line-height: 1.45;
    }
    .questions-title {
      grid-column: 1 / -1;
      margin: 6px 0 -4px;
      padding-top: 14px;
      border-top: 1px solid var(--dc-line);
      color: var(--dc-text);
      font-size: .875rem;
      font-weight: 650;
    }
  `,
})
export class BookingPortalFieldsComponent {
  readonly idPrefix = input.required<string>();
  readonly form = input.required<PublicBookingForm>();
  readonly draft = input.required<BookingPortalIdentity>();
}
