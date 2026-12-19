import { InteractionStatusService } from '../../../core/services/interaction-status.service';
import { ClinicalContextService } from '../../../core/services/clinical-context.service';
import { formatInstant, instantParts } from '../../../core/date/user-time-zone';
import { Subject, takeUntil } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../../../core/services/auth.service';
import { downloadBlob } from '../../../core/utils/download-blob';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideUpload,
  lucideFileText,
  lucideImage,
  lucideFile,
  lucideDownload,
  lucideExternalLink,
  lucideTrash2,
  lucideAlertCircle,
  lucideFolderOpen,
} from '@ng-icons/lucide';
import { PatientMedicalStudy } from '../../../core/models/patient-medical-study.model';
import { PatientMedicalStudyService } from '../../../core/services/patient-medical-study.service';
import { PatientStudiesStore } from './patient-studies.store';
import { textError } from '../../../core/models/form-validation';
import { AnnulmentPromptComponent } from '../annulment-prompt.component';

const MAX_STUDY_FILE_BYTES = 10_000_000;

@Component({
  selector: 'app-patient-studies',
  imports: [NgIcon, AnnulmentPromptComponent],
  providers: [
    provideIcons({
      lucideUpload,
      lucideFileText,
      lucideImage,
      lucideFile,
      lucideDownload,
      lucideExternalLink,
      lucideTrash2,
      lucideAlertCircle,
      lucideFolderOpen,
    }),
  ],
  templateUrl: './patient-studies.component.html',
  styleUrl: './patient-studies.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PatientStudiesComponent {
  private readonly interaction = inject(InteractionStatusService);
  private readonly clinicalScope = inject(ClinicalContextService);
  private readonly studyService = inject(PatientMedicalStudyService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changed = new Subject<void>();
  private readonly previewClosed = new Subject<void>();
  private previewRevision = 0;
  private context = '';
  private revision = 0;
  private read = 0;
  private readonly previewUrls = new Set<string>();
  private contextKey(): string { return JSON.stringify([this.auth.currentUser()?.id ?? null, this.clinicalScope.id(),this.patientId()]); }
  private syncContext(): void {
    const context = this.contextKey(); if (context === this.context) return;
    const isInitial = this.context === '';
    this.changed.next(); this.context = context; this.revision++; this.read++;
    this.studies.set([]);
    this.pendingDelete.set(null); this.isDeleting.set(false);
    if (!isInitial) {
      this.clearSelectedFile();
    }
    this.errorMessage.set(null);
    this.isLoading.set(false); this.isUploading.set(false);
    this.releasePreviews();
  }
  private releasePreviews(): void {
    this.closeStudyPreview();
    for (const url of this.previewUrls) window.URL.revokeObjectURL(url);
    this.previewUrls.clear();
  }
  private current(revision: number): boolean { return revision === this.revision && this.context === this.contextKey() && !this.destroyRef.destroyed; }


  private readonly studiesStore = inject(PatientStudiesStore, { optional: true });

  readonly patientId = input.required<number>();

  readonly pendingDelete = signal<PatientMedicalStudy | null>(null);
  readonly isDeleting = signal(false);
  readonly studies = signal<PatientMedicalStudy[]>([]);
  readonly isLoading = signal<boolean>(false);
  readonly isUploading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly selectedFile = signal<File | null>(null);
  readonly studyName = signal('');
  readonly nameError = computed(() => {
    const name = this.studyName();
    return textError(name, 240, true) ||
      (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(name) ? 'El nombre no puede incluir caracteres de control.' : null);
  });
  readonly previewStudy = signal<PatientMedicalStudy | null>(null);
  readonly previewUrl = signal<string | null>(null);
  readonly previewLoading = signal(false);
  readonly previewError = signal<string | null>(null);
  readonly previewHeading = viewChild<ElementRef<HTMLElement>>('previewHeading');
  readonly description = signal<string>('');
  readonly descriptionError = computed(() => textError(this.description(), 4000));
  readonly fileError = computed(() => {
    const file = this.selectedFile();
    if (!file) return 'Seleccioná un archivo.';
    if (!file.size) return 'Seleccioná un archivo que no esté vacío.';
    if (file.size > MAX_STUDY_FILE_BYTES) return 'El archivo supera el tamaño máximo permitido de 10 MB.';
    if (!/\.(pdf|jpe?g|png|webp|gif|bmp|tiff?)$/i.test(file.name)) return 'Seleccioná un PDF o una imagen JPG, PNG, WebP, GIF, BMP o TIFF.';
    return null;
  });

  readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  readonly hasStudies = computed(() => this.studies().length > 0);

  constructor() {
    this.studyName.set(this.studiesStore?.draftName() ?? '');
    if (this.studiesStore?.draftFile()) {
      this.selectedFile.set(this.studiesStore.draftFile());
    }
    if (this.studiesStore?.draftDescription()) {
      this.description.set(this.studiesStore.draftDescription());
    }

    effect(() => {
      const study = this.previewStudy();
      const heading = this.previewHeading()?.nativeElement;
      if (study && heading) {
        heading.focus();
        heading.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      }
    });
    effect(() => {
      const pid = this.patientId(); this.auth.currentUser(); this.clinicalScope.id();
      untracked(() => {
        if (this.contextKey() === this.context) return;
        this.syncContext();
        if (pid) this.loadStudies(pid);
      });
    });
    this.destroyRef.onDestroy(() => { this.changed.next(); this.releasePreviews(); });
  }

  loadStudies(patientId: number): void {
    this.syncContext(); const revision = this.revision; const read = ++this.read;
    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.studyService.getStudies(patientId).pipe(takeUntil(this.changed),takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (data) => {
        if (!this.current(revision) || read !== this.read || patientId !== this.patientId()) return;
        this.studies.set(data);
        this.isLoading.set(false);
      },
      error: () => {
        if (!this.current(revision) || read !== this.read) return;
        this.errorMessage.set('No se pudieron cargar los estudios médicos del paciente.');
        this.isLoading.set(false);
      },
    });
  }

  onFileChange(event: Event): void {
	if (this.isUploading()) return;
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      const file = input.files[0];
      if (file.size > MAX_STUDY_FILE_BYTES) {
        this.errorMessage.set('El archivo supera el tamaño máximo permitido de 10 MB.');
        this.selectedFile.set(null);
        this.studiesStore?.setDraftFile(null);
        return;
      }
      this.selectedFile.set(file);
      this.studiesStore?.setDraftFile(file);
      this.errorMessage.set(null);
    }
  }

  onDescriptionChange(val: string): void {
    this.description.set(val);
    this.errorMessage.set(null);
    this.studiesStore?.setDraftDescription(val);
  }

  onNameChange(value: string): void {
    this.studyName.set(value);
    this.studiesStore?.setDraftName(value);
    this.errorMessage.set(null);
  }

  studyTitle(study: PatientMedicalStudy): string {
    return study.name;
  }

  clearSelectedFile(): void {
    this.selectedFile.set(null);
    this.studyName.set('');
    this.description.set('');
    this.studiesStore?.clearDraft();
    const inputEl = this.fileInput()?.nativeElement;
    if (inputEl) {
      inputEl.value = '';
    }
  }

  submitUpload(): void {
    this.syncContext();
    if (this.isUploading()) return;
    const revision = this.revision;
    const file = this.selectedFile();
    if (!file || this.fileError() || this.nameError() || this.descriptionError()) {
      this.errorMessage.set(this.fileError() || this.nameError() || this.descriptionError());
      return;
    }

    const pid = this.patientId();
    this.isUploading.set(true);
    this.errorMessage.set(null);

    this.studyService.uploadStudy(pid, file, this.studyName(), this.description()).pipe(takeUntil(this.changed),takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (created) => {
        if (!this.current(revision)) return;
        if (created.patientId !== pid) { this.isUploading.set(false); this.errorMessage.set('La respuesta no corresponde al paciente seleccionado.'); return; }
        this.studies.update((list) => [created, ...list]);
        this.clearSelectedFile();
        this.isUploading.set(false);
        this.interaction.notifySuccess('El estudio se subió correctamente.');
      },
      error: (error) => {
        if (!this.current(revision)) return;
        this.isUploading.set(false);
        const messages: Record<string, string> = {
          STUDY_FILE_TOO_LARGE: 'El archivo supera el tamaño máximo permitido de 10 MB.',
          INVALID_STUDY_FILE: 'El archivo debe ser un PDF sin cifrar o una imagen válida (JPG, PNG, WebP, GIF, BMP o TIFF).',
          EMPTY_STUDY_FILE: 'Seleccioná un archivo que no esté vacío.',
          INVALID_STUDY_FILENAME: 'El nombre del archivo no es válido.',
          STUDY_NAME_REQUIRED: 'Ingresá el nombre del estudio.',
          STUDY_NAME_TOO_LONG: 'El nombre del estudio admite hasta 240 caracteres.',
          INVALID_STUDY_NAME: 'El nombre del estudio no es válido. Quitá los caracteres de control.',
          STUDY_DESCRIPTION_TOO_LONG: 'La descripción admite hasta 4000 caracteres.',
          STUDY_IMAGE_TOO_LARGE: 'La imagen supera la resolución máxima permitida.',
          STUDY_VALIDATION_BUSY: 'Hay otras cargas en proceso. Reintentá en unos segundos.',
          IMAGE_CONVERTER_UNAVAILABLE: 'El servicio de imágenes no está disponible. Reintentá en unos segundos.',
        };
        this.errorMessage.set(messages[error?.error?.code] ?? 'Error al subir el estudio médico. Verificá la conexión y reintentá.');
      },
    });
  }

  downloadStudy(study: PatientMedicalStudy): void {
    this.syncContext();
    if (study.patientId !== this.patientId()) return;
    const revision = this.revision;
    this.studyService.getStudyFileBlob(this.patientId(), study.id).pipe(takeUntil(this.changed),takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (blob) => {
        if (!this.current(revision)) return;
        downloadBlob(blob, study.originalFileName);
      },
      error: () => {
        if (!this.current(revision)) return;
        this.errorMessage.set('No se pudo descargar el archivo del estudio.');
      },
    });
  }

  openStudyPreview(study: PatientMedicalStudy): void {
    this.syncContext();
    if (study.patientId !== this.patientId()) return;
    this.closeStudyPreview();
    const previewRevision = this.previewRevision;
    const image = this.isImage(study.contentType);
    if (image) {
      this.previewStudy.set(study);
      this.previewLoading.set(true);
    }
    const revision = this.revision;
    this.studyService.getStudyFileBlob(this.patientId(), study.id).pipe(takeUntil(this.changed), takeUntil(this.previewClosed), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (blob) => {
        if (!this.current(revision) || previewRevision !== this.previewRevision) return;
        if (image) {
          const url = window.URL.createObjectURL(blob);
          this.previewUrls.add(url);
          this.previewUrl.set(url);
          this.previewLoading.set(false);
        } else if (
          blob.type.toLowerCase() === 'application/pdf' ||
          (!blob.type && study.contentType.toLowerCase() === 'application/pdf' && /\.pdf$/i.test(study.originalFileName))
        ) {
          const pdfBlob = new Blob([blob], { type: 'application/pdf' });
          const url = window.URL.createObjectURL(pdfBlob);
          this.previewUrls.add(url);
          window.open(url, '_blank', 'noopener,noreferrer');
        } else {
          downloadBlob(blob, study.originalFileName);
        }
      },
      error: () => {
        if (!this.current(revision) || previewRevision !== this.previewRevision) return;
        this.previewLoading.set(false);
        if (image) this.previewError.set('No se pudo cargar la imagen. Podés reintentar con Ver o descargar el archivo.');
        else this.errorMessage.set('No se pudo previsualizar el archivo.');
      },
    });
  }

  closeStudyPreview(): void {
    this.previewClosed.next();
    this.previewRevision++;
    const url = this.previewUrl();
    if (url) {
      window.URL.revokeObjectURL(url);
      this.previewUrls.delete(url);
    }
    this.previewStudy.set(null);
    this.previewUrl.set(null);
    this.previewLoading.set(false);
    this.previewError.set(null);
  }

  deleteStudy(study: PatientMedicalStudy): void {
    this.syncContext();
    if (study.patientId !== this.patientId() || this.isDeleting()) return;
    this.pendingDelete.set(study);
  }

  confirmDeleteStudy(reason: string): void {
    this.syncContext();
    const study = this.pendingDelete();
    if (!study || study.patientId !== this.patientId() || this.isDeleting()) return;
    const revision = this.revision;
    this.isDeleting.set(true); this.errorMessage.set(null);
    this.studyService.deleteStudy(this.patientId(), study.id, reason).pipe(takeUntil(this.changed),takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        if (!this.current(revision)) return;
        this.studies.update((list) => list.filter((s) => s.id !== study.id));
        if (this.previewStudy()?.id === study.id) this.closeStudyPreview();
        this.pendingDelete.set(null); this.isDeleting.set(false);
        this.interaction.notifySuccess('Estudio anulado. El adjunto se conserva en el historial.');
      },
      error: () => {
        if (!this.current(revision)) return;
        this.isDeleting.set(false);
        this.errorMessage.set('No se pudo anular el estudio médico.');
      },
    });
  }

  formatFileSize(bytes: number): string {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  formatDate(dateStr: string): string { return dateStr ? formatInstant(dateStr, false) : ''; }

  formatTime(dateStr: string): string { return dateStr ? instantParts(dateStr).time : ''; }

  isImage(contentType: string): boolean {
    return !!contentType && contentType.startsWith('image/');
  }

  isPdf(contentType: string): boolean {
    return !!contentType && contentType.includes('pdf');
  }
}
