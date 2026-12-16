import { InteractionStatusService } from '../../core/services/interaction-status.service';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { ClinicalContextService } from '../../core/services/clinical-context.service';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { MOCK_CLINIC_ERRORS, MockClinicsBackend } from './clinics.mocks';
import { CLINICS_TRANSPORT, ClinicsService } from './clinics.service';
import { ClinicsPageComponent } from './clinics-page.component';
import { ClinicCapabilities } from './clinics.models';

describe('ClinicsPageComponent', () => {
  let fixture: ComponentFixture<ClinicsPageComponent>;
  let component: ClinicsPageComponent;
  let mockBackend: MockClinicsBackend;
  const currentUser = signal<{ id: string } | null>({ id: 'doctor-1' });

  beforeEach(async () => {
    currentUser.set({ id: 'doctor-1' });
    mockBackend = new MockClinicsBackend('VERIFIED');

    await TestBed.configureTestingModule({
      imports: [ClinicsPageComponent],
      providers: [
        provideRouter([]),
        ClinicsService,
        { provide: WorkspaceStore, useValue: { contexts: () => [
          {id: 301, specialty: {name: 'Medicina General'}},
          {id: 302, specialty: {name: 'Pediatría'}},
        ] } },
        { provide: CLINICS_TRANSPORT, useValue: mockBackend },
        {
          provide: AuthService,
          useValue: {
            currentUser,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ClinicsPageComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('automatically renews expired permissions without losing the list or selected filter', async () => {
    vi.useFakeTimers();
    try {
      const expiring = structuredClone(component.capabilities()!);
      expiring.entitlements.validUntil = new Date(Date.now() + 1000).toISOString();
      const caps = vi.spyOn(mockBackend, 'getCapabilities').mockReturnValueOnce(of(expiring));
      await component.reloadAll();
      component.selectStatusFilter('INACTIVE');
      const listed = component.clinics();
      await vi.advanceTimersByTimeAsync(1005);
      expect(caps).toHaveBeenCalledTimes(2);
      expect(component.capabilities()?.entitlements.status).toBe('VERIFIED');
      expect(component.statusFilter()).toBe('INACTIVE');
      expect(component.clinics()).toEqual(listed);
    } finally {
      fixture.destroy();
      vi.useRealTimers();
    }
  });

  it('keeps active permissions usable while silently retrying transient renewal failures and preserves clinics', async () => {
    vi.useFakeTimers();
    try {
      const expiring = structuredClone(component.capabilities()!);
      expiring.entitlements.validUntil = new Date(Date.now() + 1000).toISOString();
      const caps = vi.spyOn(mockBackend, 'getCapabilities').mockReturnValueOnce(of(expiring));
      await component.reloadAll();
      const listed = component.clinics();
      caps.mockReturnValue(throwError(() => MOCK_CLINIC_ERRORS.entitlementsUnavailable()));
      await vi.advanceTimersByTimeAsync(1005);
      expect(caps).toHaveBeenCalledTimes(2);
      expect(component.canCreate()).toBe(true);
      expect(component.capabilityBanner()).toBeNull();
      await vi.advanceTimersByTimeAsync(1000);
      expect(caps).toHaveBeenCalledTimes(3);
      expect(component.canCreate()).toBe(true);
      expect(component.capabilityBanner()).toBeNull();
      expect(component.clinics()).toEqual(listed);
      // Explicit denial (403) must still revoke immediately with zero grace.
      caps.mockReturnValueOnce(throwError(() => MOCK_CLINIC_ERRORS.managementDisabled()));
      await vi.advanceTimersByTimeAsync(2000);
      expect(component.capabilities()?.entitlements.status).toBe('DENIED');
      expect(component.canCreate()).toBe(false);
    } finally {
      fixture.destroy();
      vi.useRealTimers();
    }
  });

  it('renews before expiration and retries a transient Billing failure without flashing a banner', async () => {
    vi.useFakeTimers();
    try {
      const expiring = structuredClone(component.capabilities()!);
      expiring.entitlements.validUntil = new Date(Date.now() + 20_000).toISOString();
      const renewed = structuredClone(expiring);
      renewed.entitlements.validUntil = new Date(Date.now() + 70_000).toISOString();
      const response = new Subject<ClinicCapabilities>();
      const caps = vi.spyOn(mockBackend, 'getCapabilities')
        .mockReturnValueOnce(of(expiring))
        .mockReturnValueOnce(throwError(() => MOCK_CLINIC_ERRORS.entitlementsUnavailable()))
        .mockReturnValueOnce(response);
      await component.reloadAll();
      await vi.advanceTimersByTimeAsync(15_005);
      expect(caps).toHaveBeenCalledTimes(2);
      expect(component.canCreate()).toBe(true);
      expect(component.capabilityBanner()).toBeNull();
      await vi.advanceTimersByTimeAsync(1000);
      expect(caps).toHaveBeenCalledTimes(3);
      expect(component.canCreate()).toBe(true);
      response.next(renewed);
      await Promise.resolve();
      expect(component.capabilities()?.entitlements.validUntil).toBe(renewed.entitlements.validUntil);
      expect(component.capabilityBanner()).toBeNull();
    } finally {
      fixture.destroy();
      vi.useRealTimers();
    }
  });

  it('keeps changes usable during a slow background renewal and applies the refreshed lease seamlessly', async () => {
    vi.useFakeTimers();
    try {
      const expiring = structuredClone(component.capabilities()!);
      expiring.entitlements.validUntil = new Date(Date.now() + 20_000).toISOString();
      const response = new Subject<ClinicCapabilities>();
      vi.spyOn(mockBackend, 'getCapabilities')
        .mockReturnValueOnce(of(expiring))
        .mockReturnValueOnce(response);
      await component.reloadAll();
      await vi.advanceTimersByTimeAsync(19_999);
      expect(component.canCreate()).toBe(true);
      await vi.advanceTimersByTimeAsync(6);
      expect(component.canCreate()).toBe(true);
      expect(component.capabilityBanner()).toBeNull();
      const renewed = structuredClone(expiring);
      renewed.entitlements.validUntil = new Date(Date.now() + 60_000).toISOString();
      response.next(renewed);
      await Promise.resolve();
      expect(component.canCreate()).toBe(true);
      expect(component.capabilityBanner()).toBeNull();
    } finally {
      fixture.destroy();
      vi.useRealTimers();
    }
  });
  it('renders the clinics list with Argentine dates and quota summary when VERIFIED', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('2 de 3 consultorios utilizados (activos + inactivos)');
    expect(el.textContent).toContain('Consultorio Belgrano');
    expect(el.textContent).toContain('Centro Médico Recoleta');
    expect(el.textContent).toContain('Anexo San Isidro (Histórico)');
    expect(el.textContent).toContain('18/04/2026');

    const createBtn = el.querySelector('[data-testid="create-clinic-btn"]') as HTMLButtonElement;
    expect(createBtn.disabled).toBe(false);
  });

  it('filters clinics by status and resets page to 0', async () => {
    component.selectStatusFilter('INACTIVE');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.clinics()).toHaveLength(1);
    expect(component.clinics()[0].id).toBe('102');
    expect(component.clinics()[0].status).toBe('INACTIVE');
  });

  it('keeps teleconsultation independent of the physical clinic filter and toggles only the selected specialty', async () => {
    const [clinic] = component.clinics();
    const physical = Array.from({ length: 100 }, (_, index) => ({
      ...clinic, id: String(index + 1), status: 'ACTIVE' as const,
      specialtyContextIds: index === 0 ? ['301'] : ['302'],
    }));
    const virtual = { ...physical[0], id: '101', name: 'Agenda virtual', modality: 'TELECONSULTATION' as const };
    const general = { specialtyContextId: '301', specialty: 'Medicina General', clinicId: '101', enabled: true };
    const pediatrics = { specialtyContextId: '302', specialty: 'Pediatría', clinicId: '101', enabled: false };
    vi.spyOn(mockBackend, 'listTeleconsultations').mockReturnValue(of([general, pediatrics]));
    const update = vi.spyOn(mockBackend, 'setTeleconsultation').mockReturnValue(of({ ...general, enabled: false }));
    vi.spyOn(mockBackend, 'listClinics').mockImplementation(query => of({
      items: query?.page === 0 ? physical : [virtual],
      totalElements: 101,
      page: query?.page ?? 0,
      size: 100,
    }));
    const scope = TestBed.inject(ClinicalContextService);
    scope.bind(301);
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(component.totalElements()).toBe(1));
    component.selectStatusFilter('ARCHIVED');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const section = el.querySelector('.teleconsultation');
    expect(section?.textContent).toContain('Medicina General');
    expect(section?.textContent).not.toContain('Agenda virtual');
    expect(section?.querySelector('a.btn-row')?.getAttribute('href')).toContain('/clinics/101/schedule?specialtyContextId=301');
    await component.toggleTeleconsultation(general);
    expect(update).toHaveBeenCalledWith('301', false);
    expect(component.teleconsultations()).toEqual([{ ...general, enabled: false }, pediatrics]);
    expect(component.clinics()).toHaveLength(0);
    expect(el.textContent).not.toContain('Versión');
    component.selectStatusFilter('ALL');
    scope.bind(302);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await vi.waitFor(() => {
      expect(component.isLoading()).toBe(false);
      expect(component.totalElements()).toBe(99);
    });
    fixture.detectChanges();
    expect(section?.textContent).toContain('Pediatría');
    expect(section?.querySelector('select')).toBeNull();
  });

  it('renders empty state when no clinics exist', async () => {
    mockBackend.setScenario('EMPTY');
    await component.reloadAll();
    fixture.detectChanges();

    const empty = fixture.nativeElement.querySelector('[data-testid="empty-clinics-state"]');
    expect(empty).toBeTruthy();
    expect(empty.textContent).toContain('Todavía no registraste consultorios');
  });

  it('handles ZERO_QUOTA, LIMIT_REACHED, OVER_QUOTA_DOWNGRADE, UNLIMITED, DENIED, and UNAVAILABLE capabilities', async () => {
    const el = fixture.nativeElement as HTMLElement;
    const createBtn = () =>
      el.querySelector('[data-testid="create-clinic-btn"]') as HTMLButtonElement;

    // 1. ZERO_QUOTA
    mockBackend.setScenario('ZERO_QUOTA');
    await component.reloadAll();
    fixture.detectChanges();
    expect(createBtn().disabled).toBe(true);
    expect(el.querySelector('[data-testid="capability-banner"]')?.textContent).toContain(
      'cupo de 0 consultorios',
    );

    // 2. LIMIT_REACHED (2 of 2 used; 1 ARCHIVED)
    mockBackend.setScenario('LIMIT_REACHED');
    await component.reloadAll();
    fixture.detectChanges();
    expect(createBtn().disabled).toBe(true);
    const restoreBtnLimit = el.querySelector('[data-testid="restore-btn-101"]') as HTMLButtonElement;
    expect(restoreBtnLimit.disabled).toBe(true);
    const deactivateBtnLimit = el.querySelector(
      '[data-testid="deactivate-btn-103"]',
    ) as HTMLButtonElement;
    expect(deactivateBtnLimit.disabled).toBe(false);

    // 3. OVER_QUOTA_DOWNGRADE (2 counted vs max 1)
    mockBackend.setScenario('OVER_QUOTA_DOWNGRADE');
    await component.reloadAll();
    fixture.detectChanges();
    expect(createBtn().disabled).toBe(true);
    expect(el.querySelector('[data-testid="capability-banner"]')?.textContent).toContain(
      'Superaste el cupo de tu plan actual (2 de 1 consultorios)',
    );
    const activateBtnDowngrade = el.querySelector(
      '[data-testid="activate-btn-102"]',
    ) as HTMLButtonElement;
    expect(activateBtnDowngrade.disabled).toBe(true);
    expect(el.querySelector('[data-testid="archive-btn-103"]')).toBeNull();
    const archiveBtnDowngrade = el.querySelector(
      '[data-testid="archive-btn-102"]',
    ) as HTMLButtonElement;
    expect(archiveBtnDowngrade.disabled).toBe(false);

    // 4. UNLIMITED (-1)
    mockBackend.setScenario('UNLIMITED');
    await component.reloadAll();
    fixture.detectChanges();
    expect(createBtn().disabled).toBe(false);
    expect(el.textContent).toContain('Sin tope numérico');
    expect(el.querySelector('[data-testid="capability-banner"]')).toBeNull();

    // 5. DENIED
    mockBackend.setScenario('DENIED');
    await component.reloadAll();
    fixture.detectChanges();
    expect(createBtn().disabled).toBe(true);
    expect(el.querySelector('[data-testid="capability-banner"]')?.textContent).toContain(
      'Administración de consultorios deshabilitada en tu plan',
    );
    expect(
      (el.querySelector('[data-testid="deactivate-btn-103"]') as HTMLButtonElement).disabled,
    ).toBe(true);

    // 6. UNAVAILABLE (503 fail-closed)
    mockBackend.setScenario('UNAVAILABLE');
    await component.reloadAll();
    fixture.detectChanges();
    expect(createBtn().disabled).toBe(true);
    expect(el.querySelector('[data-testid="capability-banner"]')?.textContent).toContain(
      'Verificación comercial temporalmente no disponible',
    );
  });

  it('transitions clinic status and updates quota usage', async () => {
    const activeClinic = component.clinics().find((c) => c.id === '103')!;
    await component.changeStatus(activeClinic, 'ARCHIVED');
    fixture.detectChanges();

    const updated = component.clinics().find((c) => c.id === '103')!;
    expect(updated.status).toBe('ARCHIVED');
    expect(updated.version).toBe('2');
    // Archiving frees 1 counted slot (from 2 down to 1)
    expect(component.capabilities()?.usage.counted).toBe(1);
    expect(TestBed.inject(InteractionStatusService).success()).toContain('Desactivado');
  });

  it('surfaces error and refreshes capabilities when status change fails with 409', async () => {
    const spy = vi
      .spyOn(mockBackend, 'updateClinicStatus')
      .mockReturnValueOnce(throwError(() => MOCK_CLINIC_ERRORS.limitReached()));

    const archivedClinic = component.clinics().find((c) => c.id === '101')!;
    await component.changeStatus(archivedClinic, 'INACTIVE');
    fixture.detectChanges();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(
      fixture.nativeElement.querySelector('[data-testid="action-error-alert"]')?.textContent,
    ).toContain('límite de consultorios');
    expect(component.clinics().find((c) => c.id === '101')?.status).toBe('ARCHIVED');
  });

  it('invalidates stale VERIFIED capabilities when status change fails with 503 and subsequent getCapabilities refresh fails', async () => {
    expect(component.canCreate()).toBe(true);
    const activeClinic = component.clinics().find((c) => c.id === '103')!;
    expect(component.canEdit(activeClinic)).toBe(true);

    vi.spyOn(mockBackend, 'updateClinicStatus').mockReturnValueOnce(
      throwError(() => MOCK_CLINIC_ERRORS.entitlementsUnavailable()),
    );
    vi.spyOn(mockBackend, 'getCapabilities').mockReturnValueOnce(
      throwError(() => MOCK_CLINIC_ERRORS.entitlementsUnavailable()),
    );

    await component.changeStatus(activeClinic, 'INACTIVE');
    fixture.detectChanges();

    expect(component.capabilities()?.entitlements.status).toBe('UNAVAILABLE');
    expect(component.canCreate()).toBe(false);
    expect(component.canEdit(activeClinic)).toBe(false);
    expect(component.canTransition(activeClinic, 'INACTIVE')).toBe(false);
    expect(component.capabilityBanner()?.showRetryButton).toBe(true);
  });

  it('keeps capabilities VERIFIED when client clock is ahead of server clock by 10 minutes', async () => {
    vi.useFakeTimers();
    const serverNowMs = Date.parse('2026-12-16T13:00:00Z');
    const skewedClientNowMs = serverNowMs + 10 * 60_000;
    vi.setSystemTime(new Date(skewedClientNowMs));

    const skewedCaps = {
      serverNow: new Date(serverNowMs).toISOString(),
      entitlements: {
        status: 'VERIFIED' as const,
        revision: 'rev-skew-ahead',
        validUntil: new Date(serverNowMs + 55_000).toISOString(),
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

    vi.spyOn(mockBackend, 'getCapabilities').mockReturnValue(of(skewedCaps));

    await component.reloadAll();
    fixture.detectChanges();

    expect(component.capabilities()?.entitlements.status).toBe('VERIFIED');
    expect(component.canCreate()).toBe(true);
    expect(component.capabilityBanner()).toBeNull();
    vi.useRealTimers();
  });

  it('schedules proactive renewal using server time when client clock is 2 hours behind', async () => {
    vi.useFakeTimers();
    const serverNowMs = Date.parse('2026-12-16T13:00:00Z');
    const behindClientNowMs = serverNowMs - 2 * 60 * 60_000;
    vi.setSystemTime(new Date(behindClientNowMs));

    const firstCaps = {
      serverNow: new Date(serverNowMs).toISOString(),
      entitlements: {
        status: 'VERIFIED' as const,
        revision: 'rev-skew-behind-1',
        validUntil: new Date(serverNowMs + 50_000).toISOString(),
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
    const renewedCaps = {
      ...firstCaps,
      serverNow: new Date(serverNowMs + 38_000).toISOString(),
      entitlements: {
        ...firstCaps.entitlements,
        revision: 'rev-skew-behind-2',
        validUntil: new Date(serverNowMs + 95_000).toISOString(),
      },
    };

    const getCapsSpy = vi
      .spyOn(mockBackend, 'getCapabilities')
      .mockReturnValueOnce(of(firstCaps))
      .mockReturnValueOnce(of(renewedCaps));

    await component.reloadAll();
    expect(getCapsSpy).toHaveBeenCalledTimes(1);

    // Lead is min(15s, 25% of 50s = 12.5s) -> renewal fires at ~37.5s, NOT 2 hours later.
    await vi.advanceTimersByTimeAsync(38_000);
    expect(getCapsSpy).toHaveBeenCalledTimes(2);
    expect(component.capabilities()?.entitlements.revision).toBe('rev-skew-behind-2');
    vi.useRealTimers();
  });
});
