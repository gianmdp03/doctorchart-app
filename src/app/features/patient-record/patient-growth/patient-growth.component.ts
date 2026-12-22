import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { GrowthChartComponent } from '../growth-chart/growth-chart.component';
import { PatientGrowthStore, PretermGrowthStage } from './patient-growth.store';
import { PatientEncountersStore } from '../patient-encounters/patient-encounters.store';
import { GrowthMetricType } from '../../../core/models/growth-chart.model';
import { WorkspaceStore } from '../../../core/services/workspace.store';

const argDecimal = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

@Component({
  selector: 'app-patient-growth',
  imports: [GrowthChartComponent],
  templateUrl: './patient-growth.component.html',
  styleUrl: './patient-growth.component.css',
})
export class PatientGrowthComponent {
  readonly growth = inject(PatientGrowthStore);
  private readonly history = inject(PatientEncountersStore);
  private readonly router = inject(Router, { optional: true });
  private readonly workspaceStore = inject(WorkspaceStore, { optional: true });

  readonly encounters = computed(() => new Map(this.history.encounters().map((e) => [e.id, e])));
  readonly isDown = computed(() => this.growth.referenceFamily() === 'DOWN');
  readonly isPretermTab = computed(() => this.growth.referenceFamily() === 'PRETERM');
  readonly pretermStage = computed(() => this.growth.selectedPretermStage());

  readonly canEditPatient = computed(() => {
    const canEdit =
      typeof this.workspaceStore?.hasRecordAction === 'function'
        ? this.workspaceStore.hasRecordAction('EDIT_PATIENT')
        : true;
    return canEdit && !!this.growth.activePatientService.patientId();
  });

  readonly isActivePreterm = computed(() => {
    const peri = this.growth.perinatal();
    const resp = this.growth.response();
    return !!peri?.isPreterm && !!resp && resp.ageDays >= 0 && resp.ageDays <= 730;
  });

  readonly birthMeasurementsSummary = computed(() => {
    const obsBirth = this.growth
      .backendGrowthMeasurements()
      .find((o) => o.source === 'BIRTH');
    const patBirth = this.growth.activePatientService.activePatient()?.personalHistory?.birthMeasurements;

    const weightKg = obsBirth?.weightKg ?? patBirth?.weightKg ?? null;
    const heightCm = obsBirth?.heightCm ?? patBirth?.heightCm ?? null;
    const headCm = obsBirth?.headCircumferenceCm ?? patBirth?.headCircumferenceCm ?? null;

    return {
      weight:
        typeof weightKg === 'number' && weightKg > 0
          ? `${argDecimal.format(weightKg)} kg (${Math.round(weightKg * 1000)} g)`
          : null,
      length:
        typeof heightCm === 'number' && heightCm > 0 ? `${argDecimal.format(heightCm)} cm` : null,
      head: typeof headCm === 'number' && headCm > 0 ? `${argDecimal.format(headCm)} cm` : null,
    };
  });

  readonly metricOptions = computed(() => {
    if (this.isDown()) return this.growth.downCategories();
    if (this.isPretermTab()) return this.growth.pretermCategories();
    return this.growth.categories();
  });

  readonly metric = computed(() => {
    if (this.isDown()) {
      const selected = this.growth.selectedDownMetric();
      return selected === 'ALL' ||
        this.metricOptions().some((option) => option.indicator === selected)
        ? selected
        : this.metricOptions()[0]?.indicator;
    }
    if (this.isPretermTab()) {
      const selected = this.growth.selectedPretermMetric();
      return selected === 'ALL' ||
        this.metricOptions().some((option) => option.indicator === selected)
        ? selected
        : this.metricOptions()[0]?.indicator;
    }
    return this.growth.effectiveMetric();
  });

  readonly visibleCharts = computed(() => {
    if (this.isDown()) {
      return this.growth
        .downCharts()
        .filter((chart) => this.metric() === 'ALL' || this.metric() === chart.definition.indicator);
    }
    if (this.isPretermTab()) {
      return this.growth
        .activePretermStageCharts()
        .filter((chart) => this.metric() === 'ALL' || this.metric() === chart.definition.indicator);
    }
    return this.growth.visibleCharts();
  });

  readonly pretermPmaSummary = computed(() => {
    const p = this.growth.perinatal();
    if (!p) return null;
    const whole = Math.floor(p.postmenstrualWeeks + 1e-6);
    const days = Math.round((p.postmenstrualWeeks - whole) * 7);
    return days > 0 && days < 7 ? `${whole}+${days} sem EPM` : `${whole} sem EPM`;
  });

  selectPretermStage(stage: PretermGrowthStage): void {
    this.growth.selectedPretermStage.set(stage);
  }

  selectMetric(metric: GrowthMetricType | 'ALL'): void {
    if (this.isDown()) {
      if (metric === 'HEIGHT' || metric === 'BMI' || metric === 'ALL') {
        this.growth.selectedDownMetric.set(metric);
      }
      return;
    }
    if (this.isPretermTab()) {
      this.growth.selectedPretermMetric.set(metric);
      return;
    }
    this.growth.selectedGrowthMetric.set(metric);
  }

  enableHistoricalPretermFollowUp(): void {
    this.growth.showHistorical.set(true);
  }

  goToPatientPerinatalSection(): void {
    const id = this.growth.activePatientService.patientId();
    if (!id || !this.router) return;
    void this.router.navigate(['/app/patients', id, 'edit'], {
      queryParamsHandling: 'merge',
      fragment: 'perinatal-history',
    });
  }
}
