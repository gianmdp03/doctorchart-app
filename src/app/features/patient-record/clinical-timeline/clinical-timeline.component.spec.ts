import { clinicalFormFixture } from '../../../core/models/clinical-form.fixture';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ClinicalTimelineComponent } from './clinical-timeline.component';
import { ClinicalEncounterList } from '../../../core/models/clinical-encounter.model';

describe('ClinicalTimelineComponent', () => {
  let component: ClinicalTimelineComponent;
  let fixture: ComponentFixture<ClinicalTimelineComponent>;

  const mockEncounters: ClinicalEncounterList[] = [
    {
      id: 101, patientId: 10492,
      encounterDate: '2026-03-15T10:00:00Z',
      ...clinicalFormFixture(), specialtyContextId: 101, specialtyId: 1, specialty: {id:1,code:'pediatrics',name:'Pediatría',description:null},
      consultationType: 'FIRST_VISIT',
      chiefComplaint: 'Control del mes',
      primaryDiagnosisDescription: 'Paciente sano',
      treatmentPlan: 'Seguir con lactancia',
    },
    {
      id: 102, patientId: 10492,
      encounterDate: '2026-02-15T10:00:00Z',
      ...clinicalFormFixture(), specialtyContextId: 101, specialtyId: 1, specialty: {id:1,code:'pediatrics',name:'Pediatría',description:null},
      consultationType: 'FOLLOW_UP',
      chiefComplaint: 'Fiebre leve',
      primaryDiagnosisDescription: 'Rinitis',
      treatmentPlan: 'Paracetamol',
    },
    {
      id: 103, patientId: 10492,
      encounterDate: '2026-01-15T10:00:00Z',
      ...clinicalFormFixture(), specialtyContextId: 101, specialtyId: 1, specialty: {id:1,code:'pediatrics',name:'Pediatría',description:null},
      consultationType: 'ROUTINE_CHECKUP',
      chiefComplaint: 'Chequeo',
      primaryDiagnosisDescription: 'Sano',
      treatmentPlan: 'Sin indicaciones',
    },
  ];

  beforeEach(async () => {
    const options = new Intl.DateTimeFormat().resolvedOptions();
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ ...options, timeZone: 'America/Argentina/Buenos_Aires' });
    await TestBed.configureTestingModule({
      imports: [ClinicalTimelineComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(ClinicalTimelineComponent);
    component = fixture.componentInstance;
  });

  it('starts with every encounter collapsed', () => {
    fixture.componentRef.setInput('encounters', mockEncounters);
    fixture.detectChanges();

    expect(component.isCardExpanded(101)).toBe(false);
    expect(component.isCardExpanded(102)).toBe(false);
    expect(component.isCardExpanded(103)).toBe(false);
  });

  it('should collapse all encounters when collapseAll is called', () => {
    fixture.componentRef.setInput('encounters', mockEncounters);
    fixture.detectChanges();

    component.collapseAll();

    expect(component.isCardExpanded(101)).toBe(false);
    expect(component.isCardExpanded(102)).toBe(false);
    expect(component.isCardExpanded(103)).toBe(false);
  });

  it('should expand all encounters when expandAll is called', () => {
    fixture.componentRef.setInput('encounters', mockEncounters);
    fixture.detectChanges();

    component.collapseAll();
    expect(component.isCardExpanded(101)).toBe(false);

    component.expandAll();
    expect(component.isCardExpanded(101)).toBe(true);
    expect(component.isCardExpanded(102)).toBe(true);
    expect(component.isCardExpanded(103)).toBe(true);
  });

  it('should toggle an encounter card open and closed', () => {
    fixture.componentRef.setInput('encounters', mockEncounters);
    fixture.detectChanges();

    expect(component.isCardExpanded(101)).toBe(false);

    component.toggleCard(101);
    expect(component.isCardExpanded(101)).toBe(true);

    component.toggleCard(101);
    expect(component.isCardExpanded(101)).toBe(false);
  });

  it('translates UTC encounter timestamps to Argentine time (America/Argentina/Buenos_Aires)', () => {
    // 2026-10-07T23:10:00Z (equivalent to 01:10 in Spain during summer time)
    // In Argentina (UTC-3), it translates to 20:10 hs
    const spainEncounterUtc = '2026-10-07T23:10:00Z';
    expect(component.formatDate(spainEncounterUtc)).toBe('07/10/2026');
    expect(component.formatTime(spainEncounterUtc)).toBe('20:10 hs');

    // 2026-10-07T17:10:00Z -> In Argentina (UTC-3) it translates to 14:10 hs
    const afternoonEncounterUtc = '2026-10-07T17:10:00Z';
    expect(component.formatDate(afternoonEncounterUtc)).toBe('07/10/2026');
    expect(component.formatTime(afternoonEncounterUtc)).toBe('14:10 hs');
  });
  it('filters by the displayed day instead of slicing the UTC date', () => {
    const localEvening = { ...mockEncounters[0], encounterDate: '2026-10-08T01:30:00Z' };
    fixture.componentRef.setInput('encounters', [localEvening]);
    fixture.detectChanges();
    component.fromDate.set('2026-10-07'); component.toDate.set('2026-10-07');
    expect(component.filteredEncounters()).toEqual([localEvening]);
    component.fromDate.set('2026-10-08'); component.toDate.set('2026-10-08');
    expect(component.filteredEncounters()).toEqual([]);
  });
  it('keeps quick preview focused on additional visible fields', () => {
    const encounter = mockEncounters[0];
    const fields = [
      { key: 'chiefComplaint', label: 'Motivo', type: 'TEXT' as const, required: false },
      { key: 'diagnosis', label: 'Diagnóstico', type: 'TEXT' as const, required: false },
      { key: 'followUpDate', label: 'Fecha de control', type: 'DATE' as const, required: false },
      { key: 'weightKg', label: 'Peso', type: 'NUMBER' as const, required: false, unit: 'kg' },
    ];
    const record = { ...encounter, formDefinitionSnapshot: { categories: [{ key: 'visit', title: 'Consulta', enabled: true, fields }] },
      formValues: { chiefComplaint: encounter.chiefComplaint!, diagnosis: encounter.primaryDiagnosisDescription!, followUpDate: '2026-12-01', weightKg: 22 } };
    expect(component.getPreviewEntries(record)).toEqual([{ label: 'Peso', value: '22 kg' }]);
  });

  it('keeps collapsed cards closed on refresh and summarizes the consultation and date without an empty body', () => {
    fixture.componentRef.setInput('encounters', mockEncounters); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.entry-summary h3').textContent.trim()).toBe('Control del mes');
    expect(fixture.nativeElement.querySelector('.entry-meta time').textContent).toContain('15/03/2026');
    expect(fixture.nativeElement.querySelector('.card-soap-body')).toBeNull();
    expect(fixture.nativeElement.querySelector('.card-footer-actions')).toBeNull();
    expect(fixture.nativeElement.querySelector('details.date-range').open).toBe(false);
    expect(fixture.nativeElement.querySelectorAll('.btn-action-view')).toHaveLength(3);
    component.expandAll(); fixture.detectChanges(); expect(fixture.nativeElement.querySelectorAll('.card-soap-body').length).toBe(3);
    component.collapseAll(); fixture.componentRef.setInput('encounters', [...mockEncounters]); fixture.detectChanges();
    expect(component.expandedCardIds().size).toBe(0);
    const toggle = fixture.nativeElement.querySelector('.entry-toggle') as HTMLButtonElement; toggle.click(); fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(fixture.nativeElement.querySelectorAll('.card-soap-body').length).toBe(1);
  });

  it('shows print history action when enabled and emits active date filter range', () => {
    fixture.componentRef.setInput('encounters', mockEncounters);
    fixture.componentRef.setInput('canPrint', true);
    fixture.detectChanges();

    const emitted: { fromDate?: string; toDate?: string }[] = [];
    component.printHistory.subscribe((val) => emitted.push(val));

    const printBtn = fixture.nativeElement.querySelector('.print-history-btn') as HTMLButtonElement;
    expect(printBtn).toBeTruthy();
    printBtn.click();
    expect(emitted).toEqual([{ fromDate: undefined, toDate: undefined }]);

    component.fromDate.set('2026-01-01');
    component.toDate.set('2026-03-31');
    printBtn.click();
    expect(emitted[1]).toEqual({ fromDate: '2026-01-01', toDate: '2026-03-31' });
  });
});
