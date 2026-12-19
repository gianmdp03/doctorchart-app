import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideAlertCircle,
  lucideArrowLeft,
  lucideBuilding2,
  lucideCheck,
  lucideCheckCircle2,
  lucideChevronDown,
  lucideCopy,
  lucideExternalLink,
  lucideGlobe,
  lucideIdCard,
  lucideLockKeyhole,
  lucideMail,
  lucidePauseCircle,
  lucidePencil,
  lucidePhone,
  lucidePlus,
  lucideTrash2,
  lucideUserRound,
  lucideVideo,
} from '@ng-icons/lucide';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { Clinic, TeleconsultationSetting, modalityLabel, parseClinicHttpError } from '../clinics/clinics.models';
import { ClinicsService } from '../clinics/clinics.service';
import { Publication } from './appointments.models';
import { AppointmentsService } from './appointments.service';
import { SchedulesService } from '../schedules/schedules.service';
import { ClinicSchedule } from '../schedules/schedules.models';
import { civilDate } from '../calendar/bookings.models';
import { TurnosReadinessBannerComponent } from '../scheduling/turnos-readiness-banner.component';
import { TurnosSubnavComponent } from '../scheduling/turnos-subnav.component';

const emptyPublication = (): Publication => ({
  version: '0',
  name: '',
  description: '',
  published: false,
  clinics: [],
  questions: [],
});

@Component({
  selector: 'app-publication-page',
  imports: [RouterLink, NgTemplateOutlet, NgIcon, TurnosSubnavComponent, TurnosReadinessBannerComponent],
  providers: [
    provideIcons({
      lucideAlertCircle,
      lucideArrowLeft,
      lucideBuilding2,
      lucideCheck,
      lucideCheckCircle2,
      lucideChevronDown,
      lucideCopy,
      lucideExternalLink,
      lucideGlobe,
      lucideIdCard,
      lucideLockKeyhole,
      lucideMail,
      lucidePauseCircle,
      lucidePencil,
      lucidePhone,
      lucidePlus,
      lucideTrash2,
      lucideUserRound,
      lucideVideo,
    }),
  ],
  templateUrl: './publication-page.component.html',
  styleUrl: './publication-page.component.css',
})
export class PublicationPageComponent {
  readonly embedded = input(false);
  readonly publicationChanged = output<Publication>();
  readonly dirtyChange = output<boolean>();
  readonly fixScheduleRequested = output<{ clinicId: string; teleconsultationContextId?: string }>();

  readonly workspace = inject(WorkspaceStore);
  private readonly api = inject(AppointmentsService);
  private readonly clinicsApi = inject(ClinicsService);
  private readonly auth = inject(AuthService);
  private readonly schedules = inject(SchedulesService);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly editorTitle = viewChild<ElementRef<HTMLElement>>('editorTitle');
  private readonly pageTitle = viewChild<ElementRef<HTMLElement>>('pageTitle');
  private generation = 0;
  private owner: string | null = null;
  private saved = emptyPublication();
  private teleconsultations: TeleconsultationSetting[] | null = null;
  private hours = new Map<string, ClinicSchedule>();
  clinics: Clinic[] = [];

  readonly publicLinkId = signal<string | null>(null);
  readonly published = signal(false);
  readonly hasPublication = signal(false);
  readonly stage = signal<'overview' | 'offer' | 'profile' | 'questions' | 'review' | 'pause'>('overview');
  readonly loaded = signal(false);
  readonly busy = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly feedback = signal('');
  readonly conflict = signal(false);
  readonly copiedTarget = signal<string | null>(null);
  readonly publicVerification = signal<'idle' | 'checking' | 'verified' | 'failed'>('idle');
  readonly confirmingPause = signal(false);
  draft = emptyPublication();

  constructor() {
    effect(() => {
      const user = this.auth.currentUser()?.id ?? null;
      if (user === this.owner) return;
      this.owner = user;
      this.generation++;
      this.loaded.set(false);
      this.busy.set(false);
      this.saving.set(false);
      this.error.set('');
      this.feedback.set('');
      this.conflict.set(false);
      this.copiedTarget.set(null);
      this.publicLinkId.set(null);
      this.published.set(false);
      this.hasPublication.set(false);
      this.publicVerification.set('idle');
      this.confirmingPause.set(false);
      this.stage.set('overview');
      this.saved = emptyPublication();
      this.clinics = [];
      this.hours = new Map();
      this.teleconsultations = null;
      this.draft = emptyPublication();
      if (user) void this.load();
    });
    inject(DestroyRef).onDestroy(() => this.generation++);
  }

  async load() {
    const generation = ++this.generation;
    const isCurrent = () => this.isCurrent(generation);
    this.busy.set(true);
    this.error.set('');
    this.feedback.set('');
    try {
      const [publication, , teleconsultations] = await Promise.all([
        firstValueFrom(this.api.publication()),
        this.workspace.loadContexts(),
        firstValueFrom(this.clinicsApi.listTeleconsultations()).catch(() => null),
      ]);
      const clinics: Clinic[] = [];
      const size = 100;
      for (let page = 0; isCurrent(); page++) {
        const result = await firstValueFrom(this.clinicsApi.listClinics({ page, size }));
        clinics.push(...result.items);
        if (clinics.length >= result.totalElements || result.items.length === 0) break;
      }
      const schedules = await Promise.all(
        clinics
          .filter(clinic => clinic.status === 'ACTIVE')
          .map(async clinic => {
            try {
              return [clinic.id, await firstValueFrom(this.schedules.get(clinic.id))] as const;
            } catch {
              return null;
            }
          }),
      );
      if (!isCurrent()) return;
      this.clinics = clinics;
      this.teleconsultations = teleconsultations;
      this.hours = new Map(schedules.filter(item => item !== null));
      this.setSavedPublication(publication);
      this.stage.set('overview');
      this.conflict.set(false);
      this.confirmingPause.set(false);
      this.loaded.set(true);
      this.notifyDirty();
      if (publication.published && publication.publicId) {
        void this.verifyPublicEndpoint(publication.publicId, generation);
      } else {
        this.publicVerification.set('idle');
      }
    } catch (err) {
      if (isCurrent()) {
        this.error.set(parseClinicHttpError(err, 'No pudimos cargar la configuración de reservas.').userMessage);
      }
    } finally {
      if (isCurrent()) this.busy.set(false);
    }
  }

  publicLinkHref(id: string, specialtyId?: string): string {
    const origin = this.document.defaultView?.location.origin ?? '';
    const url = new URL('/appointments/' + encodeURIComponent(id), origin || 'https://doctorchart.bycode.com.ar');
    if (specialtyId) url.searchParams.set('specialtyContextId', specialtyId);
    return url.href;
  }

  readinessChecks(target: Publication = this.saved) {
    const rows = this.offer(target);
    const hasSpecialties = (target.specialtyContextIds?.length ?? 0) > 0;
    const hasReadyAgenda = rows.some(row => row.ready.length > 0 || row.unverified);
    const hasProfile =
      !!target.name.trim() &&
      !target.clinics.some(entry => entry.enabled && !this.isVirtual(entry.clinicId) && !entry.address.trim());
    return {
      hasSpecialties,
      hasReadyAgenda,
      hasProfile,
      ready: hasSpecialties && hasReadyAgenda && hasProfile,
    };
  }

  hasUnsavedChanges(): boolean {
    if (!this.loaded()) return false;
    const normalize = (p: Publication) => ({
      name: p.name.trim(),
      description: p.description.trim(),
      specialtyContextIds: [...(p.specialtyContextIds ?? [])].sort(),
      clinics: p.clinics.map(c => ({ clinicId: c.clinicId, enabled: c.enabled, address: c.address.trim() })),
      questions: p.questions.map(q => ({ key: q.key, label: q.label.trim(), required: q.required })),
    });
    return JSON.stringify(normalize(this.draft)) !== JSON.stringify(normalize(this.saved));
  }

  notifyDirty(): void {
    if (this.embedded()) {
      this.dirtyChange.emit(this.hasUnsavedChanges());
    }
  }

  onFixScheduleClick(event: MouseEvent, clinicId: string, teleconsultationContextId?: string): void {
    if (!this.embedded()) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    this.fixScheduleRequested.emit({
      clinicId,
      ...(teleconsultationContextId ? { teleconsultationContextId } : {}),
    });
  }

  private async verifyPublicEndpoint(publicId: string, generation: number): Promise<void> {
    if (typeof this.api.profile !== 'function') return;
    this.publicVerification.set('checking');
    try {
      const profile = await firstValueFrom(this.api.profile(publicId));
      if (!this.isCurrent(generation)) return;
      this.publicVerification.set(profile?.id ? 'verified' : 'idle');
    } catch (error) {
      if (!this.isCurrent(generation)) return;
      const status = (error as { status?: number } | null)?.status;
      this.publicVerification.set(status === 404 ? 'failed' : 'idle');
    }
  }

  isProfileInvalid(): boolean {
    if (!this.draft.name.trim() || this.draft.name.length > 160 || this.draft.description.length > 1200) {
      return true;
    }
    return this.draft.clinics.some(
      entry => entry.enabled && !this.isVirtual(entry.clinicId) && (!entry.address.trim() || entry.address.length > 255),
    );
  }

  isQuestionsInvalid(): boolean {
    return this.draft.questions.some(q => !q.label.trim() || q.label.length > 120);
  }

  toggleContext(id: string, enabled: boolean) {
    const ids = this.draft.specialtyContextIds ?? [];
    this.draft.specialtyContextIds = enabled ? [...new Set([...ids, id])] : ids.filter(value => value !== id);
    this.notifyDirty();
  }

  addQuestion() {
    if (this.draft.questions.length < 8) {
      this.draft.questions.push({
        key: 'q_' + crypto.randomUUID().replaceAll('-', ''),
        label: '',
        required: false,
      });
      this.notifyDirty();
    }
  }

  removeQuestion(index: number) {
    this.draft.questions.splice(index, 1);
    this.notifyDirty();
  }

  setStage(stage: ReturnType<typeof this.stage>) {
    this.stage.set(stage);
    this.error.set('');
    afterNextRender(
      () => (stage === 'overview' ? this.pageTitle() : this.editorTitle())?.nativeElement.focus(),
      { injector: this.injector },
    );
  }

  cancelEdit() {
    this.draft = structuredClone(this.saved);
    this.confirmingPause.set(false);
    this.notifyDirty();
    this.setStage('overview');
  }

  clinic(id: string) {
    return this.clinics.find(clinic => clinic.id === id);
  }
  readyContexts() {
    return this.workspace.contexts().filter(context => context.ready);
  }
  activeClinics() {
    return this.draft.clinics.filter(entry => this.clinic(entry.clinicId)?.status === 'ACTIVE');
  }
  publicAddress(id: string) {
    return this.draft.clinics.find(entry => entry.clinicId === id)?.address;
  }
  isVirtual(id: string) {
    return this.clinic(id)?.modality === 'TELECONSULTATION';
  }
  clinicName(id: string) {
    return this.isVirtual(id) ? 'Teleconsulta' : this.clinic(id)?.name ?? 'Consultorio';
  }
  readonly modalityLabel = modalityLabel;

  offer(publication = this.saved) {
    const chosen = this.clinics.filter(
      clinic =>
        clinic.status === 'ACTIVE' &&
        publication.clinics.some(entry => entry.clinicId === clinic.id && entry.enabled),
    );
    return this.workspace
      .contexts()
      .filter(context => publication.specialtyContextIds?.includes(String(context.id)))
      .map(context => {
        const id = String(context.id);
        const assigned = chosen.filter(clinic => this.assignedTo(clinic, id));
        const ready = context.ready ? assigned.filter(clinic => this.hasHours(clinic, id)) : [];
        const missing = context.ready
          ? assigned.filter(clinic => this.hours.has(clinic.id) && !this.hasHours(clinic, id))
          : [];
        const unverified =
          context.ready &&
          (assigned.some(clinic => !this.hours.has(clinic.id)) ||
            (this.teleconsultations === null && chosen.some(clinic => this.isVirtual(clinic.id))));
        return { id, name: context.specialty.name, ready, missing, unverified, configured: context.ready };
      });
  }

  private assignedTo(clinic: Clinic, id: string) {
    if (this.isVirtual(clinic.id)) {
      return (
        this.teleconsultations?.some(
          item => item.enabled && item.clinicId === clinic.id && item.specialtyContextId === id,
        ) ?? false
      );
    }
    return clinic.specialtyContextIds?.some(context => String(context) === id) ?? true;
  }

  private hasHours(clinic: Clinic, id: string) {
    const schedule = this.hours.get(clinic.id);
    if (!schedule) return false;
    const today = civilDate(new Date().toISOString(), clinic.timezone);
    const matches = (range: { specialtyContextId?: string }) => String(range.specialtyContextId) === id;
    return (
      schedule.weekly.some(day => day.ranges.some(matches)) ||
      schedule.exceptions.some(exception => exception.through >= today && exception.ranges.some(matches))
    );
  }

  async copyLink(id: string, specialtyId?: string) {
    const browser = this.document.defaultView;
    if (!browser) return;
    const url = new URL('/appointments/' + encodeURIComponent(id), browser.location.origin);
    if (specialtyId) url.searchParams.set('specialtyContextId', specialtyId);
    try {
      await browser.navigator.clipboard.writeText(url.href);
      this.copiedTarget.set(specialtyId ?? 'main');
      this.feedback.set('Enlace copiado.');
    } catch {
      this.feedback.set('Abrí la página de reservas para copiar su dirección.');
    }
  }

  async save(publish: boolean = this.published()): Promise<boolean> {
    if (!this.loaded() || this.saving() || this.busy() || this.conflict()) return false;
    if (publish && !this.draft.specialtyContextIds?.length) {
      this.error.set('Elegí al menos una especialidad para habilitar reservas online.');
      return false;
    }
    if (publish && !this.offer(this.draft).some(row => row.ready.length || row.unverified)) {
      this.error.set('Elegí una agenda activa que tenga horarios para alguna de las especialidades seleccionadas.');
      return false;
    }
    if (!this.draft.name.trim()) {
      this.setStage('profile');
      this.error.set('Ingresá el nombre que verán tus pacientes.');
      return false;
    }
    if (this.draft.questions.some(question => !question.label.trim())) {
      this.setStage('questions');
      this.error.set('Completá el texto de las preguntas adicionales.');
      return false;
    }
    if (
      this.draft.clinics.some(entry => entry.enabled && !this.isVirtual(entry.clinicId) && !entry.address.trim())
    ) {
      this.setStage('profile');
      this.error.set('Completá las direcciones públicas de los consultorios seleccionados.');
      return false;
    }
    const generation = this.generation;
    this.saving.set(true);
    this.error.set('');
    this.feedback.set('');
    try {
      const publication = await firstValueFrom(
        this.api.savePublication({ ...structuredClone(this.draft), published: publish }),
      );
      if (!this.isCurrent(generation)) return false;
      this.setSavedPublication(publication);
      this.confirmingPause.set(false);
      this.setStage('overview');
      this.notifyDirty();
      this.publicationChanged.emit(publication);
      if (publication.published && publication.publicId) {
        void this.verifyPublicEndpoint(publication.publicId, generation);
      } else {
        this.publicVerification.set('idle');
      }
      this.feedback.set(
        publication.published ? 'Reservas online activas.' : 'Cambios guardados. Las reservas online están pausadas.',
      );
      return true;
    } catch (err) {
      if (this.isCurrent(generation)) {
        const parsed = parseClinicHttpError(err, 'No se pudo guardar. Los campos ingresados se conservaron.', true);
        this.error.set(parsed.userMessage);
        if (parsed.isVersionConflict) this.conflict.set(true);
      }
      return false;
    } finally {
      if (this.isCurrent(generation)) this.saving.set(false);
    }
  }

  private isCurrent(generation: number): boolean {
    return generation === this.generation && this.owner === this.auth.currentUser()?.id;
  }

  private setSavedPublication(publication: Publication) {
    this.publicLinkId.set(publication.published ? publication.publicId ?? null : null);
    this.published.set(publication.published);
    const metadata = this.auth.currentUser()?.user_metadata;
    const accountName = metadata?.['full_name'] ?? metadata?.['name'];
    this.hasPublication.set(publication.version !== '0');
    this.saved = {
      ...publication,
      name:
        publication.name ||
        (typeof accountName === 'string' && !accountName.includes('@') ? accountName.trim().slice(0, 160) : ''),
      clinics: this.clinics.map(
        clinic =>
          publication.clinics.find(entry => entry.clinicId === clinic.id) ?? {
            clinicId: clinic.id,
            enabled: false,
            address: clinic.modality === 'TELECONSULTATION' ? '' : clinic.address,
          },
      ),
    };
    this.draft = structuredClone(this.saved);
    if (this.embedded() && publication.version === '0' && !publication.published) {
      const readyContextIds = this.workspace
        .contexts()
        .filter(context => context.ready)
        .map(context => String(context.id));
      if (!this.draft.specialtyContextIds?.length && readyContextIds.length) {
        this.draft.specialtyContextIds = readyContextIds;
      }
      if (this.draft.clinics.every(entry => !entry.enabled)) {
        for (const entry of this.draft.clinics) {
          const clinic = this.clinic(entry.clinicId);
          if (!clinic || clinic.status !== 'ACTIVE') continue;
          const hasAnyHours = readyContextIds.some(ctxId => this.assignedTo(clinic, ctxId) && this.hasHours(clinic, ctxId));
          if (hasAnyHours) {
            entry.enabled = true;
          }
        }
      }
    }
  }
}
