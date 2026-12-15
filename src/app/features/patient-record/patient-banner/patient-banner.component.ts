import { UserClockService } from '../../../core/services/user-clock.service';
import {
  Component,
  computed,
  EventEmitter,
  inject,
  input,
  Input,
  Output,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideAlertTriangle,
  lucideShieldAlert,
  lucideCheckCircle2,
  lucidePlus,
  lucideChevronLeft,
  lucideUser,
  lucideCreditCard,
} from '@ng-icons/lucide';
import { CLINICAL_HISTORY_GROUPS } from '../../../core/models/wizard-definition.model';
import { isWizardFieldVisible } from '../../../core/models/wizard-record-display';
import { PatientDetailDTO } from '../../../core/models/patient.model';
import { ActivePatientService } from '../../../core/services/active-patient.service';
import { extractInitials } from '../../../core/utils/extract-initials';
import { PatientRecordActionsService } from '../../../core/experience/patient-record-actions.service';
import { PatientRecordActionId } from '../../../core/models/specialty-experience.model';

@Component({
  selector: 'app-patient-banner',
  imports: [NgIcon],
  providers: [
    provideIcons({
      lucideAlertTriangle,
      lucideShieldAlert,
      lucideCheckCircle2,
      lucidePlus,
      lucideChevronLeft,
      lucideUser,
      lucideCreditCard,
    }),
  ],
  templateUrl: './patient-banner.component.html',
  styleUrl: './patient-banner.component.css',
})
export class PatientBannerComponent {
  private readonly clock = inject(UserClockService);
  private readonly router = inject(Router);
  readonly activePatientService = inject(ActivePatientService);
  readonly recordActions = inject(PatientRecordActionsService);

  private readonly patientInput = signal<PatientDetailDTO | null>(null);
  @Input() set patient(value: PatientDetailDTO | null) {
    this.patientInput.set(value);
  }
  get patient(): PatientDetailDTO | null {
    return this.patientInput();
  }
  @Output() newEncounter = new EventEmitter<void>();
  @Output() editPatient = new EventEmitter<void>();
  @Output() viewCurves = new EventEmitter<void>();
  readonly staffMode = input(false);
  readonly staffCanEdit = input(false);

  readonly initials = computed(() => {
    const p = this.patient || this.activePatientService.activePatient();
    return extractInitials(p?.fullName, 'DP');
  });

  readonly nationalId = computed(() => {
    const p = this.patient || this.activePatientService.activePatient();
    return p?.nationalId || '—';
  });

  readonly isChild = computed(() => {
    const p = this.patient || this.activePatientService.activePatient();
    if (!p?.birthDate) return false;
    const birth = new Date(p.birthDate + 'T00:00:00');
    const today = new Date(this.clock.day() + 'T00:00:00');
    let age = today.getFullYear() - birth.getFullYear();
    const m = today.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) {
      age--;
    }
    return age < 18;
  });

  readonly dynamicAge = computed(() => {
    const p = this.patient || this.activePatientService.activePatient();
    if (!p?.birthDate) return 'Edad desconocida';

    const birth = new Date(p.birthDate + 'T00:00:00');
    const today = new Date(this.clock.day() + 'T00:00:00');

    let years = today.getFullYear() - birth.getFullYear();
    let months = today.getMonth() - birth.getMonth();
    let days = today.getDate() - birth.getDate();

    if (days < 0) {
      months--;
      const prevMonth = new Date(today.getFullYear(), today.getMonth(), 0);
      days += prevMonth.getDate();
    }

    if (months < 0) {
      years--;
      months += 12;
    }

    if (years === 0) {
      if (months === 0) {
        return `${days} ${days === 1 ? 'día' : 'días'}`;
      }
      return `${months} ${months === 1 ? 'mes' : 'meses'}${days > 0 ? ` y ${days} d` : ''}`;
    }

    if (years < 5) {
      return `${years}a ${months}m`;
    }

    return `${years} años`;
  });

  readonly sexLabel = computed(() => {
    const p = this.patient || this.activePatientService.activePatient();
    const g = p?.gender;
    if (g === 'MALE' || g === 'M') return 'Masculino';
    if (g === 'FEMALE' || g === 'F') return 'Femenino';
    return g || 'No especificado';
  });

  readonly pretermSummary = computed(() => {
    const p = this.patient || this.activePatientService.activePatient();
    const peri = p?.personalHistory?.perinatalInfo;
    if (!p?.birthDate || peri?.gestationalAgeWeeks == null) return null;
    const gaWeeks = peri.gestationalAgeWeeks;
    const gaDays = peri.gestationalAgeDays ?? 0;
    const totalGaDays = gaWeeks * 7 + gaDays;
    if (totalGaDays >= 37 * 7) return null;
    const birth = new Date(p.birthDate + 'T00:00:00');
    const today = new Date(this.clock.day() + 'T00:00:00');
    const ageDays = Math.floor((today.getTime() - birth.getTime()) / 86_400_000);
    if (!Number.isFinite(ageDays) || ageDays < 0 || ageDays > 730) return null;

    const gaLabel = gaDays > 0 ? `${gaWeeks}+${gaDays} sem` : `${gaWeeks} sem`;

    const correctedOrigin = new Date(birth.getTime());
    correctedOrigin.setDate(correctedOrigin.getDate() + (280 - totalGaDays));
    if (today < correctedOrigin) {
      const pmaDays = totalGaDays + ageDays;
      const pmaWeeks = Math.floor(pmaDays / 7);
      const pmaRemDays = pmaDays % 7;
      const pmaLabel = pmaRemDays > 0 ? `${pmaWeeks}+${pmaRemDays} sem` : `${pmaWeeks} sem`;
      return `Prematuro · EG ${gaLabel} · EPM ${pmaLabel}`;
    }

    let years = today.getFullYear() - correctedOrigin.getFullYear();
    let months = today.getMonth() - correctedOrigin.getMonth();
    let days = today.getDate() - correctedOrigin.getDate();
    if (days < 0) {
      months--;
      const prevMonth = new Date(today.getFullYear(), today.getMonth(), 0);
      days += prevMonth.getDate();
    }
    if (months < 0) {
      years--;
      months += 12;
    }
    const correctedLabel =
      years === 0
        ? months === 0
          ? `${days} ${days === 1 ? 'día' : 'días'}`
          : `${months} ${months === 1 ? 'mes' : 'meses'}${days > 0 ? ` y ${days} d` : ''}`
        : `${years}a ${months}m`;
    return `Prematuro · EG ${gaLabel} · Edad corregida: ${correctedLabel}`;
  });

  readonly coverageInfo = computed(() => {
    const p = this.patient || this.activePatientService.activePatient();
    const ins = p?.insuranceInfo;
    const provider = ins?.providerName?.trim() || '';
    const plan = ins?.planName?.trim() || '';
    const affiliate = ins?.affiliateNumber?.trim() || null;
    const label = [provider, plan].filter(Boolean).join(' ').trim();
    if (!label || label.toLowerCase() === 'particular') {
      return { isParticular: true, label: 'Particular', affiliate };
    }
    return {
      isParticular: false,
      label,
      affiliate,
    };
  });

  private reportedHistory(patient: PatientDetailDTO | null, kind: 'ALLERGY' | 'PROBLEM'): string[] {
    const group = CLINICAL_HISTORY_GROUPS.find(entry => entry.kind === kind)!;
    const form = patient?.formDefinitionSnapshot;
    const values = patient?.formValues;
    if (!form || !values || values[group.status] !== 'PRESENT' ||
        !isWizardFieldVisible(form, values, group.status) ||
        !isWizardFieldVisible(form, values, group.details)) return [];
    const details = values[group.details];
    return typeof details === 'string' ? details.split(/\r?\n/).map(line => line.trim()).filter(Boolean) : [];
  }

  readonly allergyList = computed<string[]>(() => {
    const p = this.patient || this.activePatientService.activePatient();
    const allergies = this.reportedHistory(p, 'ALLERGY');
    if (p?.allergies && p.allergies.length > 0) {
      allergies.push(...p.allergies);
    }
    if (p?.personalHistory?.allergies && p.personalHistory.allergies.length > 0) {
      allergies.push(...p.personalHistory.allergies);
    }
    return [...new Set(allergies.filter(Boolean))];
  });

  readonly chronicConditionList = computed<string[]>(() => {
    const p = this.patient || this.activePatientService.activePatient();
    const list = this.reportedHistory(p, 'PROBLEM');
    if (p?.chronicConditions && p.chronicConditions.length > 0) {
      list.push(...p.chronicConditions);
    }
    if (
      p?.personalHistory?.chronicOrPreviousDiseases &&
      p.personalHistory.chronicOrPreviousDiseases.length > 0
    ) {
      list.push(...p.personalHistory.chronicOrPreviousDiseases);
    }
    return [...new Set(list.filter(Boolean))];
  });

  readonly availableActions = computed(() => {
    if (this.staffMode()) {
      return this.staffCanEdit()
        ? [
            {
              id: 'EDIT_PATIENT' as PatientRecordActionId,
              primary: {
                css: 'dc-button secondary-outline-btn',
                icon: 'lucideUser',
                label: 'Editar paciente',
                title: 'Editar datos del paciente',
              },
            },
          ]
        : [];
    }
    return this.recordActions.actions().filter((action) => action.id !== 'VIEW_GROWTH' || this.isChild());
  });
  readonly primaryActions = computed(() =>
    this.availableActions().filter((action) => action.primary),
  );

  runAction(id: PatientRecordActionId): void {
    if (this.staffMode()) {
      if (id === 'EDIT_PATIENT' && this.staffCanEdit()) {
        this.editPatient.emit();
      }
      return;
    }
    if (!this.recordActions.has(id)) return;
    const handlers: Partial<Record<PatientRecordActionId, () => void>> = {
      EDIT_PATIENT: () => this.onEditPatient(),
      NEW_ENCOUNTER: () => this.onNewEncounter(),
      VIEW_GROWTH: () => this.goToCurves(),
    };
    handlers[id]?.();
  }

  goBack(): void {
    this.router.navigate([this.staffMode() ? '/staff/patients' : '/patients']);
  }

  onNewEncounter(): void {
    if (!this.recordActions.has('NEW_ENCOUNTER')) return;
    this.newEncounter.emit();
  }

  onEditPatient(): void {
    if (!this.recordActions.has('EDIT_PATIENT')) return;
    this.editPatient.emit();
  }

  goToCurves(): void {
    if (!this.recordActions.has('VIEW_GROWTH') || !this.isChild()) return;
    if (this.viewCurves.observed) {
      this.viewCurves.emit();
    } else if (this.patient) {
      this.router.navigate(['/patients', this.patient.id], { queryParams: { tab: 'growth' } });
    }
  }
}
