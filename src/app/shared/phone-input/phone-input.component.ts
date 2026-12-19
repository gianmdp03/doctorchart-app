import {
  afterNextRender, afterRenderEffect, booleanAttribute, Component, computed, ElementRef,
  inject, input, model, output, signal, untracked, viewChild,
} from '@angular/core';
import { FormValueControl, transformedValue } from '@angular/forms/signals';
import IntlTelInput from '@intl-tel-input/angular';
import type { ItiUtils, ValidationError } from 'intl-tel-input';
import { es } from 'intl-tel-input/locale';
import { loadPhoneUtils, normalizedPhone } from './phone-number';

const DEFAULT_COUNTRY = 'ar';
const COUNTRY_ORDER = [DEFAULT_COUNTRY] as const;
const INVALID_PHONE = 'Ingresá un número de teléfono válido.';
const REQUIRED_PHONE = 'Ingresá un número de teléfono.';
const messages: Partial<Record<ValidationError, string>> = {
  INVALID_COUNTRY_CODE: 'El prefijo internacional no es válido.',
  TOO_SHORT: 'El número es demasiado corto para el país seleccionado.',
  TOO_LONG: 'El número es demasiado largo para el país seleccionado.',
};

interface PhoneParseEntry {
  canonical: string | null;
  error: string | null;
}

@Component({
  selector: 'app-phone-input',
  imports: [IntlTelInput],
  template: `
    @if (utils()) {
      <intl-tel-input
        [inputAttributes]="attributes()"
        [initialCountry]="defaultCountry"
        [countryOrder]="countryOrder"
        countryNameLocale="es-AR"
        [uiTranslations]="translations"
        [separateDialCode]="true"
        [formatAsYouType]="true"
        [strictMode]="false"
        [usePreciseValidation]="true"
        [allowedNumberTypes]="null"
        [loadUtils]="loadUtils"
        [dropdownParent]="selectorParent()"
        [fullscreenParent]="selectorParent()"
        [matchDropdownWidth]="true"
        [classNames]="{ countrySelector: 'dc-phone-selector' }"
        [disabled]="disabled() || loading()"
        [readonly]="readonly()"
        (input)="edit($event)"
        (blur)="markTouched()"
        (paste)="paste($event)"
      />
    } @else {
      <input class="dc-phone-placeholder" [id]="inputId()" type="tel" [value]="value() ?? ''"
        [attr.aria-describedby]="description()" [attr.aria-busy]="!loadFailed()" disabled />
    }
    @if (historical()) {
      <span class="dc-phone-hint" [id]="inputId() + '-phone-hint'">
        Número histórico. Si lo editás, confirmá el país e ingresá el número completo.
      </span>
    }
    @if (visibleError(); as error) {
      <span class="dc-phone-error" [id]="inputId() + '-phone-error'" role="alert">{{ error }}</span>
    }
  `,
})
export class PhoneInputComponent implements FormValueControl<string | null> {
  readonly inputId = input.required<string>();
  readonly value = model<string | null>(null);
  readonly disabled = input(false);
  readonly required = input(false, { transform: booleanAttribute });
  readonly readonly = input(false, { transform: booleanAttribute });
  readonly touched = input(false);
  readonly showErrors = input(false);
  readonly preserveExisting = input(false);
  readonly describedBy = input('');
  // The invitation endpoint also applies the existing staff_access storage constraint.
  readonly minimumE164Length = input(0);
  readonly touch = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly component = viewChild(IntlTelInput);
  protected readonly selectorParent = signal<HTMLElement | null>(null);
  protected readonly utils = signal<ItiUtils | null>(null);
  protected readonly loadFailed = signal(false);
  private readonly localTouched = signal(false);
  private readonly ready = signal(false);
  private readonly entryError = signal<string | null>(null);
  private readonly edited = signal(false);
  protected readonly historical = signal(false);
  protected readonly loading = computed(() => !this.ready() && !this.loadFailed());
  private writing = false;
  private lastInternalValue: string | null | undefined = undefined;
  private hasInternalValue = false;

  private readonly parsed = transformedValue<string | null, PhoneParseEntry>(this.value, {
    parse: (entry) =>
      entry.error
        ? { value: null, error: { kind: 'phone', message: entry.error } }
        : { value: entry.canonical },
    format: (val) => ({ canonical: val, error: null }),
  });

  protected readonly defaultCountry = DEFAULT_COUNTRY;
  protected readonly countryOrder = [...COUNTRY_ORDER];
  protected readonly translations = { ...es, searchPlaceholder: 'Buscar país, código o prefijo' };
  protected readonly loadUtils = loadPhoneUtils;
  readonly validationMessage = computed(() => {
    if (this.disabled() || this.readonly()) return null;
    if (this.loadFailed()) return 'No se pudo cargar la validación del teléfono. Recargá la página.';
    if (this.entryError()) return this.entryError();
    if (!this.edited() && this.value() && this.loading()) return 'Cargando el teléfono…';
    if (this.required() && !this.value()?.trim() && !this.edited()) return REQUIRED_PHONE;
    return null;
  });
  protected readonly visibleError = computed(() =>
    this.showErrors() || this.touched() || this.localTouched() || this.loadFailed() ? this.validationMessage() : null,
  );
  protected readonly description = computed(() => [
    this.describedBy(),
    this.historical() ? this.inputId() + '-phone-hint' : '',
    this.visibleError() ? this.inputId() + '-phone-error' : '',
  ].filter(Boolean).join(' ') || null);
  protected readonly attributes = computed(() => ({
    id: this.inputId(),
    autocomplete: 'tel',
    inputmode: 'tel',
    'aria-required': String(this.required()),
    'aria-invalid': String(!!this.visibleError()),
    ...(this.description() ? { 'aria-describedby': this.description()! } : {}),
  }));

  constructor() {
    afterNextRender(async () => {
      const host = this.host.nativeElement;
      this.selectorParent.set(host.closest<HTMLElement>('mat-dialog-container, dialog, [aria-modal]') ?? host.ownerDocument.body);
      try {
        this.utils.set((await loadPhoneUtils()).default);
      } catch {
        this.loadFailed.set(true);
      }
    });
    afterRenderEffect(() => {
      const instance = this.component()?.getInstance();
      if (!instance) return;
      void instance.promise.then(() => {
        if (!instance.isActive()) return;
        this.ready.set(true);
      }).catch(() => {
        this.loadFailed.set(true);
      });
    });
    afterRenderEffect(() => {
      const current = this.value();
      if (!this.ready()) return;
      if (this.hasInternalValue && Object.is(current, this.lastInternalValue)) {
        this.hasInternalValue = false;
        return;
      }
      this.hasInternalValue = false;
      untracked(() => {
        this.edited.set(false);
        this.entryError.set(null);
        this.restore();
      });
    });
    afterRenderEffect(() => {
      const instance = this.component()?.getInstance();
      const disabled = this.disabled() || this.loading();
      const readOnly = this.readonly();
      // The library's two setters independently update the same country button.
      if (readOnly) instance?.setReadonly(true);
      else if (disabled) instance?.setDisabled(true);
    });
  }

  private get textbox(): HTMLInputElement | null {
    return this.host.nativeElement.querySelector('input.iti__tel-input');
  }

  reset(): void {
    this.edited.set(false);
    this.entryError.set(null);
    this.localTouched.set(false);
    this.hasInternalValue = false;
    this.lastInternalValue = undefined;
    if (this.ready()) this.restore();
  }

  private restore(): void {
    const instance = this.component()?.getInstance();
    const textbox = this.textbox;
    const utils = this.utils();
    if (!instance || !textbox || !utils) return;
    const value = this.value();
    const preserve = this.preserveExisting();
    const raw = value?.trim() ?? '';
    const canonical = raw && normalizedPhone(utils, raw, DEFAULT_COUNTRY);
    this.writing = true;
    try {
      // An unrecognized international prefix clears the country via the public API.
      instance.setNumber(canonical || (raw ? '+0' : ''));
      if (!canonical && raw) {
        textbox.value = value ?? '';
      } else if (!raw) {
        instance.setSelectedCountry(DEFAULT_COUNTRY);
      }
    } finally {
      this.writing = false;
    }
    this.historical.set(!!raw && preserve && !canonical);
    this.entryError.set(raw && !preserve && (!canonical || canonical.length < this.minimumE164Length()) ? INVALID_PHONE : null);
  }

  protected edit(event: Event): void {
    const textbox = this.textbox;
    const instance = this.component()?.getInstance();
    if (this.writing || !this.ready() || !instance || !textbox || event.target !== textbox) return;
    // Country inference during a native input event emits an intermediate event before formatting.
    const detail = (event as CustomEvent<{ isCountryChange?: boolean }>).detail;
    if (detail?.isCountryChange && !textbox.value) return;
    const raw = textbox.value.trim();
    const number = raw && instance.isValidNumberPrecise() ? instance.getNumber() : null;
    const canonical = number && /^\+[1-9]\d{1,14}$/.test(number) ? number : null;
    const error = !raw
      ? (this.required() ? REQUIRED_PHONE : null)
      : !canonical
        ? (messages[instance.getValidationError() ?? 'IS_POSSIBLE'] ?? INVALID_PHONE)
        : canonical.length < this.minimumE164Length() ? INVALID_PHONE : null;
    const nextValue = error ? null : canonical;
    this.edited.set(true);
    this.historical.set(false);
    this.entryError.set(error);
    this.lastInternalValue = nextValue;
    this.hasInternalValue = true;
    this.parsed.set({ canonical: nextValue, error });
  }

  protected paste(event: ClipboardEvent): void {
    const textbox = this.textbox;
    const instance = this.component()?.getInstance();
    const utils = this.utils();
    const value = event.clipboardData?.getData('text');
    if (!textbox || !instance || !utils || !value || event.defaultPrevented) return;
    if (textbox.value && (textbox.selectionStart !== 0 || textbox.selectionEnd !== textbox.value.length)) return;
    const canonical = normalizedPhone(utils, value, instance.getSelectedCountry()?.iso2);
    if (!canonical) return;
    event.preventDefault();
    instance.setNumber(canonical);
  }

  protected markTouched(): void {
    this.localTouched.set(true);
    this.touch.emit();
  }
}
