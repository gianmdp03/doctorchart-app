import { InteractionStatusService } from '../../core/services/interaction-status.service';
import { NgTemplateOutlet } from '@angular/common';
import { FEATURE_FLAGS } from '../../core/config/feature-flags';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import {
  lucideAlertCircle,
  lucideArchive,
  lucideArchiveRestore,
  lucideBuilding2,
  lucideCalendarRange,
  lucideCheckCircle2,
  lucideChevronDown,
  lucideChevronLeft,
  lucideChevronRight,
  lucideChevronUp,
  lucideClock,
  lucideExternalLink,
  lucideLink2,
  lucideMapPin,
  lucidePauseCircle,
  lucidePencil,
  lucidePlayCircle,
  lucidePlus,
  lucideRefreshCw,
  lucideShieldAlert,
  lucideUnlink,
  lucideVideo,
} from '@ng-icons/lucide';
import { firstValueFrom, of, takeUntil, timeout } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { ServerClockService } from '../../core/services/server-clock.service';
import { AccountReadScope } from '../../core/services/account-read-scope';
import { ClinicalContextService } from '../../core/services/clinical-context.service';
import { WorkspaceStore } from '../../core/services/workspace.store';
import {
  CapabilityBannerDescriptor,
  Clinic,
  ClinicCapabilities,
  ClinicStatus,
  ClinicStatusFilter,
  TeleconsultationSetting,
  canCreateClinic,
  canEditClinic,
  isCapabilityVerified,
  preservedBookingsNotice,
  canTransitionClinicStatus,
  createUnavailableCapabilities,
  describeCapabilityBanner,
  formatClinicDate,
  formatClinicStatusLabel,
  formatQuotaSummary,
  getCapabilityExpiryDelayMs,
  invalidateCapabilitiesForError,
  normalizeCapabilities,
  parseClinicHttpError,
} from './clinics.models';
import {
  MAX_SILENT_CAPABILITY_RETRIES,
  canKeepVerifiedGrace,
  capabilityRetryDelayMs,
  computeProactiveRenewalDelayMs,
  extendVerifiedGrace,
  isAuthOrDenialCapabilityError,
  isExplicitCapabilityDenial,
} from './capability-resilience';
import { ClinicsService } from './clinics.service';
import {
  DISCONNECTED_GOOGLE_MEET_STATUS,
  GoogleMeetService,
  GoogleMeetStatus,
} from '../../core/services/google-meet.service';
import { httpErrorMessage } from '../../core/utils/user-error';
import { SchedulesService } from '../schedules/schedules.service';
import { ClinicSchedule } from '../schedules/schedules.models';
import { TurnosReadinessBannerComponent } from '../scheduling/turnos-readiness-banner.component';
import { TurnosSubnavComponent } from '../scheduling/turnos-subnav.component';
import {
  WeeklyScheduleOverviewComponent,
  summarizeWeeklySchedule,
} from '../scheduling/weekly-schedule-overview.component';

interface StatusFilterOption {
  readonly value: ClinicStatusFilter;
  readonly label: string;
}

@Component({
  selector: 'app-clinics-page',
  imports: [
    RouterLink,
    NgIconComponent,
    NgTemplateOutlet,
    TurnosSubnavComponent,
    TurnosReadinessBannerComponent,
    WeeklyScheduleOverviewComponent,
  ],
  providers: [
    provideIcons({
      lucideAlertCircle,
      lucideBuilding2,
      lucideCalendarRange,
      lucideCheckCircle2,
      lucideChevronDown,
      lucideChevronUp,
      lucideLink2,
      lucidePlus,
      lucideMapPin,
      lucideClock,
      lucidePencil,
      lucidePauseCircle,
      lucidePlayCircle,
      lucideArchive,
      lucideArchiveRestore,
      lucideRefreshCw,
      lucideShieldAlert,
      lucideUnlink,
      lucideVideo,
      lucideChevronLeft,
      lucideChevronRight,
      lucideExternalLink,
    }),
  ],
  templateUrl: './clinics-page.component.html',
  styleUrl: './clinics-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClinicsPageComponent implements OnInit {
  private readonly interaction = inject(InteractionStatusService);
  readonly schedulesEnabled = FEATURE_FLAGS.SCHEDULES_ENABLED;
  private readonly clinicsService = inject(ClinicsService);
  private readonly googleMeetService = inject(GoogleMeetService, { optional: true });
  private readonly schedulesService = inject(SchedulesService, { optional: true });
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly serverClock = inject(ServerClockService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly context = inject(ClinicalContextService);
  private readonly workspace = inject(WorkspaceStore);
  private readonly readScope = new AccountReadScope(() => {
    this.resetState();
    if (this.readScope.authenticated()) void this.reloadAll();
  });
  readonly activeContextId = this.context.id;
  readonly activeSpecialty = computed(
    () => this.workspace.contexts().find(item => item.id === this.activeContextId())?.specialty.name ?? null,
  );
  readonly readySpecialties = computed(() =>
    this.workspace
      .contexts()
      .filter(item => item.ready !== false)
      .map(item => ({ id: String(item.id), name: item.specialty.name })),
  );
  readonly specialtyNameById = computed(() => {
    const map = new Map<string, string>();
    for (const item of this.workspace.contexts()) {
      map.set(String(item.id), item.specialty.name);
    }
    return map;
  });

  private accountGeneration = 0;
  private mutationOperationId = 0;
  private destroyed = false;
  private capabilityExpiryTimer: ReturnType<typeof setTimeout> | null = null;
  private capabilityRenewalTimer: ReturnType<typeof setTimeout> | null = null;
  private capabilityRetryCount = 0;
  private readonly capabilityExpiryTick = signal(0);
  readonly renewingCapabilities = signal(false);
  private readonly onCapabilitiesResume = () => {
    if (this.destroyed || typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (this.capabilityRetryCount > 0 || this.capabilities()?.entitlements.status === 'UNAVAILABLE') {
      this.clearCapabilityTimers();
      void this.renewCapabilities(0);
    }
  };

  readonly statusFilters: readonly StatusFilterOption[] = [
    { value: 'ALL', label: 'Todos' },
    { value: 'ACTIVE', label: 'Activos' },
    { value: 'INACTIVE', label: 'Desactivados' },
    { value: 'ARCHIVED', label: 'Fuera del cupo' },
  ];

  readonly allClinics = signal<Clinic[]>([]);
  readonly schedulesByClinic = signal<ReadonlyMap<string, ClinicSchedule>>(new Map());
  readonly loadingSchedules = signal(false);
  readonly weeklyMapExpanded = signal(true);
  readonly showAllSpecialties = signal(false);

  readonly teleconsultations = signal<TeleconsultationSetting[]>([]);
  readonly selectedTeleconsultation = computed(() =>
    this.teleconsultations().find(item => item.specialtyContextId === String(this.activeContextId())),
  );
  readonly teleconsultationError = signal<string | null>(null);
  readonly pendingTeleconsultation = signal<string | null>(null);
  readonly googleMeetStatus = signal<GoogleMeetStatus>(DISCONNECTED_GOOGLE_MEET_STATUS);
  readonly googleMeetLoaded = signal(false);
  readonly googleMeetBusy = signal(false);
  readonly googleMeetError = signal<string | null>(null);
  readonly confirmingGoogleDisconnect = signal(false);
  readonly googleMeetRequiredForActivation = computed(
    () => this.googleMeetLoaded() && this.googleMeetStatus().configured && !this.googleMeetStatus().connected,
  );

  private readonly inPersonClinicsForScope = computed(() =>
    this.allClinics().filter(
      clinic =>
        clinic.modality !== 'TELECONSULTATION' &&
        (this.showAllSpecialties() ||
          !this.activeContextId() ||
          !clinic.specialtyContextIds?.length ||
          clinic.specialtyContextIds.includes(String(this.activeContextId()))),
    ),
  );

  readonly statusCounts = computed(() => {
    const scoped = this.inPersonClinicsForScope();
    return {
      ALL: scoped.length,
      ACTIVE: scoped.filter(c => c.status === 'ACTIVE').length,
      INACTIVE: scoped.filter(c => c.status === 'INACTIVE').length,
      ARCHIVED: scoped.filter(c => c.status === 'ARCHIVED').length,
    } as Record<ClinicStatusFilter, number>;
  });

  private readonly filteredClinics = computed(() =>
    this.inPersonClinicsForScope().filter(
      clinic => this.statusFilter() === 'ALL' || clinic.status === this.statusFilter(),
    ),
  );
  readonly clinics = computed(() => {
    const start = this.currentPage() * this.pageSize();
    return this.filteredClinics().slice(start, start + this.pageSize());
  });
  readonly hasLoadedClinics = signal(false);
  readonly capabilities = signal<ClinicCapabilities | null>(null);
  readonly statusFilter = signal<ClinicStatusFilter>('ALL');
  readonly currentPage = signal(0);
  readonly pageSize = signal(20);
  readonly totalElements = computed(() => this.filteredClinics().length);

  readonly isLoading = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly mutatingClinicId = signal<string | null>(null);

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onCapabilitiesResume);
      window.addEventListener('focus', this.onCapabilitiesResume);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onCapabilitiesResume);
    }
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.clearCapabilityTimers();
      this.readScope.cancel();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', this.onCapabilitiesResume);
        window.removeEventListener('focus', this.onCapabilitiesResume);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.onCapabilitiesResume);
      }
    });
  }

  canCreate(): boolean {
    this.capabilityExpiryTick();
    return canCreateClinic(this.capabilities(), this.serverClock.now());
  }

  quotaSummary(): string {
    this.capabilityExpiryTick();
    return formatQuotaSummary(this.capabilities(), this.serverClock.now());
  }

  capabilityBanner(): CapabilityBannerDescriptor | null {
    this.capabilityExpiryTick();
    const caps = this.capabilities();
    const banner = describeCapabilityBanner(caps, this.serverClock.now());
    return this.renewingCapabilities() && caps?.entitlements.status === 'VERIFIED' && banner?.showRetryButton
      ? null
      : banner;
  }

  retryCommercialVerification(): void {
    if (this.renewingCapabilities()) return;
    this.clearCapabilityTimers();
    this.capabilityRetryCount = 0;
    void this.renewCapabilities(0);
  }

  readonly totalPages = computed(() => {
    const total = this.totalElements();
    const size = this.pageSize();
    return size > 0 ? Math.max(1, Math.ceil(total / size)) : 1;
  });

  readonly rangeStart = computed(() => {
    if (this.totalElements() === 0 || this.clinics().length === 0) {
      return 0;
    }
    return this.currentPage() * this.pageSize() + 1;
  });

  readonly rangeEnd = computed(() => {
    if (this.totalElements() === 0 || this.clinics().length === 0) {
      return 0;
    }
    return Math.min(this.totalElements(), this.rangeStart() + this.clinics().length - 1);
  });

  ngOnInit(): void {
    void this.reloadAll();
  }

  clinicScheduleSummary(clinicId: string, specialtyContextId?: string) {
    return summarizeWeeklySchedule(this.schedulesByClinic().get(clinicId), specialtyContextId);
  }

  clinicSpecialtyLabels(clinic: Clinic): string[] {
    const ids = clinic.specialtyContextIds ?? [];
    if (!ids.length) return [];
    const map = this.specialtyNameById();
    return ids.map(id => map.get(String(id))).filter((name): name is string => !!name);
  }

  toggleAllSpecialties(): void {
    this.showAllSpecialties.update(value => !value);
    this.currentPage.set(0);
  }

  private currentOwnerId(): string | null {
    return this.auth.currentUser()?.id ?? null;
  }

  private clearCapabilityTimers(): void {
    if (this.capabilityExpiryTimer !== null) {
      clearTimeout(this.capabilityExpiryTimer);
      this.capabilityExpiryTimer = null;
    }
    if (this.capabilityRenewalTimer !== null) {
      clearTimeout(this.capabilityRenewalTimer);
      this.capabilityRenewalTimer = null;
    }
  }

  private setCapabilities(caps: ClinicCapabilities | null, preserveRetryCount = false): void {
    this.clearCapabilityTimers();
    this.renewingCapabilities.set(false);
    if (!preserveRetryCount) {
      this.capabilityRetryCount = 0;
    }
    if (!caps) {
      this.capabilities.set(null);
      return;
    }
    this.serverClock.syncFromIso(caps.serverNow);
    const now = this.serverClock.now();
    const normalized = normalizeCapabilities(caps, now);
    this.capabilities.set(normalized);
    if (normalized.entitlements.status === 'VERIFIED') {
      const renewalDelay = computeProactiveRenewalDelayMs(normalized.entitlements.validUntil, now);
      if (renewalDelay !== null) {
        this.scheduleCapabilityRenewal(renewalDelay, this.capabilityRetryCount);
      }
      const delayMs = getCapabilityExpiryDelayMs(normalized, now);
      if (delayMs !== null) {
        this.capabilityExpiryTimer = setTimeout(() => {
          this.capabilityExpiryTimer = null;
          const currentCaps = this.capabilities();
          if (
            this.capabilityRetryCount < MAX_SILENT_CAPABILITY_RETRIES &&
            canKeepVerifiedGrace(currentCaps, this.auth)
          ) {
            this.capabilities.set(extendVerifiedGrace(currentCaps, this.serverClock.now()));
          }
          this.capabilityExpiryTick.update(v => v + 1);
          if (!this.renewingCapabilities() && !this.capabilityRenewalTimer) {
            void this.renewCapabilities(this.capabilityRetryCount);
          }
        }, delayMs);
      }
    } else if (
      normalized.entitlements.status === 'UNAVAILABLE' &&
      this.capabilityRetryCount < MAX_SILENT_CAPABILITY_RETRIES
    ) {
      this.scheduleCapabilityRenewal(
        capabilityRetryDelayMs(this.capabilityRetryCount + 1),
        this.capabilityRetryCount,
      );
    }
  }

  private scheduleCapabilityRenewal(delayMs: number, retryAttempt = 0): void {
    if (this.capabilityRenewalTimer !== null) {
      clearTimeout(this.capabilityRenewalTimer);
    }
    this.capabilityRenewalTimer = setTimeout(() => {
      this.capabilityRenewalTimer = null;
      void this.renewCapabilities(retryAttempt);
    }, delayMs);
  }

  private async renewCapabilities(retryAttempt: number): Promise<void> {
    const generation = this.accountGeneration;
    const owner = this.currentOwnerId();
    const previous = this.capabilities();
    const current = () =>
      !this.destroyed &&
      !this.isLoading() &&
      generation === this.accountGeneration &&
      owner === this.currentOwnerId();
    if (!this.readScope.authenticated() || !current()) return;
    this.renewingCapabilities.set(true);
    try {
      const raw = await firstValueFrom(
        this.clinicsService.getCapabilities().pipe(timeout(6_000), takeUntil(this.readScope.canceled)),
      );
      if (!current()) return;
      if (isExplicitCapabilityDenial(raw)) {
        this.capabilityRetryCount = 0;
        this.setCapabilities({ ...raw, entitlements: { ...raw.entitlements, status: 'DENIED', clinicManagement: false } });
        return;
      }
      this.serverClock.syncFromIso(raw?.serverNow);
      const caps = normalizeCapabilities(raw, this.serverClock.now());
      if (caps.entitlements.status !== 'UNAVAILABLE') {
        this.capabilityRetryCount = 0;
        this.setCapabilities(caps);
        return;
      }
    } catch (error) {
      if (!current()) return;
      if (isAuthOrDenialCapabilityError(error)) {
        const parsed = parseClinicHttpError(error, '');
        this.capabilityRetryCount = 0;
        this.setCapabilities(invalidateCapabilitiesForError(previous, parsed));
        return;
      }
    }
    if (!current()) return;
    const nextAttempt = retryAttempt + 1;
    this.capabilityRetryCount = nextAttempt;
    if (nextAttempt <= MAX_SILENT_CAPABILITY_RETRIES) {
      if (canKeepVerifiedGrace(previous, this.auth)) {
        const now = this.serverClock.now();
        if (!isCapabilityVerified(previous, now)) {
          this.capabilities.set(extendVerifiedGrace(previous, now));
        }
        this.renewingCapabilities.set(false);
        this.scheduleCapabilityRenewal(capabilityRetryDelayMs(nextAttempt), nextAttempt);
        return;
      }
      this.renewingCapabilities.set(false);
      this.scheduleCapabilityRenewal(capabilityRetryDelayMs(nextAttempt), nextAttempt);
      return;
    }
    this.setCapabilities(createUnavailableCapabilities(previous), true);
  }

  private resetState(): void {
    this.accountGeneration += 1;
    this.mutationOperationId += 1;
    this.clearCapabilityTimers();
    this.capabilityRetryCount = 0;
    this.renewingCapabilities.set(false);
    this.allClinics.set([]);
    this.schedulesByClinic.set(new Map());
    this.loadingSchedules.set(false);
    this.teleconsultations.set([]);
    this.teleconsultationError.set(null);
    this.pendingTeleconsultation.set(null);
    this.googleMeetStatus.set(DISCONNECTED_GOOGLE_MEET_STATUS);
    this.googleMeetLoaded.set(false);
    this.googleMeetBusy.set(false);
    this.googleMeetError.set(null);
    this.confirmingGoogleDisconnect.set(false);
    this.hasLoadedClinics.set(false);
    this.capabilities.set(null);
    this.currentPage.set(0);
    this.isLoading.set(false);
    this.loadError.set(null);
    this.actionError.set(null);
    this.mutatingClinicId.set(null);
  }

  async reloadAll(): Promise<void> {
    if (!this.readScope.authenticated()) {
      this.resetState();
      return;
    }
    const active = this.readScope.begin();
    this.renewingCapabilities.set(false);
    this.isLoading.set(true);
    this.loadError.set(null);
    this.teleconsultationError.set(null);

    try {
      const [capsResult, listResult, virtualResult, googleResult] = await Promise.allSettled([
        firstValueFrom(this.clinicsService.getCapabilities().pipe(takeUntil(this.readScope.canceled))),
        this.loadClinics(active),
        firstValueFrom(
          (this.schedulesEnabled ? this.clinicsService.listTeleconsultations() : of([])).pipe(
            takeUntil(this.readScope.canceled),
          ),
        ),
        firstValueFrom(
          (this.schedulesEnabled && this.googleMeetService
            ? this.googleMeetService.getStatus()
            : of(DISCONNECTED_GOOGLE_MEET_STATUS)
          ).pipe(takeUntil(this.readScope.canceled)),
        ),
      ]);

      if (!active() || this.destroyed) return;

      if (googleResult.status === 'fulfilled') {
        this.googleMeetStatus.set(googleResult.value);
        this.googleMeetLoaded.set(true);
        this.googleMeetError.set(null);
      } else {
        this.googleMeetStatus.set(DISCONNECTED_GOOGLE_MEET_STATUS);
        this.googleMeetLoaded.set(false);
      }

      if (virtualResult.status === 'fulfilled') {
        this.teleconsultations.set(virtualResult.value);
      } else {
        this.teleconsultations.set([]);
        this.teleconsultationError.set(
          parseClinicHttpError(virtualResult.reason, 'No pudimos cargar las teleconsultas.').userMessage,
        );
      }

      if (capsResult.status === 'fulfilled') {
        this.setCapabilities(capsResult.value);
      } else {
        this.setCapabilities(createUnavailableCapabilities(this.capabilities()));
        const parsed = parseClinicHttpError(
          capsResult.reason,
          'No pudimos verificar las capacidades de consultorios.',
        );
        this.loadError.set(parsed.userMessage);
      }

      if (listResult.status === 'fulfilled') {
        this.allClinics.set(listResult.value);
        this.currentPage.update(page => Math.min(page, this.totalPages() - 1));
        this.hasLoadedClinics.set(true);
        void this.loadSchedulesOverview(listResult.value, active);
      } else {
        this.allClinics.set([]);
        this.schedulesByClinic.set(new Map());
        this.hasLoadedClinics.set(false);
        const parsed = parseClinicHttpError(
          listResult.reason,
          'No pudimos cargar el listado de consultorios.',
        );
        this.loadError.set(parsed.userMessage);
      }
    } finally {
      if (active() && !this.destroyed) {
        this.isLoading.set(false);
      }
    }
  }

  private async loadSchedulesOverview(clinics: Clinic[], active: () => boolean): Promise<void> {
    if (!this.schedulesEnabled || !this.schedulesService) return;
    const targets = clinics.filter(clinic => clinic.status !== 'ARCHIVED');
    if (!targets.length) {
      this.schedulesByClinic.set(new Map());
      return;
    }
    this.loadingSchedules.set(true);
    try {
      const entries = await Promise.all(
        targets.map(async clinic => {
          try {
            const schedule = await firstValueFrom(
              this.schedulesService!.get(clinic.id).pipe(takeUntil(this.readScope.canceled)),
            );
            return [clinic.id, schedule] as const;
          } catch {
            return null;
          }
        }),
      );
      if (!active() || this.destroyed) return;
      const map = new Map<string, ClinicSchedule>();
      for (const entry of entries) {
        if (entry) map.set(entry[0], entry[1]);
      }
      this.schedulesByClinic.set(map);
    } finally {
      if (active() && !this.destroyed) {
        this.loadingSchedules.set(false);
      }
    }
  }

  private async loadClinics(active: () => boolean): Promise<Clinic[]> {
    const clinics: Clinic[] = [];
    const size = 100;
    for (let page = 0; active(); page++) {
      const result = await firstValueFrom(
        this.clinicsService.listClinics({ page, size }).pipe(takeUntil(this.readScope.canceled)),
      );
      clinics.push(...result.items);
      if (clinics.length >= result.totalElements || result.items.length === 0) break;
    }
    return clinics;
  }

  selectStatusFilter(filter: ClinicStatusFilter): void {
    if (this.statusFilter() === filter && this.currentPage() === 0) {
      return;
    }
    this.statusFilter.set(filter);
    this.currentPage.set(0);
    this.actionError.set(null);
  }

  goToPage(page: number): void {
    if (page < 0 || page >= this.totalPages() || page === this.currentPage() || this.isLoading()) {
      return;
    }
    this.currentPage.set(page);
  }

  canManageTeleconsultation(setting?: TeleconsultationSetting): boolean {
    this.capabilityExpiryTick();
    if (
      this.isLoading() ||
      this.pendingTeleconsultation() !== null ||
      !isCapabilityVerified(this.capabilities(), this.serverClock.now()) ||
      this.capabilities()?.entitlements.clinicManagement !== true
    ) {
      return false;
    }
    if (setting && !setting.enabled && this.googleMeetRequiredForActivation()) {
      return false;
    }
    return true;
  }

  async connectGoogleMeet(): Promise<void> {
    if (!this.googleMeetService || this.googleMeetBusy()) return;
    this.googleMeetBusy.set(true);
    this.googleMeetError.set(null);
    this.confirmingGoogleDisconnect.set(false);
    try {
      const response = await firstValueFrom(this.googleMeetService.startOAuth());
      if (typeof window !== 'undefined' && response.authUrl) {
        window.location.assign(response.authUrl);
      } else {
        this.googleMeetBusy.set(false);
      }
    } catch (error) {
      this.googleMeetBusy.set(false);
      this.googleMeetError.set(
        httpErrorMessage(error, 'No pudimos iniciar la vinculación con Google. Reintentá en unos instantes.'),
      );
    }
  }

  async disconnectGoogleMeet(): Promise<void> {
    if (!this.googleMeetService || this.googleMeetBusy()) return;
    this.googleMeetBusy.set(true);
    this.googleMeetError.set(null);
    try {
      const updated = await firstValueFrom(this.googleMeetService.disconnect());
      if (!this.destroyed) {
        this.googleMeetStatus.set(updated);
        this.confirmingGoogleDisconnect.set(false);
        this.interaction.notifySuccess(
          'Cuenta de Google desvinculada. Las nuevas reservas de teleconsulta quedarán pausadas hasta que vuelvas a vincular una cuenta.',
        );
      }
    } catch (error) {
      if (!this.destroyed) {
        this.googleMeetError.set(
          httpErrorMessage(error, 'No pudimos desvincular tu cuenta de Google. Reintentá.'),
        );
      }
    } finally {
      if (!this.destroyed) {
        this.googleMeetBusy.set(false);
      }
    }
  }

  async toggleTeleconsultation(setting: TeleconsultationSetting): Promise<void> {
    if (!this.canManageTeleconsultation(setting)) return;
    const generation = this.accountGeneration;
    const owner = this.currentOwnerId();
    const current = () =>
      !this.destroyed && generation === this.accountGeneration && owner === this.currentOwnerId();
    this.pendingTeleconsultation.set(setting.specialtyContextId);
    this.teleconsultationError.set(null);
    try {
      const updated = await firstValueFrom(
        this.clinicsService.setTeleconsultation(setting.specialtyContextId, !setting.enabled),
      );
      if (current()) {
        this.teleconsultations.update(items =>
          items.map(item =>
            item.specialtyContextId === updated.specialtyContextId
              ? updated
              : { ...item, clinicId: updated.clinicId ?? item.clinicId },
          ),
        );
        this.interaction.notifySuccess(
          updated.enabled
            ? `Teleconsulta activada para ${updated.specialty}.`
            : `Teleconsulta desactivada para ${updated.specialty}. Sus horarios y turnos se conservan.`,
        );
      }
    } catch (error) {
      if (current()) {
        this.teleconsultationError.set(
          parseClinicHttpError(error, 'No pudimos cambiar el estado de la teleconsulta.').userMessage,
        );
      }
    } finally {
      if (current()) this.pendingTeleconsultation.set(null);
    }
  }

  navigateToCreate(): void {
    if (!this.canCreate()) {
      return;
    }
    void this.router.navigate(['/app/clinics/new'], { queryParams: { returnTo: '/app/clinics' } });
  }

  canEdit(clinic: Clinic): boolean {
    this.capabilityExpiryTick();
    return canEditClinic(clinic, this.capabilities(), this.serverClock.now());
  }

  canTransition(clinic: Clinic, targetStatus: ClinicStatus): boolean {
    this.capabilityExpiryTick();
    if (this.mutatingClinicId() !== null) {
      return false;
    }
    return canTransitionClinicStatus(clinic, targetStatus, this.capabilities(), this.serverClock.now());
  }

  statusLabel(status: ClinicStatus): string {
    return formatClinicStatusLabel(status);
  }

  formatDate(isoTimestamp: string): string {
    return formatClinicDate(isoTimestamp);
  }

  async changeStatus(clinic: Clinic, targetStatus: ClinicStatus): Promise<void> {
    if (!this.canTransition(clinic, targetStatus)) {
      return;
    }

    const opAccountGen = this.accountGeneration;
    const opOwner = this.currentOwnerId();
    const opMutationId = ++this.mutationOperationId;
    const isMutationCurrent = (): boolean =>
      !this.destroyed &&
      this.readScope.authenticated() &&
      this.accountGeneration === opAccountGen &&
      this.currentOwnerId() === opOwner &&
      this.mutationOperationId === opMutationId;

    this.mutatingClinicId.set(clinic.id);
    this.actionError.set(null);

    try {
      const updated = await firstValueFrom(
        this.clinicsService.updateClinicStatus(clinic.id, {
          expectedVersion: clinic.version,
          status: targetStatus,
        }),
      );
      if (!isMutationCurrent() || updated.id !== clinic.id) {
        return;
      }
      this.interaction.notifySuccess(
        `El estado de "${updated.name}" se actualizó a ${formatClinicStatusLabel(updated.status)}.${preservedBookingsNotice(updated)}`,
      );
      await this.reloadAll();
    } catch (error) {
      if (!isMutationCurrent()) {
        return;
      }
      const parsed = parseClinicHttpError(
        error,
        'No pudimos cambiar el estado del consultorio.',
      );
      this.actionError.set(parsed.userMessage);
      if (parsed.shouldRefreshCapabilities) {
        if (!parsed.isVersionConflict) {
          this.setCapabilities(invalidateCapabilitiesForError(this.capabilities(), parsed));
        }
        await this.reloadAll();
      }
    } finally {
      if (isMutationCurrent()) {
        this.mutatingClinicId.set(null);
      }
    }
  }
}
