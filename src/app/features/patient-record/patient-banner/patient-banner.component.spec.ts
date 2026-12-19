import { createClinicalHistoryCategory } from '../../../core/models/wizard-definition.model';
import { clinicalFormFixture } from '../../../core/models/clinical-form.fixture';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PatientBannerComponent } from './patient-banner.component';
import { ActivePatientService } from '../../../core/services/active-patient.service';
import { WorkspaceStore } from '../../../core/services/workspace.store';
import {
  PatientRecordActionId,
  PATIENT_RECORD_ACTION_IDS,
} from '../../../core/models/specialty-experience.model';
import { Router } from '@angular/router';
import { PatientDetailDTO } from '../../../core/models/patient.model';
import { signal } from '@angular/core';

describe('PatientBannerComponent', () => {
  let component: PatientBannerComponent;
  let fixture: ComponentFixture<PatientBannerComponent>;
  let activePatientServiceMock: any;
  const configuredActions = signal<PatientRecordActionId[]>([]);
  const growthEnabled = signal(true);
  const growthTab = signal(true);
  let routerSpy: { navigate: ReturnType<typeof vi.fn> };

  const mockPatient: PatientDetailDTO = {
    ...clinicalFormFixture(),
    id: 10492,
    fullName: 'Mateo Rossi',
    birthDate: '2024-05-10',
    gender: 'MALE',
    nationalId: '50123456',
    insuranceInfo: {
      providerName: 'OSDE',
      planName: '310',
      affiliateNumber: '12345678901',
    },
    allergies: ['Penicilina'],
    chronicConditions: ['Asma bronquial'],
    personalHistory: {
      allergies: ['Penicilina', 'Ibuprofeno'],
      chronicOrPreviousDiseases: ['Asma bronquial'],
    },
  };

  beforeEach(async () => {
    activePatientServiceMock = {
      activePatient: signal(mockPatient),
    };
    configuredActions.set([...PATIENT_RECORD_ACTION_IDS]);
    growthEnabled.set(true);
    growthTab.set(true);
    routerSpy = {
      navigate: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [PatientBannerComponent],
      providers: [
        { provide: ActivePatientService, useValue: activePatientServiceMock },
        {
          provide: WorkspaceStore,
          useValue: {
            patientRecordActions: configuredActions,
            hasRecordAction: (id: PatientRecordActionId) => configuredActions().includes(id),
            hasRecordTab: () => growthTab(),
            isModuleActive: () => growthEnabled(),
          },
        },
        { provide: Router, useValue: routerSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PatientBannerComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('patient', mockPatient);
    fixture.detectChanges();
  });

  it('shows allergies and health problems entered in pediatric intake under the patient name', () => {
    const category = createClinicalHistoryCategory();
    fixture.componentRef.setInput('patient', {
      ...mockPatient,
      formDefinitionSnapshot: { categories: [category] },
      formValues: {
        sys_allergyStatus: 'PRESENT', sys_allergies: 'Chocolate\nPicadura de abeja',
        sys_conditionStatus: 'PRESENT', sys_conditions: 'Afección de ejemplo',
      },
    });
    fixture.detectChanges();
    const alerts = fixture.nativeElement.querySelector('.banner-safety-block').textContent;
    expect(alerts).toContain('Chocolate');
    expect(alerts).toContain('Picadura de abeja');
    expect(alerts).toContain('Afección de ejemplo');
  });

  it('preserves pediatric action labels and order in primary button group and excludes redundant menu', () => {
    expect(
      [...fixture.nativeElement.querySelectorAll('.banner-actions-block > button')].map((el: any) =>
        el.textContent.trim(),
      ),
    ).toEqual(['Editar datos', 'Nueva historia clínica']);
    expect(fixture.nativeElement.querySelector('.more-menu-container')).toBeNull();
    expect(fixture.nativeElement.querySelector('.btn-more-options')).toBeNull();
    expect(fixture.nativeElement.querySelector('.dropdown-actions-menu')).toBeNull();
  });
  it('composes selection and order from the configured action IDs', () => {
    configuredActions.set(['PRINT_DOCUMENT', 'NEW_ENCOUNTER', 'EDIT_PATIENT']);
    fixture.detectChanges();
    expect(
      [...fixture.nativeElement.querySelectorAll('.banner-actions-block > button')].map((el: any) =>
        el.textContent.trim(),
      ),
    ).toEqual(['Nueva historia clínica', 'Editar datos']);
  });
  it('removes all buttons and blocks handlers when actions are cleared', () => {
    const edit = vi.spyOn(component.editPatient, 'emit'),
      create = vi.spyOn(component.newEncounter, 'emit'),
      curves = vi.spyOn(component.viewCurves, 'emit');
    configuredActions.set([]);
    fixture.detectChanges();
    component.onEditPatient();
    component.onNewEncounter();
    component.goToCurves();
    expect(fixture.nativeElement.querySelector('.banner-actions-block').children).toHaveLength(0);
    for (const spy of [edit, create, curves]) expect(spy).not.toHaveBeenCalled();
    expect(routerSpy.navigate).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('.patient-fullname').textContent).toContain(
      mockPatient.fullName,
    );
  });
  it('requires growth tab, personal switch and child context for the growth shortcut', () => {
    configuredActions.set(['VIEW_GROWTH']);
    for (const change of [
      () => growthTab.set(false),
      () => {
        growthTab.set(true);
        growthEnabled.set(false);
      },
      () => {
        growthEnabled.set(true);
        fixture.componentRef.setInput('patient', { ...mockPatient, birthDate: '1980-05-10' });
      },
    ]) {
      change();
      fixture.detectChanges();
      component.goToCurves();
      expect(routerSpy.navigate).not.toHaveBeenCalled();
    }
    fixture.componentRef.setInput('patient', mockPatient);
    fixture.detectChanges();
    component.goToCurves();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/patients', mockPatient.id], { queryParams: { tab: 'growth' } });
  });
  it('should create the patient banner', () => {
    expect(component).toBeTruthy();
  });

  it('should compute initials, nationalId and sexLabel', () => {
    expect(component.initials()).toBe('MR');
    expect(component.nationalId()).toBe('50123456');
    expect(component.sexLabel()).toBe('Masculino');
  });

  it('should compute insurance info correctly', () => {
    const cov = component.coverageInfo();
    expect(cov.isParticular).toBe(false);
    expect(cov.label).toBe('OSDE 310');
    expect(cov.affiliate).toBe('12345678901');
    expect(fixture.nativeElement.querySelector('.coverage-affiliate')?.textContent).toContain('Afiliado: 12345678901');
  });

  it('shows affiliate number even when provider is omitted or Particular', () => {
    fixture.componentRef.setInput('patient', {
      ...mockPatient,
      insuranceInfo: { providerName: null, affiliateNumber: ' 00998877 ' },
    });
    fixture.detectChanges();
    const cov = component.coverageInfo();
    expect(cov.isParticular).toBe(true);
    expect(cov.affiliate).toBe('00998877');
    expect(fixture.nativeElement.querySelector('.coverage-chip.particular')?.textContent).toContain('Afiliado: 00998877');
  });

  it('should deduplicate allergies and chronic conditions', () => {
    expect(component.allergyList()).toEqual(['Penicilina', 'Ibuprofeno']);
    expect(component.chronicConditionList()).toEqual(['Asma bronquial']);
  });

  it('should emit viewCurves event', () => {
    const curvesSpy = vi.spyOn(component.viewCurves, 'emit');
    component.viewCurves.subscribe(() => undefined);

    component.goToCurves();
    expect(curvesSpy).toHaveBeenCalled();
  });

  it('opens the patient growth tab when viewCurves has no listeners', () => {
    const unobservedFixture = TestBed.createComponent(PatientBannerComponent);
    unobservedFixture.componentRef.setInput('patient', mockPatient);
    unobservedFixture.detectChanges();

    unobservedFixture.componentInstance.goToCurves();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/patients', mockPatient.id], { queryParams: { tab: 'growth' } });
  });

  it('shows preterm gestational age badge when premature under 2 years old while keeping chronological age', () => {
    const today = new Date();
    const birth = new Date(today.getFullYear(), today.getMonth() - 3, today.getDate());
    const yyyy = birth.getFullYear();
    const mm = String(birth.getMonth() + 1).padStart(2, '0');
    const dd = String(birth.getDate()).padStart(2, '0');
    const pretermPatient: PatientDetailDTO = {
      ...mockPatient,
      birthDate: `${yyyy}-${mm}-${dd}`,
      personalHistory: {
        ...mockPatient.personalHistory,
        perinatalInfo: { gestationalAgeWeeks: 32, gestationalAgeDays: 0 },
      },
    };
    activePatientServiceMock.activePatient.set(pretermPatient);
    fixture.componentRef.setInput('patient', pretermPatient);
    fixture.detectChanges();

    const badge = fixture.nativeElement.querySelector('[data-testid="preterm-banner-badge"]');
    expect(badge?.textContent).toContain('Prematuro · EG 32 sem · Edad corregida:');
    expect(fixture.nativeElement.textContent).toContain('Edad: 3 meses');
  });
});
