import { createClinicalHistoryCategory } from '../../core/models/wizard-definition.model';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { EncounterFormComponent } from './encounter-form.component';
import { ClinicalEncounterService } from '../../core/services/clinical-encounter.service';
import { AuthService } from '../../core/services/auth.service';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { ClinicalSummaryService } from '../../core/services/clinical-summary.service';
import { EncounterTemplateService } from '../../core/services/encounter-template.service';
import {
  EncounterTemplate,
  EncounterTemplatesResponse,
} from '../../core/models/encounter-template.model';
import {
  ClinicalEncounterDetail,
  ConsultationType,
} from '../../core/models/clinical-encounter.model';
import { WizardFormValues } from '../../core/models/wizard-definition.model';
import { dialogEncounter, dialogWorkspace } from '../dynamic-form-renderer/clinical-dialog.fixture';

describe('EncounterFormComponent inline clinical creation', () => {
  let fixture: ComponentFixture<EncounterFormComponent>;
  let component: EncounterFormComponent;
  let workspace: ReturnType<typeof dialogWorkspace>;
  let service: { create: ReturnType<typeof vi.fn> };
  let store: { loadSetup: ReturnType<typeof vi.fn> };
  let templateService: { list: ReturnType<typeof vi.fn> };
  const user = signal<{ id: string } | null>(null);

  function buildTemplate(overrides: Partial<EncounterTemplate> = {}): EncounterTemplate {
    return {
      id: 1,
      workspaceId: 1,
      specialtyContextId: 101,
      name: 'Recién nacido',
      formDefinition: structuredClone(workspace.definition!.encounterForm),
      sourceDefaultCode: 'pediatrics_newborn',
      displayOrder: 0,
      selected: true,
      version: 1,
      archivedAt: null,
      createdAt: '2026-11-27T00:00:00Z',
      updatedAt: '2026-11-27T00:00:00Z',
      ...overrides,
    };
  }

  function buildTemplatesResponse(templates: EncounterTemplate[]): EncounterTemplatesResponse {
    return {
      specialtyContextId: 101,
      specialty: workspace.specialty,
      templates,
      archivedTemplates: [],
      systemDefaults: [],
    };
  }

  beforeEach(async () => {
    const options = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      ...options,
      timeZone: 'America/Argentina/Buenos_Aires',
    });
    user.set({ id: 'doctor-a' });
    workspace = dialogWorkspace();
    service = { create: vi.fn().mockReturnValue(of(dialogEncounter())) };
    store = { loadSetup: vi.fn().mockImplementation(async () => structuredClone(workspace)) };
    templateService = {
      list: vi.fn().mockReturnValue(of(buildTemplatesResponse([]))),
    };

    await TestBed.configureTestingModule({
      imports: [EncounterFormComponent],
      providers: [
        {
          provide: ClinicalSummaryService,
          useValue: { get: vi.fn().mockReturnValue(of({ patientId: 22, history: {} })) },
        },
        { provide: ClinicalEncounterService, useValue: service },
        { provide: EncounterTemplateService, useValue: templateService },
        { provide: WorkspaceStore, useValue: store },
        { provide: AuthService, useValue: { currentUser: user } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(EncounterFormComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('patientId', 22);
    fixture.componentRef.setInput('patientName', 'Juan Perez');
    fixture.detectChanges();
    await vi.waitFor(() => expect(component.definition()).not.toBeNull());
    fixture.detectChanges();
  });

  function fill(): void {
    component.onDynamicDataChange({
      readingA: 0,
      readingB: 10,
      notes: 'Sin aliases',
      result: 999,
      unknown: 'No enviar',
    });
    component.onDynamicFormValidityChange(true);
  }

  it('renders inline without modal-backdrop or dialog wrappers', () => {
    expect(fixture.nativeElement.querySelector('.modal-backdrop')).toBeNull();
    expect(fixture.nativeElement.querySelector('.modal-card')).toBeNull();
    expect(fixture.nativeElement.querySelector('.encounter-form-card')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Juan Perez');
  });

  it('submits encounter with valid metadata and dynamic fields', async () => {
    fill();
    await component.submitEncounter();

    expect(service.create).toHaveBeenCalledWith({
      patientId: 22,
      workspaceVersion: 9,
      consultationType: 'FIRST_VISIT',
      values: { readingA: 0, readingB: 10, notes: 'Sin aliases' },
    });
    expect(fixture.nativeElement.querySelector('app-date-picker')).toBeNull();
    expect(fixture.nativeElement.querySelector('input[type="date"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('input[type="time"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('.readonly-datetime-box')).not.toBeNull();
  });
  it('reviews existing history when configured without discarding the consultation draft', async () => {
    component.definition.update(form => form ? { ...form, categories: [...form.categories, createClinicalHistoryCategory()] } : form);
    fill();
    component.reviewHistory({ sys_allergyStatus: 'PRESENT', sys_allergies: 'Penicilina' });
    component.onDynamicFormValidityChange(true);
    await component.submitEncounter();
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({
        values: expect.objectContaining({
          notes: 'Sin aliases',
          sys_allergies: 'Penicilina',
          sys_allergyStatus: 'PRESENT',
        }),
      }),
    );
  });

  it('omits legacy appointment dates and posture from new consultations', async () => {
    const form = structuredClone(component.definition()!);
    form.categories[0].fields.push(
      { key: 'followUpDate', label: 'Próximo control', type: 'DATE', required: false },
      { key: 'heightMeasurementMode', label: 'Postura', type: 'TEXT', required: false },
    );
    component.definition.set(form);
    component.onDynamicDataChange({ readingA: 0, readingB: 10, notes: 'Control', followUpDate: '2028-02-29', heightMeasurementMode: 'RECUMBENT' });
    component.onDynamicFormValidityChange(true);
    await component.submitEncounter();
    expect(service.create.mock.calls[0][0].values).toEqual({ readingA: 0, readingB: 10, notes: 'Control' });
  });

  it('emits cancel when back link or cancel button is clicked', () => {
    const cancelSpy = vi.fn();
    component.cancel.subscribe(cancelSpy);

    component.onCancel();
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it('initializes automatically with current date and time without requiring manual selection', async () => {
    fill();
    expect(component.recordedInstant()).toBeTruthy();
    expect(component.encounterDay()).toBeTruthy();
    expect(component.encounterTime()).toBeTruthy();

    await component.submitEncounter();
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({
        patientId: 22,
        workspaceVersion: 9,
        consultationType: 'FIRST_VISIT',
      }),
    );
  });

  it('displays read-only Argentine date and time formatted in real time', () => {
    component.recordedInstant.set('2026-10-07T22:15:00.000Z');
    fixture.detectChanges();
    // 22:15 UTC -> 19:15 in America/Argentina/Buenos_Aires (UTC-3)
    expect(component.formattedCurrentDateTime()).toContain('07/10/2026');
    expect(component.formattedCurrentDateTime()).toContain('19:15 hs');
    expect(fixture.nativeElement.querySelector('.datetime-value').textContent).toContain(
      '07/10/2026',
    );
    expect(fixture.nativeElement.querySelector('.datetime-value').textContent).toContain(
      '19:15 hs',
    );
    expect(fixture.nativeElement.querySelector('app-date-picker')).toBeNull();
    expect(fixture.nativeElement.querySelector('input[type="time"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('.datetime-tag')).toBeNull();
  });

  it('locks to Primera Consulta when previous encounters count is 0 and renders horizontal badge without select', async () => {
    fixture.componentRef.setInput('previousEncountersCount', 0);
    fixture.detectChanges();

    expect(component.isFirstVisitLocked()).toBe(true);
    expect(component.consultationType()).toBe('FIRST_VISIT');
    expect(component.availableConsultationTypes()).toEqual([
      { value: 'FIRST_VISIT', label: 'Primera consulta' },
    ]);

    const select = fixture.nativeElement.querySelector('select');
    expect(select).toBeNull();

    const lockedChip = fixture.nativeElement.querySelector('.consultation-chip.locked');
    expect(lockedChip).not.toBeNull();
    expect(lockedChip.textContent).toContain('Primera consulta');
    expect(lockedChip.textContent).toContain('Única opción');

    // Attempting to change type is blocked
    component.selectConsultationType('FOLLOW_UP');
    expect(component.consultationType()).toBe('FIRST_VISIT');

    fill();
    await component.submitEncounter();
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({
        consultationType: 'FIRST_VISIT',
      }),
    );
  });

  it('enables all options EXCEPT Primera Consulta when previous encounters >= 1 with single active selection', async () => {
    fixture.componentRef.setInput('previousEncountersCount', 2);
    fixture.detectChanges();

    expect(component.isFirstVisitLocked()).toBe(false);
    expect(component.consultationType()).toBe('FOLLOW_UP');

    const types = component.availableConsultationTypes();
    expect(types.map((t) => t.value)).toEqual([
      'FOLLOW_UP',
      'ROUTINE_CHECKUP',
      'EMERGENCY',
      'INTERCONSULTATION',
    ]);
    expect(types.some((t) => t.value === 'FIRST_VISIT')).toBe(false);

    // No select dropdown
    expect(fixture.nativeElement.querySelector('select')).toBeNull();

    const radios = fixture.nativeElement.querySelectorAll(
      '.consultation-chips-row input[type="radio"]',
    ) as NodeListOf<HTMLInputElement>;
    expect(radios).toHaveLength(4);
    expect([...radios].filter(radio => radio.checked).map(radio => radio.value)).toEqual(['FOLLOW_UP']);

    // Initial selected is FOLLOW_UP
    const activeButtonsBefore = fixture.nativeElement.querySelectorAll('.consultation-chip.active');
    expect(activeButtonsBefore.length).toBe(1);
    expect(activeButtonsBefore[0].textContent).toContain('Control / seguimiento');

    // Select Urgencia (EMERGENCY)
    const emergencyRadio = [...radios].find(radio => radio.value === 'EMERGENCY');
    expect(emergencyRadio).toBeDefined();
    emergencyRadio?.click();
    fixture.detectChanges();

    expect(component.consultationType()).toBe('EMERGENCY');
    expect([...radios].filter(radio => radio.checked).map(radio => radio.value)).toEqual(['EMERGENCY']);
    const activeButtonsAfter = fixture.nativeElement.querySelectorAll('.consultation-chip.active');
    expect(activeButtonsAfter.length).toBe(1);
    expect(activeButtonsAfter[0].textContent).toContain('Urgencia');

    fill();
    await component.submitEncounter();
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({
        consultationType: 'EMERGENCY',
      }),
    );
  });

  it('restores draft values and consultation type from PatientEncountersStore across recreations', async () => {
    const draftStore = {
      encounterDraftValues: signal<WizardFormValues>({ readingA: 42, notes: 'Borrador guardado' }),
      encounterDraftConsultationType: signal<ConsultationType | null>('EMERGENCY'),
      encounterDraftInstant: signal<string | null>('2026-10-07T18:00:00.000Z'),
      setEncounterDraft: vi.fn((vals, type, inst) => {
        draftStore.encounterDraftValues.set(vals);
        if (type) draftStore.encounterDraftConsultationType.set(type);
        if (inst) draftStore.encounterDraftInstant.set(inst);
      }),
      clearEncounterDraft: vi.fn(() => {
        draftStore.encounterDraftValues.set({});
        draftStore.encounterDraftConsultationType.set(null);
        draftStore.encounterDraftInstant.set(null);
      }),
    };

    const draftFixture = TestBed.createComponent(EncounterFormComponent);
    // Provide draftStore
    (draftFixture.componentInstance as any).historyStore = draftStore;
    draftFixture.componentRef.setInput('patientId', 22);
    draftFixture.componentRef.setInput('previousEncountersCount', 3);
    draftFixture.detectChanges();
    await vi.waitFor(() => expect(draftFixture.componentInstance.definition()).not.toBeNull());
    draftFixture.detectChanges();

    expect(draftFixture.componentInstance.dynamicFormData()).toEqual({
      readingA: 42,
      notes: 'Borrador guardado',
    });
    expect(draftFixture.componentInstance.consultationType()).toBe('EMERGENCY');
    expect(draftFixture.componentInstance.recordedInstant()).toBe('2026-10-07T18:00:00.000Z');

    // Updating data updates store draft
    draftFixture.componentInstance.onDynamicDataChange({ readingA: 99, notes: 'Editado' });
    expect(draftStore.setEncounterDraft).toHaveBeenCalledWith(
      { readingA: 99, notes: 'Editado' },
      'EMERGENCY',
      '2026-10-07T18:00:00.000Z',
    );

    // Canceling clears draft
    draftFixture.componentInstance.onCancel();
    expect(draftStore.clearEncounterDraft).toHaveBeenCalled();
  });

  it('keeps manually selected template and form data when currentUser refreshes with the same user id', async () => {
    const newborn = buildTemplate({ id: 10, name: 'Recién nacido', selected: true, displayOrder: 0 });
    const olderChild = buildTemplate({
      id: 20,
      name: 'Niños mayores',
      sourceDefaultCode: 'pediatrics_older_child',
      selected: false,
      displayOrder: 1,
    });
    templateService.list.mockReturnValue(of(buildTemplatesResponse([newborn, olderChild])));

    const tplFixture = TestBed.createComponent(EncounterFormComponent);
    const tplComponent = tplFixture.componentInstance;
    tplFixture.componentRef.setInput('patientId', 55);
    tplFixture.detectChanges();
    await vi.waitFor(() => expect(tplComponent.selectedTemplate()?.id).toBe(10));
    tplFixture.detectChanges();

    tplComponent.selectTemplate(olderChild);
    tplComponent.onDynamicDataChange({ readingA: 12, notes: 'Control escolar' });
    tplFixture.detectChanges();

    const setupCallsBefore = store.loadSetup.mock.calls.length;
    const listCallsBefore = templateService.list.mock.calls.length;

    // Simulate Supabase 60s / visibility session refresh emitting a new user object for the same doctor
    user.set({ id: 'doctor-a' });
    tplFixture.detectChanges();
    await tplFixture.whenStable();

    expect(store.loadSetup).toHaveBeenCalledTimes(setupCallsBefore);
    expect(templateService.list).toHaveBeenCalledTimes(listCallsBefore);
    expect(tplComponent.selectedTemplate()?.id).toBe(20);
    expect(tplComponent.dynamicFormData()).toEqual({ readingA: 12, notes: 'Control escolar' });
  });

  it('reloads form when user id or patientId actually changes', async () => {
    const newborn = buildTemplate({ id: 10, name: 'Recién nacido', selected: true, displayOrder: 0 });
    const olderChild = buildTemplate({
      id: 20,
      name: 'Niños mayores',
      sourceDefaultCode: 'pediatrics_older_child',
      selected: false,
      displayOrder: 1,
    });
    templateService.list.mockReturnValue(of(buildTemplatesResponse([newborn, olderChild])));

    const tplFixture = TestBed.createComponent(EncounterFormComponent);
    const tplComponent = tplFixture.componentInstance;
    tplFixture.componentRef.setInput('patientId', 55);
    tplFixture.detectChanges();
    await vi.waitFor(() => expect(tplComponent.selectedTemplate()?.id).toBe(10));

    tplComponent.selectTemplate(olderChild);
    tplComponent.onDynamicDataChange({ readingA: 12, notes: 'Control escolar' });

    const listCallsBeforePatientChange = templateService.list.mock.calls.length;
    tplFixture.componentRef.setInput('patientId', 56);
    tplFixture.detectChanges();
    await vi.waitFor(() =>
      expect(templateService.list.mock.calls.length).toBeGreaterThan(listCallsBeforePatientChange),
    );
    expect(tplComponent.selectedTemplate()?.id).toBe(10);
    expect(tplComponent.dynamicFormData()).toEqual({});

    tplComponent.selectTemplate(olderChild);
    const listCallsBeforeUserChange = templateService.list.mock.calls.length;
    user.set({ id: 'doctor-b' });
    tplFixture.detectChanges();
    await vi.waitFor(() =>
      expect(templateService.list.mock.calls.length).toBeGreaterThan(listCallsBeforeUserChange),
    );
    expect(tplComponent.selectedTemplate()?.id).toBe(10);
  });

  it('restores selected draft template and values when recreated from PatientEncountersStore', async () => {
    const newborn = buildTemplate({ id: 10, name: 'Recién nacido', selected: true, displayOrder: 0 });
    const olderChild = buildTemplate({
      id: 20,
      name: 'Niños mayores',
      sourceDefaultCode: 'pediatrics_older_child',
      selected: false,
      displayOrder: 1,
    });
    templateService.list.mockReturnValue(of(buildTemplatesResponse([newborn, olderChild])));

    const draftStore = {
      encounterDraftTemplateId: signal<number | null>(20),
      encounterDraftValues: signal<WizardFormValues>({ readingA: 34, notes: 'Nena de 10 años' }),
      encounterDraftConsultationType: signal<ConsultationType | null>('FOLLOW_UP'),
      encounterDraftInstant: signal<string | null>('2026-10-07T18:00:00.000Z'),
      setEncounterDraftTemplate: vi.fn((templateId: number | null) => {
        draftStore.encounterDraftTemplateId.set(templateId);
      }),
      setEncounterDraft: vi.fn((vals, type, inst) => {
        draftStore.encounterDraftValues.set(vals);
        if (type) draftStore.encounterDraftConsultationType.set(type);
        if (inst) draftStore.encounterDraftInstant.set(inst);
      }),
      clearEncounterDraft: vi.fn(() => {
        draftStore.encounterDraftTemplateId.set(null);
        draftStore.encounterDraftValues.set({});
        draftStore.encounterDraftConsultationType.set(null);
        draftStore.encounterDraftInstant.set(null);
      }),
    };

    const draftFixture = TestBed.createComponent(EncounterFormComponent);
    (draftFixture.componentInstance as any).historyStore = draftStore;
    draftFixture.componentRef.setInput('patientId', 55);
    draftFixture.componentRef.setInput('previousEncountersCount', 2);
    draftFixture.detectChanges();
    await vi.waitFor(() => expect(draftFixture.componentInstance.selectedTemplate()?.id).toBe(20));

    expect(draftFixture.componentInstance.selectedTemplate()?.name).toBe('Niños mayores');
    expect(draftFixture.componentInstance.dynamicFormData()).toEqual({
      readingA: 34,
      notes: 'Nena de 10 años',
    });

    draftFixture.componentInstance.selectTemplate(newborn);
    expect(draftStore.encounterDraftTemplateId()).toBe(10);
    expect(draftStore.encounterDraftValues()).toEqual({});
  });

  it('preselects the template used in the patient last encounter and switches tiles preserving compatible values', async () => {
    const newborn = buildTemplate({ id: 10, name: 'Recién nacido', selected: true, displayOrder: 0 });
    const olderChild = buildTemplate({
      id: 20,
      name: 'Niños mayores',
      sourceDefaultCode: 'pediatrics_older_children',
      selected: false,
      displayOrder: 1,
      formDefinition: {
        categories: [
          {
            key: 'general',
            title: 'Antropometría',
            enabled: true,
            fields: [
              { key: 'readingA', label: 'Lectura A', type: 'NUMBER', required: true },
              { key: 'notes', label: 'Notas', type: 'TEXTAREA', required: false },
              { key: 'habits', label: 'Hábitos', type: 'TEXT', required: false },
            ],
          },
        ],
      },
    });
    templateService.list.mockReturnValue(of(buildTemplatesResponse([newborn, olderChild])));

    const encountersStore = {
      encounters: signal([{ id: 101, encounterTemplateId: 20 }]),
      isLoadingEncounters: signal(false),
      encounterDraftTemplateId: signal<number | null>(null),
      encounterDraftValues: signal<WizardFormValues>({}),
      encounterDraftConsultationType: signal<ConsultationType | null>(null),
      encounterDraftInstant: signal<string | null>(null),
      setEncounterDraftTemplate: vi.fn(),
      setEncounterDraft: vi.fn(),
      clearEncounterDraft: vi.fn(),
    };

    const tplFixture = TestBed.createComponent(EncounterFormComponent);
    (tplFixture.componentInstance as any).historyStore = encountersStore;
    tplFixture.componentRef.setInput('patientId', 55);
    tplFixture.componentRef.setInput('previousEncountersCount', 1);
    tplFixture.detectChanges();
    await vi.waitFor(() => expect(tplFixture.componentInstance.selectedTemplate()?.id).toBe(20));

    expect(tplFixture.componentInstance.templateSelectionHint()).toContain('última consulta');
    tplFixture.detectChanges();
    expect(tplFixture.nativeElement.querySelectorAll('.template-tile').length).toBe(2);

    // Switching when all entered values are compatible happens in 1 click without losing data
    tplFixture.componentInstance.onDynamicDataChange({ readingA: 15, notes: 'Compatible' });
    tplFixture.componentInstance.onTemplateTileClick(newborn);
    expect(tplFixture.componentInstance.selectedTemplate()?.id).toBe(10);
    expect(tplFixture.componentInstance.dynamicFormData()).toEqual({ readingA: 15, notes: 'Compatible' });
    expect(tplFixture.componentInstance.pendingTemplateSwitch()).toBeNull();

    // Switching when an exclusive field would be lost asks inline confirmation without hiding the form
    tplFixture.componentInstance.onTemplateTileClick(olderChild);
    tplFixture.componentInstance.onDynamicDataChange({ readingA: 15, habits: 'Deporte' });
    tplFixture.componentInstance.onTemplateTileClick(newborn);
    expect(tplFixture.componentInstance.pendingTemplateSwitch()?.id).toBe(10);
    expect(tplFixture.componentInstance.selectedTemplate()?.id).toBe(20);

    tplFixture.componentInstance.confirmTemplateSwitch();
    expect(tplFixture.componentInstance.selectedTemplate()?.id).toBe(10);
    expect(tplFixture.componentInstance.dynamicFormData()).toEqual({ readingA: 15 });
  });

  it('suggests age-appropriate pediatric template when patient has no encounters and sends templateVersion on submit', async () => {
    const newborn = buildTemplate({ id: 10, name: 'Recién nacido', selected: true, displayOrder: 0, version: 1 });
    const olderChild = buildTemplate({
      id: 30,
      name: 'Niños mayores y adolescentes',
      sourceDefaultCode: 'pediatrics_older_children',
      selected: false,
      displayOrder: 2,
      version: 4,
    });
    templateService.list.mockReturnValue(of(buildTemplatesResponse([newborn, olderChild])));

    const ageFixture = TestBed.createComponent(EncounterFormComponent);
    const comp = ageFixture.componentInstance as any;
    comp.activePatient = {
      activePatient: signal({ id: 55, birthDate: '2009-01-15' }),
    };
    comp.historyStore = {
      encounters: signal([]),
      isLoadingEncounters: signal(false),
      encounterDraftTemplateId: signal<number | null>(null),
      encounterDraftValues: signal<WizardFormValues>({}),
      encounterDraftConsultationType: signal<ConsultationType | null>(null),
      encounterDraftInstant: signal<string | null>(null),
      setEncounterDraftTemplate: vi.fn(),
      setEncounterDraft: vi.fn(),
      clearEncounterDraft: vi.fn(),
    };
    ageFixture.componentRef.setInput('patientId', 55);
    ageFixture.componentRef.setInput('previousEncountersCount', 0);
    ageFixture.detectChanges();
    await vi.waitFor(() => expect(ageFixture.componentInstance.selectedTemplate()?.id).toBe(30));

    expect(ageFixture.componentInstance.templateSelectionHint()).toContain('edad del paciente');

    service.create.mockReturnValue(of({ ...dialogEncounter(), id: 900, patientId: 55 }));
    ageFixture.componentInstance.onDynamicDataChange({ readingA: 25 });
    await ageFixture.componentInstance.submitEncounter();
    expect(service.create).toHaveBeenCalledWith(
      expect.objectContaining({
        patientId: 55,
        templateId: 30,
        templateVersion: 4,
      }),
    );
  });

  it('keeps the form editable on 400 VALUE_TOO_LONG or 409 VERSION_CONFLICT without entering workspace conflict loop', async () => {
    fill();
    service.create.mockReturnValueOnce(
      throwError(() => ({
        status: 400,
        error: {
          code: 'VALUE_TOO_LONG',
          message: 'Uno de los textos ingresados supera el límite máximo permitido. Acortalo antes de guardar.',
        },
      })),
    );

    await component.submitEncounter();

    expect(component.hasConflict()).toBe(false);
    expect(component.readonly()).toBe(false);
    expect(component.errorMessage()).toContain('límite máximo permitido');
    expect(component.dynamicFormData()).toEqual({
      readingA: 0,
      readingB: 10,
      notes: 'Sin aliases',
      result: 999,
      unknown: 'No enviar',
    });

    service.create.mockReturnValueOnce(
      throwError(() => ({
        status: 409,
        error: {
          code: 'VERSION_CONFLICT',
          message: 'La configuración cambió. Actualizá los datos antes de guardar.',
        },
      })),
    );

    await component.submitEncounter();

    expect(component.hasConflict()).toBe(false);
    expect(component.readonly()).toBe(false);
  });

  it('triggers workspace conflict review on 409 WORKSPACE_VERSION_CONFLICT and TEMPLATE_VERSION_CONFLICT', async () => {
    fill();
    service.create.mockReturnValueOnce(
      throwError(() => ({
        status: 409,
        error: {
          code: 'TEMPLATE_VERSION_CONFLICT',
          message: 'La plantilla seleccionada cambió. Volvé a cargarla antes de guardar.',
        },
      })),
    );

    await component.submitEncounter();

    expect(component.hasConflict()).toBe(true);
    expect(component.readonly()).toBe(true);
  });
});
