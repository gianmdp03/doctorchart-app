import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { BrowserUiStorageService } from '../../core/services/browser-ui-storage.service';
import {
  DISCONNECTED_GOOGLE_MEET_STATUS,
  GoogleMeetService,
  GoogleMeetStatus,
} from '../../core/services/google-meet.service';
import { InteractionStatusService } from '../../core/services/interaction-status.service';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { Publication } from '../appointments/appointments.models';
import { AppointmentsService } from '../appointments/appointments.service';
import { Clinic, ClinicCapabilities, TeleconsultationSetting } from '../clinics/clinics.models';
import { ClinicsService } from '../clinics/clinics.service';
import { ClinicSchedule } from '../schedules/schedules.models';
import { SchedulesService } from '../schedules/schedules.service';
import { StaffAccess } from '../staff/staff.service';
import { TurnosOverviewComponent } from './turnos-overview.component';
import { TurnosReadinessBannerComponent } from './turnos-readiness-banner.component';
import {
  TurnosOperationalInput,
  evaluateTurnosReadiness,
  parseTurnosSetupProgress,
} from './turnos-setup.models';
import { TurnosSetupService } from './turnos-setup.service';
import {
  TurnosSetupWizardComponent,
  turnosSetupCanDeactivateGuard,
} from './turnos-setup-wizard.component';
import { sanitizeTurnosReturnUrl } from './turnos-nav.service';

const VERIFIED_CAPS: ClinicCapabilities = {
  entitlements: {
    status: 'VERIFIED',
    revision: 'rev-1',
    validUntil: new Date(Date.now() + 3_600_000).toISOString(),
    clinicManagement: true,
    max_clinics: 5,
  },
  usage: { counted: 1 },
  actions: {
    create: true,
    edit: true,
    activate: true,
    deactivate: true,
    archive: true,
    restore: true,
  },
  reason: null,
};

const IN_PERSON_CLINIC: Clinic = {
  id: '10',
  name: 'Consultorio Belgrano',
  modality: 'IN_PERSON',
  country: 'Argentina',
  province: 'CABA',
  city: 'Buenos Aires',
  address: 'Av. Cabildo 2150',
  timezone: 'America/Argentina/Buenos_Aires',
  status: 'ACTIVE',
  version: '1',
  specialtyContextIds: ['101'],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const VIRTUAL_CLINIC: Clinic = {
  ...IN_PERSON_CLINIC,
  id: '20',
  name: 'Teleconsulta',
  modality: 'TELECONSULTATION',
  address: '',
  country: '',
  province: '',
  city: '',
};

const VALID_SCHEDULE = (clinicId: string): ClinicSchedule => ({
  clinicId,
  version: '1',
  configured: true,
  slotMinutes: 30,
  minNoticeMinutes: 60,
  maxAdvanceDays: 30,
  weekly: [
    { weekday: 1, ranges: [{ start: '09:00', end: '12:00', specialtyContextId: '101', slotMinutes: 30 }] },
  ],
  exceptions: [],
});

const EMPTY_SCHEDULE = (clinicId: string): ClinicSchedule => ({
  clinicId,
  version: '0',
  configured: false,
  slotMinutes: null,
  minNoticeMinutes: 0,
  maxAdvanceDays: 30,
  weekly: [],
  exceptions: [],
});

const PUBLISHED_ONLINE: Publication = {
  version: '2',
  publicId: 'dra-gomez',
  name: 'Dra. Gómez',
  description: 'Atención clínica',
  published: true,
  specialtyContextIds: ['101'],
  clinics: [{ clinicId: '10', enabled: true, address: 'Av. Cabildo 2150' }],
  questions: [],
};

const GOOGLE_CONNECTED: GoogleMeetStatus = {
  configured: true,
  connected: true,
  status: 'ACTIVE',
  email: 'dra@gmail.com',
  needsReauth: false,
};

const GOOGLE_NEEDS_REAUTH: GoogleMeetStatus = {
  configured: true,
  connected: false,
  status: 'NEEDS_REAUTH',
  email: 'dra@gmail.com',
  needsReauth: true,
};

function baseInput(overrides: Partial<TurnosOperationalInput> = {}): TurnosOperationalInput {
  return {
    clinics: [],
    capabilities: VERIFIED_CAPS,
    teleconsultations: [],
    googleMeetStatus: DISCONNECTED_GOOGLE_MEET_STATUS,
    googleMeetLoaded: true,
    schedulesByClinic: new Map(),
    publication: null,
    secretaries: [],
    secretariesCanManage: true,
    readySpecialties: [{ id: '101', name: 'Pediatría' }],
    isBasicPlan: false,
    featureFlags: {
      calendarEnabled: true,
      schedulesEnabled: true,
      publicAppointmentsEnabled: true,
      staffEnabled: true,
    },
    progress: null,
    ...overrides,
  };
}

describe('evaluateTurnosReadiness domain scenarios', () => {
  it('detects a brand-new doctor with no clinics, no schedules, and no publication', () => {
    const result = evaluateTurnosReadiness(baseInput());
    expect(result.mode).toBe('first_time');
    expect(result.initialSetupCompleted).toBe(false);
    expect(result.canManageManualAgenda).toBe(false);
    expect(result.onlineBookingReadiness).toBe('not_configured');
    expect(result.recommendedResumeStep).toBe('modalities');
    expect(result.progressPercent).toBe(0);
  });

  it('guides a doctor with 1 active clinic and no schedules directly to schedules', () => {
    const result = evaluateTurnosReadiness(
      baseInput({
        clinics: [IN_PERSON_CLINIC],
        schedulesByClinic: new Map([['10', EMPTY_SCHEDULE('10')]]),
      }),
    );
    expect(result.mode).toBe('resume_partial');
    expect(result.hasOperationalModality).toBe(true);
    expect(result.hasConfiguredSchedule).toBe(false);
    expect(result.recommendedResumeStep).toBe('schedules');
    expect(result.initialSetupCompleted).toBe(false);
  });

  it('requires online booking publication before marking initial setup complete', () => {
    const result = evaluateTurnosReadiness(
      baseInput({
        clinics: [IN_PERSON_CLINIC],
        schedulesByClinic: new Map([['10', VALID_SCHEDULE('10')]]),
        publication: { ...PUBLISHED_ONLINE, version: '0', published: false },
      }),
    );
    expect(result.canManageManualAgenda).toBe(true);
    expect(result.onlineBookingReadiness).toBe('not_configured');
    expect(result.initialSetupCompleted).toBe(false);
    expect(result.recommendedResumeStep).toBe('publication');
  });

  it('respects a voluntarily paused publication and flags it truthfully without marking setup complete', () => {
    const result = evaluateTurnosReadiness(
      baseInput({
        clinics: [IN_PERSON_CLINIC],
        schedulesByClinic: new Map([['10', VALID_SCHEDULE('10')]]),
        publication: { ...PUBLISHED_ONLINE, version: '3', published: false },
      }),
    );
    expect(result.onlineBookingReadiness).toBe('paused_by_user');
    expect(result.initialSetupCompleted).toBe(false);
    expect(result.warnings.some(w => w.id === 'publication-paused')).toBe(true);
  });

  it('flags a published profile whose enabled clinic has no schedules as published_invalid', () => {
    const result = evaluateTurnosReadiness(
      baseInput({
        clinics: [IN_PERSON_CLINIC],
        schedulesByClinic: new Map([['10', EMPTY_SCHEDULE('10')]]),
        publication: PUBLISHED_ONLINE,
      }),
    );
    expect(result.onlineBookingReadiness).toBe('published_invalid');
    expect(result.initialSetupCompleted).toBe(false);
  });

  it('recognizes a doctor already configured before the wizard as reconfigure mode (100%) without penalizing optional steps', () => {
    const result = evaluateTurnosReadiness(
      baseInput({
        clinics: [IN_PERSON_CLINIC],
        schedulesByClinic: new Map([['10', VALID_SCHEDULE('10')]]),
        publication: PUBLISHED_ONLINE,
        progress: null,
      }),
    );
    expect(result.mode).toBe('reconfigure');
    expect(result.initialSetupCompleted).toBe(true);
    expect(result.progressPercent).toBe(100);
    expect(result.steps.find(s => s.key === 'teleconsultation')?.status).toBe('optional_unconfigured');
    expect(result.steps.find(s => s.key === 'secretaries')?.status).toBe('optional_unconfigured');
  });

  it('supports teleconsultation-only doctors without requiring any in-person clinic', () => {
    const tele: TeleconsultationSetting[] = [
      { specialtyContextId: '101', specialty: 'Pediatría', clinicId: '20', enabled: true },
    ];
    const pubTele: Publication = {
      ...PUBLISHED_ONLINE,
      clinics: [{ clinicId: '20', enabled: true, address: '' }],
    };
    const result = evaluateTurnosReadiness(
      baseInput({
        clinics: [VIRTUAL_CLINIC],
        teleconsultations: tele,
        googleMeetStatus: GOOGLE_CONNECTED,
        schedulesByClinic: new Map([['20', VALID_SCHEDULE('20')]]),
        publication: pubTele,
        progress: {
          lastStep: 'summary',
          visitedSteps: ['welcome', 'modalities', 'teleconsultation', 'schedules', 'publication', 'summary'],
          wantsInPerson: false,
          wantsTeleconsultation: true,
          skippedSteps: [],
          updatedAt: new Date().toISOString(),
        },
      }),
    );
    expect(result.hasInPersonOperational).toBe(false);
    expect(result.hasTeleconsultationOperational).toBe(true);
    expect(result.hasOperationalModality).toBe(true);
    expect(result.initialSetupCompleted).toBe(true);
  });

  it('blocks completion when teleconsultation is enabled but Google Meet needs reauthorization', () => {
    const tele: TeleconsultationSetting[] = [
      { specialtyContextId: '101', specialty: 'Pediatría', clinicId: '20', enabled: true },
    ];
    const result = evaluateTurnosReadiness(
      baseInput({
        clinics: [IN_PERSON_CLINIC, VIRTUAL_CLINIC],
        teleconsultations: tele,
        googleMeetStatus: GOOGLE_NEEDS_REAUTH,
        schedulesByClinic: new Map([
          ['10', VALID_SCHEDULE('10')],
          ['20', VALID_SCHEDULE('20')],
        ]),
        publication: PUBLISHED_ONLINE,
      }),
    );
    expect(result.teleconsultationNeedsGoogle).toBe(true);
    expect(result.initialSetupCompleted).toBe(false);
    expect(result.warnings.some(w => w.id === 'google-meet-missing')).toBe(true);
  });

  it('respects BASIC plan restrictions and never marks online booking as operational', () => {
    const result = evaluateTurnosReadiness(
      baseInput({
        clinics: [IN_PERSON_CLINIC],
        schedulesByClinic: new Map([['10', VALID_SCHEDULE('10')]]),
        isBasicPlan: true,
      }),
    );
    expect(result.onlineBookingAvailable).toBe(false);
    expect(result.onlineBookingReadiness).toBe('unavailable_in_plan');
    expect(result.canManageManualAgenda).toBe(false);
    expect(result.steps.find(s => s.key === 'publication')?.status).toBe('unavailable');
    expect(result.steps.find(s => s.key === 'teleconsultation')?.status).toBe('unavailable');
    expect(result.steps.find(s => s.key === 'secretaries')?.status).toBe('unavailable');
  });

  it('shows pending secretary invitations as informational without blocking setup completion', () => {
    const pendingSecretary: StaffAccess = {
      id: 's1',
      name: 'Camila',
      email: 'camila@ejemplo.com',
      phone: '',
      version: '1',
      active: true,
      activated: false,
      permissions: ['view'],
      clinicIds: ['10'],
    };
    const result = evaluateTurnosReadiness(
      baseInput({
        clinics: [IN_PERSON_CLINIC],
        schedulesByClinic: new Map([['10', VALID_SCHEDULE('10')]]),
        publication: PUBLISHED_ONLINE,
        secretaries: [pendingSecretary],
      }),
    );
    expect(result.initialSetupCompleted).toBe(true);
    expect(result.pendingSecretariesCount).toBe(1);
    expect(result.warnings.find(w => w.id === 'pending-secretaries')?.severity).toBe('info');
  });

  it('sanitizes /scheduling/setup return URLs and safely ignores malformed local progress JSON', () => {
    expect(sanitizeTurnosReturnUrl('/scheduling/setup?step=teleconsultation')).toBe(
      '/scheduling/setup?step=teleconsultation',
    );
    expect(parseTurnosSetupProgress('{broken')).toBeNull();
    expect(parseTurnosSetupProgress(JSON.stringify({ lastStep: 'schedules', visitedSteps: ['welcome', 'invalid'] }))).toMatchObject({
      lastStep: 'schedules',
      visitedSteps: ['welcome'],
    });
  });
});

describe('TurnosSetupWizardComponent & TurnosReadinessBannerComponent', () => {
  function setupModule(options: {
    clinics?: Clinic[];
    capabilities?: ClinicCapabilities;
    publication?: Publication;
    schedule?: ClinicSchedule;
    secretaries?: StaffAccess[];
    planTier?: 'BASIC' | 'PRO' | 'UNLIMITED';
    queryParams?: Record<string, string>;
    routeData?: Record<string, unknown>;
    initialStorageProgress?: string;
  }) {
    const clinics = options.clinics ?? [];
    const publication = options.publication ?? {
      version: '0',
      name: '',
      description: '',
      published: false,
      specialtyContextIds: [],
      clinics: [],
      questions: [],
    };
    const createClinic = vi.fn();
    const updateClinic = vi.fn();
    const updateClinicStatus = vi.fn((id: string, req: { status: Clinic['status'] }) => {
      const target = clinics.find(c => c.id === id) ?? IN_PERSON_CLINIC;
      return of({ ...target, status: req.status, version: String(Number(target.version) + 1) });
    });
    const savePublication = vi.fn();
    const setTeleconsultation = vi.fn();
    const storageMap = new Map<string, string>();
    if (options.initialStorageProgress) {
      storageMap.set('doc-1:ws-101', options.initialStorageProgress);
    }
    const queryParamMap = convertToParamMap(options.queryParams ?? {});

    TestBed.configureTestingModule({
      imports: [TurnosSetupWizardComponent, TurnosReadinessBannerComponent, TurnosOverviewComponent],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap, data: options.routeData ?? {} },
            queryParamMap: of(queryParamMap),
            paramMap: of(convertToParamMap({})),
          },
        },
        {
          provide: AuthService,
          useValue: {
            currentUser: signal({ id: 'doc-1', user_metadata: { full_name: 'Dra. Gómez' } }),
            doctorchartPlanTier: signal(options.planTier ?? 'PRO'),
          },
        },
        {
          provide: WorkspaceStore,
          useValue: {
            contexts: signal([{ id: 101, ready: true, specialty: { name: 'Pediatría' } }]),
            loadContexts: async () => [{ id: 101, ready: true, specialty: { name: 'Pediatría' } }],
            clinicsEnabled: signal(true),
          },
        },
        {
          provide: ClinicsService,
          useValue: {
            getCapabilities: () => of(options.capabilities ?? VERIFIED_CAPS),
            listClinics: () => of({ items: clinics, page: 0, size: 100, totalElements: clinics.length }),
            getClinic: (id: string) => of(clinics.find(c => c.id === id) ?? IN_PERSON_CLINIC),
            listTeleconsultations: () => of([]),
            createClinic,
            updateClinic,
            updateClinicStatus,
            setTeleconsultation,
          },
        },
        {
          provide: SchedulesService,
          useValue: {
            get: (id: string) => of(options.schedule ?? EMPTY_SCHEDULE(id)),
          },
        },
        {
          provide: AppointmentsService,
          useValue: {
            publication: () => of(publication),
            savePublication,
            profile: () => of({ id: 'dra-gomez', name: 'Dra. Gómez', clinics: [], form: { version: '1', questions: [] } }),
          },
        },
        {
          provide: GoogleMeetService,
          useValue: {
            getStatus: () => of(GOOGLE_CONNECTED),
            startOAuth: vi.fn(),
            disconnect: vi.fn(),
          },
        },
        {
          provide: InteractionStatusService,
          useValue: { notifySuccess: vi.fn() },
        },
        {
          provide: BrowserUiStorageService,
          useValue: {
            readTurnosSetupProgress: (o: string, w: string) => storageMap.get(`${o}:${w}`) ?? null,
            writeTurnosSetupProgress: (o: string, w: string, v: string | null) => {
              if (v === null) storageMap.delete(`${o}:${w}`);
              else storageMap.set(`${o}:${w}`, v);
              return true;
            },
            readGoogleOAuthReturn: () => null,
            writeGoogleOAuthReturn: vi.fn(() => true),
            readScheduleDraft: () => null,
            writeScheduleDraft: () => true,
          },
        },
      ],
    });

    return { createClinic, updateClinic, updateClinicStatus, savePublication, setTeleconsultation };
  }

  it('navigates across steps in reconfiguration mode without triggering any backend mutation', async () => {
    const spies = setupModule({
      clinics: [IN_PERSON_CLINIC],
      schedule: VALID_SCHEDULE('10'),
      publication: PUBLISHED_ONLINE,
    });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(TurnosSetupWizardComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.initialStepResolved()).toBe(true));
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.readiness().mode).toBe('reconfigure');
    expect(comp.currentStep()).toBe('welcome');

    comp.goToStep('modalities');
    comp.goToStep('teleconsultation');
    comp.goToStep('weekly-review');
    comp.goToStep('summary');
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="wizard-completion-success"]')).not.toBeNull();
    expect(spies.createClinic).not.toHaveBeenCalled();
    expect(spies.updateClinic).not.toHaveBeenCalled();
    expect(spies.savePublication).not.toHaveBeenCalled();
    expect(spies.setTeleconsultation).not.toHaveBeenCalled();
  });

  it('shows incomplete state truthfully on Summary when online booking is not published yet', async () => {
    setupModule({
      clinics: [IN_PERSON_CLINIC],
      schedule: VALID_SCHEDULE('10'),
      publication: { ...PUBLISHED_ONLINE, version: '0', published: false },
      queryParams: { step: 'summary' },
    });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(TurnosSetupWizardComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.initialStepResolved()).toBe(true));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="wizard-completion-incomplete"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="wizard-completion-success"]')).toBeNull();
    expect(el.textContent).toContain('todavía no publicaste tus reservas online');
  });

  it('surfaces OAuth cancelled outcome on teleconsultation step and protects unsaved changes on route leave', async () => {
    setupModule({
      clinics: [IN_PERSON_CLINIC],
      schedule: VALID_SCHEDULE('10'),
      queryParams: { step: 'teleconsultation', google: 'cancelled' },
    });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(TurnosSetupWizardComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.initialStepResolved()).toBe(true));
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.currentStep()).toBe('teleconsultation');
    expect(comp.googleOAuthNotice()?.tone).toBe('warning');

    // Clean state allows deactivation without confirmation
    expect(turnosSetupCanDeactivateGuard(comp, {} as never, { url: '/scheduling/setup?step=teleconsultation' } as never, { url: '/calendar' } as never)).toBe(true);

    // Same-route query param change never triggers route deactivation modal
    comp.goToStep('publication');
    comp.publicationDirty.set(true);
    expect(
      turnosSetupCanDeactivateGuard(
        comp,
        {} as never,
        { url: '/scheduling/setup?step=publication' } as never,
        { url: '/scheduling/setup?step=teleconsultation' } as never,
      ),
    ).toBe(true);

    // Leaving to another route while dirty opens the single centered modal (no window.confirm)
    const confirmSpy = vi.spyOn(window, 'confirm');
    const leavePromise = turnosSetupCanDeactivateGuard(
      comp,
      {} as never,
      { url: '/scheduling/setup?step=publication' } as never,
      { url: '/calendar' } as never,
    ) as Promise<boolean>;
    fixture.detectChanges();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[data-testid="unsaved-step-modal"]')).not.toBeNull();
    (fixture.nativeElement.querySelector('[data-testid="unsaved-modal-stay"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(await leavePromise).toBe(false);
    confirmSpy.mockRestore();

    // Switching steps while dirty opens the centered unsaved-changes modal
    comp.goToStep('summary');
    fixture.detectChanges();
    const modal = fixture.nativeElement.querySelector('[data-testid="unsaved-step-modal"]');
    expect(modal).not.toBeNull();
    expect(comp.currentStep()).toBe('publication');

    // Staying closes the modal and preserves the current step
    (fixture.nativeElement.querySelector('[data-testid="unsaved-modal-stay"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="unsaved-step-modal"]')).toBeNull();
    expect(comp.currentStep()).toBe('publication');

    // Discarding proceeds to the requested step and clears dirty state
    comp.goToStep('summary');
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('[data-testid="unsaved-modal-discard"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(comp.currentStep()).toBe('summary'));
    fixture.detectChanges();
    expect(comp.publicationDirty()).toBe(false);
  });

  it('shows TurnosReadinessBanner when setup is incomplete and hides it once configured', async () => {
    setupModule({
      clinics: [IN_PERSON_CLINIC],
      schedule: VALID_SCHEDULE('10'),
      publication: { ...PUBLISHED_ONLINE, version: '0', published: false },
    });
    await TestBed.compileComponents();

    const bannerFixture = TestBed.createComponent(TurnosReadinessBannerComponent);
    bannerFixture.componentRef.setInput('context', 'calendar');
    bannerFixture.detectChanges();
    await vi.waitFor(() => expect(TestBed.inject(TurnosSetupService).loaded()).toBe(true));
    bannerFixture.detectChanges();

    expect(bannerFixture.nativeElement.querySelector('[data-testid="turnos-readiness-partial_publication"]')).not.toBeNull();

    // Once published, banner disappears cleanly
    TestBed.inject(TurnosSetupService).applyPublicationUpdate(PUBLISHED_ONLINE);
    bannerFixture.detectChanges();
    expect(bannerFixture.nativeElement.querySelector('[data-testid="readiness-setup-cta"]')).toBeNull();
  });

  it('supports ARCHIVED clinics and deep-link returnTo in Configurar turnos', async () => {
    const archivedClinic: Clinic = { ...IN_PERSON_CLINIC, id: '12', name: 'Sede Norte', status: 'ARCHIVED' };
    const spies = setupModule({
      clinics: [IN_PERSON_CLINIC, archivedClinic],
      schedule: VALID_SCHEDULE('10'),
      publication: PUBLISHED_ONLINE,
      queryParams: {
        step: 'modalities',
        editClinic: '10',
        returnTo: '/scheduling/overview?tab=clinics',
      },
    });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(TurnosSetupWizardComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.initialStepResolved()).toBe(true));
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.currentStep()).toBe('modalities');
    expect(comp.editingClinicId()).toBe('10');
    expect(comp.returnDestination()).toEqual({
      url: '/scheduling/overview?tab=clinics',
      label: 'Panel de turnos',
    });
    expect(fixture.nativeElement.querySelector('[data-testid="wizard-exit-btn"]')?.textContent).toContain(
      'Volver a Panel de turnos',
    );

    // Close inline editor and verify ARCHIVED clinic filter + restore action
    comp.closeClinicEditor();
    comp.clinicStatusFilter.set('ARCHIVED');
    fixture.detectChanges();
    expect(comp.filteredInPersonClinics().map(c => c.id)).toEqual(['12']);
    await comp.changeClinicStatus(archivedClinic, 'INACTIVE');
    expect(spies.updateClinicStatus).toHaveBeenCalledWith('12', {
      expectedVersion: archivedClinic.version,
      status: 'INACTIVE',
    });
  });

  it('renders Panel de turnos as a read-only hub with direct public link actions and wizard CTAs', async () => {
    const secretary: StaffAccess = {
      id: 'sec-1',
      name: 'Camila Benítez',
      email: 'camila@ejemplo.com',
      phone: '+5491145678901',
      version: '1',
      active: true,
      activated: true,
      permissions: ['view', 'create'],
      clinicIds: ['10'],
    };
    setupModule({
      clinics: [IN_PERSON_CLINIC],
      schedule: VALID_SCHEDULE('10'),
      publication: PUBLISHED_ONLINE,
      queryParams: { tab: 'publication' },
    });
    await TestBed.compileComponents();

    const setup = TestBed.inject(TurnosSetupService);
    const fixture = TestBed.createComponent(TurnosOverviewComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(setup.loaded()).toBe(true));
    setup.applySecretariesUpdate([secretary]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Panel de turnos');
    expect(el.querySelector('[data-testid="overview-publication-status"]')?.textContent).toContain(
      'Reservas activas',
    );
    expect(el.querySelector('[data-testid="overview-copy-public-link"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="overview-view-as-patient"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="overview-primary-setup-cta"]')?.getAttribute('href')).toContain(
      '/scheduling/setup?step=publication',
    );

    // Switch to Clinics tab -> strictly read-only, links to wizard
    fixture.componentInstance.selectTab('clinics');
    fixture.detectChanges();
    expect(el.textContent).toContain('Consultorio Belgrano');
    expect(el.querySelector('[data-testid="overview-primary-setup-cta"]')?.getAttribute('href')).toContain(
      '/scheduling/setup?step=modalities',
    );
    expect(el.querySelector('form')).toBeNull();

    // Switch to Secretaries tab -> 100% read-only (no invite/edit/revoke buttons)
    fixture.componentInstance.selectTab('secretaries');
    fixture.detectChanges();
    expect(el.textContent).toContain('Camila Benítez');
    expect(el.textContent).toContain('Cuenta activada');
    expect(el.textContent).not.toContain('Invitar a Secretaría');
    expect(el.textContent).not.toContain('Revocar acceso');
    expect(el.querySelector('[data-testid="overview-primary-setup-cta"]')?.getAttribute('href')).toContain(
      '/scheduling/setup?step=secretaries',
    );
  });

  it('shows plan upgrade notices in Panel de turnos for BASIC plan users', async () => {
    setupModule({
      clinics: [IN_PERSON_CLINIC],
      planTier: 'BASIC',
      queryParams: { tab: 'publication' },
    });
    await TestBed.compileComponents();

    const setup = TestBed.inject(TurnosSetupService);
    const fixture = TestBed.createComponent(TurnosOverviewComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(setup.loaded()).toBe(true));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Reservas online no incluidas en tu plan actual');
    fixture.componentInstance.selectTab('secretaries');
    fixture.detectChanges();
    expect(el.textContent).toContain('Acceso de secretaría no incluido en tu plan actual');
  });

  it('treats max_clinics = -1 as unlimited quota without showing an over-quota warning', async () => {
    setupModule({
      clinics: [IN_PERSON_CLINIC],
      capabilities: {
        ...VERIFIED_CAPS,
        entitlements: { ...VERIFIED_CAPS.entitlements, max_clinics: -1 },
        usage: { counted: 1 },
      },
      queryParams: { tab: 'clinics' },
    });
    await TestBed.compileComponents();

    const setup = TestBed.inject(TurnosSetupService);
    const fixture = TestBed.createComponent(TurnosOverviewComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(setup.loaded()).toBe(true));
    fixture.detectChanges();

    expect(fixture.componentInstance.quotaExceeded()).toBe(false);
    expect(fixture.componentInstance.clinicQuotaLabel()).toBe('1 consultorio en cupo (sin límite)');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('1 consultorio en cupo (sin límite)');
    expect(el.textContent).not.toContain('Superaste el cupo');
    expect(el.textContent).not.toContain('1 de -1');
  });

  it('starts on welcome instead of summary for an empty account even with stale localStorage progress', async () => {
    setupModule({
      clinics: [],
      initialStorageProgress: JSON.stringify({
        lastStep: 'summary',
        visitedSteps: ['welcome', 'modalities', 'schedules', 'summary'],
        wantsInPerson: true,
        wantsTeleconsultation: false,
        skippedSteps: [],
        updatedAt: new Date().toISOString(),
      }),
    });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(TurnosSetupWizardComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.initialStepResolved()).toBe(true));
    fixture.detectChanges();

    expect(fixture.componentInstance.readiness().mode).toBe('first_time');
    expect(fixture.componentInstance.currentStep()).toBe('welcome');
  });

  it('skips teleconsultation step on Next when user stays in-person only, and goes to teleconsultation when selected', async () => {
    setupModule({
      clinics: [IN_PERSON_CLINIC],
      schedule: VALID_SCHEDULE('10'),
      queryParams: { step: 'modalities' },
    });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(TurnosSetupWizardComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.initialStepResolved()).toBe(true));
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    expect(comp.wantsTeleconsultation()).toBe(false);
    expect(fixture.nativeElement.querySelector('[data-testid="wizard-next-btn"]')?.textContent).toContain(
      'Continuar a Horarios',
    );

    await comp.goNext();
    fixture.detectChanges();
    expect(comp.currentStep()).toBe('schedules');

    // Going back to modalities and enabling teleconsultation routes Next to teleconsultation
    comp.goToStep('modalities');
    comp.toggleTeleconsultationModality(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-testid="wizard-next-btn"]')?.textContent).toContain(
      'Continuar a Teleconsultas',
    );

    await comp.goNext();
    fixture.detectChanges();
    expect(comp.currentStep()).toBe('teleconsultation');
    expect(fixture.nativeElement.textContent).toContain('Ya seleccionaste teleconsulta en el paso anterior');
  });

  it('publishes and advances in a single click when clicking Next on the mandatory publication step', async () => {
    const spies = setupModule({
      clinics: [IN_PERSON_CLINIC],
      schedule: VALID_SCHEDULE('10'),
      publication: {
        version: '0',
        name: 'Dra. Gómez',
        description: '',
        published: false,
        specialtyContextIds: ['101'],
        clinics: [{ clinicId: '10', enabled: true, address: 'Av. Cabildo 1200' }],
        questions: [],
      },
      queryParams: { step: 'publication' },
    });
    spies.savePublication.mockImplementation((payload: Publication) =>
      of({ ...payload, version: '1', publicId: 'dra-gomez', published: true }),
    );
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(TurnosSetupWizardComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.initialStepResolved()).toBe(true));
    await vi.waitFor(() =>
      expect(fixture.nativeElement.querySelector('[data-testid="wizard-next-btn"]')?.textContent).toContain(
        'Publicar y continuar',
      ),
    );

    await fixture.componentInstance.goNext();
    fixture.detectChanges();

    expect(spies.savePublication).toHaveBeenCalledOnce();
    expect(spies.savePublication.mock.calls[0][0].published).toBe(true);
    expect(fixture.componentInstance.currentStep()).toBe('secretaries');
  });

  it('protects unsaved schedule changes when switching agendas in step 4 using only the centered modal', async () => {
    const teleClinic: Clinic = {
      ...IN_PERSON_CLINIC,
      id: '20',
      name: 'Teleconsulta',
      modality: 'TELECONSULTATION',
    };
    setupModule({
      clinics: [IN_PERSON_CLINIC, teleClinic],
      schedule: VALID_SCHEDULE('10'),
      queryParams: { step: 'schedules' },
    });
    await TestBed.compileComponents();

    const fixture = TestBed.createComponent(TurnosSetupWizardComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.initialStepResolved()).toBe(true));
    fixture.detectChanges();

    const comp = fixture.componentInstance;
    const confirmSpy = vi.spyOn(window, 'confirm');
    comp.scheduleDirty.set(true);
    comp.selectAgendaForSchedule({
      key: 'tele:20:101',
      clinicId: '20',
      specialtyContextId: '101',
      name: 'Teleconsulta · Pediatría',
      modality: 'TELECONSULTATION',
      active: true,
      hasSchedule: false,
      daysCount: 0,
      blockCount: 0,
      needsGoogleMeet: false,
      status: 'missing_hours',
    });
    fixture.detectChanges();

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[data-testid="unsaved-step-modal"]')).not.toBeNull();
    expect(comp.selectedScheduleClinicId()).toBe('10');

    (fixture.nativeElement.querySelector('[data-testid="unsaved-modal-discard"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(comp.selectedScheduleClinicId()).toBe('20'));
    expect(comp.scheduleDirty()).toBe(false);
    confirmSpy.mockRestore();
  });

  it('proactively renews setup capabilities before a 60s lease expires', async () => {
    vi.useFakeTimers();
    try {
      const baseMs = Date.parse('2030-01-07T10:00:00Z');
      vi.setSystemTime(baseMs);
      const makeCaps = () => ({
        ...VERIFIED_CAPS,
        serverNow: new Date(Date.now()).toISOString(),
        entitlements: {
          ...VERIFIED_CAPS.entitlements,
          validUntil: new Date(Date.now() + 60_000).toISOString(),
        },
      });
      const getCapabilities = vi.fn(() => of(makeCaps()));
      setupModule({
        clinics: [IN_PERSON_CLINIC],
        capabilities: makeCaps(),
      });
      TestBed.overrideProvider(ClinicsService, {
        useValue: {
          listClinics: () => of({ items: [IN_PERSON_CLINIC], page: 0, size: 100, totalElements: 1 }),
          getCapabilities,
          listTeleconsultations: () => of([]),
          setTeleconsultation: vi.fn(),
        },
      });
      await TestBed.compileComponents();

      const setup = TestBed.inject(TurnosSetupService);
      await setup.load(true);
      expect(getCapabilities).toHaveBeenCalledTimes(1);

      // Advance past 60s: proactive renewal at 45s should have refreshed validUntil.
      await vi.advanceTimersByTimeAsync(65_000);
      expect(getCapabilities.mock.calls.length).toBeGreaterThanOrEqual(2);
      const validUntil = Date.parse(setup.capabilities()?.entitlements.validUntil ?? '');
      expect(validUntil).toBeGreaterThan(Date.now());
    } finally {
      vi.useRealTimers();
    }
  });
});
