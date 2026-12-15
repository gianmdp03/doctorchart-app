import { ClinicalContextService } from '../../../core/services/clinical-context.service';
import { userTimeZone } from '../../../core/date/user-time-zone';
import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { interval, of, Subscription, switchMap } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { ActivePatientService } from '../../../core/services/active-patient.service';
import { WorkspaceStore } from '../../../core/services/workspace.store';
import { PatientGrowthService } from '../../../core/services/patient-growth.service';
import {
  BiologicalSex,
  GrowthMetricType,
  PatientGrowthChart,
  PatientGrowthResponse,
} from '../../../core/models/growth-chart.model';
import { DownGrowthMetric, selectDownGrowthCharts } from './down-growth-reference';

export type GrowthReferenceFamily = 'GENERAL' | 'DOWN' | 'PRETERM';
export type PretermGrowthStage = 'BIRTH' | 'FOLLOW_UP';

/** Record-scoped state survives tabs; confirmations and responses never cross patients/accounts. */
@Injectable()
export class PatientGrowthStore {
  private readonly clinicalScope = inject(ClinicalContextService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly authService = inject(AuthService);
  readonly activePatientService = inject(ActivePatientService);
  private readonly staffMode = !!inject(ActivatedRoute, { optional: true })?.snapshot?.data?.['staffMode'];
  readonly growthService = inject(PatientGrowthService);
  private readonly workspaceStore = inject(WorkspaceStore);
  private growthRead = 0;
  private recordContext = '';
  private lastLoadSignature = '';
  private readSubscription?: Subscription;
  private readonly today = signal(this.userDay());
  readonly selectedGrowthMetric = signal<GrowthMetricType | 'ALL'>('WEIGHT');
  readonly referenceFamily = signal<GrowthReferenceFamily>('GENERAL');
  readonly selectedDownMetric = signal<DownGrowthMetric | 'ALL'>('ALL');
  readonly selectedPretermStage = signal<PretermGrowthStage>('BIRTH');
  readonly selectedPretermMetric = signal<GrowthMetricType | 'ALL'>('ALL');
  readonly showHistorical = signal(false);
  readonly response = signal<PatientGrowthResponse | null>(null);
  readonly confirmedSex = signal<BiologicalSex | null>(null);
  readonly isLoadingGrowthCurves = signal(false);
  readonly growthError = signal<string | null>(null);
  readonly patientSex = computed(() => this.response()?.referenceSex || null);
  readonly perinatal = computed(() => this.response()?.perinatal ?? null);
  readonly downCharts = computed(() => selectDownGrowthCharts(this.response(), this.showHistorical()));
  readonly pretermCharts = computed(() =>
    (this.response()?.pretermCharts ?? []).filter(
      (c) => c.applicable || (this.showHistorical() && c.points.length > 0),
    ),
  );
  readonly pretermBirthCharts = computed(() =>
    this.pretermCharts().filter((c) => c.definition.x.variable === 'GESTATIONAL_AGE'),
  );
  readonly pretermPostnatalCharts = computed(() =>
    this.pretermCharts().filter((c) => c.definition.x.variable === 'POSTMENSTRUAL_AGE'),
  );
  readonly hasHistoricalPretermFollowUp = computed(() =>
    (this.response()?.pretermCharts ?? []).some(
      (c) =>
        c.definition.x.variable === 'POSTMENSTRUAL_AGE' && !c.applicable && c.points.length > 0,
    ),
  );
  readonly pretermBirthPointsCount = computed(() =>
    this.pretermBirthCharts().reduce((sum, c) => sum + c.points.length, 0),
  );
  readonly pretermFollowUpPointsCount = computed(() =>
    this.pretermPostnatalCharts().reduce((sum, c) => sum + c.points.length, 0),
  );
  readonly activePretermStageCharts = computed(() =>
    this.selectedPretermStage() === 'FOLLOW_UP'
      ? this.pretermPostnatalCharts()
      : this.pretermBirthCharts(),
  );
  readonly backendGrowthMeasurements = computed(() => this.response()?.observations ?? []);
  readonly availableCharts = computed(() =>
    (this.response()?.charts ?? []).filter(
      (c) => c.applicable || (this.showHistorical() && c.points.length > 0),
    ),
  );
  readonly categories = computed(() => this.categoriesFor(this.availableCharts()));
  readonly downCategories = computed(() => this.categoriesFor(this.downCharts()));
  readonly pretermCategories = computed(() => {
    const labels: Partial<Record<GrowthMetricType, string>> = {
      WEIGHT: 'Peso',
      LENGTH: 'Longitud / talla',
      HEAD_CIRCUMFERENCE: 'Perímetro cefálico',
    };
    return this.categoriesFor(this.activePretermStageCharts()).map((cat) => ({
      ...cat,
      title: labels[cat.indicator] ?? cat.title,
    }));
  });
  readonly effectiveMetric = computed(() => {
    const selected = this.selectedGrowthMetric();
    return selected === 'ALL' || this.categories().some((c) => c.indicator === selected)
      ? selected
      : this.categories()[0]?.indicator;
  });
  readonly visibleCharts = computed(() =>
    this.availableCharts().filter(
      (c) => this.effectiveMetric() === 'ALL' || c.definition.indicator === this.effectiveMetric(),
    ),
  );
  private categoriesFor(charts: PatientGrowthChart[]) {
    const categories = new Map<
      GrowthMetricType,
      { indicator: GrowthMetricType; title: string; count: number }
    >();
    for (const { definition: { indicator, title }, points } of charts) {
      const category = categories.get(indicator) ?? { indicator, title, count: 0 };
      category.count += points.length;
      categories.set(indicator, category);
    }
    return [...categories.values()];
  }
  private points(indicators: GrowthMetricType[]) {
    return (this.response()?.charts ?? [])
      .filter((c) => indicators.includes(c.definition.indicator))
      .flatMap((c) => c.points)
      .sort((a, b) => a.date.localeCompare(b.date));
  }
  readonly weightMeasurements = computed(() => this.points(['WEIGHT']));
  readonly heightMeasurements = computed(() => this.points(['HEIGHT', 'LENGTH']));
  readonly headCircumferenceMeasurements = computed(() => this.points(['HEAD_CIRCUMFERENCE']));
  readonly totalMeasurementsCount = computed(() =>
    this.backendGrowthMeasurements().reduce(
      (count, o) =>
        count +
        [o.weightKg, o.heightCm, o.headCircumferenceCm].filter(
          (v) => typeof v === 'number' && Number.isFinite(v) && v > 0,
        ).length,
      0,
    ),
  );
  readonly growthEnabled = computed(
    () =>
      this.workspaceStore.hasRecordTab('GROWTH') &&
      this.workspaceStore.isModuleActive('GROWTH_CHARTS'),
  );
  constructor() {
    interval(60_000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.today.set(this.userDay()));
    this.destroyRef.onDestroy(() => this.readSubscription?.unsubscribe());
    effect(() => {
      if (this.staffMode) return;
      const patient = this.activePatientService.activePatient();
      this.authService.currentUser();
      this.clinicalScope.id();
      const enabled = this.growthEnabled();
      const day = this.today();
      untracked(() => {
        const context = this.contextKey();
        const signature = JSON.stringify([
          context,
          enabled,
          day,
          patient?.version ?? null,
          patient?.personalHistory?.perinatalInfo ?? null,
          patient?.personalHistory?.birthMeasurements ?? null,
        ]);
        if (signature === this.lastLoadSignature) return;
        this.lastLoadSignature = signature;
        if (context !== this.recordContext) {
          this.recordContext = context;
          this.growthRead++;
          this.response.set(null);
          this.growthError.set(null);
          this.confirmedSex.set(null);
          this.selectedGrowthMetric.set('WEIGHT');
          this.referenceFamily.set('GENERAL');
          this.selectedDownMetric.set('ALL');
          this.selectedPretermStage.set('BIRTH');
          this.selectedPretermMetric.set('ALL');
          this.showHistorical.set(false);
        }
        if (patient?.id) this.loadGrowthCurves(patient.id);
        else {
          this.readSubscription?.unsubscribe();
          this.response.set(null);
          this.isLoadingGrowthCurves.set(false);
        }
      });
    });
  }
  private userDay(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: userTimeZone(),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }
  private contextKey(): string {
    const patient = this.activePatientService.activePatient();
    return JSON.stringify([
      this.authService.currentUser()?.id ?? null,
      this.clinicalScope.id(),
      patient?.id,
      patient?.birthDate,
      patient?.gender,
    ]);
  }
  confirmSex(sex: BiologicalSex): void {
    this.confirmedSex.set(sex);
    this.reload();
  }
  clearSexConfirmation(): void {
    this.confirmedSex.set(null);
    this.reload();
  }
  reload(): void {
    const id = this.activePatientService.patientId();
    if (id) this.loadGrowthCurves(id);
  }
  loadGrowthCurves(patientId: number): void {
    const revision = ++this.growthRead;
    const context = this.contextKey();
    const referenceSex = this.confirmedSex();
    this.readSubscription?.unsubscribe();
    if (!this.growthEnabled()) {
      this.response.set(null);
      this.growthError.set(null);
      this.isLoadingGrowthCurves.set(false);
      return;
    }
    this.isLoadingGrowthCurves.set(true);
    this.growthError.set(null);
    this.readSubscription = this.growthService
      .getPatientGrowthCurves(patientId, referenceSex)
      .pipe(
        switchMap((data) => {
          if (
            !data ||
            data.patientId !== patientId ||
            data.status !== 'READY' ||
            revision !== this.growthRead ||
            context !== this.contextKey()
          )
            return of(data);
          // Supply the standard measuring workflow when the API has no stored
          // position. All derived values and evaluations still come from Go.
          const modes: Record<string, 'RECUMBENT' | 'STANDING'> = {};
          for (const observation of data.observations) {
            if (
              observation.measurementMode !== 'UNKNOWN' ||
              !Number.isFinite(observation.heightCm) ||
              (observation.heightCm ?? 0) <= 0 ||
              !Number.isInteger(observation.ageDays) ||
              observation.ageDays < 0
            )
              continue;
            const key = observation.source === 'BIRTH' ? 'BIRTH' : String(observation.encounterId);
            if (key !== 'BIRTH' && (!observation.encounterId || observation.encounterId <= 0))
              continue;
            modes[key] = observation.ageDays <= 730 ? 'RECUMBENT' : 'STANDING';
          }
          return Object.keys(modes).length
            ? this.growthService.getPatientGrowthCurves(patientId, referenceSex, modes)
            : of(data);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (data) => {
          if (
            revision !== this.growthRead ||
            patientId !== this.activePatientService.patientId() ||
            context !== this.contextKey()
          )
            return;
          if (!data || data.patientId !== patientId) {
            this.response.set(null);
            this.growthError.set('La respuesta de curvas no corresponde a este paciente.');
          } else this.response.set(data);
          this.isLoadingGrowthCurves.set(false);
        },
        error: () => {
          if (
            revision !== this.growthRead ||
            patientId !== this.activePatientService.patientId() ||
            context !== this.contextKey()
          )
            return;
          this.response.set(null);
          this.growthError.set('No se pudieron cargar las curvas y mediciones de crecimiento.');
          this.isLoadingGrowthCurves.set(false);
        },
      });
  }
}
