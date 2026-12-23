import { InteractionStatusService } from '../../core/services/interaction-status.service';
import { ClinicalContextService } from '../../core/services/clinical-context.service';
import { UserClockService } from '../../core/services/user-clock.service';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  OnDestroy,
  OnInit,
  output,
  viewChild,
  signal,
  untracked,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ClinicalEncounterService } from '../../core/services/clinical-encounter.service';
import { EncounterTemplateService } from '../../core/services/encounter-template.service';
import { EncounterTemplate } from '../../core/models/encounter-template.model';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { AuthService } from '../../core/services/auth.service';
import { ActivePatientService } from '../../core/services/active-patient.service';
import { PatientEncountersStore } from '../patient-record/patient-encounters/patient-encounters.store';
import {
  ClinicalEncounterDetail,
  CONSULTATION_TYPE_OPTIONS,
  ConsultationType,
} from '../../core/models/clinical-encounter.model';
import { WorkspaceSetup } from '../../core/models/workspace.model';
import {
  WizardFormDefinition,
  WizardFormValues,
  withClinicalHistory,
  visibleEncounterForm,
} from '../../core/models/wizard-definition.model';
import {
  DynamicFormRendererComponent,
  inputValues,
} from '../dynamic-form-renderer/dynamic-form-renderer.component';
import { ClinicalHistoryReferenceComponent } from './clinical-history-reference.component';
import {
  userDateTime,
  conflictKind,
  errorMessage,
  retainCompatibleValues,
} from '../dynamic-form-renderer/clinical-form-ui';

let nextEncounterFormId = 0;

@Component({
  selector: 'app-encounter-form',
  imports: [DynamicFormRendererComponent, ClinicalHistoryReferenceComponent],
  templateUrl: './encounter-form.component.html',
  styleUrl: './encounter-form.component.css',
})
export class EncounterFormComponent implements OnInit, OnDestroy {
  private readonly instanceId = nextEncounterFormId++;
  readonly consultationTypeName = 'consultation-type-' + this.instanceId;
  readonly templateRadioName = 'encounter-template-' + this.instanceId;
  private readonly interaction = inject(InteractionStatusService);
  private readonly clinicalScope = inject(ClinicalContextService);
  private readonly encounterService = inject(ClinicalEncounterService);
  private readonly templateService = inject(EncounterTemplateService);
  private readonly workspaceStore = inject(WorkspaceStore);
  private readonly auth = inject(AuthService);
  private readonly activePatient = inject(ActivePatientService, { optional: true });
  private readonly historyStore = inject(PatientEncountersStore, { optional: true });

  private epoch = 0;
  private destroyed = false;
  private owner = '';
  private contextPatient: number | null = null;
  private userManuallySelectedTemplate = false;

  readonly patientId = input.required<number>();
  readonly patientName = input<string>('');
  readonly previousEncountersCount = input<number>(0);

  readonly cancel = output<void>();
  readonly encounterCreated = output<ClinicalEncounterDetail>();

  readonly consultationType = signal<ConsultationType>('FIRST_VISIT');
  private readonly clock = inject(UserClockService);
  get timeZone(): string {
    return this.clock.timeZone();
  }
  readonly recordedInstant = signal<string>(new Date().toISOString());
  readonly encounterDay = computed(() => {
    try {
      return userDateTime(this.recordedInstant()).day;
    } catch {
      return '';
    }
  });
  readonly encounterTime = computed(() => {
    try {
      return userDateTime(this.recordedInstant()).time;
    } catch {
      return '';
    }
  });
  readonly definition = signal<WizardFormDefinition | null>(null);
  readonly templates = signal<EncounterTemplate[]>([]);
  readonly selectedTemplate = signal<EncounterTemplate | null>(null);
  readonly pendingTemplateSwitch = signal<EncounterTemplate | null>(null);
  readonly templateSelectionHint = signal<string | null>(null);
  readonly workspace = signal<WorkspaceSetup | null>(null);
  readonly dynamicFormData = signal<WizardFormValues>({});
  readonly isDynamicFormValid = signal(false);
  readonly submissionAttempted = signal(false);
  private readonly formRenderer = viewChild(DynamicFormRendererComponent);
  readonly isLoading = signal(false);
  readonly isSubmitting = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly hasConflict = signal(false);
  readonly remoteWorkspace = signal<WorkspaceSetup | null>(null);

  readonly formattedCurrentDateTime = computed(() => {
    const instant = this.recordedInstant();
    if (!instant) return '';
    try {
      const parts = userDateTime(instant);
      const match = parts.day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!match) return `${parts.day} ${parts.time} hs`;
      return `${match[3]}/${match[2]}/${match[1]} a las ${parts.time} hs`;
    } catch {
      return instant;
    }
  });

  readonly readonly = computed(
    () =>
      this.isLoading() ||
      this.isSubmitting() ||
      this.hasConflict() ||
      this.identity() !== this.owner ||
      this.patientId() !== this.contextPatient,
  );

  readonly allConsultationTypes = CONSULTATION_TYPE_OPTIONS;

  readonly isFirstVisitLocked = computed(() => this.previousEncountersCount() <= 0);

  readonly availableConsultationTypes = computed(() => {
    if (this.isFirstVisitLocked()) {
      return this.allConsultationTypes.filter((type) => type.value === 'FIRST_VISIT');
    }
    return this.allConsultationTypes.filter((type) => type.value !== 'FIRST_VISIT');
  });

  get consultationTypes(): readonly { value: ConsultationType; label: string }[] {
    return this.availableConsultationTypes();
  }

  selectConsultationType(type: ConsultationType): void {
    if (this.readonly() || this.isFirstVisitLocked()) {
      return;
    }
    this.consultationType.set(type);
    this.historyStore?.setEncounterDraft(this.dynamicFormData(), type, this.recordedInstant());
  }

  constructor() {
    effect(() => {
      const isLocked = this.isFirstVisitLocked();
      untracked(() => {
        if (isLocked) {
          this.consultationType.set('FIRST_VISIT');
        } else if (this.consultationType() === 'FIRST_VISIT') {
          this.consultationType.set('FOLLOW_UP');
        }
      });
    });

    effect(() => {
      const patientId = this.patientId();
      const identity = this.identity();
      untracked(() => {
        if (identity === this.owner && patientId === this.contextPatient) {
          return;
        }
        this.epoch++;
        this.owner = identity;
        this.contextPatient = patientId;
        this.userManuallySelectedTemplate = false;
        this.pendingTemplateSwitch.set(null);
        this.templateSelectionHint.set(null);
        this.isLoading.set(false);
        this.isSubmitting.set(false);
        this.resetForm();
        if (patientId) {
          void this.loadForm();
        }
      });
    });

    effect(() => {
      const encounters = this.historyStore?.encounters?.();
      const loadingEncounters = this.historyStore?.isLoadingEncounters?.();
      const activePat = this.activePatient?.activePatient?.();
      untracked(() => {
        if (
          loadingEncounters ||
          this.isLoading() ||
          this.userManuallySelectedTemplate ||
          this.hasEnteredValues() ||
          this.historyStore?.encounterDraftTemplateId?.() != null
        ) {
          return;
        }
        const activeTemplates = this.templates();
        if (activeTemplates.length < 2) return;
        const resolved = this.resolveDefaultTemplate(activeTemplates);
        if (
          resolved.template &&
          (resolved.source === 'last-encounter' || resolved.source === 'age') &&
          resolved.template.id !== this.selectedTemplate()?.id
        ) {
          this.applyResolvedTemplate(resolved);
        } else if (!this.selectedTemplate() && resolved.template) {
          this.applyResolvedTemplate(resolved);
        }
        void encounters;
        void activePat;
      });
    });
  }

  ngOnInit(): void {
    if (!this.definition()) {
      this.resetForm();
      void this.loadForm();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.epoch++;
  }

  async loadForm(): Promise<void> {
    const patientId = this.patientId();
    if (
      !patientId ||
      this.isLoading() ||
      this.isSubmitting() ||
      this.identity() !== this.owner ||
      patientId !== this.contextPatient
    ) {
      return;
    }

    const epoch = this.epoch;
    this.isLoading.set(true);
    this.errorMessage.set(null);

    try {
      const workspace = await this.workspaceStore.loadSetup();
      if (!this.alive(epoch)) return;
      if (!workspace?.onboardingCompleted || !workspace.definition) {
        throw new Error('El formulario clínico no está disponible.');
      }
      this.workspace.set(structuredClone(workspace));
      const templatesRes = await firstValueFrom(this.templateService.list()).catch(() => null);
      if (!this.alive(epoch)) return;
      const activeTemplates = templatesRes?.templates ?? [];
      this.templates.set(activeTemplates);
      if (activeTemplates.length === 1) {
        this.selectedTemplate.set(activeTemplates[0]);
        this.definition.set(withClinicalHistory(visibleEncounterForm(activeTemplates[0].formDefinition)));
        this.templateSelectionHint.set(null);
      } else if (activeTemplates.length >= 2) {
        const resolved = this.resolveDefaultTemplate(activeTemplates);
        this.applyResolvedTemplate(resolved);
      } else {
        this.selectedTemplate.set(null);
        this.templateSelectionHint.set(null);
        this.definition.set(withClinicalHistory(visibleEncounterForm(workspace.definition.encounterForm)));
      }
    } catch (error) {
      if (this.alive(epoch)) {
        this.errorMessage.set(
          errorMessage(error, 'No pudimos cargar el formulario de historia clínica.'),
        );
      }
    } finally {
      if (this.alive(epoch)) {
        this.isLoading.set(false);
      }
    }
  }

  onDynamicDataChange(values: WizardFormValues): void {
    if (!this.readonly()) {
      this.dynamicFormData.set(structuredClone(values));
      this.historyStore?.setEncounterDraft(values, this.consultationType(), this.recordedInstant());
    }
  }
  reviewHistory(values: WizardFormValues): void {
    this.onDynamicDataChange({ ...this.dynamicFormData(), ...values });
  }

  onDynamicFormValidityChange(valid: boolean): void {
    this.isDynamicFormValid.set(valid);
  }

  async submitEncounter(): Promise<void> {
    if (this.readonly()) return;
    this.submissionAttempted.set(true);
    if (!this.isDynamicFormValid()) {
      this.formRenderer()?.focusFirstInvalidField();
      return;
    }
    const workspace = this.workspace();
    const definition = this.definition();
    const patientId = this.patientId();

    if (!workspace || !definition || !patientId || !this.isDynamicFormValid() || this.readonly()) {
      return;
    }

    const epoch = this.epoch;
    this.isSubmitting.set(true);
    this.errorMessage.set(null);

    const effectiveConsultationType = this.isFirstVisitLocked()
      ? 'FIRST_VISIT'
      : this.consultationType() === 'FIRST_VISIT'
        ? 'FOLLOW_UP'
        : this.consultationType();

    try {
      const created = await firstValueFrom(
        this.encounterService.create({
          patientId,
          workspaceVersion: workspace.version,
          consultationType: effectiveConsultationType,
          ...(this.selectedTemplate()
            ? {
                templateId: this.selectedTemplate()!.id,
                templateVersion: this.selectedTemplate()!.version,
              }
            : {}),
          values: inputValues(visibleEncounterForm(definition), this.dynamicFormData()),
        }),
      );

      if (!this.alive(epoch)) return;
      if (created.patientId !== patientId) {
        throw new Error('La consulta recibida corresponde a otro paciente.');
      }

      this.historyStore?.clearEncounterDraft();
      this.interaction.notifySuccess('La consulta se registró correctamente.');
      this.encounterCreated.emit(created);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('encounter-created', { detail: created }));
      }
      this.isSubmitting.set(false);
      this.definition.set(null);
      this.userManuallySelectedTemplate = false;
      this.pendingTemplateSwitch.set(null);
      this.templateSelectionHint.set(null);
      this.selectedTemplate.set(this.resolveDefaultTemplate(this.templates()).template);
      this.epoch++;
    } catch (error) {
      if (this.alive(epoch)) {
        this.hasConflict.set(conflictKind(error) === 'workspace');
        this.errorMessage.set(
          errorMessage(
            error,
            'No pudimos guardar la historia clínica. Tus respuestas se conservan.',
          ),
        );
      }
    } finally {
      if (epoch === this.epoch && !this.destroyed) {
        this.isSubmitting.set(false);
      }
    }
  }

  async reviewRemote(): Promise<void> {
    if (
      !this.hasConflict() ||
      this.isLoading() ||
      this.isSubmitting() ||
      this.identity() !== this.owner ||
      this.patientId() !== this.contextPatient
    ) {
      return;
    }

    const epoch = this.epoch;
    this.isLoading.set(true);
    this.remoteWorkspace.set(null);

    try {
      const remote = await this.workspaceStore.loadSetup(true);
      if (this.alive(epoch) && remote?.onboardingCompleted && remote.definition) {
        this.remoteWorkspace.set(structuredClone(remote));
      }
    } catch (error) {
      if (this.alive(epoch)) {
        this.errorMessage.set(errorMessage(error, 'No pudimos consultar la configuración actual.'));
      }
    } finally {
      if (this.alive(epoch)) {
        this.isLoading.set(false);
      }
    }
  }

  async useRemoteWorkspace(): Promise<void> {
    const remote = this.remoteWorkspace();
    const previous = this.definition();
    if (
      !remote?.definition ||
      !previous ||
      this.isLoading() ||
      this.isSubmitting() ||
      this.identity() !== this.owner ||
      this.patientId() !== this.contextPatient
    ) {
      return;
    }

    const epoch = this.epoch;
    const templatesRes = await firstValueFrom(this.templateService.list()).catch(() => null);
    if (!this.alive(epoch)) return;

    const activeTemplates = templatesRes?.templates ?? this.templates();
    this.templates.set(activeTemplates);

    const currentTplId = this.selectedTemplate()?.id ?? null;
    const matchedTemplate =
      (currentTplId !== null ? activeTemplates.find((t) => t.id === currentTplId) : null) ??
      this.resolveDefaultTemplate(activeTemplates).template;

    const nextSource = matchedTemplate
      ? matchedTemplate.formDefinition
      : remote.definition.encounterForm;
    const next = withClinicalHistory(visibleEncounterForm(nextSource));
    this.selectedTemplate.set(matchedTemplate);
    this.dynamicFormData.set(retainCompatibleValues(previous, next, this.dynamicFormData()));
    this.workspace.set(structuredClone(remote));
    this.definition.set(next);
    this.hasConflict.set(false);
    this.remoteWorkspace.set(null);
    this.errorMessage.set(null);
  }

  resetForm(force = false): void {
    this.submissionAttempted.set(false);
    this.workspace.set(null);
    this.definition.set(null);
    this.errorMessage.set(null);
    this.hasConflict.set(false);
    this.remoteWorkspace.set(null);

    const draftValues = !force ? this.historyStore?.encounterDraftValues() : null;
    const draftType = !force ? this.historyStore?.encounterDraftConsultationType() : null;
    const draftInstant = !force ? this.historyStore?.encounterDraftInstant() : null;

    if (draftValues && Object.keys(draftValues).length > 0) {
      this.dynamicFormData.set(structuredClone(draftValues));
    } else {
      this.dynamicFormData.set({});
      this.isDynamicFormValid.set(false);
      this.submissionAttempted.set(false);
    }

    if (draftType) {
      this.consultationType.set(draftType);
    } else {
      this.consultationType.set(this.previousEncountersCount() <= 0 ? 'FIRST_VISIT' : 'FOLLOW_UP');
    }

    if (draftInstant) {
      this.recordedInstant.set(draftInstant);
    } else {
      this.recordedInstant.set(new Date().toISOString());
    }
  }

  onTemplateTileClick(template: EncounterTemplate): void {
    if (this.readonly() || template.id === this.selectedTemplate()?.id) return;
    const nextDef = withClinicalHistory(visibleEncounterForm(template.formDefinition));
    const currentDef = this.definition();
    const currentValues = this.dynamicFormData();
    const retained = currentDef ? retainCompatibleValues(currentDef, nextDef, currentValues) : {};
    const losesValues = Object.entries(currentValues).some(
      ([key, value]) => this.isNonEmptyValue(value) && !(key in retained),
    );
    if (losesValues) {
      this.pendingTemplateSwitch.set(template);
      return;
    }
    this.applyTemplateSwitch(template, retained);
  }

  confirmTemplateSwitch(): void {
    const target = this.pendingTemplateSwitch();
    if (!target) return;
    const nextDef = withClinicalHistory(visibleEncounterForm(target.formDefinition));
    const currentDef = this.definition();
    const retained = currentDef
      ? retainCompatibleValues(currentDef, nextDef, this.dynamicFormData())
      : {};
    this.applyTemplateSwitch(target, retained);
  }

  cancelTemplateSwitch(): void {
    this.pendingTemplateSwitch.set(null);
  }

  selectTemplate(template: EncounterTemplate): void {
    this.applyTemplateSwitch(template, {});
  }

  private applyTemplateSwitch(template: EncounterTemplate, retainedValues: WizardFormValues): void {
    this.userManuallySelectedTemplate = true;
    this.pendingTemplateSwitch.set(null);
    this.templateSelectionHint.set(null);
    this.selectedTemplate.set(template);
    this.definition.set(withClinicalHistory(visibleEncounterForm(template.formDefinition)));
    this.dynamicFormData.set(structuredClone(retainedValues));
    this.submissionAttempted.set(false);
    this.historyStore?.setEncounterDraftTemplate?.(template.id);
    this.historyStore?.setEncounterDraft?.(
      retainedValues,
      this.consultationType(),
      this.recordedInstant(),
    );
  }

  private resolveDefaultTemplate(activeTemplates: EncounterTemplate[]): {
    template: EncounterTemplate | null;
    source: 'draft' | 'last-encounter' | 'age' | 'default' | null;
  } {
    if (activeTemplates.length === 0) {
      return { template: null, source: null };
    }
    if (activeTemplates.length === 1) {
      return { template: activeTemplates[0], source: 'default' };
    }

    const draftTemplateId = this.historyStore?.encounterDraftTemplateId?.() ?? null;
    if (draftTemplateId !== null) {
      const draftMatch = activeTemplates.find((t) => t.id === draftTemplateId) ?? null;
      if (draftMatch) {
        return { template: draftMatch, source: 'draft' };
      }
    }

    const encounters = this.historyStore?.encounters?.() ?? [];
    for (const enc of encounters) {
      if (enc.encounterTemplateId != null) {
        const match = activeTemplates.find((t) => t.id === enc.encounterTemplateId) ?? null;
        if (match) {
          return { template: match, source: 'last-encounter' };
        }
      }
    }

    const patient = this.activePatient?.activePatient?.();
    if (patient && patient.id === this.patientId() && patient.birthDate) {
      const ageMonths = this.patientAgeInMonths(patient.birthDate);
      if (ageMonths !== null) {
        const targetCode =
          ageMonths < 2
            ? 'pediatrics_newborn'
            : ageMonths < 60
              ? 'pediatrics_early_childhood'
              : 'pediatrics_older_children';
        const ageMatch = activeTemplates.find((t) => t.sourceDefaultCode === targetCode) ?? null;
        if (ageMatch) {
          return { template: ageMatch, source: 'age' };
        }
      }
    }

    const fallback = activeTemplates.find((t) => t.selected) ?? activeTemplates[0] ?? null;
    return { template: fallback, source: fallback ? 'default' : null };
  }

  private applyResolvedTemplate(resolved: {
    template: EncounterTemplate | null;
    source: 'draft' | 'last-encounter' | 'age' | 'default' | null;
  }): void {
    if (!resolved.template) {
      this.selectedTemplate.set(null);
      this.definition.set(null);
      this.templateSelectionHint.set(null);
      return;
    }
    this.selectedTemplate.set(resolved.template);
    this.definition.set(withClinicalHistory(visibleEncounterForm(resolved.template.formDefinition)));
    if (resolved.source === 'last-encounter') {
      this.templateSelectionHint.set('Preseleccionada según la última consulta de este paciente.');
    } else if (resolved.source === 'age') {
      this.templateSelectionHint.set('Sugerida automáticamente según la edad del paciente.');
    } else {
      this.templateSelectionHint.set(null);
    }
  }

  private patientAgeInMonths(birthDate: string): number | null {
    const birth = new Date(birthDate + 'T00:00:00');
    const now = new Date(this.clock.day() + 'T00:00:00');
    if (Number.isNaN(birth.getTime()) || Number.isNaN(now.getTime())) return null;
    let months =
      (now.getFullYear() - birth.getFullYear()) * 12 + (now.getMonth() - birth.getMonth());
    if (now.getDate() < birth.getDate()) {
      months--;
    }
    return Math.max(0, months);
  }

  countTemplateCategories(template: EncounterTemplate): number {
    return visibleEncounterForm(template.formDefinition).categories.filter((c) => c.enabled).length;
  }

  countTemplateFields(template: EncounterTemplate): number {
    return visibleEncounterForm(template.formDefinition)
      .categories.filter((c) => c.enabled)
      .reduce((sum, c) => sum + c.fields.length, 0);
  }

  private isNonEmptyValue(value: unknown): boolean {
    return (
      value !== null &&
      value !== undefined &&
      value !== '' &&
      !(Array.isArray(value) && value.length === 0)
    );
  }

  private hasEnteredValues(): boolean {
    return Object.values(this.dynamicFormData()).some((v) => this.isNonEmptyValue(v));
  }

  onCancel(): void {
    if (!this.isSubmitting()) {
      this.epoch++;
      this.historyStore?.clearEncounterDraft();
      this.resetForm(true);
      this.cancel.emit();
    }
  }

  private readonly identity = computed(() =>
    JSON.stringify([this.auth.currentUser()?.id ?? '', this.clinicalScope.id()]),
  );

  private alive(epoch: number): boolean {
    return (
      !this.destroyed &&
      epoch === this.epoch &&
      this.identity() === this.owner &&
      this.patientId() === this.contextPatient
    );
  }
}
