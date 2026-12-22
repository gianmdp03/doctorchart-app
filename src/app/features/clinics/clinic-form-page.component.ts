import { InteractionStatusService } from '../../core/services/interaction-status.service';
import {
  ChangeDetectionStrategy,
  afterNextRender, Component, ElementRef, Injector,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormField,
  disabled,
  form,
  maxLength,
  readonly as formReadonly,
  submit,
  validate,
} from '@angular/forms/signals';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import {
  lucideArchive,
  lucideArchiveRestore,
  lucideArrowLeft,
  lucideBuilding2,
  lucideCheckCircle2,
  lucideClock,
  lucideExternalLink,
  lucideMapPin,
  lucidePauseCircle,
  lucidePlayCircle,
  lucideRefreshCw,
  lucideSave,
  lucideShieldAlert,
} from '@ng-icons/lucide';
import { firstValueFrom, takeUntil } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { ServerClockService } from '../../core/services/server-clock.service';
import { AccountReadScope } from '../../core/services/account-read-scope';
import { ClinicalContextService } from '../../core/services/clinical-context.service';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { BOOKING_COUNTRIES, bookingCountry, localitiesFor } from '../../core/location/booking-locations';
import {
  MAX_SILENT_CAPABILITY_RETRIES,
  canKeepVerifiedGrace,
  capabilityRetryDelayMs,
  computeProactiveRenewalDelayMs,
  extendVerifiedGrace,
  isAuthOrDenialCapabilityError,
  isExplicitCapabilityDenial,
} from './capability-resilience';
import {
  CLINIC_FIELD_LIMITS,
  COMMON_IANA_TIMEZONES,
  CapabilityBannerDescriptor,
  Clinic,
  ClinicCapabilities,
  ClinicEditableField,
  ClinicStatus,
  DEFAULT_CLINIC_COUNTRY,
  DEFAULT_CLINIC_TIMEZONE,
  UpdateClinicRequest,
  canCreateClinic,
  canEditClinic,
  isCapabilityVerified,
  preservedBookingsNotice,
  canTransitionClinicStatus,
  createUnavailableCapabilities,
  describeCapabilityBanner,
  fieldErrorMessage,
  formatClinicDate,
  formatClinicStatusLabel,
  getCapabilityExpiryDelayMs,
  invalidateCapabilitiesForError,
  isValidCanonicalBigInt,
  normalizeCapabilities,
  parseClinicHttpError,
  validateClinicTextField,
  validateIanaTimezone,
} from './clinics.models';
import { ClinicsService } from './clinics.service';
import { TurnosNavService } from '../scheduling/turnos-nav.service';
import { TurnosSubnavComponent } from '../scheduling/turnos-subnav.component';
import {
  SearchableSelectComponent,
  SearchableSelectOption,
} from '../../shared/searchable-select/searchable-select.component';

interface ClinicFormModel {
  name: string;
  country: string;
  province: string;
  city: string;
  address: string;
  timezone: string;
}

@Component({
  selector: 'app-clinic-form-page',
  imports: [FormField, RouterLink, NgIconComponent, TurnosSubnavComponent, SearchableSelectComponent],
  providers: [
    provideIcons({
      lucideBuilding2,
      lucideArrowLeft,
      lucideSave,
      lucideRefreshCw,
      lucideShieldAlert,
      lucideCheckCircle2,
      lucideMapPin,
      lucideClock,
      lucideArchive,
      lucideArchiveRestore,
      lucidePauseCircle,
      lucidePlayCircle,
      lucideExternalLink,
    }),
  ],
  templateUrl: './clinic-form-page.component.html',
  styleUrl: './clinic-form-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClinicFormPageComponent implements OnInit {
  readonly embedded = input(false);
  readonly clinicIdInput = input<string | null>(null);
  readonly saved = output<Clinic>();
  readonly cancelled = output<void>();
  readonly statusChanged = output<Clinic>();
  readonly dirtyChange = output<boolean>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly interaction = inject(InteractionStatusService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router);
  private readonly clinicsService = inject(ClinicsService);
  private readonly auth = inject(AuthService);
  private readonly serverClock = inject(ServerClockService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly workspace = inject(WorkspaceStore);
  private readonly clinicalContext = inject(ClinicalContextService);
  private readonly turnosNav = inject(TurnosNavService);
  readonly returnDestination = computed(() => {
    this.clinicId();
    return this.turnosNav.resolveReturn(this.route, '/app/clinics', 'Consultorios y horarios');
  });
  private readonly readScope = new AccountReadScope(() => {
    this.resetOnAccountChange();
    const id = this.clinicId();
    if (this.readScope.authenticated()) {
      if (id) void this.loadForEdit(id);
      else void this.loadCapabilitiesOnly();
    }
  });
  readonly specialtyOptions = signal<{id: string; name: string}[]>([]);
  readonly selectedSpecialtyIds = signal<string[]>([]);

  private contextGeneration = 0;
  private mutationOperationId = 0;
  private destroyed = false;
  private capabilityExpiryTimer: ReturnType<typeof setTimeout> | null = null;
  private capabilityRenewalTimer: ReturnType<typeof setTimeout> | null = null;
  private capabilityRetryCount = 0;
  private silentRenewalInFlight = false;
  private readonly capabilityExpiryTick = signal(0);
  private readonly onCapabilitiesResume = () => {
    if (this.destroyed || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
    if (this.capabilityRetryCount > 0 || this.capabilities()?.entitlements.status === 'UNAVAILABLE') {
      this.clearCapabilityTimers();
      void this.refreshCapabilitiesSilently(
        this.contextGeneration,
        this.currentOwnerId(),
        this.isEditMode(),
        this.clinicId(),
        0,
      );
    }
  };

  readonly limits = CLINIC_FIELD_LIMITS;
  readonly commonTimezones = COMMON_IANA_TIMEZONES;
  readonly locationCountries = BOOKING_COUNTRIES;
  readonly countryOptions: readonly SearchableSelectOption[] = BOOKING_COUNTRIES.map(c => ({
    value: c.name,
    label: c.name,
  }));
  private provinceCacheKey = '';
  private provinceCacheOptions: readonly SearchableSelectOption[] = [];
  private cityCacheKey = '';
  private cityCacheOptions: readonly SearchableSelectOption[] = [];
  private timezoneCacheKey = '';
  private timezoneCacheOptions: readonly SearchableSelectOption[] = COMMON_IANA_TIMEZONES.map(z => ({
    value: z.value,
    label: z.label,
    keywords: z.value,
  }));

  readonly isEditMode = signal(false);
  readonly clinicId = signal<string | null>(null);
  readonly clinic = signal<Clinic | null>(null);
  readonly capabilities = signal<ClinicCapabilities | null>(null);

  readonly isLoading = signal(false);
  readonly isSubmitting = signal(false);
  readonly isRetryingCapabilities = signal(false);
  readonly submissionAttempted = signal(false);

  readonly loadError = signal<string | null>(null);
  readonly submitError = signal<string | null>(null);
  readonly submitFeedback = signal<string | null>(null);
  readonly versionConflict = signal(false);
  readonly serverFieldErrors = signal<Partial<Record<ClinicEditableField, string>>>({});

  readonly formModel = signal<ClinicFormModel>({
    name: '',
    country: DEFAULT_CLINIC_COUNTRY,
    province: '',
    city: '',
    address: '',
    timezone: DEFAULT_CLINIC_TIMEZONE,
  });

  readonly form = form(this.formModel, p => {
    const textFields: readonly Exclude<ClinicEditableField, 'timezone'>[] = [
      'name',
      'country',
      'province',
      'city',
      'address',
    ];
    for (const field of textFields) {
      if (field !== 'name') {
        disabled(p[field], { when: () => this.isVirtual() });
      }
      if (field === 'country') {
        formReadonly(p.country, {
          when: () => this.isReadOnly() || (this.locationCountries.length <= 1 && !!this.locationCountry()),
        });
      } else {
        formReadonly(p[field], { when: () => this.isReadOnly() });
      }
      maxLength(p[field], this.limits[field]);
      validate(p[field], ({ value }) => {
        const code = validateClinicTextField(field, String(value() ?? ''));
        return code ? { kind: 'clinicFieldCode', message: code } : null;
      });
    }
    formReadonly(p.timezone, { when: () => this.isReadOnly() });
    validate(p.timezone, ({ value }) => {
      const code = validateIanaTimezone(String(value() ?? ''));
      return code ? { kind: 'clinicFieldCode', message: code } : null;
    });
  });

  private readonly virtualDraft = signal(false);
  readonly isVirtual = computed(() => this.isEditMode()
    ? this.clinic()?.modality === 'TELECONSULTATION'
    : this.virtualDraft());
  readonly isArchived = computed(() => this.clinic()?.status === 'ARCHIVED');

  hasListedTimezone(): boolean {
    return this.commonTimezones.some(zone => zone.value === this.formModel().timezone);
  }

  locationCountry() { return bookingCountry(this.formModel().country); }

  localities() {
    const country = this.locationCountry();
    return country ? localitiesFor(country, this.formModel().province) : [];
  }

  provinceOptions(): readonly SearchableSelectOption[] {
    const country = this.locationCountry();
    if (!country) return [];
    const current = this.formModel().province;
    const hasLocalities = this.localities().length > 0;
    const key = `${country.code}|${hasLocalities ? '' : current}`;
    if (key !== this.provinceCacheKey) {
      const list: SearchableSelectOption[] = country.provinces.map(p => ({
        value: p.name,
        label: p.name,
      }));
      if (current && !hasLocalities && !list.some(p => p.value === current)) {
        list.push({ value: current, label: `${current} (guardado)` });
      }
      this.provinceCacheKey = key;
      this.provinceCacheOptions = list;
    }
    return this.provinceCacheOptions;
  }

  cityOptions(): readonly SearchableSelectOption[] {
    const country = this.locationCountry();
    if (!country) return [];
    const province = this.formModel().province;
    const current = this.formModel().city;
    const locs = localitiesFor(country, province);
    const extra = current && !locs.includes(current) ? current : '';
    const key = `${country.code}|${province}|${extra}`;
    if (key !== this.cityCacheKey) {
      const list: SearchableSelectOption[] = locs.map(loc => ({ value: loc, label: loc }));
      if (extra) {
        list.push({ value: extra, label: `${extra} (guardado)` });
      }
      this.cityCacheKey = key;
      this.cityCacheOptions = list;
    }
    return this.cityCacheOptions;
  }

  timezoneOptions(): readonly SearchableSelectOption[] {
    const current = this.formModel().timezone;
    const listed = this.hasListedTimezone();
    const key = listed ? '__listed__' : current;
    if (key !== this.timezoneCacheKey) {
      const list: SearchableSelectOption[] = this.commonTimezones.map(zone => ({
        value: zone.value,
        label: zone.label,
        keywords: zone.value,
      }));
      if (!listed && current) {
        list.push({ value: current, label: 'Horario guardado', keywords: current });
      }
      this.timezoneCacheKey = key;
      this.timezoneCacheOptions = list;
    }
    return this.timezoneCacheOptions;
  }

  changeLocationCountry(value?: string | null): void {
    const nextCountry = value ?? this.formModel().country;
    const country = bookingCountry(nextCountry);
    if (!country) return;
    this.formModel.update(m => ({ ...m, country: nextCountry, province: '', city: '', timezone: country.timezone }));
  }

  clearLocality(value?: string | null): void {
    this.formModel.update(m => ({ ...m, province: value ?? m.province, city: '' }));
  }

  private serverErrorSnapshot: ClinicFormModel | null = null;

  constructor() {
    effect(() => {
      if (!this.embedded()) return;
      const id = this.clinicIdInput();
      untracked(() => this.initializeMode(id));
    });
    effect(() => {
      const curr = this.formModel();
      const snap = this.serverErrorSnapshot;
      if (snap) {
        const currentErrors = untracked(() => this.serverFieldErrors());
        let changed = false;
        const next = { ...currentErrors };
        for (const key of ['name', 'country', 'province', 'city', 'address', 'timezone'] as const) {
          if (curr[key] !== snap[key] && next[key]) {
            delete next[key];
            changed = true;
          }
        }
        if (changed) {
          this.serverFieldErrors.set(next);
          if (Object.keys(next).length === 0) {
            this.serverErrorSnapshot = null;
          }
        }
      }
    });
    effect(() => {
      const dirty = this.form().dirty();
      if (this.embedded()) {
        this.dirtyChange.emit(dirty);
      }
    });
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

  isAllowedByCapabilities(): boolean {
    this.capabilityExpiryTick();
    const caps = this.capabilities();
    const nowMs = this.serverClock.now();
    if (this.isEditMode()) {
      return canEditClinic(this.clinic(), caps, nowMs);
    }
    return this.isVirtual() ? isCapabilityVerified(caps, nowMs) : canCreateClinic(caps, nowMs);
  }

  isReadOnly(): boolean {
    return (
      this.isLoading() ||
      this.isSubmitting() ||
      this.versionConflict() ||
      this.isArchived() ||
      !this.isAllowedByCapabilities()
    );
  }

  capabilityBanner(): CapabilityBannerDescriptor | null {
    this.capabilityExpiryTick();
    return describeCapabilityBanner(this.capabilities(), this.serverClock.now());
  }

  pageTitle(): string {
    if (this.isVirtual()) return this.isEditMode() ? 'Configurar teleconsulta' : 'Nueva agenda de teleconsultas';
    if (!this.isEditMode()) {
      return 'Nuevo Consultorio';
    }
    const current = this.clinic();
    if (!current) {
      return 'Consultorio';
    }
    return this.isArchived() || !this.isAllowedByCapabilities()
      ? `Detalle de Consultorio: ${current.name}`
      : `Editar Consultorio: ${current.name}`;
  }

  ngOnInit(): void {
    if (!this.embedded() && this.route) {
      this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
        this.initializeMode(params.get('id'));
      });
    }
  }

  private initializeMode(id: string | null): void {
    this.submissionAttempted.set(false);
    this.submitError.set(null);
    this.submitFeedback.set(null);
    this.versionConflict.set(false);
    this.serverFieldErrors.set({});
    if (this.embedded()) this.dirtyChange.emit(false);

    if (id !== null) {
      this.isEditMode.set(true);
      this.clinicId.set(id);
      void this.loadForEdit(id);
    } else {
      this.isEditMode.set(false);
      this.clinicId.set(null);
      this.clinic.set(null);
      this.virtualDraft.set(!this.embedded() && this.route?.snapshot?.queryParamMap?.get('modality') === 'teleconsultation');
      this.form().reset({
        name: this.isVirtual() ? 'Teleconsulta' : '',
        country: DEFAULT_CLINIC_COUNTRY,
        province: '',
        city: '',
        address: '',
        timezone: DEFAULT_CLINIC_TIMEZONE,
      });
      void this.loadCapabilitiesOnly();
    }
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

  private scheduleSilentRenewal(
    delayMs: number,
    expectedGen: number,
    expectedOwner: string | null,
    expectedEditMode: boolean,
    expectedClinicId: string | null,
    attempt: number,
  ): void {
    if (this.capabilityRenewalTimer !== null) {
      clearTimeout(this.capabilityRenewalTimer);
    }
    this.capabilityRenewalTimer = setTimeout(() => {
      this.capabilityRenewalTimer = null;
      void this.refreshCapabilitiesSilently(expectedGen, expectedOwner, expectedEditMode, expectedClinicId, attempt);
    }, delayMs);
  }

  private setCapabilities(caps: ClinicCapabilities | null, preserveRetryCount = false): void {
    this.clearCapabilityTimers();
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
    const expectedGen = this.contextGeneration;
    const expectedOwner = this.currentOwnerId();
    const expectedEditMode = this.isEditMode();
    const expectedClinicId = this.clinicId();
    if (normalized.entitlements.status === 'VERIFIED') {
      const renewalDelay = computeProactiveRenewalDelayMs(normalized.entitlements.validUntil, now);
      if (renewalDelay !== null) {
        this.scheduleSilentRenewal(
          renewalDelay,
          expectedGen,
          expectedOwner,
          expectedEditMode,
          expectedClinicId,
          this.capabilityRetryCount,
        );
      }
      const delayMs = getCapabilityExpiryDelayMs(normalized, now);
      if (delayMs !== null) {
        this.capabilityExpiryTimer = setTimeout(() => {
          this.capabilityExpiryTimer = null;
          if (!this.isContextCurrent(expectedGen, expectedOwner, expectedEditMode, expectedClinicId)) return;
          const currentCaps = this.capabilities();
          if (
            this.capabilityRetryCount < MAX_SILENT_CAPABILITY_RETRIES &&
            canKeepVerifiedGrace(currentCaps, this.auth)
          ) {
            this.capabilities.set(extendVerifiedGrace(currentCaps, this.serverClock.now()));
          }
          this.capabilityExpiryTick.update((v) => v + 1);
          if (!this.capabilityRenewalTimer && !this.silentRenewalInFlight) {
            void this.refreshCapabilitiesSilently(
              expectedGen,
              expectedOwner,
              expectedEditMode,
              expectedClinicId,
              this.capabilityRetryCount,
            );
          }
        }, delayMs);
      }
    } else if (
      normalized.entitlements.status === 'UNAVAILABLE' &&
      this.capabilityRetryCount < MAX_SILENT_CAPABILITY_RETRIES
    ) {
      this.scheduleSilentRenewal(
        capabilityRetryDelayMs(this.capabilityRetryCount + 1),
        expectedGen,
        expectedOwner,
        expectedEditMode,
        expectedClinicId,
        this.capabilityRetryCount,
      );
    }
  }

  private isContextCurrent(
    expectedGen: number,
    expectedOwner: string | null,
    expectedEditMode: boolean,
    expectedClinicId: string | null,
  ): boolean {
    return (
      !this.destroyed &&
      this.readScope.authenticated() &&
      this.currentOwnerId() === expectedOwner &&
      this.contextGeneration === expectedGen &&
      this.isEditMode() === expectedEditMode &&
      this.clinicId() === expectedClinicId
    );
  }

  private resetOnAccountChange(): void {
    this.contextGeneration += 1;
    this.mutationOperationId += 1;
    this.clearCapabilityTimers();
    this.capabilityRetryCount = 0;
    this.clinic.set(null);
    this.capabilities.set(null);
    this.isLoading.set(false);
    this.isSubmitting.set(false);
    this.isRetryingCapabilities.set(false);
    this.loadError.set(null);
    this.submitError.set(null);
    this.submitFeedback.set(null);
    this.versionConflict.set(false);
    this.serverFieldErrors.set({});
    this.specialtyOptions.set([]);
    this.selectedSpecialtyIds.set([]);
  }

  private async loadSpecialtyOptions() {
    const contexts = await this.workspace.loadContexts();
    return contexts.filter(context => context.ready)
      .map(context => ({ id: String(context.id), name: context.specialty.name }));
  }

  private defaultSpecialtyIds(): string[] {
    const options = this.specialtyOptions();
    const active = String(this.clinicalContext.id());
    const selected = options.find(option => option.id === active) ?? (options.length === 1 ? options[0] : undefined);
    return selected ? [selected.id] : [];
  }

  toggleSpecialty(id: string): void {
    this.selectedSpecialtyIds.update(ids => ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]);
    if (this.embedded()) this.dirtyChange.emit(true);
  }

  async loadCapabilitiesOnly(): Promise<void> {
    this.contextGeneration += 1;
    this.mutationOperationId += 1;
    this.isEditMode.set(false);
    this.clinicId.set(null);
    this.isSubmitting.set(false);
    this.isRetryingCapabilities.set(false);

    if (!this.readScope.authenticated()) return;
    const expectedGen = this.contextGeneration;
    const expectedOwner = this.currentOwnerId();
    const active = this.readScope.begin();
    this.isLoading.set(true);
    this.loadError.set(null);
    try {
      const [caps, options] = await Promise.all([
        firstValueFrom(this.clinicsService.getCapabilities().pipe(takeUntil(this.readScope.canceled))),
        this.isVirtual() ? Promise.resolve([]) : this.loadSpecialtyOptions(),
      ]);
      if (!active() || !this.isContextCurrent(expectedGen, expectedOwner, false, null)) return;
      this.specialtyOptions.set(options);
      this.selectedSpecialtyIds.set(this.defaultSpecialtyIds());
      this.setCapabilities(caps);
    } catch (error) {
      if (!active() || !this.isContextCurrent(expectedGen, expectedOwner, false, null)) return;
      this.setCapabilities(createUnavailableCapabilities(this.capabilities()));
      const parsed = parseClinicHttpError(
        error,
        'No pudimos verificar los permisos comerciales para crear consultorios.',
      );
      this.loadError.set(parsed.userMessage);
    } finally {
      if (active() && this.isContextCurrent(expectedGen, expectedOwner, false, null)) {
        this.isLoading.set(false);
      }
    }
  }

  async loadForEdit(id: string): Promise<void> {
    this.contextGeneration += 1;
    this.mutationOperationId += 1;
    this.isEditMode.set(true);
    this.clinicId.set(id);
    this.isSubmitting.set(false);
    this.isRetryingCapabilities.set(false);
    this.submissionAttempted.set(false);
    this.submitError.set(null);
    this.submitFeedback.set(null);
    this.versionConflict.set(false);
    this.serverFieldErrors.set({});

    if (!this.readScope.authenticated()) return;
    if (!isValidCanonicalBigInt(id, false)) {
      this.readScope.cancel();
      this.clinic.set(null);
      this.isLoading.set(false);
      this.loadError.set('El identificador del consultorio no tiene un formato válido.');
      return;
    }

    const expectedGen = this.contextGeneration;
    const expectedOwner = this.currentOwnerId();
    const active = this.readScope.begin();
    this.isLoading.set(true);
    this.loadError.set(null);

    try {
      const [capsResult, clinicResult, specialtiesResult] = await Promise.allSettled([
        firstValueFrom(
          this.clinicsService.getCapabilities().pipe(takeUntil(this.readScope.canceled)),
        ),
        firstValueFrom(
          this.clinicsService.getClinic(id).pipe(takeUntil(this.readScope.canceled)),
        ),
        this.loadSpecialtyOptions(),
      ]);
      if (!active() || !this.isContextCurrent(expectedGen, expectedOwner, true, id)) return;

      if (capsResult.status === 'fulfilled') {
        this.setCapabilities(capsResult.value);
      } else {
        this.setCapabilities(createUnavailableCapabilities(this.capabilities()));
      }

      this.specialtyOptions.set(specialtiesResult.status === 'fulfilled' ? specialtiesResult.value : []);
      if (clinicResult.status === 'fulfilled' && clinicResult.value.id === id) {
        this.applyServerClinicToForm(clinicResult.value);
        if (!this.isVirtual() && specialtiesResult.status === 'rejected') {
          this.loadError.set('No pudimos cargar tus especialidades. Reintentá para editar el consultorio.');
        }
      } else if (clinicResult.status === 'fulfilled') {
        this.clinic.set(null);
        this.loadError.set('La respuesta recibida no coincide con el consultorio solicitado.');
      } else {
        this.clinic.set(null);
        const parsed = parseClinicHttpError(
          clinicResult.reason,
          'No pudimos cargar los datos del consultorio.',
        );
        this.loadError.set(parsed.userMessage);
      }
    } finally {
      if (active() && this.isContextCurrent(expectedGen, expectedOwner, true, id)) {
        this.isLoading.set(false);
      }
    }
  }

  async retryCapabilities(): Promise<void> {
    if (!this.readScope.authenticated() || this.isLoading() || this.isSubmitting() || this.isRetryingCapabilities()) {
      return;
    }
    const expectedGen = this.contextGeneration;
    const expectedOwner = this.currentOwnerId();
    const expectedEditMode = this.isEditMode();
    const expectedClinicId = this.clinicId();

    this.isRetryingCapabilities.set(true);
    this.submitError.set(null);
    try {
      const caps = await firstValueFrom(
        this.clinicsService.getCapabilities().pipe(takeUntil(this.readScope.canceled)),
      );
      if (!this.isContextCurrent(expectedGen, expectedOwner, expectedEditMode, expectedClinicId)) {
        return;
      }
      this.setCapabilities(caps);
      this.loadError.set(null);
    } catch (error) {
      if (!this.isContextCurrent(expectedGen, expectedOwner, expectedEditMode, expectedClinicId)) {
        return;
      }
      this.setCapabilities(createUnavailableCapabilities(this.capabilities()));
      const parsed = parseClinicHttpError(
        error,
        'No pudimos verificar los permisos comerciales en este momento.',
      );
      this.submitError.set(parsed.userMessage);
    } finally {
      if (this.isContextCurrent(expectedGen, expectedOwner, expectedEditMode, expectedClinicId)) {
        this.isRetryingCapabilities.set(false);
      }
    }
  }

  private applyServerClinicToForm(serverClinic: Clinic): void {
    this.clinic.set(structuredClone(serverClinic));
    this.selectedSpecialtyIds.set(serverClinic.specialtyContextIds ?? this.defaultSpecialtyIds());
    this.form().reset({
      name: serverClinic.name,
      country: serverClinic.country,
      province: serverClinic.province,
      city: serverClinic.city,
      address: serverClinic.address,
      timezone: serverClinic.timezone,
    });
    this.submissionAttempted.set(false);
    this.serverFieldErrors.set({});
  }

  isFieldInvalid(field: ClinicEditableField): boolean {
    if (this.serverFieldErrors()[field]) {
      return true;
    }
    const control = this.form[field]();
    return control.invalid() && (control.touched() || control.dirty() || this.submissionAttempted());
  }

  getFieldError(field: ClinicEditableField): string | null {
    const serverMsg = this.serverFieldErrors()[field];
    if (serverMsg) {
      return serverMsg;
    }
    const control = this.form[field]();
    if (!control.invalid() || !(control.touched() || control.dirty() || this.submissionAttempted())) {
      return null;
    }
    const code = control.errors().find(err => err.kind === 'clinicFieldCode')?.message ?? 'INVALID';
    return fieldErrorMessage(field, code);
  }

  canTransition(targetStatus: ClinicStatus): boolean {
    this.capabilityExpiryTick();
    if (this.isSubmitting() || this.isLoading()) {
      return false;
    }
    return canTransitionClinicStatus(this.clinic(), targetStatus, this.capabilities(), this.serverClock.now());
  }

  statusLabel(status: ClinicStatus): string {
    return formatClinicStatusLabel(status);
  }

  formatDate(isoTimestamp: string | null | undefined): string {
    return formatClinicDate(isoTimestamp);
  }

  async submit(): Promise<void> {
    this.submissionAttempted.set(true);
    this.submitError.set(null);
    this.submitFeedback.set(null);

    if (this.isReadOnly()) {
      return;
    }

    const submitted = await submit(this.form, async () => {
      const opGen = this.contextGeneration;
      const opOwner = this.currentOwnerId();
      const opEditMode = this.isEditMode();
      const current = this.clinic();
      if (opEditMode && (!current || current.id !== this.clinicId())) {
        return;
      }
      const opClinicId = opEditMode ? current!.id : null;
      const opMutationId = ++this.mutationOperationId;

      const isMutationCurrent = (): boolean =>
        this.isContextCurrent(opGen, opOwner, opEditMode, opClinicId) &&
        this.mutationOperationId === opMutationId &&
        (!opEditMode || this.clinic()?.id === opClinicId);

      const raw = this.formModel();
      const virtual = this.isVirtual();
      const shared = { name: raw.name.trim(), timezone: raw.timezone.trim() };
      const location = {
        country: raw.country.trim(), province: raw.province.trim(),
        city: raw.city.trim(), address: raw.address.trim(),
      };
      const specialtyContextIds = this.selectedSpecialtyIds();
      if (!virtual && (!this.specialtyOptions().length || !specialtyContextIds.length)) {
        this.submitError.set('Elegí al menos una especialidad para este consultorio.');
        return;
      }
      this.isSubmitting.set(true);

      try {
        if (!opEditMode) {
          const created = await firstValueFrom(
            this.clinicsService.createClinic(virtual
              ? { ...shared, modality: 'TELECONSULTATION' }
              : { ...shared, ...location, specialtyContextIds }),

          );
          if (!isMutationCurrent()) {
            return;
          }
          this.clinic.set(created);
          this.form().reset(this.formModel());
          if (this.embedded()) this.dirtyChange.emit(false);
          this.interaction.notifySuccess(virtual ? 'La agenda de teleconsultas se creó correctamente.' : 'El consultorio se creó correctamente.');
          if (this.embedded()) {
            this.saved.emit(created);
          } else {
            void this.router.navigate(virtual ? ['/app/clinics', created.id, 'schedule'] : ['/app/clinics']);
          }
          return;
        }

        const patchPayload: UpdateClinicRequest = {
          expectedVersion: current!.version,
          ...shared,
          ...(virtual ? {} : { ...location, specialtyContextIds }),
        };

        const updated = await firstValueFrom(
          this.clinicsService.updateClinic(opClinicId!, patchPayload),
        );
        if (!isMutationCurrent() || updated.id !== opClinicId) {
          return;
        }
        this.applyServerClinicToForm(updated);
        if (this.embedded()) this.dirtyChange.emit(false);
        this.interaction.notifySuccess('Los datos del consultorio se guardaron correctamente.');
        await this.refreshCapabilitiesSilently(opGen, opOwner, opEditMode, opClinicId);
        if (this.embedded()) {
          this.saved.emit(updated);
        }
      } catch (error) {
        if (!isMutationCurrent()) {
          return;
        }
        const parsed = parseClinicHttpError(
          error,
          'No pudimos guardar el consultorio. Tus cambios en pantalla se conservaron.',
        );
        this.submitError.set(parsed.userMessage);
        if (Object.keys(parsed.fieldErrors).length > 0) {
          this.serverErrorSnapshot = { ...this.formModel() };
          this.serverFieldErrors.set(parsed.fieldErrors);
        }
        if (parsed.isVersionConflict) {
          this.versionConflict.set(true);
        }
        if (parsed.shouldRefreshCapabilities) {
          if (!parsed.isVersionConflict) {
            this.setCapabilities(invalidateCapabilitiesForError(this.capabilities(), parsed));
          }
          await this.refreshCapabilitiesSilently(opGen, opOwner, opEditMode, opClinicId);
        }
        if (parsed.isStateConflict && opClinicId) {
          await this.refreshClinicMetadataPreserveInputs(opClinicId, opGen, opOwner);
        }
      } finally {
        if (isMutationCurrent()) {
          this.isSubmitting.set(false);
        }
      }
    });

    if (!submitted && this.form().invalid()) {
      afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(
        'input[aria-invalid="true"]:not(:disabled):not([readonly]), select[aria-invalid="true"]:not(:disabled)',
      )?.focus(), { injector: this.injector });
    }
  }

  async changeStatus(targetStatus: ClinicStatus): Promise<void> {
    const current = this.clinic();
    if (!current || current.id !== this.clinicId() || !this.canTransition(targetStatus)) {
      return;
    }

    const opGen = this.contextGeneration;
    const opOwner = this.currentOwnerId();
    const opClinicId = current.id;
    const opMutationId = ++this.mutationOperationId;

    const isMutationCurrent = (): boolean =>
      this.isContextCurrent(opGen, opOwner, true, opClinicId) &&
      this.mutationOperationId === opMutationId &&
      this.clinic()?.id === opClinicId;

    this.isSubmitting.set(true);
    this.submitError.set(null);
    this.submitFeedback.set(null);

    try {
      const updated = await firstValueFrom(
        this.clinicsService.updateClinicStatus(opClinicId, {
          expectedVersion: current.version,
          status: targetStatus,
        }),
      );
      if (!isMutationCurrent() || updated.id !== opClinicId) {
        return;
      }
      this.clinic.set(structuredClone(updated));
      this.interaction.notifySuccess(
        `El estado se actualizó a ${formatClinicStatusLabel(updated.status)}.${preservedBookingsNotice(updated)}`,
      );
      await this.refreshCapabilitiesSilently(opGen, opOwner, true, opClinicId);
      if (this.embedded()) {
        this.statusChanged.emit(updated);
      }
    } catch (error) {
      if (!isMutationCurrent()) {
        return;
      }
      const parsed = parseClinicHttpError(
        error,
        'No pudimos actualizar el estado del consultorio.',
      );
      this.submitError.set(parsed.userMessage);
      if (parsed.isVersionConflict) {
        this.versionConflict.set(true);
      }
      if (parsed.shouldRefreshCapabilities) {
        if (!parsed.isVersionConflict) {
          this.setCapabilities(invalidateCapabilitiesForError(this.capabilities(), parsed));
        }
        await this.refreshCapabilitiesSilently(opGen, opOwner, true, opClinicId);
      }
      if (parsed.isStateConflict) {
        await this.refreshClinicMetadataPreserveInputs(opClinicId, opGen, opOwner);
      }
    } finally {
      if (isMutationCurrent()) {
        this.isSubmitting.set(false);
      }
    }
  }

  async resolveConflictKeepLocalEdits(): Promise<void> {
    const id = this.clinicId();
    if (!id || this.isLoading() || this.isSubmitting()) {
      return;
    }
    const opGen = this.contextGeneration;
    const opOwner = this.currentOwnerId();
    const opMutationId = ++this.mutationOperationId;

    const isOperationCurrent = (): boolean =>
      this.isContextCurrent(opGen, opOwner, true, id) &&
      this.mutationOperationId === opMutationId;

    this.isLoading.set(true);
    try {
      const [caps, latest] = await Promise.all([
        firstValueFrom(this.clinicsService.getCapabilities()),
        firstValueFrom(this.clinicsService.getClinic(id)),
      ]);
      if (!isOperationCurrent() || latest.id !== id) {
        return;
      }
      this.setCapabilities(caps);
      this.clinic.set(structuredClone(latest));
      this.versionConflict.set(false);
      this.submitError.set(null);
      this.submitFeedback.set(
        `Se cargó la versión ${latest.version} del servidor conservando tus cambios en pantalla. Revisalos y volvé a guardar.`,
      );
    } catch (error) {
      if (!isOperationCurrent()) {
        return;
      }
      this.setCapabilities(createUnavailableCapabilities(this.capabilities()));
      const parsed = parseClinicHttpError(
        error,
        'No pudimos recargar la última versión del consultorio.',
      );
      this.submitError.set(parsed.userMessage);
    } finally {
      if (isOperationCurrent()) {
        this.isLoading.set(false);
      }
    }
  }

  async resolveConflictUseServerValues(): Promise<void> {
    const id = this.clinicId();
    if (!id || this.isLoading() || this.isSubmitting()) {
      return;
    }
    this.versionConflict.set(false);
    this.submitError.set(null);
    await this.loadForEdit(id);
  }

  private async refreshCapabilitiesSilently(
    expectedGen: number,
    expectedOwner: string | null,
    expectedEditMode: boolean,
    expectedClinicId: string | null,
    retryAttempt = 0,
  ): Promise<void> {
    if (this.silentRenewalInFlight) return;
    this.silentRenewalInFlight = true;
    const previous = this.capabilities();
    try {
      const raw = await firstValueFrom(this.clinicsService.getCapabilities());
      if (!this.isContextCurrent(expectedGen, expectedOwner, expectedEditMode, expectedClinicId)) {
        return;
      }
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
        this.loadError.set(null);
        return;
      }
    } catch (error) {
      if (!this.isContextCurrent(expectedGen, expectedOwner, expectedEditMode, expectedClinicId)) {
        return;
      }
      if (isAuthOrDenialCapabilityError(error)) {
        const parsed = parseClinicHttpError(error, '');
        this.capabilityRetryCount = 0;
        this.setCapabilities(invalidateCapabilitiesForError(previous, parsed));
        return;
      }
    } finally {
      this.silentRenewalInFlight = false;
    }
    if (!this.isContextCurrent(expectedGen, expectedOwner, expectedEditMode, expectedClinicId)) {
      return;
    }
    const nextAttempt = retryAttempt + 1;
    this.capabilityRetryCount = nextAttempt;
    if (nextAttempt <= MAX_SILENT_CAPABILITY_RETRIES) {
      if (canKeepVerifiedGrace(previous, this.auth)) {
        const now = this.serverClock.now();
        if (!isCapabilityVerified(previous, now)) {
          this.capabilities.set(extendVerifiedGrace(previous, now));
        }
      }
      this.scheduleSilentRenewal(
        capabilityRetryDelayMs(nextAttempt),
        expectedGen,
        expectedOwner,
        expectedEditMode,
        expectedClinicId,
        nextAttempt,
      );
      return;
    }
    this.setCapabilities(createUnavailableCapabilities(previous), true);
  }

  private async refreshClinicMetadataPreserveInputs(
    id: string,
    expectedGen: number,
    expectedOwner: string | null,
  ): Promise<void> {
    try {
      const latest = await firstValueFrom(this.clinicsService.getClinic(id));
      if (!this.isContextCurrent(expectedGen, expectedOwner, true, id) || latest.id !== id) {
        return;
      }
      this.clinic.set(structuredClone(latest));
    } catch {
      // Preserve existing clinic snapshot if background metadata refresh fails
    }
  }
}
