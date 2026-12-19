import { InteractionStatusService } from '../../core/services/interaction-status.service';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, ParamMap, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { MOCK_CAPABILITIES_BY_SCENARIO, MOCK_CLINIC_ERRORS, MockClinicsBackend } from './clinics.mocks';
import { Clinic } from './clinics.models';
import { CLINICS_TRANSPORT, ClinicsService } from './clinics.service';
import { ClinicFormPageComponent } from './clinic-form-page.component';

describe('ClinicFormPageComponent', () => {
  let fixture: ComponentFixture<ClinicFormPageComponent>;
  let component: ClinicFormPageComponent;
  let mockBackend: MockClinicsBackend;
  let paramMap$: BehaviorSubject<ParamMap>;
  const currentUser = signal<{ id: string } | null>({ id: 'doctor-1' });

  beforeEach(async () => {
    currentUser.set({ id: 'doctor-1' });
    mockBackend = new MockClinicsBackend('VERIFIED');
    paramMap$ = new BehaviorSubject<ParamMap>(convertToParamMap({}));

    await TestBed.configureTestingModule({
      imports: [ClinicFormPageComponent],
      providers: [
        provideRouter([]),
        ClinicsService,
        { provide: WorkspaceStore, useValue: { loadContexts: async () => [{id: 101, ready: true, specialty: {name: 'Medicina General'}}] } },
        { provide: CLINICS_TRANSPORT, useValue: mockBackend },
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: paramMap$.asObservable(),
          },
        },
        {
          provide: AuthService,
          useValue: {
            currentUser,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ClinicFormPageComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    vi.useRealTimers();
  });

  it.each([false, true])('automatically renews permissions without losing form data (edit: %s)', async (edit) => {
    if (edit) {
      paramMap$.next(convertToParamMap({ id: '103' }));
      await fixture.whenStable();
    }
    vi.useFakeTimers();
    const expiring = structuredClone(MOCK_CAPABILITIES_BY_SCENARIO.VERIFIED);
    expiring.entitlements.validUntil = new Date(Date.now() + 1000).toISOString();
    const capsSpy = vi.spyOn(mockBackend, 'getCapabilities').mockReturnValueOnce(of(expiring));
    await component.retryCapabilities();
    component.formModel.update(m => ({ ...m, name: 'Consultorio en borrador', address: 'Calle 200' }));
    const before = { ...component.formModel() };
    const specialties = [...component.selectedSpecialtyIds()];
    const renewal = new Subject<typeof expiring>();
    capsSpy.mockReturnValueOnce(renewal);
    const calls = capsSpy.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1005);
    expect(capsSpy).toHaveBeenCalledTimes(calls + 1);
    expect(component.isReadOnly()).toBe(false);
    const renewed = structuredClone(expiring);
    renewed.entitlements.validUntil = new Date(Date.now() + 1000).toISOString();
    renewal.next(renewed);renewal.complete();
    await Promise.resolve();
    expect(component.isReadOnly()).toBe(false);
    expect(component.formModel()).toEqual(before);
    expect(component.selectedSpecialtyIds()).toEqual(specialties);
    await vi.advanceTimersByTimeAsync(1005);
    expect(capsSpy).toHaveBeenCalledTimes(calls + 2);
    expect(component.isReadOnly()).toBe(false);
    expect(component.formModel()).toEqual(before);
  });

  it('keeps form editable during transient renewal failures and blocks immediately on explicit denial', async () => {
    vi.useFakeTimers();
    const expiring = structuredClone(MOCK_CAPABILITIES_BY_SCENARIO.VERIFIED);
    expiring.entitlements.validUntil = new Date(Date.now() + 1000).toISOString();
    const capsSpy = vi.spyOn(mockBackend, 'getCapabilities').mockReturnValueOnce(of(expiring));
    await component.retryCapabilities();
    component.formModel.update(m => ({ ...m, name: 'Borrador conservado' }));
    const before = { ...component.formModel() };
    capsSpy.mockReturnValueOnce(throwError(() => MOCK_CLINIC_ERRORS.entitlementsUnavailable()));
    const createSpy = vi.spyOn(mockBackend, 'createClinic');
    await vi.advanceTimersByTimeAsync(1005);
    expect(capsSpy).toHaveBeenCalledTimes(2);
    expect(component.isReadOnly()).toBe(false);
    expect(component.formModel()).toEqual(before);
    // Explicit 403 denial must lock the form immediately while preserving inputs.
    capsSpy.mockReturnValueOnce(throwError(() => MOCK_CLINIC_ERRORS.managementDisabled()));
    await vi.advanceTimersByTimeAsync(1005);
    expect(component.isReadOnly()).toBe(true);
    expect(component.formModel()).toEqual(before);
    await component.submit();
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('validates required fields and IANA timezone in create mode before calling backend', async () => {
    const createSpy = vi.spyOn(mockBackend, 'createClinic');
    component.formModel.update(m => ({
      ...m,
      name: '   ',
      country: 'Argentina',
      province: 'CABA',
      city: 'Buenos Aires',
      address: 'Av. Cabildo 100',
      timezone: 'GMT-3',
    }));

    await component.submit();
    fixture.detectChanges();

    expect(createSpy).not.toHaveBeenCalled();
    expect(component.isFieldInvalid('name')).toBe(true);
    expect(component.isFieldInvalid('timezone')).toBe(true);

    const nameInput = fixture.nativeElement.querySelector('#clinic-name') as HTMLInputElement;
    expect(nameInput.getAttribute('aria-invalid')).toBe('true');
    expect(fixture.nativeElement.querySelector('#clinic-timezone')).toBeNull();
    expect(fixture.nativeElement.querySelector('#clinic-timezone-error')?.textContent).toContain(
      'horario local del consultorio',
    );
  });

  it('creates a clinic and navigates to /clinics when form is valid and create is allowed', async () => {
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    component.formModel.set({
      name: '  Consultorio Caballito ',
      country: ' Argentina ',
      province: ' Ciudad Autónoma de Buenos Aires ',
      city: ' Buenos Aires ',
      address: ' Av. Rivadavia 5100 ',
      timezone: 'America/Argentina/Buenos_Aires',
    });

    await component.submit();
    fixture.detectChanges();

    expect(navSpy).toHaveBeenCalledWith(['/clinics']);
    expect(TestBed.inject(InteractionStatusService).success()).toBe('El consultorio se creó correctamente.');
    const created = mockBackend
      .snapshotClinics()
      .find((item) => item.name === 'Consultorio Caballito');
    expect(created).toBeDefined();
    expect(created?.status).toBe('ACTIVE');
    expect(created?.version).toBe('0');
  });

  it('maps 400 INVALID_REQUEST field errors onto controls while preserving user input', async () => {
    vi.spyOn(mockBackend, 'createClinic').mockReturnValueOnce(
      throwError(() =>
        MOCK_CLINIC_ERRORS.invalidRequest([
          { path: 'timezone', code: 'INVALID_TIMEZONE' },
          { path: 'address', code: 'TOO_LONG' },
        ]),
      ),
    );

    component.formModel.set({
      name: 'Consultorio Norte',
      country: 'Argentina',
      province: 'Buenos Aires',
      city: 'Olivos',
      address: 'Av. Maipú 2500',
      timezone: 'America/Argentina/Buenos_Aires',
    });

    await component.submit();
    fixture.detectChanges();

    expect(component.form.name().value()).toBe('Consultorio Norte');
    expect(component.isFieldInvalid('timezone')).toBe(true);
    expect(component.isFieldInvalid('address')).toBe(true);
    expect(fixture.nativeElement.querySelector('#clinic-address-error')?.textContent).toContain(
      '255',
    );
  });

  it('sends syntactically reasonable timezones unmodified to Go and displays INVALID_TIMEZONE while preserving all form inputs on backend rejection', async () => {
    const createSpy = vi.spyOn(mockBackend, 'createClinic');

    component.formModel.set({
      name: 'Consultorio Palermo',
      country: 'Argentina',
      province: 'CABA',
      city: 'Buenos Aires',
      address: 'Av. Santa Fe 3200',
      timezone: 'Asia/KOLKata',
    });

    await component.submit();
    fixture.detectChanges();

    // Exact string written by the doctor was sent without alias conversion or casing rewrite
    expect(createSpy).toHaveBeenCalledWith({
      name: 'Consultorio Palermo',
      country: 'Argentina',
      province: 'CABA',
      city: 'Buenos Aires',
      address: 'Av. Santa Fe 3200',
      timezone: 'Asia/KOLKata',
      specialtyContextIds: ['101'],
    });

    // Authoritative backend rejection is displayed on the timezone field and all inputs are preserved
    expect(component.isFieldInvalid('timezone')).toBe(true);
    expect(fixture.nativeElement.querySelector('#clinic-timezone')).toBeNull();
    expect(fixture.nativeElement.querySelector('#clinic-timezone-error')?.textContent).toContain(
      'horario local del consultorio',
    );
    expect(component.formModel()).toEqual({
      name: 'Consultorio Palermo',
      country: 'Argentina',
      province: 'CABA',
      city: 'Buenos Aires',
      address: 'Av. Santa Fe 3200',
      timezone: 'Asia/KOLKata',
    });
  });

  it('loads an archived clinic as read-only and unlocks editing once restored to INACTIVE', async () => {
    paramMap$.next(convertToParamMap({ id: '101' }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.isEditMode()).toBe(true);
    expect(component.isArchived()).toBe(true);
    expect(component.isReadOnly()).toBe(true);
    expect(
      fixture.nativeElement.querySelector('[data-testid="archived-readonly-banner"]'),
    ).toBeTruthy();

    // Restore archived clinic ('101') to INACTIVE
    await component.changeStatus('INACTIVE');
    fixture.detectChanges();

    expect(component.clinic()?.status).toBe('INACTIVE');
    expect(component.isArchived()).toBe(false);
    expect(component.isReadOnly()).toBe(false);
  });

  it('preserves user edits on 409 VERSION_CONFLICT and allows adopting latest server version', async () => {
    paramMap$.next(convertToParamMap({ id: '103' }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.clinic()?.version).toBe('1');

    // Simulate concurrent modification on the backend (version becomes '2')
    await mockBackend
      .updateClinic('103', {
        expectedVersion: '1',
        address: 'Av. Cabildo 2150 Piso 9 (Servidor)',
      })
      .toPromise();

    // User edits name locally while still holding version '1'
    component.formModel.update(m => ({
      ...m,
      name: 'Consultorio Belgrano Editado por Médico',
    }));

    await component.submit();
    fixture.detectChanges();

    expect(component.versionConflict()).toBe(true);
    // User input MUST be preserved!
    expect(component.form.name().value()).toBe('Consultorio Belgrano Editado por Médico');
    expect(
      fixture.nativeElement.querySelector('[data-testid="version-conflict-banner"]'),
    ).toBeTruthy();

    // Resolve conflict keeping local edits and adopting server version '2'
    await component.resolveConflictKeepLocalEdits();
    fixture.detectChanges();

    expect(component.versionConflict()).toBe(false);
    expect(component.clinic()?.version).toBe('2');
    expect(component.form.name().value()).toBe('Consultorio Belgrano Editado por Médico');

    // Saving now succeeds and advances version to '3'
    await component.submit();
    fixture.detectChanges();
    expect(component.clinic()?.version).toBe('3');
    expect(component.clinic()?.name).toBe('Consultorio Belgrano Editado por Médico');
  });

  it('handles invalid id parameter and 404 CLINIC_NOT_FOUND cleanly', async () => {
    paramMap$.next(convertToParamMap({ id: 'invalid-id' }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.clinic()).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="form-load-error"]')?.textContent,
    ).toContain('formato válido');

    paramMap$.next(convertToParamMap({ id: '999999' }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.clinic()).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="form-load-error"]')?.textContent,
    ).toContain('Consultorio no encontrado');
  });

  it('ignores late HTTP responses from clinic 101 after switching to clinic 102', async () => {
    // Make clinic 101 ACTIVE so it can be edited
    const initial = mockBackend.snapshotClinics().map((c) =>
      c.id === '101' ? { ...c, status: 'ACTIVE' as const, version: '3' } : c,
    );
    mockBackend.setClinics(initial);

    await component.loadForEdit('101');
    fixture.detectChanges();
    expect(component.clinicId()).toBe('101');
    expect(component.clinic()?.id).toBe('101');

    const deferredPatch101$ = new Subject<Clinic>();
    vi.spyOn(mockBackend, 'updateClinic').mockImplementationOnce(() =>
      deferredPatch101$.asObservable(),
    );

    component.formModel.update(m => ({ ...m, name: 'Anexo San Isidro Modificado Tardío' }));
    const submit101Promise = component.submit();

    // Switch to clinic 102 while PATCH 101 is still in flight
    await component.loadForEdit('102');
    fixture.detectChanges();
    expect(component.clinicId()).toBe('102');
    expect(component.clinic()?.id).toBe('102');
    expect(component.form.name().value()).toBe('Centro Médico Recoleta');
    expect(component.isSubmitting()).toBe(false);

    // Late resolution of clinic 101 PATCH must be ignored completely
    deferredPatch101$.next({
      ...initial.find((c) => c.id === '101')!,
      name: 'Anexo San Isidro Modificado Tardío',
      version: '4',
    });
    deferredPatch101$.complete();
    await submit101Promise;
    fixture.detectChanges();

    expect(component.clinicId()).toBe('102');
    expect(component.clinic()?.id).toBe('102');
    expect(component.clinic()?.name).toBe('Centro Médico Recoleta');
    expect(component.form.name().value()).toBe('Centro Médico Recoleta');
    expect(component.submitFeedback()).toBeNull();
  });

  it('invalidates stale commercial capabilities after 503 mutation failure and failed revalidation, and enforces validUntil expiry', async () => {
    paramMap$.next(convertToParamMap({ id: '103' }));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.capabilities()?.actions.edit).toBe(true);
    expect(component.isReadOnly()).toBe(false);

    vi.spyOn(mockBackend, 'updateClinic').mockReturnValueOnce(
      throwError(() => MOCK_CLINIC_ERRORS.entitlementsUnavailable()),
    );
    vi.spyOn(mockBackend, 'getCapabilities').mockReturnValueOnce(
      throwError(() => MOCK_CLINIC_ERRORS.entitlementsUnavailable()),
    );

    component.formModel.update(m => ({ ...m, name: 'Consultorio Belgrano Intento 503' }));
    await component.submit();
    fixture.detectChanges();

    expect(component.capabilities()?.entitlements.status).toBe('UNAVAILABLE');
    expect(component.capabilities()?.actions.edit).toBe(false);
    expect(component.isAllowedByCapabilities()).toBe(false);
    expect(component.isReadOnly()).toBe(true);
    expect(component.form.name().value()).toBe('Consultorio Belgrano Intento 503');
    expect(
      fixture.nativeElement.querySelector('[data-testid="form-retry-capabilities-btn"]'),
    ).toBeTruthy();

    // Now test validUntil expiration under controlled clock
    const expiringCaps = structuredClone(MOCK_CAPABILITIES_BY_SCENARIO.VERIFIED);
    expiringCaps.entitlements.validUntil = '2026-10-29T12:00:00Z';
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-10-29T11:59:00Z'));
    try {
      vi.spyOn(mockBackend, 'getCapabilities').mockReturnValueOnce(
        new BehaviorSubject(expiringCaps).asObservable(),
      );
      await component.retryCapabilities();
      fixture.detectChanges();
      expect(component.isAllowedByCapabilities()).toBe(true);
      expect(component.isReadOnly()).toBe(false);

      // Advance clock past validUntil
      nowSpy.mockReturnValue(Date.parse('2026-10-29T12:00:01Z'));
      expect(component.isAllowedByCapabilities()).toBe(false);
      expect(component.isReadOnly()).toBe(true);
      expect(component.capabilityBanner()?.showRetryButton).toBe(true);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('retries capability verification without losing user-entered form data', async () => {
    mockBackend.setScenario('UNAVAILABLE');
    await component.loadCapabilitiesOnly();
    fixture.detectChanges();

    expect(component.isReadOnly()).toBe(true);
    const retryBtn = fixture.nativeElement.querySelector(
      '[data-testid="form-retry-capabilities-btn"]',
    ) as HTMLButtonElement;
    expect(retryBtn).toBeTruthy();

    // User enters data into the form controls (or already had unsaved edits)
    component.formModel.update(m => ({
      ...m,
      name: 'Consultorio Núñez Borrador Preservado',
      city: 'Buenos Aires',
      address: 'Av. Cabildo 3800',
    }));

    // Backend recovers to VERIFIED
    mockBackend.setScenario('VERIFIED');
    retryBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.capabilities()?.entitlements.status).toBe('VERIFIED');
    expect(component.isReadOnly()).toBe(false);
    expect(component.form.name().value()).toBe('Consultorio Núñez Borrador Preservado');
    expect(component.form.address().value()).toBe('Av. Cabildo 3800');
  });
});
