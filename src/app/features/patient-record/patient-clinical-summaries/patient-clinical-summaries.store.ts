import { DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  CreateClinicalSummaryRequest,
  PatientClinicalSummary,
  UpdateClinicalSummaryRequest,
} from '../../../core/models/patient-clinical-summary.model';
import { ActivePatientService } from '../../../core/services/active-patient.service';
import { AuthService } from '../../../core/services/auth.service';
import { ClinicalContextService } from '../../../core/services/clinical-context.service';
import { InteractionStatusService } from '../../../core/services/interaction-status.service';
import { PatientClinicalSummaryService } from '../../../core/services/patient-clinical-summary.service';
import { StaffPortalService } from '../../staff/staff-portal.service';

@Injectable()
export class PatientClinicalSummariesStore {
  private readonly clinicalScope = inject(ClinicalContextService);
  private readonly auth = inject(AuthService);
  private readonly activePatient = inject(ActivePatientService);
  private readonly api = inject(PatientClinicalSummaryService);
  private readonly interaction = inject(InteractionStatusService);
  private readonly destroyRef = inject(DestroyRef);
  readonly staffMode = !!inject(ActivatedRoute, { optional: true })?.snapshot?.data?.['staffMode'];
  private readonly staffPortal = inject(StaffPortalService);

  private recordContext = '';
  private readRevision = 0;

  readonly summaries = signal<PatientClinicalSummary[]>([]);
  readonly selectedId = signal<number | 'new' | null>(null);
  readonly loaded = signal(false);
  readonly isLoading = signal(false);
  readonly error = signal<string | null>(null);

  readonly isSaving = signal(false);
  readonly saveError = signal<string | null>(null);

  readonly pendingAnnul = signal<PatientClinicalSummary | null>(null);
  readonly isAnnulling = signal(false);
  readonly annulError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const patient = this.activePatient.activePatient();
      if (this.staffMode) {
        this.staffPortal.doctorId();
        this.staffPortal.selectedSpecialtyId();
      } else {
        this.auth.currentUser();
        this.clinicalScope.id();
      }
      untracked(() => {
        const context = this.contextKey();
        if (context === this.recordContext) return;
        this.recordContext = context;
        this.readRevision++;
        this.summaries.set([]);
        this.selectedId.set(null);
        this.loaded.set(false);
        this.isLoading.set(false);
        this.error.set(null);
        this.isSaving.set(false);
        this.saveError.set(null);
        this.pendingAnnul.set(null);
        this.isAnnulling.set(false);
        this.annulError.set(null);
        if (patient?.id && (!this.staffMode || this.staffPortal.canClinical('summaries_download'))) {
          this.load(patient.id);
        }
      });
    });
  }

  private contextKey(): string {
    if (this.staffMode) {
      return JSON.stringify([
        'staff',
        this.staffPortal.doctorId(),
        this.staffPortal.selectedSpecialtyId(),
        this.activePatient.patientId(),
      ]);
    }
    return JSON.stringify([
      this.auth.currentUser()?.id ?? null,
      this.clinicalScope.id(),
      this.activePatient.patientId(),
    ]);
  }

  load(patientId: number): void {
    const context = this.recordContext;
    const revision = ++this.readRevision;
    this.isLoading.set(true);
    this.error.set(null);
    if (this.staffMode) {
      const ownerId = this.staffPortal.doctorId();
      const specId = this.staffPortal.selectedSpecialtyId();
      if (!ownerId || !specId || !this.staffPortal.canClinical('summaries_download')) {
        this.isLoading.set(false);
        return;
      }
      void this.staffPortal.api
        .patientClinicalSummaries(ownerId, specId, patientId)
        .then((items) => {
          if (revision !== this.readRevision || context !== this.contextKey()) return;
          const list = items || [];
          this.summaries.set(list);
          const currentSelected = this.selectedId();
          if (currentSelected === null || currentSelected === 'new' || !list.some((item) => item.id === currentSelected)) {
            this.selectedId.set(list.length > 0 ? list[0].id : null);
          }
          this.loaded.set(true);
          this.isLoading.set(false);
        })
        .catch(() => {
          if (revision !== this.readRevision || context !== this.contextKey()) return;
          this.error.set('No se pudieron cargar los resúmenes de historia clínica.');
          this.isLoading.set(false);
        });
      return;
    }
    this.api
      .list(patientId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => {
          if (revision !== this.readRevision || context !== this.contextKey()) return;
          const list = items || [];
          this.summaries.set(list);
          const currentSelected = this.selectedId();
          if (
            currentSelected === null ||
            (currentSelected !== 'new' && !list.some((item) => item.id === currentSelected))
          ) {
            this.selectedId.set(list.length > 0 ? list[0].id : 'new');
          }
          this.loaded.set(true);
          this.isLoading.set(false);
        },
        error: () => {
          if (revision !== this.readRevision || context !== this.contextKey()) return;
          this.error.set('No se pudieron cargar los resúmenes de historia clínica.');
          this.isLoading.set(false);
        },
      });
  }

  selectSummary(id: number | 'new'): void {
    this.saveError.set(null);
    this.annulError.set(null);
    this.pendingAnnul.set(null);
    this.selectedId.set(id);
  }

  create(
    patientId: number,
    request: CreateClinicalSummaryRequest,
    onSuccess?: (saved: PatientClinicalSummary) => void,
  ): void {
    if (this.isSaving()) return;
    const context = this.recordContext;
    const revision = this.readRevision;
    this.isSaving.set(true);
    this.saveError.set(null);
    this.api
      .create(patientId, request)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          if (revision !== this.readRevision || context !== this.contextKey()) return;
          this.summaries.update((list) => [created, ...list]);
          this.selectedId.set(created.id);
          this.isSaving.set(false);
          this.interaction.notifySuccess('Resumen de historia clínica guardado.');
          onSuccess?.(created);
        },
        error: (err) => {
          if (revision !== this.readRevision || context !== this.contextKey()) return;
          this.isSaving.set(false);
          this.saveError.set(err?.error?.message || 'No se pudo guardar el resumen.');
        },
      });
  }

  update(
    patientId: number,
    summaryId: number,
    request: UpdateClinicalSummaryRequest,
    onSuccess?: (saved: PatientClinicalSummary) => void,
  ): void {
    if (this.isSaving()) return;
    const context = this.recordContext;
    const revision = this.readRevision;
    this.isSaving.set(true);
    this.saveError.set(null);
    this.api
      .update(patientId, summaryId, request)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          if (revision !== this.readRevision || context !== this.contextKey()) return;
          this.summaries.update((list) => [
            updated,
            ...list.filter((item) => item.id !== updated.id),
          ]);
          this.selectedId.set(updated.id);
          this.isSaving.set(false);
          this.interaction.notifySuccess('Resumen actualizado correctamente.');
          onSuccess?.(updated);
        },
        error: (err) => {
          if (revision !== this.readRevision || context !== this.contextKey()) return;
          this.isSaving.set(false);
          this.saveError.set(
            err?.status === 409
              ? 'El resumen fue modificado. Recargá la pestaña antes de volver a guardar.'
              : err?.error?.message || 'No se pudo actualizar el resumen.',
          );
        },
      });
  }

  requestAnnul(item: PatientClinicalSummary): void {
    this.annulError.set(null);
    this.pendingAnnul.set(item);
  }

  cancelAnnul(): void {
    if (this.isAnnulling()) return;
    this.pendingAnnul.set(null);
    this.annulError.set(null);
  }

  confirmAnnul(patientId: number, reason: string): void {
    const target = this.pendingAnnul();
    if (!target || this.isAnnulling()) return;
    const context = this.recordContext;
    const revision = this.readRevision;
    this.isAnnulling.set(true);
    this.annulError.set(null);
    this.api
      .annul(patientId, target.id, reason, target.version)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (revision !== this.readRevision || context !== this.contextKey()) return;
          const remaining = this.summaries().filter((item) => item.id !== target.id);
          this.summaries.set(remaining);
          this.pendingAnnul.set(null);
          this.isAnnulling.set(false);
          this.selectedId.set(remaining.length > 0 ? remaining[0].id : 'new');
          this.interaction.notifySuccess('Resumen anulado correctamente.');
        },
        error: (err) => {
          if (revision !== this.readRevision || context !== this.contextKey()) return;
          this.isAnnulling.set(false);
          this.annulError.set(err?.error?.message || 'No se pudo anular el resumen.');
        },
      });
  }
}
