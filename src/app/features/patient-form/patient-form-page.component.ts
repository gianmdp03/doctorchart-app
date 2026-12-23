import { InteractionStatusService } from '../../core/services/interaction-status.service';
import { ClinicalContextService } from '../../core/services/clinical-context.service';
import {
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  viewChild,
  signal,
  afterEveryRender,
} from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { FormField, form } from '@angular/forms/signals';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { PatientService } from '../../core/services/patient.service';
import { AuthService } from '../../core/services/auth.service';
import { ActivePatientService } from '../../core/services/active-patient.service';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { StaffPortalService } from '../staff/staff-portal.service';
import { staffError } from '../staff/staff.service';
import {
  PatientPrefillCandidate,
  PatientPrefillService,
  applyPrefillCandidateToForm,
  formatArgentineDni,
} from '../../core/services/patient-prefill.service';
import { PatientDetailDTO } from '../../core/models/patient.model';
import { WorkspaceSetup } from '../../core/models/workspace.model';
import {
  WizardFormDefinition,
  WizardFormValues,
  WizardFormulaResults,
  withClinicalHistory,
  withPatientAffiliateField,
  withPerinatalGrowthFields,
} from '../../core/models/wizard-definition.model';
import {
  DynamicFormRendererComponent,
  inputValues,
} from '../dynamic-form-renderer/dynamic-form-renderer.component';
import {
  conflictKind,
  errorMessage,
  retainCompatibleValues,
} from '../dynamic-form-renderer/clinical-form-ui';

@Component({
  selector: 'app-patient-form-page',
  imports: [DynamicFormRendererComponent, FormField],
  templateUrl: './patient-form-page.component.html',
  styleUrl: './patient-form-page.component.css',
})
export class PatientFormPageComponent implements OnInit {
  private readonly interaction = inject(InteractionStatusService);
  private readonly clinicalScope = inject(ClinicalContextService);
  private readonly document = inject(DOCUMENT);
  private focusedHistory = false;
  constructor() {
    afterEveryRender(() => {
      const fragment = this.route.snapshot?.fragment;
      if (this.focusedHistory || !fragment) return;
      const elementId =
        fragment === 'clinical-history'
          ? 'clinical-history'
          : fragment === 'perinatal-history' || fragment === 'record-category-perinatal_history'
            ? 'perinatal-history'
            : null;
      if (!elementId) return;
      const target = this.document.getElementById(elementId);
      if (target) {
        target.scrollIntoView?.({ block: 'start' });
        target.focus({ preventScroll: true });
        this.focusedHistory = true;
      }
    });
    if (this.staffMode) {
      let lastIdentity = '';
      effect(() => {
        const loaded = this.staffPortal.loaded();
        const id = this.identity();
        if (!loaded || id === lastIdentity) return;
        lastIdentity = id;
        this.owner = id;
        this.staffCreatedName.set(null);
        const editId = this.patientId();
        if (this.isEditMode() && editId) {
          void this.loadPatientForEdit(editId);
        } else if (!this.isEditMode()) {
          void this.loadCreateForm();
        }
      });
      effect(() => {
        this.staffPortal.busy.set(this.isSubmitting());
      });
    }
  }
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly patientService = inject(PatientService);
  private readonly activePatientService = inject(ActivePatientService);
  private readonly workspaceStore = inject(WorkspaceStore);
  private readonly auth = inject(AuthService);
  private readonly staffPortal = inject(StaffPortalService);
  private readonly prefillService = inject(PatientPrefillService);
  private readonly destroyRef = inject(DestroyRef);

  readonly staffMode = !!this.route.snapshot?.data?.['staffMode'];
  readonly staffCreatedName = signal<string | null>(null);
  readonly staffCanViewPatients = computed(() => !this.staffMode || this.staffPortal.canClinical('patients_view'));
  readonly staffCanViewAgenda = computed(() => this.staffMode && this.staffPortal.hasPermission('view') && this.staffPortal.doctorClinicAssignments().length > 0);
  readonly backButtonLabel = computed(() => {
    if (this.isEditMode()) {
      return this.staffMode && !this.staffPortal.canClinical('prescriptions_print') && !this.staffPortal.canClinical('summaries_download')
        ? 'Volver al Directorio'
        : 'Volver a la Ficha';
    }
    if (this.staffMode && !this.staffPortal.canClinical('patients_view')) {
      return this.staffCanViewAgenda() ? 'Volver a la Agenda' : 'Volver';
    }
    return 'Volver al Directorio';
  });

  private epoch = 0;
  private destroyed = false;
  private owner = '';

  readonly isEditMode = signal(false);
  readonly patientId = signal<number | null>(null);
  readonly record = signal<PatientDetailDTO | null>(null);
  readonly correctionReason = signal('');
  readonly workspace = signal<WorkspaceSetup | null>(null);
  readonly definition = signal<WizardFormDefinition | null>(null);
  readonly values = signal<WizardFormValues>({});
  readonly formulaResults = signal<WizardFormulaResults>({});
  readonly isFormValid = signal(false);
  readonly submissionAttempted = signal(false);
  private readonly formRenderer = viewChild(DynamicFormRendererComponent);
  readonly isSubmitting = signal(false);
  readonly isLoading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  private readonly dniCheck = signal<{
    dni: string;
    duplicate: boolean;
    patientId: number | null;
    prefillCandidates: PatientPrefillCandidate[];
  } | null>(null);
  readonly appliedPrefillSummary = signal<string | null>(null);
  readonly isCheckingDni = signal(false);
  readonly dniLookupModel = signal({ dni: '' });
  readonly dniLookupForm = form(this.dniLookupModel);
  readonly dniLookupNotice = signal<{ kind: 'error' | 'empty'; text: string } | null>(null);
  readonly formatDni = formatArgentineDni;
  readonly dniFieldKey = computed(() => {
    const fields = this.definition()?.categories.flatMap(category => category.fields) ?? [];
    return ['sys_dni', 'patient.nationalId', 'nationalId'].find(key => fields.some(field => field.key === key));
  });
  readonly duplicateDni = computed(() => {
    const check = this.dniCheck();
    return check?.duplicate && check.dni === this.currentDni() && this.identity() === this.owner ? check : null;
  });
  readonly prefillCandidates = computed(() => {
    if (this.isEditMode()) return [];
    const check = this.dniCheck();
    if (!check || check.duplicate || check.dni !== this.currentDni() || this.identity() !== this.owner) {
      return [];
    }
    return check.prefillCandidates;
  });
  readonly conflict = signal<'workspace' | 'record' | null>(null);
  readonly remoteWorkspace = signal<WorkspaceSetup | null>(null);
  readonly remoteRecord = signal<PatientDetailDTO | null>(null);

  readonly readonly = computed(
    () =>
      this.isSubmitting() ||
      this.isLoading() ||
      !!this.conflict() ||
      this.identity() !== this.owner,
  );

  readonly pageTitle = computed(() => {
    if (this.isEditMode()) {
      const name = this.record()?.fullName;
      return name ? `Editar Datos: ${name}` : 'Editar Datos del Paciente';
    }
    return 'Registrar Nuevo Paciente';
  });

  readonly pageSubtitle = computed(() => {
    if (this.isEditMode()) {
      return 'Actualizá los datos filiatorios y clínicos registrados en la ficha del paciente.';
    }
    return 'Completá los campos clínicos de tu configuración activa para incorporar el paciente al sistema.';
  });

  ngOnInit(): void {
    this.owner = this.identity();
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.epoch++;
    });

    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.epoch++;
      this.record.set(null);
      this.workspace.set(null);
      this.definition.set(null);
      this.values.set({});
      this.formulaResults.set({});
      this.correctionReason.set('');
      this.conflict.set(null);
      this.remoteRecord.set(null);
      this.remoteWorkspace.set(null);
      this.isFormValid.set(false);
      this.isSubmitting.set(false);
      this.submissionAttempted.set(false);
      this.dniCheck.set(null);
      this.appliedPrefillSummary.set(null);
      this.isCheckingDni.set(false);
      this.dniLookupModel.set({ dni: '' });
      this.dniLookupNotice.set(null);
      const idParam = params.get('id');
      if (idParam !== null) {
        const id = Number(idParam);
        this.isEditMode.set(true);
        if (Number.isSafeInteger(id) && id > 0) {
          this.patientId.set(id);
          void this.loadPatientForEdit(id);
          return;
        }
        this.patientId.set(null);
        this.isLoading.set(false);
        this.errorMessage.set('El identificador del paciente no es válido.');
        return;
      }
      this.patientId.set(null);
      this.isEditMode.set(false);
      this.staffCreatedName.set(null);
      if (!this.staffMode || this.staffPortal.loaded()) {
        void this.loadCreateForm();
      }
    });
  }

  private async loadPatientForEdit(id: number): Promise<void> {
    if (this.staffMode && (!this.staffPortal.doctorId() || !this.staffPortal.selectedSpecialtyId())) {
      this.isLoading.set(false);
      return;
    }
    const epoch = ++this.epoch;
    this.isLoading.set(true);
    this.errorMessage.set(null);
    try {
      const patient = this.staffMode
        ? await this.staffPortal.api.getPatient(
            this.staffPortal.doctorId(),
            this.staffPortal.selectedSpecialtyId()!,
            id,
          )
        : await firstValueFrom(this.patientService.getPatientById(id));
      if (!this.alive(epoch)) return;
      this.record.set(structuredClone(patient));
      this.correctionReason.set('');
      this.definition.set(withPerinatalGrowthFields(withPatientAffiliateField(withClinicalHistory(structuredClone(patient.formDefinitionSnapshot)))));
      this.values.set(structuredClone(patient.formValues));
      this.formulaResults.set(structuredClone(patient.formulaResults));
    } catch (error) {
      if (this.alive(epoch)) {
        this.errorMessage.set(
          this.staffMode
            ? staffError(error)
            : errorMessage(error, 'No pudimos cargar los datos del paciente para editar.'),
        );
      }
    } finally {
      if (this.alive(epoch)) {
        this.isLoading.set(false);
      }
    }
  }

  private async loadCreateForm(): Promise<void> {
    if (this.staffMode && (!this.staffPortal.doctorId() || !this.staffPortal.selectedSpecialtyId())) {
      this.isLoading.set(false);
      return;
    }
    const epoch = ++this.epoch;
    this.isLoading.set(true);
    this.errorMessage.set(null);
    try {
      const workspace = this.staffMode
        ? await this.staffPortal.api.patientForm(
            this.staffPortal.doctorId(),
            this.staffPortal.selectedSpecialtyId()!,
          )
        : await this.workspaceStore.loadSetup();
      if (!this.alive(epoch)) return;
      if (!workspace?.onboardingCompleted || !workspace.definition) {
        throw new Error(
          'Completá la configuración de tu especialidad antes de registrar pacientes.',
        );
      }
      this.workspace.set(structuredClone(workspace));
      const def = withPerinatalGrowthFields(withPatientAffiliateField(withClinicalHistory(structuredClone(workspace.definition.patientForm))));
      this.definition.set(def);
      if (!this.staffMode) {
        const draft = this.prefillService.takeDraft(this.auth.currentUser()?.id ?? '');
        if (draft) {
          this.applyBookingPrefill(draft.candidate, true);
          if (this.currentDni()) {
            void this.checkDni(false);
          }
        }
      }
    } catch (error) {
      if (this.alive(epoch)) {
        this.errorMessage.set(
          this.staffMode
            ? staffError(error)
            : errorMessage(error, 'No pudimos cargar el formulario de paciente.'),
        );
      }
    } finally {
      if (this.alive(epoch)) {
        this.isLoading.set(false);
      }
    }
  }

  onValuesChange(values: WizardFormValues): void {
    if (!this.readonly()) {
      const prevDni = this.currentDni();
      this.values.set(structuredClone(values));
      const nextDni = this.currentDni();
      if (this.dniCheck()?.dni !== nextDni) this.dniCheck.set(null);
      if (prevDni !== nextDni) {
        this.appliedPrefillSummary.set(null);
        this.dniLookupNotice.set(null);
      }
      this.formulaResults.set({});
    }
  }

  onFormValidityChange(valid: boolean): void {
    this.isFormValid.set(valid);
  }

  onFieldBlur(key: string): void {
    if (key === this.dniFieldKey() && !this.readonly()) void this.checkDni(false);
  }

  openDuplicatePatient(patientId: number): void {
    if (this.staffMode) {
      if (this.staffPortal.canClinical('prescriptions_print') || this.staffPortal.canClinical('summaries_download')) {
        void this.router.navigate(['/app/staff/patients', patientId]);
      } else if (this.staffPortal.canClinical('patients_edit')) {
        void this.router.navigate(['/app/staff/patients', patientId, 'edit']);
      } else if (this.staffPortal.canClinical('patients_view')) {
        void this.router.navigate(['/app/staff/patients']);
      }
      return;
    }
    void this.router.navigate(['/app/patients', patientId]);
  }

  applyBookingPrefill(candidate: PatientPrefillCandidate, fromNavigation = false): void {
    const def = this.definition();
    if (!def || (!fromNavigation && this.readonly()) || this.isEditMode()) return;
    const { values, filledLabels } = applyPrefillCandidateToForm(def, this.values(), candidate, !fromNavigation);
    this.values.set(values);
    this.formulaResults.set({});
    this.dniLookupNotice.set(null);
    if (filledLabels.length > 0) {
      const sourceLabel = candidate.source === 'PATIENT' ? 'otra especialidad' : 'el turno';
      this.appliedPrefillSummary.set(
        `Datos completados desde ${sourceLabel}: ${filledLabels.join(', ')}. Revisalos y completá el resto.`,
      );
    }
  }

  async submitDniLookup(event?: Event): Promise<void> {
    event?.preventDefault();
    if (this.readonly() || this.isCheckingDni() || this.isEditMode()) return;
    const digits = this.dniLookupModel().dni.replace(/[\s.-]/g, '').trim();
    if (!/^\d{6,8}$/.test(digits)) {
      this.dniLookupNotice.set({
        kind: 'error',
        text: 'Ingresá un DNI válido de 6 a 8 dígitos (sin letras).',
      });
      return;
    }
    this.dniLookupNotice.set(null);
    this.appliedPrefillSummary.set(null);
    const dniKey = this.dniFieldKey();
    if (dniKey && this.currentDni() !== digits) {
      this.values.update((prev) => ({ ...prev, [dniKey]: digits }));
      this.dniCheck.set(null);
    }
    await this.checkDni(false, { dni: digits, autoApplySingle: true, explicitLookup: true });
  }

  prefillPreviewFacts(candidate: PatientPrefillCandidate): string {
    const parts: string[] = [];
    if (candidate.phone) parts.push(candidate.phone);
    if (candidate.email) parts.push(candidate.email);
    if (candidate.insurance) {
      parts.push(candidate.plan ? `${candidate.insurance} (${candidate.plan})` : candidate.insurance);
    }
    if (candidate.affiliateNumber) parts.push(`Afiliado ${candidate.affiliateNumber}`);
    return parts.join(' · ');
  }

  private currentDni(): string {
    const value = this.values()[this.dniFieldKey() ?? ''];
    return typeof value === 'string' ? value.trim() : '';
  }

  private async checkDni(
    duplicate: boolean,
    options?: { dni?: string; autoApplySingle?: boolean; explicitLookup?: boolean },
  ): Promise<void> {
    const dni = (options?.dni ?? this.currentDni()).trim();
    if (!/^\d{6,8}$/.test(dni) || dni === this.record()?.nationalId?.trim()) {
      if (duplicate) this.errorMessage.set('Ya existe un paciente con este DNI en esta especialidad.');
      return;
    }
    if (!duplicate && !options?.explicitLookup && this.dniCheck()?.dni === dni) return;

    const check = { dni, duplicate, patientId: null, prefillCandidates: [] as PatientPrefillCandidate[] };
    const epoch = this.epoch;
    this.dniCheck.set(check);
    if (options?.explicitLookup) this.isCheckingDni.set(true);
    try {
      const res = this.staffMode
        ? await this.staffPortal.api.checkPatientDni(
            this.staffPortal.doctorId(),
            this.staffPortal.selectedSpecialtyId()!,
            dni,
          )
        : await firstValueFrom(this.patientService.checkDni(dni).pipe(takeUntilDestroyed(this.destroyRef)));
      if (this.alive(epoch) && this.dniCheck() === check) {
        const match = res.patientId === this.patientId() ? null : res.patientId;
        const isDup = duplicate || ('duplicate' in res ? Boolean(res.duplicate) : match !== null);
        const candidates = !isDup && Array.isArray(res.prefillCandidates) ? res.prefillCandidates : [];
        this.dniCheck.set({
          dni,
          duplicate: isDup,
          patientId: match,
          prefillCandidates: candidates,
        });
        if (options?.explicitLookup && !isDup) {
          if (candidates.length === 1 && options.autoApplySingle) {
            this.applyBookingPrefill(candidates[0]);
          } else if (candidates.length === 0) {
            this.dniLookupNotice.set({
              kind: 'empty',
              text: `No encontramos turnos previos con el DNI ${this.formatDni(dni)}. Podés completar los datos manualmente abajo.`,
            });
          }
        }
      }
    } catch {
      if (this.alive(epoch) && this.dniCheck() === check && !duplicate) this.dniCheck.set(null);
      if (this.alive(epoch) && options?.explicitLookup) {
        this.dniLookupNotice.set({
          kind: 'error',
          text: 'No pudimos consultar los datos de ese DNI. Intentá nuevamente.',
        });
      }
    } finally {
      if (options?.explicitLookup && this.alive(epoch)) {
        this.isCheckingDni.set(false);
      }
    }
  }

  cancel(): void {
    if (this.staffMode) {
      if (
        this.isEditMode() &&
        this.patientId() &&
        (this.staffPortal.canClinical('prescriptions_print') || this.staffPortal.canClinical('summaries_download'))
      ) {
        void this.router.navigate(['/app/staff/patients', this.patientId()]);
      } else if (this.staffPortal.canClinical('patients_view')) {
        void this.router.navigate(['/app/staff/patients']);
      } else if (this.staffCanViewAgenda()) {
        void this.router.navigate(['/app/staff/calendar']);
      } else {
        void this.router.navigateByUrl(this.staffPortal.firstAllowedRoute());
      }
      return;
    }
    if (this.isEditMode() && this.patientId()) {
      void this.router.navigate(['/app/patients', this.patientId()]);
    } else {
      void this.router.navigate(['/app/patients']);
    }
  }

  startAnotherPatient(): void {
    this.staffCreatedName.set(null);
    this.values.set({});
    this.formulaResults.set({});
    this.submissionAttempted.set(false);
    this.isFormValid.set(false);
    this.dniCheck.set(null);
    this.appliedPrefillSummary.set(null);
    this.isCheckingDni.set(false);
    this.dniLookupModel.set({ dni: '' });
    this.dniLookupNotice.set(null);
    this.errorMessage.set(null);
    void this.loadCreateForm();
  }

  async submit(): Promise<void> {
    if (this.readonly()) return;
    this.submissionAttempted.set(true);
    if (!this.isFormValid()) {
      this.errorMessage.set('Revisá los campos marcados antes de guardar. Tus respuestas se conservan.');
      this.formRenderer()?.focusFirstInvalidField();
      return;
    }
    const definition = this.definition();
    const record = this.record();
    const workspace = this.workspace();

    if (!definition || this.readonly() || !this.isFormValid()) return;
    if (this.isEditMode() ? !record || record.id !== this.patientId() : !workspace) return;

    this.isSubmitting.set(true);
    this.errorMessage.set(null);
    const epoch = ++this.epoch;
    if (!this.duplicateDni()) this.dniCheck.set(null);

    try {
      const values = inputValues(definition, this.values());
      const reason = this.correctionReason().trim();
      const saved = this.staffMode
        ? record
          ? await this.staffPortal.api.updatePatient(
              this.staffPortal.doctorId(),
              this.staffPortal.selectedSpecialtyId()!,
              record.id,
              {
                expectedVersion: record.version,
                values,
                ...(reason ? { reason } : {}),
              },
            )
          : await this.staffPortal.api.createPatient(
              this.staffPortal.doctorId(),
              this.staffPortal.selectedSpecialtyId()!,
              {
                workspaceVersion: workspace!.version,
                values,
              },
            )
        : await firstValueFrom(
            record
              ? this.patientService.updatePatient(record.id, {
                  expectedVersion: record.version,
                  values,
                  ...(reason ? { reason } : {}),
                })
              : this.patientService.createPatient({
                  workspaceVersion: workspace!.version,
                  values,
                }),
          );

      if (!this.alive(epoch)) return;

      this.interaction.notifySuccess(
        record ? 'Los cambios del paciente se guardaron correctamente.' : 'El paciente se creó correctamente.',
      );
      if (this.staffMode) {
        if (record) {
          if (this.staffPortal.canClinical('prescriptions_print') || this.staffPortal.canClinical('summaries_download')) {
            void this.router.navigate(['/app/staff/patients', saved.id]);
          } else {
            void this.router.navigate(['/app/staff/patients']);
          }
          return;
        }
        if (
          this.staffPortal.canClinical('patients_view') &&
          (this.staffPortal.canClinical('prescriptions_print') || this.staffPortal.canClinical('summaries_download'))
        ) {
          void this.router.navigate(['/app/staff/patients', saved.id]);
        } else if (this.staffPortal.canClinical('patients_view')) {
          void this.router.navigate(['/app/staff/patients']);
        } else {
          this.staffCreatedName.set(saved.fullName || 'Paciente registrado');
        }
        return;
      }

      this.activePatientService.setActivePatient(saved);
      this.activePatientService.loadPatient(saved.id);
      void this.router.navigate(['/app/patients', saved.id]);
    } catch (error) {
      if (this.alive(epoch)) {
        const response = error as { status?: number; error?: { code?: string } };
        if (response.status === 409 && response.error?.code === 'PATIENT_DNI_ALREADY_EXISTS') {
          void this.checkDni(true);
          return;
        }
        const kind = conflictKind(error);
        this.conflict.set(this.isEditMode() ? (kind === 'record' ? 'record' : null) : (kind === 'workspace' ? 'workspace' : null));
        this.errorMessage.set(
          errorMessage(error, 'No pudimos guardar el paciente. Tus respuestas se conservan.'),
        );
      }
    } finally {
      if (!this.destroyed && epoch === this.epoch) {
        this.isSubmitting.set(false);
      }
    }
  }

  async reviewRemote(): Promise<void> {
    if (
      !this.conflict() ||
      this.isSubmitting() ||
      this.isLoading() ||
      this.identity() !== this.owner
    ) {
      return;
    }
    const epoch = ++this.epoch;
    this.isLoading.set(true);
    this.remoteWorkspace.set(null);
    this.remoteRecord.set(null);

    try {
      if (this.conflict() === 'workspace') {
        const workspace = this.staffMode
          ? await this.staffPortal.api.patientForm(
              this.staffPortal.doctorId(),
              this.staffPortal.selectedSpecialtyId()!,
            )
          : await this.workspaceStore.loadSetup(true);
        if (this.alive(epoch) && workspace?.onboardingCompleted && workspace.definition) {
          this.remoteWorkspace.set(structuredClone(workspace));
        }
      } else {
        const record = this.staffMode
          ? await this.staffPortal.api.getPatient(
              this.staffPortal.doctorId(),
              this.staffPortal.selectedSpecialtyId()!,
              this.record()!.id,
            )
          : await firstValueFrom(this.patientService.getPatientById(this.record()!.id));
        if (this.alive(epoch) && record.id === this.record()?.id) {
          this.remoteRecord.set(structuredClone(record));
        }
      }
    } catch (error) {
      if (this.alive(epoch)) {
        this.errorMessage.set(errorMessage(error, 'No pudimos consultar la copia del servidor.'));
      }
    } finally {
      if (this.alive(epoch)) {
        this.isLoading.set(false);
      }
    }
  }

  useRemoteWorkspace(): void {
    const remote = this.remoteWorkspace();
    const previous = this.definition();
    if (
      !remote?.definition ||
      !previous ||
      this.isLoading() ||
      this.isSubmitting() ||
      this.identity() !== this.owner
    ) {
      return;
    }
    this.values.set(retainCompatibleValues(previous, remote.definition.patientForm, this.values()));
    this.workspace.set(structuredClone(remote));
    this.definition.set(withPerinatalGrowthFields(withPatientAffiliateField(withClinicalHistory(structuredClone(remote.definition.patientForm)))));
    this.formulaResults.set({});
    this.conflict.set(null);
    this.errorMessage.set(null);
    this.remoteWorkspace.set(null);
  }

  useRemoteRecord(): void {
    const remote = this.remoteRecord();
    if (!remote || this.isLoading() || this.isSubmitting() || this.identity() !== this.owner) {
      return;
    }
    this.record.set(structuredClone(remote));
    this.dniCheck.set(null);
    this.definition.set(withPerinatalGrowthFields(withPatientAffiliateField(withClinicalHistory(structuredClone(remote.formDefinitionSnapshot)))));
    this.values.set(structuredClone(remote.formValues));
    this.formulaResults.set(structuredClone(remote.formulaResults));
    this.conflict.set(null);
    this.errorMessage.set(null);
    this.remoteRecord.set(null);
  }

  private identity(): string {
    if (this.staffMode) {
      return JSON.stringify(['staff', this.staffPortal.doctorId(), this.staffPortal.selectedSpecialtyId()]);
    }
    return JSON.stringify([this.auth.currentUser()?.id ?? '',this.clinicalScope.id()]);
  }

  private alive(epoch: number): boolean {
    return !this.destroyed && epoch === this.epoch && this.identity() === this.owner;
  }
}
