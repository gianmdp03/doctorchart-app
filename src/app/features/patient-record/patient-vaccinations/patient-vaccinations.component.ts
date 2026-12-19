import { ClinicalContextService } from '../../../core/services/clinical-context.service';
import { Subject, takeUntil } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../../../core/services/auth.service';
import {
  DestroyRef,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { PatientDetailDTO } from '../../../core/models/patient.model';
import {
  PatientVaccinationDose,
  PatientVaccinationSchedule,
  VaccinationStatus,
} from '../../../core/models/vaccination.model';
import { PatientService } from '../../../core/services/patient.service';
import { PatientVaccinationService } from '../../../core/services/patient-vaccination.service';
import { DatePickerComponent } from '../../../shared/date-picker/date-picker.component';
import { validIsoDate } from '../../../core/models/form-validation';
import { AnnulmentPromptComponent } from '../annulment-prompt.component';
@Component({
  selector: 'app-patient-vaccinations',
  imports: [DatePickerComponent, AnnulmentPromptComponent],
  templateUrl: './patient-vaccinations.component.html',
  styleUrl: './patient-vaccinations.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PatientVaccinationsComponent {
  private readonly clinicalScope = inject(ClinicalContextService);
  private readonly api = inject(PatientVaccinationService);
  private readonly patients = inject(PatientService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changed = new Subject<void>();
  private context = '';
  private epoch = 0;
  readonly patient = input.required<PatientDetailDTO>();
  readonly patientUpdated = output<PatientDetailDTO>();
  readonly schedule = signal<PatientVaccinationSchedule | null>(null);
  readonly isSaving = signal(false);
  readonly isLoading = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly pendingAnnulment = signal<PatientVaccinationDose | null>(null);
  readonly dateErrors = signal<Record<string, string | null>>({});
  readonly loadError = signal<string | null>(null);
  readonly ageLabel = computed(() => this.schedule()?.ageLabel ?? '—');
  readonly doses = computed(() => this.schedule()?.doses ?? []);
  readonly overdueDoses = computed(() => this.byAge('PENDIENTE'));
  readonly currentDoses = computed(() => this.byAge('ACTUAL'));
  readonly futureDoses = computed(() => this.byAge('FUTURA'));
  readonly appliedDoses = computed(() => this.byAge('APLICADA'));
  readonly futureStages = computed(() => {
    const stages: {key: string; ageLabel: string; doses: PatientVaccinationDose[]}[] = [];
    for (const dose of this.futureDoses()) {
      const key = `${dose.dueFrom}:${dose.dueTo}:${dose.dueAgeLabel}`;
      const stage = stages.find(stage => stage.key === key);
      if (stage) stage.doses.push(dose);
      else stages.push({key, ageLabel:dose.dueAgeLabel, doses:[dose]});
    }
    return stages;
  });
  readonly canSave = computed(
    () =>
      !this.isSaving() &&
      !this.isLoading() &&
      this.schedule()?.patientVersion === this.patient().version,
  );
  constructor() {
    effect(() => {
      this.patient();
      this.auth.currentUser(); this.clinicalScope.id();
      untracked(() => this.syncContext());
    });
    this.destroyRef.onDestroy(() => {
      this.epoch++;
      this.changed.next();
      this.changed.complete();
    });
  }
  private contextKey() {
    return JSON.stringify([
      this.auth.currentUser()?.id ?? null, this.clinicalScope.id(),
      this.patient().id,
      this.patient().version,
    ]);
  }
  private syncContext() {
    const key = this.contextKey();
    if (key === this.context) return;
    const keepConfirmed =
      !!this.auth.currentUser()?.id &&
      this.context !== '' &&
      this.schedule()?.patientId === this.patient().id &&
      this.schedule()?.patientVersion === this.patient().version &&
      JSON.parse(this.context)[0] === this.auth.currentUser()?.id &&
      JSON.parse(this.context)[1] === this.clinicalScope.id();
    this.changed.next();
    this.epoch++;
    this.dateErrors.set({});
    this.pendingAnnulment.set(null);
    this.context = key;
    this.isSaving.set(false);
    this.isLoading.set(false);
    this.saveError.set(null);
    this.loadError.set(null);
    if (!keepConfirmed) {
      this.schedule.set(null);
      if (this.auth.currentUser()?.id) this.loadSchedule();
    }
  }
  private current(key: string, epoch: number) {
    return !this.destroyRef.destroyed && key === this.contextKey() && epoch === this.epoch;
  }
  private loadSchedule() {
    const patient = this.patient(),
      key = this.context,
      epoch = this.epoch;
    this.isLoading.set(true);
    this.loadError.set(null);
    this.api
      .schedule(patient.id)
      .pipe(takeUntil(this.changed), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (schedule) => {
          if (!this.current(key, epoch)) return;
          this.isLoading.set(false);
          if (schedule.patientId !== patient.id) {
            this.loadError.set('La respuesta recibida no corresponde a este paciente.');
            return;
          }
          this.schedule.set(schedule);
          if (schedule.patientVersion !== patient.version)
            this.loadError.set('La ficha cambió. Actualizala antes de registrar vacunas.');
        },
        error: () => {
          if (this.current(key, epoch)) {
            this.isLoading.set(false);
            this.loadError.set('No se pudo cargar el calendario del paciente.');
          }
        },
      });
  }
  refresh() {
    this.syncContext();
    if (this.isSaving() || this.isLoading() || !this.auth.currentUser()?.id) return;
    const key = this.context,
      epoch = this.epoch,
      id = this.patient().id;
    this.isLoading.set(true);
    this.loadError.set(null);
    this.patients
      .getPatientById(id)
      .pipe(takeUntil(this.changed), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (patient) => {
          if (!this.current(key, epoch)) return;
          this.isLoading.set(false);
          if (patient.id !== id) {
            this.loadError.set('La respuesta recibida no corresponde a este paciente.');
            return;
          }
          this.saveError.set(null);
          this.patientUpdated.emit(patient);
          if (patient.version === this.patient().version) this.loadSchedule();
        },
        error: () => {
          if (this.current(key, epoch)) {
            this.isLoading.set(false);
            this.loadError.set('No se pudo actualizar la ficha del paciente.');
          }
        },
      });
  }
  toggleApplied(dose: PatientVaccinationDose, event: Event) {
    const target = event.target as HTMLInputElement,
      applied = target.checked;
    target.checked = dose.status === 'APLICADA';
    this.markApplied(dose, applied);
  }
  markApplied(dose: PatientVaccinationDose, applied: boolean) {
    this.syncContext();
    if (applied) this.persist(dose, true);
    else if (this.canSave() && dose.status === 'APLICADA') this.pendingAnnulment.set(dose);
  }
  annulVaccination(reason: string): void {
    const dose = this.pendingAnnulment();
    if (dose) this.persist(dose, false, undefined, reason);
  }
  updateDate(dose: PatientVaccinationDose, appliedAt: string, picker?: DatePickerComponent) {
    const maximum = this.schedule()?.asOfDate;
    const error = !validIsoDate(appliedAt) ? 'Ingresá una fecha válida con formato dd/MM/aaaa.'
      : maximum && appliedAt > maximum ? 'La fecha de aplicación no puede ser futura.'
      : this.patient().birthDate && appliedAt < this.patient().birthDate ? 'La fecha no puede ser anterior al nacimiento.' : null;
    this.dateErrors.update(errors => ({ ...errors, [dose.id]: error }));
    if (error) return;
    if (appliedAt === dose.appliedAt) { picker?.resetDisplay(dose.appliedAt); return; }
    // Keep the visible value confirmed by the server while the write is pending.
    picker?.resetDisplay(dose.appliedAt);
    if (dose.status === 'APLICADA') this.persist(dose, true, appliedAt);
  }
  private persist(dose: PatientVaccinationDose, applied: boolean, appliedAt?: string, reason?: string) {
    this.syncContext();
    const schedule = this.schedule();
    if (
      !this.auth.currentUser()?.id ||
      !this.canSave() ||
      !schedule ||
      !this.doses().some((d) => d.id === dose.id) ||
      (!applied && (!reason?.trim() || this.pendingAnnulment()?.id !== dose.id))
    )
      return;
    const key = this.context,
      epoch = this.epoch,
      id = this.patient().id;
    this.isSaving.set(true);
    this.saveError.set(null);
    this.api
      .save(id, dose.id, {
        expectedVersion: schedule.patientVersion,
        calendarId: dose.calendarId,
        applied,
        ...(appliedAt !== undefined ? { appliedAt } : {}),
        ...(reason ? { reason } : {}),
      })
      .pipe(takeUntil(this.changed), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (saved) => {
          if (!this.current(key, epoch)) return;
          this.isSaving.set(false);
          if (
            saved.patient.id !== id ||
            saved.schedule.patientId !== id ||
            saved.schedule.patientVersion !== saved.patient.version
          ) {
            this.saveError.set('La respuesta recibida no corresponde a este paciente.');
            return;
          }
          this.schedule.set(saved.schedule);
          this.pendingAnnulment.set(null);
          this.patientUpdated.emit(saved.patient);
        },
        error: (error) => {
          if (!this.current(key, epoch)) return;
          this.isSaving.set(false);
          this.saveError.set(
            error.status === 409
              ? 'La ficha o el calendario cambiaron. Actualizá antes de volver a guardar.'
              : (error.error?.message ?? 'No se pudo guardar la aplicación de la vacuna.'),
          );
        },
      });
  }
  statusLabel(status: VaccinationStatus) {
    return {
      APLICADA: 'Aplicada',
      PENDIENTE: 'Pendiente',
      ACTUAL: 'Corresponde ahora',
      FUTURA: 'Futura',
    }[status];
  }
  private byAge(status: VaccinationStatus) {
    return this.doses().filter(dose => dose.status === status)
      .sort((a, b) => a.dueFrom - b.dueFrom || a.dueTo - b.dueTo);
  }
  displayDate(date: string | null | undefined) {
    return date && validIsoDate(date) ? date.split('-').reverse().join('/') : 'Sin fecha registrada';
  }
}
