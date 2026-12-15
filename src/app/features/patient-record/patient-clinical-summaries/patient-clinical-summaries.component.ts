import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideAlertCircle,
  lucideFileText,
  lucidePlus,
  lucidePrinter,
  lucideSave,
  lucideTrash2,
} from '@ng-icons/lucide';
import { formatInstant } from '../../../core/date/user-time-zone';
import { PatientClinicalSummary } from '../../../core/models/patient-clinical-summary.model';
import { PatientRecordActionsService } from '../../../core/experience/patient-record-actions.service';
import { ActivePatientService } from '../../../core/services/active-patient.service';
import { AuthService } from '../../../core/services/auth.service';
import { ClinicalDocumentPrintService } from '../../../core/services/clinical-document-print.service';
import { DoctorSignaturesService } from '../../../core/services/doctor-signatures.service';
import { DoctorSpecialtyService } from '../../../core/services/doctor-specialty.service';
import { UserClockService } from '../../../core/services/user-clock.service';
import { StaffPortalService } from '../../staff/staff-portal.service';
import { AnnulmentPromptComponent } from '../annulment-prompt.component';
import { PatientClinicalSummariesStore } from './patient-clinical-summaries.store';

const DEFAULT_DOCUMENT_TITLE = 'Resumen de Historia Clínica';
const LAST_LOCATION_STORAGE_KEY = 'dc_summary_last_location';

@Component({
  selector: 'app-patient-clinical-summaries',
  imports: [FormsModule, NgIcon, AnnulmentPromptComponent],
  providers: [
    provideIcons({
      lucideFileText,
      lucidePlus,
      lucideSave,
      lucidePrinter,
      lucideTrash2,
      lucideAlertCircle,
    }),
  ],
  templateUrl: './patient-clinical-summaries.component.html',
  styleUrl: './patient-clinical-summaries.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PatientClinicalSummariesComponent {
  readonly store = inject(PatientClinicalSummariesStore);
  readonly activePatient = inject(ActivePatientService);
  readonly recordActions = inject(PatientRecordActionsService);
  readonly specialty = inject(DoctorSpecialtyService);
  private readonly printService = inject(ClinicalDocumentPrintService);
  private readonly signaturesService = inject(DoctorSignaturesService);
  private readonly clock = inject(UserClockService);
  private readonly auth = inject(AuthService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly staffPortal = inject(StaffPortalService);

  readonly staffMode = this.store.staffMode;
  readonly staffDownloading = signal(false);
  readonly staffDownloadError = signal<string | null>(null);

  readonly patientId = input.required<number>();
  readonly patient = computed(() => this.activePatient.activePatient());
  readonly isPediatrics = computed(() => this.specialty.isPediatrics());
  readonly canPrint = computed(() =>
    this.staffMode ? this.staffPortal.canClinical('summaries_download') : this.recordActions.has('PRINT_DOCUMENT'),
  );

  readonly label = signal('');
  readonly documentTitle = signal(DEFAULT_DOCUMENT_TITLE);
  readonly location = signal('');
  readonly includePerinatal = signal(false);
  readonly diagnosisText = signal('');
  readonly presentIllnessText = signal('');
  readonly treatmentText = signal('');
  readonly editReason = signal('');
  readonly attemptedSubmit = signal(false);

  private syncedKey = '';

  readonly selectedSummary = computed<PatientClinicalSummary | null>(() => {
    const id = this.store.selectedId();
    if (typeof id !== 'number') return null;
    return this.store.summaries().find((item) => item.id === id) ?? null;
  });

  readonly isCreatingNew = computed(() => this.store.selectedId() === 'new');

  readonly todayFormatted = computed(() => this.formatCalendarDate(this.clock.day()));

  readonly patientBirthFormatted = computed(() => {
    const dob = this.patient()?.birthDate;
    return dob ? this.formatCalendarDate(dob) : '—';
  });

  private formatCalendarDate(iso: string): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
    return match ? `${match[3]}/${match[2]}/${match[1]}` : iso || '—';
  }

  readonly patientAgeText = computed(() => {
    const dob = this.patient()?.birthDate;
    if (!dob) return '—';
    const birth = new Date(dob + 'T00:00:00');
    const today = new Date(this.clock.day() + 'T00:00:00');
    if (Number.isNaN(birth.getTime()) || birth > today) return '—';
    let months =
      (today.getFullYear() - birth.getFullYear()) * 12 + (today.getMonth() - birth.getMonth());
    if (today.getDate() < birth.getDate()) months--;
    if (months < 0) return '—';
    if (months === 0) {
      const days = Math.max(0, Math.floor((today.getTime() - birth.getTime()) / 86400000));
      return days === 1 ? '1 día' : `${days} días`;
    }
    if (months < 24) return months === 1 ? '1 mes' : `${months} meses`;
    const years = Math.floor(months / 12);
    const rem = months % 12;
    if (rem === 0) return `${years} años`;
    return `${years} años y ${rem} ${rem === 1 ? 'mes' : 'meses'}`;
  });

  readonly patientInsuranceText = computed(() => {
    const ins = this.patient()?.insuranceInfo;
    const provider = ins?.providerName?.trim() || '';
    const plan = ins?.planName?.trim() || '';
    const affiliate = ins?.affiliateNumber?.trim() || '';
    const parts: string[] = [];
    if (provider && provider.toLowerCase() !== 'particular') {
      parts.push(provider);
    } else if (plan || affiliate) {
      parts.push('Particular');
    }
    if (plan) parts.push(`Plan ${plan}`);
    if (affiliate) parts.push(`N° ${affiliate}`);
    return parts.length > 0 ? parts.join(' · ') : 'Particular / Sin cobertura';
  });

  readonly perinatalPreview = computed(() => {
    if (!this.isPediatrics()) return null;
    const p = this.patient();
    if (!p) return null;
    const items: string[] = [];
    const values = p.formValues ?? {};
    const info = p.personalHistory?.perinatalInfo;
    const gaWeeks = values['gestationalAgeWeeks'] ?? info?.gestationalAgeWeeks;
    const gaDays = values['gestationalAgeDays'] ?? info?.gestationalAgeDays ?? 0;
    if (gaWeeks != null && String(gaWeeks).trim()) {
      const daysNum = Number(gaDays);
      items.push(
        Number.isFinite(daysNum) && daysNum > 0
          ? `EG: ${gaWeeks} sem ${daysNum} d`
          : `EG: ${gaWeeks} sem`,
      );
    }
    if (values['birthWeightGrams'] != null && String(values['birthWeightGrams']).trim()) {
      items.push(`Peso al nacer: ${values['birthWeightGrams']} g`);
    } else if (p.personalHistory?.birthMeasurements?.weightKg != null) {
      items.push(`Peso al nacer: ${p.personalHistory.birthMeasurements.weightKg} kg`);
    }
    const birthLength =
      values['birthLengthCm'] ?? values['birthHeightCm'] ?? p.personalHistory?.birthMeasurements?.heightCm;
    if (birthLength != null && String(birthLength).trim()) {
      items.push(`Longitud al nacer: ${birthLength} cm`);
    }
    const birthHead =
      values['birthHeadCircumferenceCm'] ?? p.personalHistory?.birthMeasurements?.headCircumferenceCm;
    if (birthHead != null && String(birthHead).trim()) {
      items.push(`PC al nacer: ${birthHead} cm`);
    }
    if (typeof values['deliveryType'] === 'string' && values['deliveryType'].trim()) {
      items.push(values['deliveryType'].trim());
    }
    if (typeof values['pregnancyPathology'] === 'string' && values['pregnancyPathology'].trim()) {
      items.push(values['pregnancyPathology'].trim());
    }
    return items.length > 0 ? items.join(' · ') : 'Sin antecedentes perinatológicos cargados en la ficha';
  });

  readonly hasAnyPerinatalData = computed(() => {
    const p = this.patient();
    if (!this.isPediatrics() || !p) return false;
    const values = p.formValues ?? {};
    const hasWizardPerinatal =
      p.formDefinitionSnapshot?.categories
        ?.find((c) => c.key === 'perinatal_history')
        ?.fields?.some((f) => {
          const v = values[f.key];
          return v !== null && v !== undefined && String(v).trim() !== '';
        }) ?? false;
    const personal = p.personalHistory;
    const hasPersonalPerinatal = !!(
      personal?.perinatalInfo ||
      personal?.birthMeasurements?.weightKg != null ||
      personal?.birthMeasurements?.heightCm != null ||
      personal?.birthMeasurements?.headCircumferenceCm != null
    );
    return hasWizardPerinatal || hasPersonalPerinatal;
  });

  readonly isDirty = computed(() => {
    const current = this.selectedSummary();
    const effectivePerinatal = this.isPediatrics() ? this.includePerinatal() : false;
    if (!current) {
      return (
        !!this.diagnosisText().trim() ||
        !!this.presentIllnessText().trim() ||
        !!this.treatmentText().trim()
      );
    }
    return (
      this.label().trim() !== current.label.trim() ||
      (this.documentTitle().trim() || DEFAULT_DOCUMENT_TITLE) !== current.documentTitle.trim() ||
      this.location().trim() !== current.location.trim() ||
      effectivePerinatal !== current.includePerinatal ||
      this.diagnosisText().trim() !== current.diagnosisText.trim() ||
      this.presentIllnessText().trim() !== current.presentIllnessText.trim() ||
      this.treatmentText().trim() !== current.treatmentText.trim()
    );
  });

  readonly validationError = computed(() => {
    if (!this.label().trim()) return 'Indicá un nombre de referencia para identificar este resumen.';
    if (!this.documentTitle().trim()) return 'Indicá el título del documento.';
    if (
      !this.diagnosisText().trim() &&
      !this.presentIllnessText().trim() &&
      !this.treatmentText().trim()
    ) {
      return 'Completá al menos el diagnóstico, los antecedentes/enfermedad actual o el tratamiento.';
    }
    return null;
  });

  constructor() {
    effect(() => {
      const pid = this.patientId();
      const loaded = this.store.loaded();
      const sel = this.store.selectedId();
      const summary = this.selectedSummary();
      const pediatrics = this.isPediatrics();
      const hasPerinatal = this.hasAnyPerinatalData();
      untracked(() => {
        if (!loaded && sel === null) return;
        const key = `${pid}:${String(sel)}:${summary?.version ?? 'new'}:${pediatrics}`;
        if (key === this.syncedKey) return;
        this.syncedKey = key;
        this.attemptedSubmit.set(false);
        this.editReason.set('');
        if (summary) {
          this.label.set(summary.label);
          this.documentTitle.set(summary.documentTitle || DEFAULT_DOCUMENT_TITLE);
          this.location.set(summary.location || '');
          this.includePerinatal.set(pediatrics ? summary.includePerinatal : false);
          this.diagnosisText.set(summary.diagnosisText);
          this.presentIllnessText.set(summary.presentIllnessText);
          this.treatmentText.set(summary.treatmentText);
        } else {
          this.label.set(this.store.summaries().length === 0 ? 'Resumen general' : '');
          this.documentTitle.set(DEFAULT_DOCUMENT_TITLE);
          this.location.set(this.readLastLocation());
          this.includePerinatal.set(pediatrics && hasPerinatal);
          this.diagnosisText.set('');
          this.presentIllnessText.set('');
          this.treatmentText.set('');
        }
      });
    });
  }

  private readLastLocation(): string {
    if (!isPlatformBrowser(this.platformId)) return '';
    try {
      localStorage.removeItem(LAST_LOCATION_STORAGE_KEY);
      const ownerId = this.auth.currentUser()?.id;
      if (!ownerId) return '';
      return sessionStorage.getItem(`${LAST_LOCATION_STORAGE_KEY}:${ownerId}`) || '';
    } catch {
      return '';
    }
  }

  private persistLastLocation(loc: string): void {
    if (!isPlatformBrowser(this.platformId)) return;
    try {
      localStorage.removeItem(LAST_LOCATION_STORAGE_KEY);
      const ownerId = this.auth.currentUser()?.id;
      if (ownerId && loc.trim()) {
        sessionStorage.setItem(`${LAST_LOCATION_STORAGE_KEY}:${ownerId}`, loc.trim());
      }
    } catch {}
  }

  startNewSummary(): void {
    this.syncedKey = '';
    this.store.selectSummary('new');
  }

  selectSummary(id: number): void {
    this.store.selectSummary(id);
  }

  formatDate(iso: string): string {
    return iso ? formatInstant(iso, false) : '';
  }

  save(onSaved?: (saved: PatientClinicalSummary) => void): void {
    this.attemptedSubmit.set(true);
    if (this.validationError() || this.store.isSaving()) return;
    const pid = this.patientId();
    const loc = this.location().trim();
    this.persistLastLocation(loc);

    const payload = {
      label: this.label().trim(),
      documentTitle: this.documentTitle().trim() || DEFAULT_DOCUMENT_TITLE,
      location: loc,
      includePerinatal: this.isPediatrics() ? this.includePerinatal() : false,
      diagnosisText: this.diagnosisText().trim(),
      presentIllnessText: this.presentIllnessText().trim(),
      treatmentText: this.treatmentText().trim(),
    };

    const existing = this.selectedSummary();
    if (!existing) {
      this.store.create(pid, payload, onSaved);
      return;
    }
    const reason = this.editReason().trim();
    this.store.update(
      pid,
      existing.id,
      {
        ...payload,
        expectedVersion: existing.version,
        ...(reason ? { reason } : {}),
      },
      onSaved,
    );
  }

  saveAndPrint(): void {
    if (!this.canPrint()) return;
    const existing = this.selectedSummary();
    if (this.staffMode) {
      if (existing) {
        void this.downloadStaffSummaryPdf(existing.id);
      }
      return;
    }
    if (existing && !this.isDirty()) {
      this.openPrintPreview(existing.id);
      return;
    }
    this.save((saved) => this.openPrintPreview(saved.id));
  }

  async downloadStaffSummaryPdf(summaryId: number): Promise<void> {
    if (!isPlatformBrowser(this.platformId) || typeof window === 'undefined' || this.staffDownloading()) return;
    const ownerId = this.staffPortal.doctorId();
    const specId = this.staffPortal.selectedSpecialtyId();
    if (!ownerId || !specId || !this.staffPortal.canClinical('summaries_download')) return;
    this.staffDownloading.set(true);
    this.staffDownloadError.set(null);
    try {
      const blob = await this.staffPortal.api.clinicalSummaryPdf(ownerId, specId, this.patientId(), summaryId);
      const url = URL.createObjectURL(blob);
      const popup = window.open(url, '_blank', 'noopener');
      if (!popup) {
        const a = document.createElement('a');
        a.href = url;
        a.download = `resumen-hc-${summaryId}.pdf`;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      this.staffDownloadError.set('No se pudo descargar el PDF del resumen de historia clínica.');
    } finally {
      this.staffDownloading.set(false);
    }
  }

  private openPrintPreview(summaryId: number): void {
    if (!isPlatformBrowser(this.platformId) || typeof window === 'undefined') return;
    this.printService.openPreview({
      source: 'PATIENT_CLINICAL_SUMMARY',
      patientId: this.patientId(),
      id: summaryId,
      signatureChoice: this.signaturesService.selectedChoice(),
    });
  }
}
