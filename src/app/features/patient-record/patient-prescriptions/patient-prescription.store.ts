import { InteractionStatusService } from '../../../core/services/interaction-status.service';
import { ClinicalContextService } from '../../../core/services/clinical-context.service';
import { AuthService } from '../../../core/services/auth.service';
import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, takeUntil } from 'rxjs';
import { PrescriptionRequest, SavedPrescriptionRecord } from '../../../core/models/prescription.model';
import { PatientPrescriptionService } from '../../../core/services/patient-prescription.service';
import { StaffPortalService } from '../../staff/staff-portal.service';

/** Component-scoped history: HTTP responses cannot cross patient changes or outlive the screen. */
@Injectable()
export class PatientPrescriptionStore {
  private readonly interaction = inject(InteractionStatusService);
  private readonly clinicalScope = inject(ClinicalContextService);
  private readonly staffMode = !!inject(ActivatedRoute, { optional: true })?.snapshot?.data?.['staffMode'];
  private readonly staffPortal = inject(StaffPortalService);
  private contextKey(): string | null {
    if (this.staffMode) {
      const owner = this.staffPortal.doctorId();
      const spec = this.staffPortal.selectedSpecialtyId();
      return owner && spec ? JSON.stringify(['staff', owner, spec]) : null;
    }
    const owner = this.auth.currentUser()?.id;
    return owner ? JSON.stringify([owner, this.clinicalScope.id()]) : null;
  }
  private readonly api = inject(PatientPrescriptionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changed = new Subject<void>();
  private readonly auth = inject(AuthService);
  private owner = this.contextKey();
  private patientId: number | null = null;
  private staffEpoch = 0;
  constructor() {
    effect(() => {
      if (this.staffMode) {
        this.staffPortal.doctorId();
        this.staffPortal.selectedSpecialtyId();
      } else {
        this.auth.currentUser();
        this.clinicalScope.id();
      }
      untracked(() => {
        this.syncOwner();
      });
    });
  }
  private syncOwner(): void {
    const owner = this.contextKey();
    if (owner === this.owner) return;
    this.owner = owner; this.changed.next(); this.patientId = null;
    this.records.set([]); this.loading.set(false); this.writing.set(false);
    this.loadError.set(null); this.error.set(null);
  }
  private currentOwner(): boolean { return this.owner === (this.contextKey()); }

  readonly records = signal<SavedPrescriptionRecord[]>([]);
  readonly loading = signal(false);
  readonly writing = signal(false);
  readonly busy = computed(() => this.loading() || this.writing());
  readonly loadError = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  setPatient(patientId: number | null): void {
    this.syncOwner();
    if (this.patientId === patientId) return;
    this.changed.next();
    this.patientId = patientId;
    this.records.set([]); this.loading.set(false); this.writing.set(false);
    this.loadError.set(null); this.error.set(null);
    if (patientId) this.reload();
  }
  reload(): void {
    const patientId = this.patientId;
    if (!this.owner || !patientId || this.busy() || !this.currentOwner()) return;
    if (this.staffMode) {
      if (!this.staffPortal.canClinical('prescriptions_print')) return;
      const ownerId = this.staffPortal.doctorId();
      const specId = this.staffPortal.selectedSpecialtyId();
      if (!ownerId || !specId) return;
      const epoch = ++this.staffEpoch;
      this.loading.set(true);
      this.loadError.set(null);
      void this.staffPortal.api
        .patientPrescriptions(ownerId, specId, patientId)
        .then(records => {
          if (epoch !== this.staffEpoch || !this.currentOwner()) return;
          this.records.set(records);
          this.loading.set(false);
        })
        .catch(() => {
          if (epoch !== this.staffEpoch || !this.currentOwner()) return;
          this.loading.set(false);
          this.loadError.set('No se pudo cargar el historial de recetas y órdenes.');
        });
      return;
    }
    this.loading.set(true); this.loadError.set(null);
    this.api.list(patientId).pipe(takeUntil(this.changed), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: records => { if (!this.currentOwner()) return; this.records.set(records); this.loading.set(false); },
      error: () => { if (!this.currentOwner()) return; this.loading.set(false); this.loadError.set('No se pudo cargar el historial de recetas y órdenes.'); },
    });
  }
  save(request: PrescriptionRequest, onSaved?: (record: SavedPrescriptionRecord) => void): void {
    const patientId = this.patientId;
    if (!patientId || this.busy() || !this.currentOwner()) return;
    this.writing.set(true); this.error.set(null);
    this.api.create(patientId,request).pipe(takeUntil(this.changed), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: record => {
        if (!this.currentOwner()) return;
        this.records.update(records => [record, ...records]); this.writing.set(false);
        this.interaction.notifySuccess('El documento se guardó en el historial del paciente.'); onSaved?.(record);
      },
      error: error => { if (!this.currentOwner()) return; this.writing.set(false); this.error.set(error?.error?.message || 'No se pudo guardar la receta u orden. El borrador se conserva.'); },
    });
  }
  delete(id: number, reason: string): void {
    const patientId = this.patientId;
    if (!patientId || this.busy() || !this.currentOwner()) return;
    this.writing.set(true); this.error.set(null);
    this.api.delete(patientId,id,reason).pipe(takeUntil(this.changed), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => { if (!this.currentOwner()) return; this.records.update(records => records.filter(record => record.id !== id)); this.writing.set(false); this.interaction.notifySuccess('El documento se anuló correctamente.'); },
      error: () => { if (!this.currentOwner()) return; this.writing.set(false); this.error.set('No se pudo anular el documento.'); },
    });
  }
}
