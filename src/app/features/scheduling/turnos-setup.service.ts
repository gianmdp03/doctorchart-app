import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, Injector, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { FEATURE_FLAGS } from '../../core/config/feature-flags';
import { AuthService } from '../../core/services/auth.service';
import { BrowserUiStorageService } from '../../core/services/browser-ui-storage.service';
import { ServerClockService } from '../../core/services/server-clock.service';
import {
  DISCONNECTED_GOOGLE_MEET_STATUS,
  GoogleMeetService,
  GoogleMeetStatus,
} from '../../core/services/google-meet.service';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { Publication } from '../../core/models/booking-publication.model';
import { BookingPublicationService } from './booking-publication.service';
import {
  Clinic,
  ClinicCapabilities,
  TeleconsultationSetting,
  invalidateCapabilitiesForError,
  isCapabilityVerified,
  normalizeCapabilities,
  parseClinicHttpError,
} from '../clinics/clinics.models';
import {
  MAX_SILENT_CAPABILITY_RETRIES,
  canKeepVerifiedGrace,
  capabilityRetryDelayMs,
  computeProactiveRenewalDelayMs,
  extendVerifiedGrace,
  isAuthOrDenialCapabilityError,
  isExplicitCapabilityDenial,
} from '../clinics/capability-resilience';
import { ClinicsService } from '../clinics/clinics.service';
import { ClinicSchedule } from '../schedules/schedules.models';
import { SchedulesService } from '../schedules/schedules.service';
import { StaffAccess } from '../staff/staff.service';
import {
  TurnosReadinessSummary,
  TurnosSetupProgress,
  TurnosSetupStepKey,
  createEmptyProgress,
  evaluateTurnosReadiness,
  parseTurnosSetupProgress,
} from './turnos-setup.models';

interface StaffAccessListResponse {
  serverNow?: string;
  items: StaffAccess[];
  capabilities?: { manage: boolean; reason: string | null; validUntil: string | null };
}

@Injectable({ providedIn: 'root' })
export class TurnosSetupService {
  private readonly injector = inject(Injector);
  private readonly auth = inject(AuthService, { optional: true });
  private readonly workspace = inject(WorkspaceStore, { optional: true });
  private readonly clinicsApi = inject(ClinicsService, { optional: true });
  private readonly googleMeetApi = inject(GoogleMeetService, { optional: true });
  private readonly http = inject(HttpClient, { optional: true });
  private readonly storage = inject(BrowserUiStorageService, { optional: true });
  private readonly serverClock = inject(ServerClockService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  private get schedulesApi(): SchedulesService | null {
    try {
      return this.injector.get(SchedulesService, null);
    } catch {
      return null;
    }
  }

  private get publicationApi(): BookingPublicationService | null {
    try {
      return this.injector.get(BookingPublicationService, null);
    } catch {
      return null;
    }
  }

  private generation = 0;
  private capEpoch = 0;
  private owner: string | null = this.auth?.currentUser?.()?.id ?? null;
  private inflightLoad: Promise<void> | null = null;
  private capRenewalTimer: ReturnType<typeof setTimeout> | null = null;
  private capExpiryTimer: ReturnType<typeof setTimeout> | null = null;
  private capRetryCount = 0;
  private capRenewalInFlight = false;
  private readonly onCapabilitiesResume = () => {
    const owner = this.auth?.currentUser?.()?.id ?? null;
    if (!owner || !this.loaded()) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const now = this.serverClock?.now() ?? Date.now();
    if (this.capRetryCount > 0 || !isCapabilityVerified(this.capabilities(), now)) {
      void this.retryCapabilities(0);
    }
  };

  readonly clinics = signal<Clinic[]>([]);
  readonly capabilities = signal<ClinicCapabilities | null>(null);
  readonly teleconsultations = signal<TeleconsultationSetting[]>([]);
  readonly googleMeetStatus = signal<GoogleMeetStatus>(DISCONNECTED_GOOGLE_MEET_STATUS);
  readonly googleMeetLoaded = signal(false);
  readonly schedulesByClinic = signal<ReadonlyMap<string, ClinicSchedule>>(new Map());
  readonly publication = signal<Publication | null>(null);
  readonly secretaries = signal<StaffAccess[]>([]);
  readonly secretariesCanManage = signal<boolean | null>(null);
  readonly localProgress = signal<TurnosSetupProgress | null>(null);
  readonly activeStep = signal<TurnosSetupStepKey>('welcome');

  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly loadError = signal<string | null>(null);

  readonly readySpecialties = computed(() =>
    (this.workspace?.contexts?.() ?? [])
      .filter(context => context.ready !== false)
      .map(context => ({ id: String(context.id), name: context.specialty.name })),
  );

  readonly isBasicPlan = computed(() => this.auth?.doctorchartPlanTier?.() === 'BASIC');

  readonly readiness = computed<TurnosReadinessSummary>(() =>
    evaluateTurnosReadiness({
      clinics: this.clinics(),
      capabilities: this.capabilities(),
      teleconsultations: this.teleconsultations(),
      googleMeetStatus: this.googleMeetStatus(),
      googleMeetLoaded: this.googleMeetLoaded(),
      schedulesByClinic: this.schedulesByClinic(),
      publication: this.publication(),
      secretaries: this.secretaries(),
      secretariesCanManage: this.secretariesCanManage(),
      readySpecialties: this.readySpecialties(),
      isBasicPlan: this.isBasicPlan(),
      featureFlags: {
        calendarEnabled: FEATURE_FLAGS.CALENDAR_ENABLED,
        schedulesEnabled: FEATURE_FLAGS.SCHEDULES_ENABLED,
        publicAppointmentsEnabled: FEATURE_FLAGS.PUBLIC_APPOINTMENTS_ENABLED,
        staffEnabled: FEATURE_FLAGS.STAFF_ENABLED,
      },
      progress: this.localProgress(),
      activeStep: this.activeStep(),
    }),
  );

  constructor() {
    effect(() => {
      const nextOwner = this.auth?.currentUser?.()?.id ?? null;
      if (nextOwner === this.owner) return;
      this.owner = nextOwner;
      untracked(() => this.reset());
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onCapabilitiesResume);
      window.addEventListener('focus', this.onCapabilitiesResume);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onCapabilitiesResume);
    }
    this.destroyRef.onDestroy(() => {
      this.generation += 1;
      this.capEpoch += 1;
      this.clearCapTimers();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', this.onCapabilitiesResume);
        window.removeEventListener('focus', this.onCapabilitiesResume);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.onCapabilitiesResume);
      }
    });
  }

  private clearCapTimers(): void {
    if (this.capRenewalTimer) {
      clearTimeout(this.capRenewalTimer);
      this.capRenewalTimer = null;
    }
    if (this.capExpiryTimer) {
      clearTimeout(this.capExpiryTimer);
      this.capExpiryTimer = null;
    }
  }

  private scheduleCapRenewal(delayMs: number, attempt = 0): void {
    if (this.capRenewalTimer) clearTimeout(this.capRenewalTimer);
    this.capRenewalTimer = setTimeout(() => {
      this.capRenewalTimer = null;
      void this.retryCapabilities(attempt);
    }, delayMs);
  }

  private applyCapabilities(caps: ClinicCapabilities | null, preserveRetryCount = false): void {
    this.clearCapTimers();
    if (!preserveRetryCount) this.capRetryCount = 0;
    this.serverClock?.syncFromIso(caps?.serverNow);
    this.capabilities.set(caps);
    const now = this.serverClock?.now() ?? Date.now();
    if (caps?.entitlements.status === 'VERIFIED') {
      const proactive = computeProactiveRenewalDelayMs(caps.entitlements.validUntil, now);
      if (proactive !== null) this.scheduleCapRenewal(proactive, this.capRetryCount);
      const remaining = Date.parse(caps.entitlements.validUntil ?? '') - now;
      if (remaining > 0) {
        this.capExpiryTimer = setTimeout(() => {
          this.capExpiryTimer = null;
          const current = this.capabilities();
          if (this.capRetryCount < MAX_SILENT_CAPABILITY_RETRIES && canKeepVerifiedGrace(current, this.auth)) {
            this.capabilities.set(extendVerifiedGrace(current, this.serverClock?.now() ?? Date.now()));
          }
          if (!this.capRenewalTimer && !this.capRenewalInFlight) {
            void this.retryCapabilities(this.capRetryCount);
          }
        }, Math.min(remaining + 5, 2_147_483_647));
      }
    } else if (
      caps?.entitlements.status === 'UNAVAILABLE' &&
      this.capRetryCount < MAX_SILENT_CAPABILITY_RETRIES
    ) {
      this.scheduleCapRenewal(capabilityRetryDelayMs(this.capRetryCount + 1), this.capRetryCount);
    }
  }

  async retryCapabilities(attempt = 0): Promise<void> {
    if (!this.clinicsApi || typeof this.clinicsApi.getCapabilities !== 'function') return;
    const epoch = ++this.capEpoch;
    const owner = this.auth?.currentUser?.()?.id ?? null;
    if (!owner) return;
    const currentOwner = () => (this.auth?.currentUser?.()?.id ?? null) === owner;
    const previous = this.capabilities();
    this.capRenewalInFlight = true;
    try {
      const raw = await firstValueFrom(this.clinicsApi.getCapabilities());
      if (epoch !== this.capEpoch || !currentOwner()) return;
      if (isExplicitCapabilityDenial(raw)) {
        this.capRetryCount = 0;
        this.applyCapabilities({ ...raw, entitlements: { ...raw.entitlements, status: 'DENIED', clinicManagement: false } });
        return;
      }
      this.serverClock?.syncFromIso(raw?.serverNow);
      const now = this.serverClock?.now() ?? Date.now();
      const caps = normalizeCapabilities(raw, now);
      if (caps.entitlements.status !== 'UNAVAILABLE') {
        this.capRetryCount = 0;
        this.applyCapabilities(caps);
        return;
      }
    } catch (error) {
      if (epoch !== this.capEpoch || !currentOwner()) return;
      if (isAuthOrDenialCapabilityError(error)) {
        const parsed = parseClinicHttpError(error, '');
        this.capRetryCount = 0;
        this.applyCapabilities(invalidateCapabilitiesForError(previous, parsed));
        return;
      }
    } finally {
      if (epoch === this.capEpoch) this.capRenewalInFlight = false;
    }
    if (epoch !== this.capEpoch || !currentOwner()) return;
    const nextAttempt = attempt + 1;
    this.capRetryCount = nextAttempt;
    if (nextAttempt <= MAX_SILENT_CAPABILITY_RETRIES) {
      if (canKeepVerifiedGrace(previous, this.auth)) {
        const now = this.serverClock?.now() ?? Date.now();
        if (!isCapabilityVerified(previous, now)) {
          this.capabilities.set(extendVerifiedGrace(previous, now));
        }
      }
      this.scheduleCapRenewal(capabilityRetryDelayMs(nextAttempt), nextAttempt);
      return;
    }
    this.applyCapabilities(null, true);
  }

  private workspaceScopeKey(): string {
    const firstContext = this.workspace?.contexts?.()?.[0]?.id;
    return firstContext ? `ws-${firstContext}` : 'default';
  }

  private current(generation: number, owner: string | null): boolean {
    return generation === this.generation && owner === (this.auth?.currentUser?.()?.id ?? null);
  }

  reset(): void {
    this.generation += 1;
    this.capEpoch += 1;
    this.clearCapTimers();
    this.capRetryCount = 0;
    this.capRenewalInFlight = false;
    this.inflightLoad = null;
    this.clinics.set([]);
    this.capabilities.set(null);
    this.teleconsultations.set([]);
    this.googleMeetStatus.set(DISCONNECTED_GOOGLE_MEET_STATUS);
    this.googleMeetLoaded.set(false);
    this.schedulesByClinic.set(new Map());
    this.publication.set(null);
    this.secretaries.set([]);
    this.secretariesCanManage.set(null);
    this.localProgress.set(null);
    this.activeStep.set('welcome');
    this.loading.set(false);
    this.loaded.set(false);
    this.loadError.set(null);
  }

  async ensureLoaded(): Promise<void> {
    if (this.loaded()) return;
    await this.load(false);
  }

  async load(force = true): Promise<void> {
    const owner = this.auth?.currentUser?.()?.id ?? null;
    if (!owner || !this.clinicsApi || typeof this.clinicsApi.listClinics !== 'function') {
      this.reset();
      return;
    }
    if (!force && this.inflightLoad) {
      return this.inflightLoad;
    }

    const generation = ++this.generation;
    this.loading.set(true);
    this.loadError.set(null);

    const run = (async () => {
      try {
        await (this.workspace?.loadContexts?.() ?? Promise.resolve([])).catch(() => []);
        if (!this.current(generation, owner)) return;

        const savedProgress = parseTurnosSetupProgress(
          this.storage?.readTurnosSetupProgress(owner, this.workspaceScopeKey()) ?? null,
        );
        this.localProgress.set(savedProgress);

        const isBasic = this.auth?.doctorchartPlanTier?.() === 'BASIC';
        const publicationApi = this.publicationApi;
        const clinicsApi = this.clinicsApi!;

        const [capsRes, clinicsRes, teleRes, googleRes, pubRes, staffRes] = await Promise.allSettled([
          typeof clinicsApi.getCapabilities === 'function'
            ? firstValueFrom(clinicsApi.getCapabilities())
            : Promise.resolve(null),
          this.loadAllClinics(generation, owner),
          FEATURE_FLAGS.SCHEDULES_ENABLED && typeof clinicsApi.listTeleconsultations === 'function'
            ? firstValueFrom(clinicsApi.listTeleconsultations())
            : Promise.resolve<TeleconsultationSetting[]>([]),
          FEATURE_FLAGS.SCHEDULES_ENABLED && this.googleMeetApi && typeof this.googleMeetApi.getStatus === 'function'
            ? firstValueFrom(this.googleMeetApi.getStatus())
            : Promise.resolve(DISCONNECTED_GOOGLE_MEET_STATUS),
          FEATURE_FLAGS.PUBLIC_APPOINTMENTS_ENABLED && !isBasic && publicationApi && typeof publicationApi.publication === 'function'
            ? firstValueFrom(publicationApi.publication())
            : Promise.resolve<Publication | null>(null),
          FEATURE_FLAGS.STAFF_ENABLED && !isBasic && this.http
            ? firstValueFrom(
                this.http.get<StaffAccessListResponse>(
                  `${environment.apiUrl.replace(/\/$/, '')}/secretaries`,
                ),
              )
            : Promise.resolve<StaffAccessListResponse | null>(null),
        ]);

        if (!this.current(generation, owner)) return;

        if (capsRes.status === 'fulfilled') {
          this.applyCapabilities(capsRes.value);
        }

        if (teleRes.status === 'fulfilled') {
          this.teleconsultations.set(teleRes.value);
        }

        if (googleRes.status === 'fulfilled') {
          this.googleMeetStatus.set(googleRes.value);
          this.googleMeetLoaded.set(true);
        } else {
          this.googleMeetStatus.set(DISCONNECTED_GOOGLE_MEET_STATUS);
          this.googleMeetLoaded.set(false);
        }

        if (pubRes.status === 'fulfilled') {
          this.publication.set(pubRes.value);
        }

        if (staffRes.status === 'fulfilled' && staffRes.value) {
          this.serverClock?.syncFromIso(staffRes.value.serverNow);
          this.secretaries.set(staffRes.value.items ?? []);
          this.secretariesCanManage.set(staffRes.value.capabilities?.manage ?? null);
        }

        if (clinicsRes.status === 'fulfilled') {
          this.clinics.set(clinicsRes.value);
          await this.loadSchedulesForClinics(clinicsRes.value, generation, owner);
        } else {
          this.loadError.set(
            parseClinicHttpError(
              clinicsRes.reason,
              'No pudimos cargar el estado de tu configuración de turnos.',
            ).userMessage,
          );
        }

        if (this.current(generation, owner)) {
          this.loaded.set(true);
        }
      } finally {
        if (this.current(generation, owner)) {
          this.loading.set(false);
          this.inflightLoad = null;
        }
      }
    })();

    this.inflightLoad = run;
    return run;
  }

  private async loadAllClinics(generation: number, owner: string): Promise<Clinic[]> {
    if (!this.clinicsApi || typeof this.clinicsApi.listClinics !== 'function') return [];
    const items: Clinic[] = [];
    const size = 100;
    for (let page = 0; this.current(generation, owner); page++) {
      const response = await firstValueFrom(this.clinicsApi.listClinics({ page, size }));
      items.push(...response.items);
      if (items.length >= response.totalElements || response.items.length === 0) break;
    }
    return items;
  }

  private async loadSchedulesForClinics(
    clinics: Clinic[],
    generation: number,
    owner: string,
  ): Promise<void> {
    const schedulesApi = this.schedulesApi;
    if (!FEATURE_FLAGS.SCHEDULES_ENABLED || !schedulesApi || typeof schedulesApi.get !== 'function') {
      this.schedulesByClinic.set(new Map());
      return;
    }
    const targets = clinics.filter(clinic => clinic.status !== 'ARCHIVED');
    if (!targets.length) {
      this.schedulesByClinic.set(new Map());
      return;
    }
    const entries = await Promise.all(
      targets.map(async clinic => {
        try {
          const schedule = await firstValueFrom(schedulesApi.get(clinic.id));
          return [clinic.id, schedule] as const;
        } catch {
          return null;
        }
      }),
    );
    if (!this.current(generation, owner)) return;
    const map = new Map<string, ClinicSchedule>();
    for (const entry of entries) {
      if (entry) map.set(entry[0], entry[1]);
    }
    this.schedulesByClinic.set(map);
  }

  applyScheduleUpdate(clinicId: string, schedule: ClinicSchedule): void {
    this.schedulesByClinic.update(prev => {
      const next = new Map(prev);
      next.set(clinicId, schedule);
      return next;
    });
  }

  applyPublicationUpdate(publication: Publication): void {
    this.publication.set(structuredClone(publication));
  }

  applySecretariesUpdate(items: StaffAccess[]): void {
    this.secretaries.set([...items]);
  }

  applyGoogleMeetStatus(status: GoogleMeetStatus): void {
    this.googleMeetStatus.set(status);
    this.googleMeetLoaded.set(true);
  }

  applyTeleconsultationUpdate(updated: TeleconsultationSetting): void {
    this.teleconsultations.update(items =>
      items.map(item =>
        item.specialtyContextId === updated.specialtyContextId
          ? updated
          : { ...item, clinicId: updated.clinicId ?? item.clinicId },
      ),
    );
  }

  async refreshClinicsAndSchedules(): Promise<void> {
    const owner = this.auth?.currentUser?.()?.id ?? null;
    if (!owner || !this.clinicsApi) return;
    const generation = this.generation;
    const [capsRes, clinicsRes, teleRes] = await Promise.allSettled([
      typeof this.clinicsApi.getCapabilities === 'function'
        ? firstValueFrom(this.clinicsApi.getCapabilities())
        : Promise.resolve(null),
      this.loadAllClinics(generation, owner),
      FEATURE_FLAGS.SCHEDULES_ENABLED && typeof this.clinicsApi.listTeleconsultations === 'function'
        ? firstValueFrom(this.clinicsApi.listTeleconsultations())
        : Promise.resolve<TeleconsultationSetting[]>([]),
    ]);
    if (!this.current(generation, owner)) return;
    if (capsRes.status === 'fulfilled') {
      this.applyCapabilities(capsRes.value);
    }
    if (teleRes.status === 'fulfilled') this.teleconsultations.set(teleRes.value);
    if (clinicsRes.status === 'fulfilled') {
      this.clinics.set(clinicsRes.value);
      await this.loadSchedulesForClinics(clinicsRes.value, generation, owner);
    }
  }

  updateProgress(patch: Partial<TurnosSetupProgress>): void {
    const owner = this.auth?.currentUser?.()?.id ?? null;
    if (!owner) return;
    const current = this.localProgress() ?? createEmptyProgress();
    const next: TurnosSetupProgress = {
      ...current,
      ...patch,
      visitedSteps: patch.visitedSteps
        ? [...new Set(patch.visitedSteps)]
        : current.visitedSteps,
      skippedSteps: patch.skippedSteps
        ? [...new Set(patch.skippedSteps)]
        : current.skippedSteps,
      updatedAt: new Date().toISOString(),
    };
    this.localProgress.set(next);
    this.storage?.writeTurnosSetupProgress(owner, this.workspaceScopeKey(), JSON.stringify(next));
  }

  markStepVisited(step: TurnosSetupStepKey): void {
    this.activeStep.set(step);
    const current = this.localProgress() ?? createEmptyProgress();
    const visited = current.visitedSteps.includes(step)
      ? current.visitedSteps
      : [...current.visitedSteps, step];
    this.updateProgress({ lastStep: step, visitedSteps: visited });
  }

  markStepSkipped(step: TurnosSetupStepKey): void {
    const current = this.localProgress() ?? createEmptyProgress();
    const skipped = current.skippedSteps.includes(step)
      ? current.skippedSteps
      : [...current.skippedSteps, step];
    this.updateProgress({ skippedSteps: skipped });
  }

  unmarkStepSkipped(step: TurnosSetupStepKey): void {
    const current = this.localProgress();
    if (!current || !current.skippedSteps.includes(step)) return;
    this.updateProgress({
      skippedSteps: current.skippedSteps.filter(item => item !== step),
    });
  }

  saveGoogleOAuthReturn(step: TurnosSetupStepKey = 'teleconsultation'): void {
    const owner = this.auth?.currentUser?.()?.id ?? null;
    if (!owner) return;
    this.storage?.writeGoogleOAuthReturn(owner, `/app/scheduling/setup?step=${step}`);
  }

  clearGoogleOAuthReturn(): void {
    const owner = this.auth?.currentUser?.()?.id ?? null;
    if (!owner) return;
    this.storage?.writeGoogleOAuthReturn(owner, null);
  }
}
