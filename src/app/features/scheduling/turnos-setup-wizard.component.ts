import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, CanDeactivateFn, Router, RouterLink } from '@angular/router';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import {
  lucideAlertCircle,
  lucideArchive,
  lucideArchiveRestore,
  lucideArrowLeft,
  lucideArrowRight,
  lucideBuilding2,
  lucideCalendarClock,
  lucideCalendarRange,
  lucideCheck,
  lucideCheckCircle2,
  lucideChevronDown,
  lucideClock,
  lucideContact,
  lucideCopy,
  lucideExternalLink,
  lucideGlobe,
  lucideInfo,
  lucideLink2,
  lucideListChecks,
  lucideLock,
  lucideMapPin,
  lucidePauseCircle,
  lucidePencil,
  lucidePlayCircle,
  lucidePlus,
  lucideRefreshCw,
  lucideShieldAlert,
  lucideUnlink,
  lucideVideo,
  lucideX,
} from '@ng-icons/lucide';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { GoogleMeetService } from '../../core/services/google-meet.service';
import { InteractionStatusService } from '../../core/services/interaction-status.service';
import { ServerClockService } from '../../core/services/server-clock.service';
import { httpErrorMessage } from '../../core/utils/user-error';
import { Publication } from '../appointments/appointments.models';
import { PublicationPageComponent } from '../appointments/publication-page.component';
import { ClinicFormPageComponent } from '../clinics/clinic-form-page.component';
import {
  Clinic,
  ClinicStatus,
  ClinicStatusFilter,
  TeleconsultationSetting,
  canCreateClinic,
  canEditClinic,
  canTransitionClinicStatus,
  describeCapabilityBanner,
  formatClinicStatusLabel,
  formatQuotaSummary,
  isCapabilityVerified,
  parseClinicHttpError,
  preservedBookingsNotice,
} from '../clinics/clinics.models';
import { ClinicsService } from '../clinics/clinics.service';
import { SchedulePageComponent } from '../schedules/schedule-page.component';
import { ClinicSchedule } from '../schedules/schedules.models';
import { SecretariesComponent } from '../staff/secretaries.component';
import { StaffAccess } from '../staff/staff.service';
import {
  TURNOS_SETUP_STEP_ORDER,
  TurnosAgendaSummary,
  TurnosSetupStepKey,
  TurnosSetupStepMeta,
  isTurnosSetupStepKey,
} from './turnos-setup.models';
import { TurnosSetupService } from './turnos-setup.service';
import { TurnosNavService } from './turnos-nav.service';
import {
  WeeklyScheduleOverviewComponent,
  summarizeWeeklySchedule,
} from './weekly-schedule-overview.component';

type PendingUnsavedAction =
  | { kind: 'step'; target: TurnosSetupStepKey }
  | { kind: 'agenda'; agenda: TurnosAgendaSummary }
  | { kind: 'route'; resolve: (allow: boolean) => void };

export const turnosSetupCanDeactivateGuard: CanDeactivateFn<TurnosSetupWizardComponent> = (
  component,
  _currentRoute,
  currentState,
  nextState,
) => {
  if (!component?.hasUnsavedWork()) return true;
  const currentPath = currentState?.url?.split('?')[0] ?? '';
  const nextPath = nextState?.url?.split('?')[0] ?? '';
  if (currentPath && nextPath && currentPath === nextPath) {
    return true;
  }
  return component.requestRouteDeactivation();
};

@Component({
  selector: 'app-turnos-setup-wizard',
  imports: [
    RouterLink,
    NgIconComponent,
    ClinicFormPageComponent,
    SchedulePageComponent,
    WeeklyScheduleOverviewComponent,
    PublicationPageComponent,
    SecretariesComponent,
  ],
  providers: [
    provideIcons({
      lucideAlertCircle,
      lucideArchive,
      lucideArchiveRestore,
      lucideArrowLeft,
      lucideArrowRight,
      lucideBuilding2,
      lucideCalendarClock,
      lucideCalendarRange,
      lucideCheck,
      lucideCheckCircle2,
      lucideChevronDown,
      lucideClock,
      lucideContact,
      lucideCopy,
      lucideExternalLink,
      lucideGlobe,
      lucideInfo,
      lucideLink2,
      lucideListChecks,
      lucideLock,
      lucideMapPin,
      lucidePauseCircle,
      lucidePencil,
      lucidePlayCircle,
      lucidePlus,
      lucideRefreshCw,
      lucideShieldAlert,
      lucideUnlink,
      lucideVideo,
      lucideX,
    }),
  ],
  templateUrl: './turnos-setup-wizard.component.html',
  styleUrl: './turnos-setup-wizard.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:beforeunload)': 'onBeforeUnload($event)',
  },
})
export class TurnosSetupWizardComponent implements OnInit {
  readonly setup = inject(TurnosSetupService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly serverClock = inject(ServerClockService);
  private readonly clinicsApi = inject(ClinicsService);
  private readonly googleMeet = inject(GoogleMeetService, { optional: true });
  private readonly interaction = inject(InteractionStatusService);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly turnosNav = inject(TurnosNavService);

  private readonly stepHeading = viewChild<ElementRef<HTMLElement>>('stepHeading');
  private readonly mobileStepTrigger = viewChild<ElementRef<HTMLButtonElement>>('mobileStepTrigger');
  private readonly unsavedModalRef = viewChild<ElementRef<HTMLElement>>('unsavedModal');
  private readonly embeddedSchedule = viewChild(SchedulePageComponent);
  private readonly embeddedPublication = viewChild(PublicationPageComponent);

  readonly currentStep = signal<TurnosSetupStepKey>('welcome');
  readonly mobileStepsOpen = signal(false);
  readonly initialStepResolved = signal(false);
  readonly returnDestination = signal<{ url: string; label: string } | null>(null);

  // Step 2: Inline clinic editor & status filter state
  readonly clinicStatusFilters: readonly { value: ClinicStatusFilter; label: string }[] = [
    { value: 'ALL', label: 'Todos' },
    { value: 'ACTIVE', label: 'Activos' },
    { value: 'INACTIVE', label: 'Desactivados' },
    { value: 'ARCHIVED', label: 'Fuera del cupo' },
  ];
  readonly clinicStatusFilter = signal<ClinicStatusFilter>('ALL');
  readonly clinicEditorOpen = signal(false);
  readonly editingClinicId = signal<string | null>(null);
  readonly clinicFormDirty = signal(false);
  readonly clinicActionBusyId = signal<string | null>(null);
  readonly clinicActionError = signal<string | null>(null);

  // Step 3: Teleconsultation & Google Meet state
  readonly googleOAuthNotice = signal<{ tone: 'success' | 'warning' | 'error'; message: string } | null>(null);
  readonly googleBusy = signal(false);
  readonly googleError = signal<string | null>(null);
  readonly confirmingGoogleDisconnect = signal(false);
  readonly pendingTeleContextId = signal<string | null>(null);
  readonly teleError = signal<string | null>(null);

  // Step 4: Selected agenda in schedule editor
  readonly selectedScheduleClinicId = signal<string | null>(null);
  readonly selectedTeleContextId = signal<string | null>(null);
  readonly scheduleDirty = signal(false);

  // Step 6: Publication dirty state
  readonly publicationDirty = signal(false);
  readonly nextStepBusy = signal(false);

  readonly publicationNextLabel = computed(() => {
    if (!this.readiness().onlineBookingAvailable) return 'Continuar a Secretaría';
    const pub = this.embeddedPublication();
    if (this.nextStepBusy() || pub?.saving()) {
      return pub && !pub.published() && !pub.hasPublication() ? 'Publicando…' : 'Guardando…';
    }
    if (pub?.loaded() && !pub.published() && !pub.hasPublication()) {
      return 'Publicar y continuar';
    }
    if (this.publicationDirty()) {
      return 'Guardar y continuar';
    }
    return 'Continuar a Secretaría';
  });

  // Step, agenda, and route navigation unsaved-changes guard (single centered modal confirmation)
  readonly pendingUnsavedAction = signal<PendingUnsavedAction | null>(null);
  readonly unsavedModalBusy = signal(false);

  readonly canSavePendingStep = computed(() => {
    const step = this.currentStep();
    if (step === 'schedules') return !!this.embeddedSchedule()?.canSave();
    if (step === 'publication') {
      const pub = this.embeddedPublication();
      return !!pub && pub.loaded() && !pub.saving() && !pub.conflict() && !!pub.draft.name.trim();
    }
    return false;
  });

  // Step 8: Link copy state
  readonly copiedPublicLink = signal(false);
  private copyTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  readonly readiness = this.setup.readiness;
  readonly steps = computed(() => this.readiness().steps);

  readonly currentStepMeta = computed<TurnosSetupStepMeta>(() => {
    const key = this.currentStep();
    return this.steps().find(step => step.key === key) ?? this.steps()[0];
  });

  readonly currentStepIndex = computed(() => TURNOS_SETUP_STEP_ORDER.indexOf(this.currentStep()));
  readonly isFirstStep = computed(() => this.currentStepIndex() === 0);
  readonly isLastStep = computed(() => this.currentStepIndex() === TURNOS_SETUP_STEP_ORDER.length - 1);

  readonly wantsInPerson = computed(() => {
    const saved = this.setup.localProgress()?.wantsInPerson;
    if (saved !== null && saved !== undefined) return saved;
    if (this.inPersonClinics().length > 0) return true;
    return true;
  });

  readonly wantsTeleconsultation = computed(() => {
    const saved = this.setup.localProgress()?.wantsTeleconsultation;
    if (saved !== null && saved !== undefined) return saved;
    return this.readiness().enabledTeleconsultations.length > 0;
  });

  readonly shouldSkipTeleconsultationOnNext = computed(
    () =>
      !this.wantsTeleconsultation() &&
      this.readiness().enabledTeleconsultations.length === 0 &&
      this.readiness().hasInPersonOperational,
  );

  readonly allInPersonClinics = computed(() =>
    this.setup.clinics().filter(clinic => clinic.modality !== 'TELECONSULTATION'),
  );

  readonly inPersonClinics = computed(() =>
    this.allInPersonClinics().filter(clinic => clinic.status !== 'ARCHIVED'),
  );

  readonly clinicStatusCounts = computed(() => {
    const all = this.allInPersonClinics();
    return {
      ALL: all.length,
      ACTIVE: all.filter(c => c.status === 'ACTIVE').length,
      INACTIVE: all.filter(c => c.status === 'INACTIVE').length,
      ARCHIVED: all.filter(c => c.status === 'ARCHIVED').length,
    } as Record<ClinicStatusFilter, number>;
  });

  readonly filteredInPersonClinics = computed(() => {
    const filter = this.clinicStatusFilter();
    const all = this.allInPersonClinics();
    return filter === 'ALL' ? all : all.filter(clinic => clinic.status === filter);
  });

  readonly capabilityBanner = computed(() => describeCapabilityBanner(this.setup.capabilities(), this.serverClock.now()));
  readonly quotaSummary = computed(() => formatQuotaSummary(this.setup.capabilities(), this.serverClock.now()));
  readonly canCreateInPerson = computed(() => canCreateClinic(this.setup.capabilities(), this.serverClock.now()));

  readonly googleMeetRequiredForActivation = computed(
    () =>
      this.setup.googleMeetLoaded() &&
      this.setup.googleMeetStatus().configured &&
      !this.setup.googleMeetStatus().connected,
  );

  readonly configurableAgendas = computed<TurnosAgendaSummary[]>(() =>
    this.readiness().agendas.filter(agenda => agenda.active),
  );

  readonly selectedAgenda = computed<TurnosAgendaSummary | null>(() => {
    const list = this.configurableAgendas();
    if (!list.length) return null;
    const clinicId = this.selectedScheduleClinicId();
    const teleCtx = this.selectedTeleContextId();
    const match = list.find(
      item =>
        item.clinicId === clinicId &&
        (item.modality !== 'TELECONSULTATION' || !teleCtx || item.specialtyContextId === teleCtx),
    );
    return match ?? list.find(item => item.status === 'missing_hours') ?? list[0];
  });

  readonly hasUnsavedWork = computed(() => {
    const step = this.currentStep();
    if (step === 'modalities') return this.clinicEditorOpen() && this.clinicFormDirty();
    if (step === 'schedules') return this.scheduleDirty();
    if (step === 'publication') return this.publicationDirty();
    return false;
  });

  readonly publicLinkHref = computed(() => {
    const pub = this.setup.publication();
    if (!pub?.published || !pub.publicId) return null;
    const origin = this.document.defaultView?.location.origin ?? 'https://doctorchart.bycode.com.ar';
    return new URL('/appointments/' + encodeURIComponent(pub.publicId), origin).href;
  });

  constructor() {
    effect(() => {
      const agenda = this.selectedAgenda();
      if (agenda && !this.selectedScheduleClinicId()) {
        this.selectedScheduleClinicId.set(agenda.clinicId);
        this.selectedTeleContextId.set(agenda.specialtyContextId ?? null);
      }
    });

    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      const pending = this.pendingUnsavedAction();
      if (pending?.kind === 'route') {
        pending.resolve(false);
        this.pendingUnsavedAction.set(null);
      }
      if (this.copyTimer) clearTimeout(this.copyTimer);
    });
  }

  async ngOnInit(): Promise<void> {
    const params = this.route.snapshot.queryParamMap;
    const requestedStep = params.get('step');
    const googleOutcome = params.get('google');
    const editClinicParam = params.get('editClinic');
    const newClinicParam = params.get('newClinic');
    const clinicIdParam = params.get('clinicId');
    const teleCtxParam = params.get('teleconsultationContextId');
    const rawReturnTo = params.get('returnTo');
    if (rawReturnTo) {
      const resolved = this.turnosNav.resolveReturn(this.route, '/scheduling/overview', 'Panel de turnos');
      this.returnDestination.set(resolved);
    }

    if (googleOutcome === 'connected') {
      this.googleOAuthNotice.set({
        tone: 'success',
        message: 'Cuenta de Google vinculada correctamente. Ya podés activar tus teleconsultas abajo.',
      });
    } else if (googleOutcome === 'cancelled') {
      this.googleOAuthNotice.set({
        tone: 'warning',
        message: 'Cancelaste la vinculación en Google. Podés volver a intentarlo cuando quieras o continuar sin teleconsultas.',
      });
    } else if (googleOutcome === 'error') {
      this.googleOAuthNotice.set({
        tone: 'error',
        message: 'No se pudo completar la vinculación con Google. Reintentá desde el botón de abajo.',
      });
    }

    await this.setup.load(true);
    if (this.destroyed) return;

    let initialStep: TurnosSetupStepKey = 'welcome';
    if (isTurnosSetupStepKey(requestedStep)) {
      initialStep = requestedStep;
    } else if (googleOutcome) {
      initialStep = 'teleconsultation';
    } else {
      const progress = this.setup.localProgress();
      const summary = this.readiness();
      const candidate = progress?.lastStep;
      const canResumeCandidate =
        !!candidate &&
        candidate !== 'welcome' &&
        candidate !== 'summary' &&
        (summary.hasOperationalModality ||
          (candidate !== 'schedules' &&
            candidate !== 'weekly-review' &&
            candidate !== 'publication' &&
            candidate !== 'secretaries')) &&
        (summary.hasConfiguredSchedule || (candidate !== 'weekly-review' && candidate !== 'publication'));

      if (summary.mode === 'resume_partial' && canResumeCandidate) {
        initialStep = candidate;
      } else {
        initialStep = 'welcome';
      }
    }

    if (clinicIdParam) {
      this.selectedScheduleClinicId.set(clinicIdParam);
      if (teleCtxParam) this.selectedTeleContextId.set(teleCtxParam);
    }

    this.applyStep(initialStep, true);
    if (initialStep === 'modalities') {
      if (editClinicParam) {
        this.editingClinicId.set(editClinicParam);
        this.clinicEditorOpen.set(true);
      } else if (newClinicParam === '1' && this.canCreateInPerson()) {
        this.editingClinicId.set(null);
        this.clinicEditorOpen.set(true);
      }
    }
    this.initialStepResolved.set(true);

    if (googleOutcome || editClinicParam || newClinicParam) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { step: initialStep, google: null, editClinic: null, newClinic: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
  }

  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.hasUnsavedWork()) return;
    event.preventDefault();
  }

  requestRouteDeactivation(): Promise<boolean> {
    if (!this.hasUnsavedWork()) return Promise.resolve(true);
    const existing = this.pendingUnsavedAction();
    if (existing?.kind === 'route') {
      existing.resolve(false);
    }
    return new Promise<boolean>(resolve => {
      this.pendingUnsavedAction.set({ kind: 'route', resolve });
      afterNextRender(() => this.unsavedModalRef()?.nativeElement?.focus(), { injector: this.injector });
    });
  }

  toggleMobileSteps(): void {
    this.mobileStepsOpen.update(open => !open);
  }

  closeMobileSteps(restoreFocus = false): void {
    if (!this.mobileStepsOpen()) return;
    this.mobileStepsOpen.set(false);
    if (restoreFocus) {
      this.mobileStepTrigger()?.nativeElement.focus();
    }
  }

  selectStepFromNav(target: TurnosSetupStepKey): void {
    this.mobileStepsOpen.set(false);
    this.goToStep(target);
  }

  goToStep(target: TurnosSetupStepKey, force = false): void {
    if (target === this.currentStep()) return;
    if (!force && this.hasUnsavedWork()) {
      this.openUnsavedModal({ kind: 'step', target });
      return;
    }
    this.clearPendingUnsavedAction(false);
    this.clinicEditorOpen.set(false);
    this.clinicFormDirty.set(false);
    this.scheduleDirty.set(false);
    this.publicationDirty.set(false);
    this.applyStep(target, false);
  }

  private openUnsavedModal(action: PendingUnsavedAction): void {
    const existing = this.pendingUnsavedAction();
    if (existing?.kind === 'route') {
      existing.resolve(false);
    }
    this.pendingUnsavedAction.set(action);
    afterNextRender(() => this.unsavedModalRef()?.nativeElement?.focus(), { injector: this.injector });
  }

  private clearPendingUnsavedAction(resolveRouteWith?: boolean): void {
    const existing = this.pendingUnsavedAction();
    this.pendingUnsavedAction.set(null);
    if (existing?.kind === 'route' && resolveRouteWith !== undefined) {
      existing.resolve(resolveRouteWith);
    }
  }

  async saveAndContinuePendingStepTransition(): Promise<void> {
    const pending = this.pendingUnsavedAction();
    if (!pending || this.unsavedModalBusy()) return;
    this.unsavedModalBusy.set(true);
    let saved = false;
    try {
      if (this.currentStep() === 'schedules') {
        saved = (await this.embeddedSchedule()?.save()) ?? false;
      } else if (this.currentStep() === 'publication') {
        const pub = this.embeddedPublication();
        saved = pub ? await pub.save(pub.published() || !pub.hasPublication()) : false;
      }
    } finally {
      this.unsavedModalBusy.set(false);
    }
    if (!saved) {
      this.clearPendingUnsavedAction(false);
      return;
    }
    this.scheduleDirty.set(false);
    this.publicationDirty.set(false);
    if (pending.kind === 'step') {
      this.goToStep(pending.target, true);
    } else if (pending.kind === 'agenda') {
      this.pendingUnsavedAction.set(null);
      this.applySelectedAgenda(pending.agenda);
    } else {
      this.clearPendingUnsavedAction(true);
    }
  }

  async confirmPendingStepTransition(): Promise<void> {
    const pending = this.pendingUnsavedAction();
    if (!pending || this.unsavedModalBusy()) return;
    this.unsavedModalBusy.set(true);
    try {
      if (this.currentStep() === 'schedules') {
        await this.embeddedSchedule()?.discardDraft();
      } else if (this.currentStep() === 'publication') {
        this.embeddedPublication()?.cancelEdit();
      }
    } finally {
      this.unsavedModalBusy.set(false);
    }
    this.clinicFormDirty.set(false);
    this.scheduleDirty.set(false);
    this.publicationDirty.set(false);
    if (pending.kind === 'step') {
      this.goToStep(pending.target, true);
    } else if (pending.kind === 'agenda') {
      this.pendingUnsavedAction.set(null);
      this.applySelectedAgenda(pending.agenda);
    } else {
      this.clearPendingUnsavedAction(true);
    }
  }

  cancelPendingStepTransition(): void {
    if (this.unsavedModalBusy()) return;
    this.clearPendingUnsavedAction(false);
  }

  goPrevious(): void {
    const idx = this.currentStepIndex();
    if (idx <= 0) return;
    this.goToStep(TURNOS_SETUP_STEP_ORDER[idx - 1]);
  }

  async goNext(): Promise<void> {
    if (this.nextStepBusy()) return;
    const step = this.currentStep();

    if (step === 'modalities' && this.shouldSkipTeleconsultationOnNext()) {
      this.setup.markStepSkipped('teleconsultation');
      this.goToStep('schedules');
      return;
    }

    if (step === 'schedules' && this.scheduleDirty()) {
      const editor = this.embeddedSchedule();
      if (editor && editor.canSave()) {
        this.nextStepBusy.set(true);
        try {
          const saved = await editor.save();
          if (!saved) return;
        } finally {
          this.nextStepBusy.set(false);
        }
      }
    }

    if (step === 'publication' && this.readiness().onlineBookingAvailable) {
      const pub = this.embeddedPublication();
      if (pub && pub.loaded() && !pub.conflict()) {
        const shouldPublishInitial = !pub.published() && !pub.hasPublication();
        const shouldSaveDirty = this.publicationDirty();
        if (shouldPublishInitial || shouldSaveDirty) {
          this.nextStepBusy.set(true);
          try {
            const publishFlag = shouldPublishInitial ? true : pub.published();
            const saved = await pub.save(publishFlag);
            if (!saved) return;
          } finally {
            this.nextStepBusy.set(false);
          }
        }
      }
    }

    const idx = this.currentStepIndex();
    if (idx < 0 || idx >= TURNOS_SETUP_STEP_ORDER.length - 1) return;
    this.goToStep(TURNOS_SETUP_STEP_ORDER[idx + 1]);
  }

  private applyStep(step: TurnosSetupStepKey, replaceUrl: boolean): void {
    if (this.destroyed) return;
    this.mobileStepsOpen.set(false);
    this.currentStep.set(step);
    this.setup.markStepVisited(step);
    if (step === 'schedules') {
      const current = this.selectedAgenda();
      if (current) {
        this.selectedScheduleClinicId.set(current.clinicId);
        this.selectedTeleContextId.set(current.specialtyContextId ?? null);
      }
    }
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { step },
      queryParamsHandling: 'merge',
      replaceUrl,
    });
    afterNextRender(
      () => {
        this.stepHeading()?.nativeElement.focus({ preventScroll: false });
      },
      { injector: this.injector },
    );
  }

  // Step 1: Welcome helpers
  startOrContinue(): void {
    const summary = this.readiness();
    if (summary.mode === 'resume_partial' && summary.recommendedResumeStep !== 'welcome') {
      this.goToStep(summary.recommendedResumeStep);
      return;
    }
    this.goToStep('modalities');
  }

  // Step 2: Modalities & In-Person Clinics
  toggleInPersonModality(enabled: boolean): void {
    // Never disable the only selected modality when teleconsultation is not available.
    if (!enabled && this.setup.isBasicPlan()) return;
    this.setup.updateProgress({
      wantsInPerson: enabled,
      wantsTeleconsultation: enabled ? this.wantsTeleconsultation() : true,
    });
  }

  toggleTeleconsultationModality(enabled: boolean): void {
    if (this.setup.isBasicPlan()) return;
    this.setup.updateProgress({
      wantsTeleconsultation: enabled,
      wantsInPerson: enabled ? this.wantsInPerson() : true,
    });
    if (enabled) {
      this.setup.unmarkStepSkipped('teleconsultation');
    } else if (this.readiness().enabledTeleconsultations.length === 0) {
      this.setup.markStepSkipped('teleconsultation');
    }
  }

  openCreateClinic(): void {
    if (!this.canCreateInPerson()) return;
    this.clinicActionError.set(null);
    this.editingClinicId.set(null);
    this.clinicFormDirty.set(false);
    this.clinicEditorOpen.set(true);
  }

  openEditClinic(clinic: Clinic): void {
    this.clinicActionError.set(null);
    this.editingClinicId.set(clinic.id);
    this.clinicFormDirty.set(false);
    this.clinicEditorOpen.set(true);
  }

  closeClinicEditor(): void {
    this.clinicEditorOpen.set(false);
    this.editingClinicId.set(null);
    this.clinicFormDirty.set(false);
  }

  async onClinicSaved(): Promise<void> {
    this.clinicEditorOpen.set(false);
    this.editingClinicId.set(null);
    this.clinicFormDirty.set(false);
    await this.setup.refreshClinicsAndSchedules();
  }

  canEditClinicItem(clinic: Clinic): boolean {
    return canEditClinic(clinic, this.setup.capabilities(), this.serverClock.now());
  }

  canTransitionClinicItem(clinic: Clinic, targetStatus: ClinicStatus): boolean {
    if (this.clinicActionBusyId() !== null) return false;
    return canTransitionClinicStatus(clinic, targetStatus, this.setup.capabilities(), this.serverClock.now());
  }

  async changeClinicStatus(clinic: Clinic, targetStatus: ClinicStatus): Promise<void> {
    if (!this.canTransitionClinicItem(clinic, targetStatus)) return;
    this.clinicActionBusyId.set(clinic.id);
    this.clinicActionError.set(null);
    try {
      const updated = await firstValueFrom(
        this.clinicsApi.updateClinicStatus(clinic.id, {
          expectedVersion: clinic.version,
          status: targetStatus,
        }),
      );
      this.interaction.notifySuccess(
        `El estado de "${updated.name}" se actualizó a ${formatClinicStatusLabel(updated.status)}.${preservedBookingsNotice(updated)}`,
      );
      await this.setup.refreshClinicsAndSchedules();
    } catch (error) {
      this.clinicActionError.set(
        parseClinicHttpError(error, 'No pudimos actualizar el estado del consultorio.').userMessage,
      );
    } finally {
      this.clinicActionBusyId.set(null);
    }
  }

  clinicStatusLabel(status: ClinicStatus): string {
    return formatClinicStatusLabel(status);
  }

  clinicScheduleSummary(clinicId: string, specialtyContextId?: string) {
    return summarizeWeeklySchedule(this.setup.schedulesByClinic().get(clinicId), specialtyContextId);
  }

  clinicSpecialtyLabels(clinic: Clinic): string[] {
    const ids = clinic.specialtyContextIds ?? [];
    if (!ids.length) return [];
    const byId = new Map(this.setup.readySpecialties().map(item => [item.id, item.name]));
    return ids.map(id => byId.get(String(id))).filter((name): name is string => !!name);
  }

  // Step 3: Teleconsultations & Google Meet
  canManageTeleconsultation(setting: TeleconsultationSetting): boolean {
    if (
      this.setup.loading() ||
      this.pendingTeleContextId() !== null ||
      this.setup.isBasicPlan() ||
      !isCapabilityVerified(this.setup.capabilities(), this.serverClock.now()) ||
      this.setup.capabilities()?.entitlements.clinicManagement !== true
    ) {
      return false;
    }
    if (!setting.enabled && this.googleMeetRequiredForActivation()) {
      return false;
    }
    return true;
  }

  async connectGoogleMeet(): Promise<void> {
    if (!this.googleMeet || this.googleBusy()) return;
    this.googleBusy.set(true);
    this.googleError.set(null);
    this.confirmingGoogleDisconnect.set(false);
    this.setup.saveGoogleOAuthReturn('teleconsultation');
    try {
      const response = await firstValueFrom(this.googleMeet.startOAuth());
      if (typeof window !== 'undefined' && response.authUrl) {
        window.location.assign(response.authUrl);
      } else {
        this.googleBusy.set(false);
      }
    } catch (error) {
      this.setup.clearGoogleOAuthReturn();
      this.googleBusy.set(false);
      this.googleError.set(
        httpErrorMessage(error, 'No pudimos iniciar la vinculación con Google. Reintentá en unos instantes.'),
      );
    }
  }

  async disconnectGoogleMeet(): Promise<void> {
    if (!this.googleMeet || this.googleBusy()) return;
    this.googleBusy.set(true);
    this.googleError.set(null);
    try {
      const updated = await firstValueFrom(this.googleMeet.disconnect());
      this.setup.applyGoogleMeetStatus(updated);
      this.confirmingGoogleDisconnect.set(false);
      this.interaction.notifySuccess(
        'Cuenta de Google desvinculada. Las nuevas teleconsultas quedarán pausadas hasta que vuelvas a vincular una cuenta.',
      );
    } catch (error) {
      this.googleError.set(
        httpErrorMessage(error, 'No pudimos desvincular tu cuenta de Google. Reintentá.'),
      );
    } finally {
      this.googleBusy.set(false);
    }
  }

  async toggleTeleconsultation(setting: TeleconsultationSetting): Promise<void> {
    if (!this.canManageTeleconsultation(setting)) return;
    this.pendingTeleContextId.set(setting.specialtyContextId);
    this.teleError.set(null);
    try {
      const updated = await firstValueFrom(
        this.clinicsApi.setTeleconsultation(setting.specialtyContextId, !setting.enabled),
      );
      this.setup.applyTeleconsultationUpdate(updated);
      if (updated.enabled) {
        this.setup.updateProgress({ wantsTeleconsultation: true });
        this.setup.unmarkStepSkipped('teleconsultation');
      }
      this.interaction.notifySuccess(
        updated.enabled
          ? `Teleconsulta activada para ${updated.specialty}.`
          : `Teleconsulta desactivada para ${updated.specialty}. Sus horarios y turnos se conservan.`,
      );
      await this.setup.refreshClinicsAndSchedules();
    } catch (error) {
      this.teleError.set(
        parseClinicHttpError(error, 'No pudimos cambiar el estado de la teleconsulta.').userMessage,
      );
    } finally {
      this.pendingTeleContextId.set(null);
    }
  }

  skipTeleconsultationStep(): void {
    // Only records optional skip if no teleconsultations are currently enabled; never disables existing ones!
    if (this.readiness().enabledTeleconsultations.length === 0) {
      this.setup.markStepSkipped('teleconsultation');
      this.setup.updateProgress({ wantsTeleconsultation: false });
    }
    this.goToStep('schedules');
  }

  // Step 4: Schedules
  selectAgendaForSchedule(agenda: TurnosAgendaSummary): void {
    const current = this.selectedAgenda();
    if (
      current &&
      current.clinicId === agenda.clinicId &&
      (current.specialtyContextId ?? null) === (agenda.specialtyContextId ?? null)
    ) {
      return;
    }
    if (this.scheduleDirty()) {
      this.openUnsavedModal({ kind: 'agenda', agenda });
      return;
    }
    this.applySelectedAgenda(agenda);
  }

  private applySelectedAgenda(agenda: TurnosAgendaSummary): void {
    this.selectedScheduleClinicId.set(agenda.clinicId);
    this.selectedTeleContextId.set(agenda.specialtyContextId ?? null);
  }

  onScheduleSaved(schedule: ClinicSchedule): void {
    this.scheduleDirty.set(false);
    this.setup.applyScheduleUpdate(schedule.clinicId, schedule);
  }

  // Step 5: Weekly review -> jump directly to Step 4 to fix any agenda
  onEditAgendaFromReview(target: { clinicId: string; teleconsultationContextId?: string }): void {
    this.selectedScheduleClinicId.set(target.clinicId);
    this.selectedTeleContextId.set(target.teleconsultationContextId ?? null);
    this.goToStep('schedules');
  }

  // Step 6: Publication callbacks
  onPublicationChanged(publication: Publication): void {
    this.publicationDirty.set(false);
    this.setup.applyPublicationUpdate(publication);
  }

  // Step 7: Secretaries callbacks
  onSecretariesChanged(items: StaffAccess[]): void {
    this.setup.applySecretariesUpdate(items);
  }

  skipSecretariesStep(): void {
    if (this.readiness().activeSecretariesCount === 0 && this.readiness().pendingSecretariesCount === 0) {
      this.setup.markStepSkipped('secretaries');
    }
    this.goToStep('summary');
  }

  // Step 8: Copy public link
  async copyPublicBookingLink(): Promise<void> {
    const href = this.publicLinkHref();
    const browser = this.document.defaultView;
    if (!href || !browser?.navigator?.clipboard) return;
    try {
      await browser.navigator.clipboard.writeText(href);
      this.copiedPublicLink.set(true);
      this.interaction.notifySuccess('Enlace público de reservas copiado al portapapeles.');
      if (this.copyTimer) clearTimeout(this.copyTimer);
      this.copyTimer = setTimeout(() => this.copiedPublicLink.set(false), 3000);
    } catch {
      this.interaction.notifySuccess('Abrí tu página de reservas para copiar la dirección.');
    }
  }

  exitToDestination(): void {
    const explicitReturn = this.returnDestination();
    if (explicitReturn) {
      void this.router.navigateByUrl(explicitReturn.url);
      return;
    }
    const summary = this.readiness();
    if (summary.canManageManualAgenda) {
      void this.router.navigate(['/calendar']);
      return;
    }
    void this.router.navigate(['/scheduling/overview']);
  }

  stepIconName(step: TurnosSetupStepKey): string {
    switch (step) {
      case 'welcome':
        return 'lucideListChecks';
      case 'modalities':
        return 'lucideBuilding2';
      case 'teleconsultation':
        return 'lucideVideo';
      case 'schedules':
        return 'lucideClock';
      case 'weekly-review':
        return 'lucideCalendarRange';
      case 'publication':
        return 'lucideGlobe';
      case 'secretaries':
        return 'lucideContact';
      case 'summary':
        return 'lucideCheckCircle2';
    }
  }
}
