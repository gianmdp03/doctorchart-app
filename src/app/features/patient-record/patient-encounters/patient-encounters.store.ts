import { InteractionStatusService } from '../../../core/services/interaction-status.service';
import { ClinicalContextService } from '../../../core/services/clinical-context.service';
import {
  DestroyRef,
  effect,
  inject,
  Injectable,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../../../core/services/auth.service';
import { ActivePatientService } from '../../../core/services/active-patient.service';
import { ClinicalEncounterService } from '../../../core/services/clinical-encounter.service';
import { ClinicalEncounterList, ConsultationType } from '../../../core/models/clinical-encounter.model';
import { WizardFormValues } from '../../../core/models/wizard-definition.model';
import { PatientRecordDraftsService } from '../patient-record-drafts.service';

@Injectable()
export class PatientEncountersStore {
  private readonly interaction = inject(InteractionStatusService);
  private readonly clinicalScope = inject(ClinicalContextService);
  private readonly staffMode = !!inject(ActivatedRoute, { optional: true })?.snapshot?.data?.['staffMode'];
  private readonly destroyRef = inject(DestroyRef);
  private readonly authService = inject(AuthService);
  private readonly activePatientService = inject(ActivePatientService);
  private readonly clinicalEncounterService = inject(ClinicalEncounterService);
  private readonly router = inject(Router);
  private encounterRead = 0;
  private readonly drafts = inject(PatientRecordDraftsService).syncContext().encounter;
  private recordContext = this.contextKey();
  private lastLoadSignature: string | null = null;
  private lastPatientRef: unknown = undefined;
  readonly pendingDeleteId = signal<number | null>(null);
  readonly isDeleting = signal(false);
  readonly deleteError = signal<string | null>(null);
  readonly encounters = signal<ClinicalEncounterList[]>([]);
  readonly isLoadingEncounters = signal<boolean>(false);
  readonly isCreatingEncounter = this.drafts.open;

  readonly encounterDraftTemplateId = this.drafts.templateId;
  readonly encounterDraftValues = this.drafts.values;
  readonly encounterDraftConsultationType = this.drafts.type;
  readonly encounterDraftInstant = this.drafts.instant;

  startCreatingEncounter(): void {
    this.isCreatingEncounter.set(true);
  }

  cancelCreatingEncounter(): void {
    this.isCreatingEncounter.set(false);
    this.clearEncounterDraft();
  }

  setEncounterDraftTemplate(templateId: number | null): void {
    this.encounterDraftTemplateId.set(templateId);
  }

  setEncounterDraft(values: WizardFormValues, consultationType?: ConsultationType, instant?: string): void {
    this.encounterDraftValues.set(structuredClone(values));
    if (consultationType) {
      this.encounterDraftConsultationType.set(consultationType);
    }
    if (instant) {
      this.encounterDraftInstant.set(instant);
    }
  }

  clearEncounterDraft(): void {
    this.encounterDraftTemplateId.set(null);
    this.encounterDraftValues.set({});
    this.encounterDraftConsultationType.set(null);
    this.encounterDraftInstant.set(null);
  }

  constructor() {
    effect(() => {
      const patient = this.activePatientService.activePatient();
      this.authService.currentUser();
      this.clinicalScope.id();
      untracked(() => {
        const context = this.contextKey();
        if (this.lastLoadSignature === context && this.lastPatientRef === patient) {
          return;
        }
        this.lastLoadSignature = context;
        this.lastPatientRef = patient;
        if (context !== this.recordContext) {
          this.recordContext = context;
          this.encounterRead++;
          this.encounters.set([]);
          this.pendingDeleteId.set(null); this.isDeleting.set(false); this.deleteError.set(null);
          this.isCreatingEncounter.set(false);
          this.clearEncounterDraft();
        }
        if (this.staffMode) return;
        if (patient?.id) this.loadEncounters(patient.id);
        else {
          this.encounters.set([]);
          this.isLoadingEncounters.set(false);
        }
      });
    });
  }
  private contextKey(): string {
    return JSON.stringify([
      this.authService.currentUser()?.id ?? null,
      this.clinicalScope.id(),
      this.activePatientService.patientId(),
    ]);
  }
  loadEncounters(patientId: number): void {
    const revision = ++this.encounterRead;
    const owner = this.authService.currentUser()?.id;
    this.isLoadingEncounters.set(true);
    this.clinicalEncounterService
      .getByPatient(patientId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          if (
            revision !== this.encounterRead ||
            patientId !== this.activePatientService.patientId() ||
            owner !== this.authService.currentUser()?.id || this.recordContext !== this.contextKey()
          )
            return;
          this.encounters.set(data || []);
          this.isLoadingEncounters.set(false);
        },
        error: () => {
          if (
            revision !== this.encounterRead ||
            patientId !== this.activePatientService.patientId() ||
            owner !== this.authService.currentUser()?.id || this.recordContext !== this.contextKey()
          )
            return;
          this.encounters.set([]);
          this.isLoadingEncounters.set(false);
        },
      });
  }

  openEncounterDetail(encounterId: number): void { void this.router.navigate(['/app/encounters', encounterId]); }

  deleteEncounter(encounterId: number, event?: Event): void {
    event?.stopPropagation();
    if (this.isDeleting() || !this.encounters().some(item => item.id === encounterId)) return;
    this.pendingDeleteId.set(encounterId); this.deleteError.set(null);
  }

  confirmDeleteEncounter(reason: string): void {
    if (this.recordContext !== this.contextKey()) { this.pendingDeleteId.set(null); return; }
    const encounterId = this.pendingDeleteId();
    if (!encounterId || this.isDeleting() || !this.encounters().some(item => item.id === encounterId)) return;
    this.isDeleting.set(true); this.deleteError.set(null);
    const patientId = this.activePatientService.patientId();
    const owner = this.authService.currentUser()?.id;
    const context = this.recordContext;
    const current = () =>
      context === this.recordContext &&
      patientId === this.activePatientService.patientId() &&
      owner === this.authService.currentUser()?.id;
    this.clinicalEncounterService
      .delete(encounterId, reason)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (!current()) return;
          this.isDeleting.set(false); this.pendingDeleteId.set(null);
          this.encounters.update(items => items.filter(item => item.id !== encounterId));
          this.interaction.notifySuccess('La consulta se eliminó correctamente.');
          if (patientId) {
            window.dispatchEvent(new CustomEvent('encounter-deleted', { detail: { patientId } }));
          }
        },
        error: (err) => {
          if (!current()) return;
          this.isDeleting.set(false);
          this.deleteError.set(err?.error?.message || 'No se pudo anular la consulta clínica.');
        },
      });
  }
}
