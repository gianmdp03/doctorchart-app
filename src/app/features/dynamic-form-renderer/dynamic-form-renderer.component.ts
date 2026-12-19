import { PhoneDisplayPipe } from '../../shared/phone-input/phone-display.pipe';
import { AsyncPipe, NgTemplateOutlet } from '@angular/common';
import { todayDate } from '../../core/date/user-time-zone';
import {
  afterNextRender,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  Injector,
  linkedSignal,
  output,
  signal,
  TemplateRef,
  untracked,
  viewChildren,
} from '@angular/core';
import { PhoneInputComponent } from '../../shared/phone-input/phone-input.component';
import { DatePickerComponent } from '../../shared/date-picker/date-picker.component';
import { SearchableSelectComponent } from '../../shared/searchable-select/searchable-select.component';
import {
  WizardFieldDefinition,
  WizardFormDefinition,
  WizardFormValues,
  WizardValue,
  WizardFormulaResults,
  CLINICAL_HISTORY_GROUPS,
} from '../../core/models/wizard-definition.model';
import { ClinicalHistoryFieldsComponent } from './clinical-history-fields.component';
import { isWizardFieldVisible } from '../../core/models/wizard-record-display';
import {
  isBirthDateField,
  parseNumberInput,
  validIsoDate,
  wizardFieldError,
  isPhoneField,
} from '../../core/models/form-validation';
export { validIsoDate } from '../../core/models/form-validation';

export const inputValues = (
  definition: WizardFormDefinition,
  values: WizardFormValues,
): WizardFormValues =>
  Object.fromEntries(
    definition.categories
      .flatMap((category) => category.fields)
      .filter(
        (field) =>
          field.type !== 'FORMULA' && Object.prototype.hasOwnProperty.call(values, field.key),
      )
      .map((field) => [field.key, values[field.key]]),
  );

@Component({
  selector: 'app-dynamic-form-renderer',
  imports: [PhoneDisplayPipe,AsyncPipe, NgTemplateOutlet, DatePickerComponent, ClinicalHistoryFieldsComponent, PhoneInputComponent, SearchableSelectComponent],
  templateUrl: './dynamic-form-renderer.component.html',
  styleUrl: './dynamic-form-renderer.component.css',
})
export class DynamicFormRendererComponent {
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  focusFirstInvalidField(): void {
    const field = this.fields().find(
      (field) => this.shouldRenderField(field.key) && !this.validField(field),
    );
    const row = Array.from(
      this.host.nativeElement.querySelectorAll<HTMLElement>('[data-field-key]'),
    ).find((row) => row.dataset['fieldKey'] === field?.key);
    afterNextRender(() => row?.querySelector<HTMLElement>('input, select, textarea, button[role="combobox"]')?.focus(), { injector: this.injector });
  }
  readonly definition = input<WizardFormDefinition>({ categories: [] });
  readonly values = input<WizardFormValues>({});
  readonly formulaResults = input<WizardFormulaResults>({});
  readonly readonly = input(false);
  readonly selectedReadOnlyCategory = input<string>();
  readonly showErrors = input(false);
  readonly preserveExistingPhones = input(false);
  readonly fieldNotice = input<{ key: string; template: TemplateRef<unknown> }>();
  private readonly phones = viewChildren(PhoneInputComponent);
  readonly isPhoneField = isPhoneField;
  phoneValue(field: WizardFieldDefinition): string | null {
    const value = this.currentValues()[field.key];
    return typeof value === 'string' ? value : null;
  }
  booleanSelectValue(field: WizardFieldDefinition): string {
    const value = this.currentValues()[field.key];
    return value === true ? 'true' : value === false ? 'false' : '';
  }
  setBooleanSelectValue(field: WizardFieldDefinition, raw: string): void {
    this.setValue(field, raw === 'true' ? true : raw === 'false' ? false : null);
  }
  readonly encounter = input(false);
  readonly headingLevel = input<2 | 3>(3);
  private readonly touchedFields = linkedSignal({
    source: this.definition,
    computation: () => new Set<string>(),
  });

  onFieldFocusOut(field: WizardFieldDefinition, event: FocusEvent): void {
    if (this.readonly() || isPhoneField(field)) return;
    const next = event.relatedTarget;
    if (next instanceof Element &&
        ((event.currentTarget as HTMLElement).contains(next) ||
         (field.type === 'DATE' && next.closest('mat-datepicker-content')) ||
         (field.type === 'SELECT' && next.closest('.dc-ss-panel')))) return;

    if (!this.touchedFields().has(field.key)) {
      this.touchedFields.update(fields => new Set(fields).add(field.key));
    }
    this.fieldBlur.emit(field.key);
  }

  visibleFieldError(field: WizardFieldDefinition): string | null {
    return !this.readonly() && (this.showErrors() || this.touchedFields().has(field.key))
      ? this.fieldError(field)
      : null;
  }
  readonly valuesChange = output<WizardFormValues>();
  readonly fieldBlur = output<string>();
  readonly validityChange = output<boolean>();
  readonly currentValues = signal<WizardFormValues>({});
  private readonly rawNumbers = signal<Record<string, string>>({});
  private readonly resultValues = signal<WizardFormValues>({});
  readonly enabledCategories = computed(() =>
    this.definition().categories.filter((category) => category.enabled),
  );
  readonly fields = computed(() =>
    this.definition().categories.flatMap((category) => category.fields),
  );
  readonly todayIso = todayDate();
  readonly formValid = computed(
    () =>
      this.fields().every((field) => !this.isFieldVisible(field.key) || this.validField(field)),
  );
  setHistoryValues(values: WizardFormValues): void {
    if (this.readonly()) return;
    this.currentValues.set(structuredClone(values));
    this.valuesChange.emit(structuredClone(inputValues(this.definition(), values)));
  }

  constructor() {
    effect(() => {
      const definition = this.definition(),
        values = inputValues(definition, this.values());
      untracked(() => {
        this.currentValues.set(structuredClone(values));
        this.rawNumbers.update((raw) =>
          Object.fromEntries(
            Object.entries(raw).filter(
              ([key, text]) =>
                definition.categories.some((category) =>
                  category.fields.some((field) => field.key === key && field.type === 'NUMBER'),
                ) && Object.is(parseNumberInput(text), values[key]),
            ),
          ),
        );
      });
    });
    effect(() => {
      this.formulaResults();
      untracked(() => this.resultValues.set(structuredClone(this.values())));
    });
    effect(() => this.validityChange.emit(this.formValid()));
  }
  setValue(field: WizardFieldDefinition, value: unknown): void {
    if (this.readonly() || field.type === 'FORMULA') return;
    this.rawNumbers.update((raw) => {
      const next = { ...raw };
      delete next[field.key];
      return next;
    });
    this.currentValues.update((values) => ({
      ...values,
      [field.key]: (value === '' ? null : value) as WizardValue,
      ...(CLINICAL_HISTORY_GROUPS.some(group => group.status === field.key) && value !== 'PRESENT'
        ? Object.fromEntries(CLINICAL_HISTORY_GROUPS.filter(group => group.status === field.key && this.fields().some(item => item.key === group.details)).map(group => [group.details, null]))
        : {}),
    }));
    this.valuesChange.emit(structuredClone(inputValues(this.definition(), this.currentValues())));
  }
  isFieldVisible(key: string): boolean {
    return key !== 'followUpDate' && key !== 'encounter.followUpDate' && isWizardFieldVisible(this.definition(), this.currentValues(), key);
  }
  shouldRenderField(key: string): boolean {
    if (!this.isFieldVisible(key)) return false;
    const group = CLINICAL_HISTORY_GROUPS.find(group => group.details === key);
    return this.readonly() || !group || !this.isFieldVisible(group.status) ||
      this.currentValues()[group.status] === 'PRESENT';
  }

  isFieldRequired(field: WizardFieldDefinition): boolean {
    const group = CLINICAL_HISTORY_GROUPS.find(group => group.details === field.key);
    return group && this.isFieldVisible(group.status)
      ? this.currentValues()[group.status] === 'PRESENT'
      : field.required;
  }

  setNumberValue(field: WizardFieldDefinition, raw: string): void {
    if (this.readonly()) return;
    this.setValue(field, parseNumberInput(raw));
    this.rawNumbers.update((values) => ({ ...values, [field.key]: raw }));
  }
  numberInput(field: WizardFieldDefinition): string | number {
    return (
      this.rawNumbers()[field.key] ??
      (this.currentValues()[field.key] as string | number | null) ??
      ''
    );
  }
  fieldError(field: WizardFieldDefinition): string | null {
    if (isPhoneField(field)) {
      const control = this.phones().find(phone => phone.inputId() === 'field-' + field.key);
      if (control) return control.validationMessage();
    }
    const values = this.currentValues();
    const controlledDetail = CLINICAL_HISTORY_GROUPS.find(group => group.details === field.key);
    if (controlledDetail && this.isFieldVisible(controlledDetail.status)) {
      if (values[controlledDetail.status] !== 'PRESENT') return null;
      const details = String(values[field.key] ?? '').trim();
      if (!details) return 'Detallá la información seleccionada.';
      if (details.length > 4000) return 'Ingresá hasta 4000 caracteres.';
    }
    const status = CLINICAL_HISTORY_GROUPS.find(group => group.status === field.key);
    if (status && this.isFieldVisible(status.details) && values[field.key] !== 'PRESENT' &&
        String(values[status.details] ?? '').trim()) {
      return 'Indicá si hay información para conservar el detalle registrado, o elegí una opción negativa para quitarlo.';
    }
    if (field.key === 'gestationalAgeWeeks' && (values[field.key] === null || values[field.key] === undefined || values[field.key] === '')) {
      const extraDays = values['gestationalAgeDays'];
      if (typeof extraDays === 'number' && extraDays > 0 && this.isFieldVisible('gestationalAgeDays')) {
        return 'Completá las semanas de edad gestacional (22 a 44) cuando indicás días adicionales.';
      }
    }
    if (field.key === 'gestationalAgeDays' && typeof values[field.key] === 'number' && (values[field.key] as number) > 0) {
      if (values['gestationalAgeWeeks'] === 44) {
        return 'Con 44 semanas de edad gestacional los días adicionales deben ser 0.';
      }
    }
    return wizardFieldError(field, this.currentValues()[field.key], this.todayIso);
  }
  validField(field: WizardFieldDefinition): boolean {
    return !this.fieldError(field);
  }
  isBirthDateField(key: string): boolean {
    return isBirthDateField(key);
  }
  displayValue(field: WizardFieldDefinition): string {
    const value = this.currentValues()[field.key];
    if (value === null || value === undefined || value === '') return 'Sin respuesta';
    if (field.type === 'BOOLEAN')
      return value === true ? 'Sí' : value === false ? 'No' : 'Respuesta inválida';
    if (field.type === 'DATE' && validIsoDate(value)) {
      const [year, month, day] = (value as string).split('-');
      return `${day}/${month}/${year}`;
    }
    if (field.type === 'SELECT')
      return field.options?.find((option) => option.value === value)?.label ?? 'Respuesta inválida';
    return String(value);
  }
  formulaText(field: WizardFieldDefinition): string {
    const result = this.formulaResults()[field.key];
    if (!result) return 'Se calcula al guardar';
    if (
      JSON.stringify(inputValues(this.definition(), this.resultValues())) !==
      JSON.stringify(this.currentValues())
    )
      return 'Se actualizará al guardar';
    const labels: Record<string, string> = {
      READY: 'Resultado disponible',
      MISSING_INPUT: 'Faltan datos para calcular',
      DIVISION_BY_ZERO: 'No se puede dividir por cero',
      NOT_APPLICABLE: 'No corresponde calcular',
      INVALID_INPUT: 'Revisá los datos del cálculo',
    };
    if (
      result.status === 'READY' &&
      typeof result.value === 'number' &&
      Number.isFinite(result.value)
    )
      return (
        new Intl.NumberFormat('es-AR', { maximumFractionDigits: 6 }).format(result.value) +
        (field.unit ? ` ${field.unit}` : '')
      );
    return labels[result.status] ?? 'Resultado no disponible';
  }
}
