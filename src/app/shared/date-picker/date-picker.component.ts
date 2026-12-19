import { Component, computed, effect, inject, input, model, output, signal, viewChild } from '@angular/core';
import { FormValueControl, transformedValue } from '@angular/forms/signals';
import { MatCalendar, MatDatepickerIntl, MatDatepickerModule } from '@angular/material/datepicker';
import { DateAdapter, MAT_DATE_FORMATS, MAT_DATE_LOCALE } from '@angular/material/core';
import { ArgentinaDateAdapter, ARGENTINA_DATE_FORMATS } from '../../core/date/argentina-date-adapter';

const datepickerIntl = Object.assign(new MatDatepickerIntl(), {
  calendarLabel: 'Calendario',
  openCalendarLabel: 'Abrir calendario',
  closeCalendarLabel: 'Cerrar calendario',
  prevMonthLabel: 'Mes anterior',
  nextMonthLabel: 'Mes siguiente',
  prevYearLabel: 'Año anterior',
  nextYearLabel: 'Año siguiente',
  prevMultiYearLabel: 'Período anterior',
  nextMultiYearLabel: 'Período siguiente',
  switchToMonthViewLabel: 'Elegir fecha',
  switchToMultiYearViewLabel: 'Elegir mes y año',
});
let nextDatePickerId = 0;

type CalendarStartView = 'month' | 'year' | 'multi-year';

@Component({
  selector: 'app-date-picker',
  imports: [MatDatepickerModule],
  providers: [
    { provide: DateAdapter, useClass: ArgentinaDateAdapter },
    { provide: MatDatepickerIntl, useValue: datepickerIntl },
    { provide: MAT_DATE_LOCALE, useValue: 'es-AR' },
    { provide: MAT_DATE_FORMATS, useValue: ARGENTINA_DATE_FORMATS },
  ],
  templateUrl: './date-picker.component.html',
  styleUrl: './date-picker.component.css',
})
export class DatePickerComponent implements FormValueControl<string> {
  private readonly adapter = inject<DateAdapter<Date>>(DateAdapter);
  readonly value = model<string>('');
  readonly disabled = input(false);
  readonly inputId = input<string | null>(null);
  readonly inputLabel = input('Fecha');
  readonly inlineMonth = input(false);
  private readonly month = viewChild<MatCalendar<Date>>('month');
  readonly required = input(false);
  readonly autocomplete = input('off');
  readonly invalid = input(false);
  readonly describedBy = input<string | null>(null);
  readonly touch = output<void>();
  private readonly generatedId = 'dc-date-' + nextDatePickerId++;
  readonly fieldId = computed(() => this.inputId() || this.generatedId);
  readonly isDisabled = computed(() => this.disabled());
  readonly fieldDescription = computed(() => [
    this.fieldId() + '-format',
    this.describedBy(),
    this.showError() && this.error() && !this.isDisabled() ? this.fieldId() + '-error' : null,
  ].filter(Boolean).join(' '));
  readonly startView = input<CalendarStartView>('month');
  readonly max = input<string | undefined, unknown>(undefined, { transform: (v: unknown) => (typeof v === 'string' ? v : undefined) });
  readonly maxIso = input<string | null | undefined>(null);
  readonly showError = input(true);
  readonly selectedDate = signal<Date | null>(null);
  readonly invalidInput = signal(false);
  readonly error = computed(() => {
    if (this.invalidInput()) return 'Ingresá una fecha válida con formato dd/MM/aaaa.';
    const date = this.selectedDate(), max = this.maxDate();
    return date && max && date > max ? 'La fecha supera el máximo permitido.' : null;
  });
  readonly calendarStart = computed(() => {
    if (this.selectedDate()) {
      return this.selectedDate();
    }
    const today = new Date();
    const max = this.maxDate();
    if (max && today.getTime() > max.getTime()) {
      return max;
    }
    return today;
  });

  private readonly parsed = transformedValue(this.value, {
    parse: (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return { value: '' };
      const date = this.toDate(trimmed);
      if (!date) {
        return {
          value: trimmed,
          error: { kind: 'date', message: 'Ingresá una fecha válida con formato dd/MM/aaaa.' },
        };
      }
      const max = this.maxDate();
      if (max && date > max) {
        return {
          value: trimmed,
          error: { kind: 'date', message: 'La fecha supera el máximo permitido.' },
        };
      }
      return { value: trimmed };
    },
    format: (val: string) => val ?? '',
  });

  constructor() {
    effect(() => {
      const v = this.value();
      const date = this.toDate(v);
      this.selectedDate.set(date);
      this.invalidInput.set(!!v && !date);
    });
    effect(() => {
      const month = this.month();
      const selected = this.selectedDate();
      if (month && selected) month.activeDate = selected;
    });
  }

  resetDisplay(value: string | null): void {
    const next = value ?? '';
    const date = this.toDate(next);
    this.selectedDate.set(date);
    this.invalidInput.set(!!next && !date);
    if (this.value() !== next) {
      this.value.set(next);
    }
  }

  onTextInput(raw: string): void { this.selectDate(this.adapter.parse(raw, ARGENTINA_DATE_FORMATS.parse.dateInput), raw); }

  selectDate(value: Date | null, raw = ''): void {
    if (this.isDisabled()) return;
    const iso = value ? this.toIsoDate(value) : raw.trim();
    this.invalidInput.set(!value && !!raw.trim());
    this.selectedDate.set(value);
    this.parsed.set(iso);
  }

  markTouched(): void { this.touch.emit(); }
  maxDate(): Date | null { return this.toDate(this.maxIso() ?? this.max()); }

  private toDate(value: string | null | undefined): Date | null {
    const match = typeof value === 'string' ? value.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return date.getFullYear() === Number(match[1]) && date.getMonth() === Number(match[2]) - 1 && date.getDate() === Number(match[3]) ? date : null;
  }

  private toIsoDate(date: Date): string {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
}
