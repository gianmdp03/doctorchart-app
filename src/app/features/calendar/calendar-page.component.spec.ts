import {WorkspaceStore} from '../../core/services/workspace.store';
import {TestBed,ComponentFixture} from '@angular/core/testing';
import {provideRouter,Router} from '@angular/router';
import {signal} from '@angular/core';
import {of,Subject,throwError} from 'rxjs';
import {CalendarPageComponent} from './calendar-page.component';
import {BookingsService} from './bookings.service';
import {SchedulesService} from '../schedules/schedules.service';
import {ClinicsService} from '../clinics/clinics.service';
import {AuthService} from '../../core/services/auth.service';
import {PatientPrefillService} from '../../core/services/patient-prefill.service';
import {Booking,civilDate,localTime,offsetLabel} from './bookings.models';
const clinic=(id:string,timezone='UTC')=>({id,name:'Sede '+id,timezone,status:'ACTIVE',version:'1',country:'Argentina',province:'BA',city:'Ciudad',address:'Calle',createdAt:'',updatedAt:''});
const b:Booking={id:'1',clinicId:'1',start:'2030-01-07T09:00:00Z',end:'2030-01-07T09:30:00Z',status:'CONFIRMED',version:'1',contactName:'Solicitante',attendeeName:'Persona atendida',contactPhone:'123',createdAt:'',updatedAt:'',specialtyContextId:'101',specialty:{id:'2',code:'general_medicine',name:'Medicina General histórica'},clinicSnapshot:{name:'Sede original',address:'Dirección original',publicAddress:'',timezone:'UTC'},provenance:{kind:'SCHEDULE_BLOCK',blockId:'51',slotMinutes:30}};
function caps(){return {entitlements:{status:'VERIFIED',revision:'r1',validUntil:new Date(Date.now()+3600000).toISOString(),clinicManagement:true,max_clinics:3},usage:{counted:2},actions:{edit:true},reason:null};}
describe('M5 calendar',()=>{
 let fixture:ComponentFixture<CalendarPageComponent>,c:CalendarPageComponent,api:any,clinics:any,schedules:any,user:ReturnType<typeof signal<any>>;
 beforeEach(async()=>{
  user=signal({id:'doctor'});api={form:vi.fn(()=>of({version:'1',questions:[]})),publicDetails:vi.fn(()=>of(null)),list:vi.fn(()=>of({items:[b],totalElements:1})),get:vi.fn(()=>of(b)),events:vi.fn(()=>of({items:[]})),create:vi.fn(()=>of(b)),status:vi.fn(()=>of({...b,status:'CANCELLED',version:'2'})),reschedule:vi.fn(()=>of({...b,version:'2'})),searchContacts:vi.fn(()=>of({items:[]})),contactFromBooking:vi.fn(()=>of({items:[]})),searchPatientBookings:vi.fn(()=>of({patients:[]})),patientBookingsDetail:vi.fn(),batchCancel:vi.fn()};
  clinics={listClinics:vi.fn(()=>of({items:[clinic('1'),clinic('2')],totalElements:2})),getCapabilities:vi.fn(()=>of(caps()))};
  schedules={availability:vi.fn((id:string,from:string)=>of({clinicId:id,timezone:'UTC',days:Array.from({length:7},(_,index)=>{
   const instant=new Date(from+'T09:00:00Z');instant.setUTCDate(instant.getUTCDate()+index);
   const date=instant.toISOString().slice(0,10);
   return {date,slots:[{start:date+'T09:00:00Z',end:date+'T09:30:00Z',specialtyContextId:'101'}]};
  })}))};
  await TestBed.configureTestingModule({imports:[CalendarPageComponent],providers:[provideRouter([]),{provide:WorkspaceStore,useValue:{contexts:()=>[{id:101,ready:true,specialty:{name:'Medicina General'}}],loadContexts:async()=>[{id:101,ready:true,specialty:{name:'Medicina General'}}]}},{provide:BookingsService,useValue:api},{provide:ClinicsService,useValue:clinics},{provide:SchedulesService,useValue:schedules},{provide:AuthService,useValue:{currentUser:user}}]}).compileComponents();
  fixture=TestBed.createComponent(CalendarPageComponent);c=fixture.componentInstance;c.date='2030-01-07';fixture.detectChanges();await fixture.whenStable();await c.load();fixture.detectChanges();
 });
 afterEach(()=>{fixture.destroy();vi.useRealTimers();});
 it('loads multiple clinics and renders bookings separately from available slots',()=>{expect(c.days().length).toBe(7);expect(c.days()[0].bookings[0].id).toBe('1');expect(c.days()[0].slots.length).toBe(2);expect(fixture.nativeElement.textContent).toContain('Persona atendida');});
 it('shows a clinic proposal as pending and a replacement booked by the patient as confirmed',async()=>{
  const proposed:Booking={...b,rescheduleResponse:'AWAITING_PATIENT'};
  const alternate:Booking={...b,version:'2',start:'2030-01-07T10:00:00Z',end:'2030-01-07T10:30:00Z'};
  api.get.mockReturnValueOnce(of(proposed)).mockReturnValueOnce(of(alternate));
  api.events.mockReturnValueOnce(of({items:[]})).mockReturnValueOnce(of({items:[
   {version:'2',kind:'RESCHEDULED',actorId:'PUBLIC_PATIENT',occurredAt:b.start,before:proposed,after:alternate},
  ]}));
  await c.openBooking(proposed);
  fixture.detectChanges();
  const page=fixture.nativeElement as HTMLElement;
  expect(page.querySelector('.slot-summary .status')?.textContent).toContain('En espera del paciente');
  expect(c.allowedTransitions(proposed)).toEqual(['CANCELLED']);
  await c.openBooking(alternate);
  fixture.detectChanges();
  expect(page.querySelector('.slot-summary .status')?.textContent).toContain('Confirmado');
  expect(page.textContent).toContain('El paciente reprogramó el turno');
  expect(api.status).not.toHaveBeenCalled();
 });
 it.each([
  { modality: 'TELECONSULTATION', action: 'Marcar presente', label: 'Presente' },
  { modality: 'IN_PERSON', action: 'Marcar: En consultorio', label: 'En consultorio' },
 ] as const)('shows the check-in action and status for $modality', async ({ modality, action, label }) => {
  const confirmed: Booking = { ...b, clinicSnapshot: { ...b.clinicSnapshot!, modality } };
  const checkedIn: Booking = { ...confirmed, status: 'CHECKED_IN', version: '2' };
  api.get.mockReturnValue(of(confirmed));
  api.status.mockReturnValue(of(checkedIn));
  api.list.mockReturnValue(of({ items: [checkedIn], totalElements: 1 }));
  c.selectDay(civilDate(b.start, c.calendarZone));
  await c.openBooking(confirmed);
  fixture.detectChanges();
  const page = fixture.nativeElement as HTMLElement;
  const checkIn = [...page.querySelectorAll<HTMLButtonElement>('.state-actions button')]
    .find(button => button.textContent.trim() === action);
  expect(checkIn).toBeDefined();
  checkIn!.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(api.status).toHaveBeenCalledWith(b.id, b.version, 'CHECKED_IN', expect.any(String));
  expect(page.querySelector('.slot-summary .status')?.textContent?.trim()).toBe(label);
  expect(page.querySelector('.reservations .status')?.textContent?.trim()).toBe(label);
  const event = page.querySelector('.event[data-booking-id="1"]');
  expect(event?.textContent).toContain(label);
  expect(event?.getAttribute('aria-label')).toBeNull();
 });
 it('asks the doctor for a patient-facing reason before cancelling',async()=>{
  await c.openBooking(b);
  fixture.detectChanges();
  const page=fixture.nativeElement as HTMLElement;
  page.querySelector<HTMLButtonElement>('.state-actions .danger')!.click();
  fixture.detectChanges();
  const reason=page.querySelector<HTMLTextAreaElement>('#cancel-reason')!;
  const confirm=page.querySelector<HTMLButtonElement>('.confirm-cancellation')!;
  expect(confirm.disabled).toBe(true);
  expect(api.status).not.toHaveBeenCalled();
  reason.value='  El consultorio permanecerá cerrado.  ';
  reason.dispatchEvent(new Event('input'));
  fixture.detectChanges();
  expect(confirm.disabled).toBe(false);
  confirm.click();
  await fixture.whenStable();
  expect(api.status).toHaveBeenCalledExactlyOnceWith(b.id,b.version,'CANCELLED',expect.any(String),'El consultorio permanecerá cerrado.');
 });
 it('opens the booking form only when selecting a slot in the calendar and keeps input when choosing another time',async()=>{
  const page=fixture.nativeElement as HTMLElement;
  const reservations=page.querySelector('.day')!;
  expect(reservations.querySelector('.slot')).toBeNull();
  expect(page.querySelector('.manual-booking')).toBeNull();
  expect(page.querySelector('.manual-hours')).toBeNull();
  expect(page.textContent).not.toContain('Crear turno manual');
  const gridTimes=page.querySelectorAll<HTMLButtonElement>('.calendar-board .available-slot[data-slot-start="'+b.start+'"]');
  expect(gridTimes.length).toBe(2);
  gridTimes[0].click();fixture.detectChanges();await fixture.whenStable();
  const manual=page.querySelector('.manual-booking')!;
  const form=manual.querySelector<HTMLFormElement>('form')!;
  expect(form).not.toBeNull();
  expect(document.activeElement?.id).toBe('booking-contact');
  expect(form.textContent).not.toMatch(/vincular|ficha clínica|historia clínica/i);
  c.contactName='Nombre ingresado';
  gridTimes[1].click();fixture.detectChanges();
  expect(manual.querySelector('.manual-summary')?.textContent).toContain('Sede 2');
  expect(c.contactName).toBe('Nombre ingresado');
  c.contactPhone='+5492234951234';
  c.portalDraft={document:'12345678',email:'solicitante@example.test',answers:{}};
  await c.create();
  expect(api.create.mock.calls[0][0]).not.toHaveProperty('patientId');
  expect(api.create.mock.calls[0][0].portal).toEqual({document:'12345678',email:'solicitante@example.test',formVersion:'1',answers:{}});
 });
 it('always navigates full Monday-to-Sunday weeks, including across a year boundary',()=>{
  vi.spyOn(c,'load').mockResolvedValue();
  c.changeDate('2026-01-01');expect(c.date).toBe('2025-12-29');
  expect(c.selectedDay()).toBe('2026-01-01');
  c.days.set([]);
  fixture.detectChanges();
  const page=fixture.nativeElement as HTMLElement;
  const next=page.querySelector<HTMLButtonElement>('[aria-label="Semana siguiente"]')!;
  const previous=page.querySelector<HTMLButtonElement>('[aria-label="Semana anterior"]')!;
  next.click();expect(c.date).toBe('2026-01-05');
  fixture.detectChanges();
  previous.click();expect(c.date).toBe('2025-12-29');
  c.writing.set(true);fixture.detectChanges();next.click();expect(c.date).toBe('2025-12-29');
 });
 it('keeps the week visible while selecting only one day without changing bookings',()=>{
  const buttons=fixture.nativeElement.querySelectorAll('.day-header button') as NodeListOf<HTMLButtonElement>;
  expect(buttons.length).toBe(7);
  expect(fixture.nativeElement.querySelectorAll('article.day').length).toBe(1);
  buttons[1].click();fixture.detectChanges();
  expect(c.visibleDays()[0].date).toBe(c.days()[1].date);
  expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
  expect(c.days()[0].bookings[0].id).toBe('1');
  c.writing.set(true);c.selectDay(c.days()[2].date);
  expect(c.visibleDays()[0].date).toBe(c.days()[1].date);
 });
 it('starts the current week today and keeps past bookings available by date',async()=>{
  vi.setSystemTime(new Date('2030-01-10T12:00:00Z'));
  c.changeDate(c.dateToday());
  await fixture.whenStable();
  fixture.detectChanges();
  const page=fixture.nativeElement as HTMLElement;
  const columns=()=>[...page.querySelectorAll('.day-header')].map(day=>day.getAttribute('data-date'));
  expect(columns()).toEqual(['2030-01-10','2030-01-11','2030-01-12','2030-01-13']);
  expect(page.querySelector('[data-booking-id="1"]')).toBeNull();

  page.querySelector<HTMLButtonElement>('[aria-label="Semana anterior"]')!.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(columns()[0]).toBe('2029-12-31');
  page.querySelector<HTMLButtonElement>('[aria-label="Semana siguiente"]')!.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(columns()[0]).toBe('2030-01-10');

  c.changeDate('2030-01-07');
  await fixture.whenStable();
  fixture.detectChanges();
  expect(columns()[0]).toBe('2030-01-07');
  expect(page.querySelector('[data-booking-id="1"]')).not.toBeNull();

  vi.setSystemTime(new Date('2030-01-13T12:00:00Z'));
  c.changeDate(c.dateToday());
  await fixture.whenStable();
  fixture.detectChanges();
  expect(columns()).toEqual(['2030-01-13']);
  expect(page.querySelector('.timeline-grid')?.classList.contains('single-day')).toBe(true);
 });
 it('keeps the current-time line visible as the clock advances on an empty agenda',()=>{
  c.days.set([]);
  c.date='2030-01-07';
  c.selectedDay.set('2030-01-07');
  const page=fixture.nativeElement as HTMLElement;
  const ticks=()=>[...page.querySelectorAll('.hour-axis span')].map(tick=>tick.textContent?.trim());
  const showHour=(hour:number)=>c.clock.set(new Date(2030,0,7,hour).getTime());

  showHour(12);
  fixture.detectChanges();
  expect(page.querySelector('.now-line time')?.textContent?.trim()).toBe('12:00');
  expect(ticks()).toEqual(['11:00','12:00','13:00']);

  showHour(13);
  fixture.detectChanges();
  expect(page.querySelector('.now-line time')?.textContent?.trim()).toBe('13:00');
  expect(ticks()).toEqual(['12:00','13:00','14:00']);
 });
 it('filters teleconsultations using the booking snapshot and the active agenda modality',async()=>{
  const virtual={...clinic('2'),modality:'TELECONSULTATION'};
  clinics.listClinics.mockReturnValue(of({items:[clinic('1'),virtual],totalElements:2}));
  const online={...b,id:'2',clinicId:'2',clinicSnapshot:{...b.clinicSnapshot,modality:'TELECONSULTATION'}};
  api.list.mockReturnValue(of({items:[b,online],totalElements:2}));
  c.modalityFilter='TELECONSULTATION';
  await c.load();
  expect(c.days()[0].bookings.map(booking=>booking.id)).toEqual(['2']);
  expect(c.days()[0].slots.map(slot=>slot.clinic.id)).toEqual(['2']);
 });
 it('does not truncate paginated bookings or clinics',async()=>{clinics.listClinics.mockImplementation(({page}:any)=>of({items:[clinic(page?'2':'1')],totalElements:2}));api.list.mockImplementation((_f:any,_t:any,page:number)=>of({items:[{...b,id:String(page+1)}],totalElements:2}));await c.load();expect(c.clinics().length).toBe(2);expect(c.days()[0].bookings.length).toBe(2);});
 it('isolates late calendar responses after changing clinic',async()=>{const delayed=new Subject<any>();api.list.mockReturnValueOnce(delayed);const pending=c.load();await Promise.resolve();await Promise.resolve();c.changeClinic('2');await fixture.whenStable();delayed.next({items:[b],totalElements:1});delayed.complete();await pending;expect(c.days().every(d=>d.bookings.every(b=>b.clinicId==='2')&&d.slots.every(s=>s.clinic.id==='2'))).toBe(true);});
 it('isolates late detail responses from a different booking',async()=>{const delayed=new Subject<Booking>();api.get.mockReturnValueOnce(delayed).mockReturnValueOnce(of({...b,id:"2"}));const old=c.openBooking(b);await c.openBooking({...b,id:'2'});delayed.next(b);delayed.complete();await old;expect(c.selected()?.id).toBe('2');});
 it('blocks double submit and reuses the same key on network retry preserving fields',async()=>{c.openSlot(c.days()[0].slots[0]);c.contactName='Madre';c.differentPerson=true;c.attendeeName='Hijo';c.contactPhone='+5492234951234';c.portalDraft={document:'12345678',email:'solicitante@example.test',answers:{}};await c.loadBookingForm();const delayed=new Subject<Booking>();api.create.mockReturnValueOnce(delayed);const pending=c.create();void c.create();expect(api.create).toHaveBeenCalledTimes(1);delayed.error({status:0});await pending;expect(c.contactName).toBe('Madre');expect(c.attendeeName).toBe('Hijo');const firstKey=api.create.mock.calls[0][1];await c.create();expect(api.create.mock.calls[1][1]).toBe(firstKey);expect(api.create.mock.calls[0][0].attendeeName).toBe('Hijo');});
 it('409 preserves draft, prevents stale writes and permits an explicitly refreshed slot',async()=>{c.openSlot(c.days()[0].slots[0]);c.contactName='Conservar';c.contactPhone='+5492234951234';c.portalDraft={document:'12345678',email:'solicitante@example.test',answers:{}};await c.loadBookingForm();api.create.mockReturnValueOnce(throwError(()=>({status:409,error:{code:'BOOKING_SLOT_UNAVAILABLE'}})));await c.create();expect(c.contactName).toBe('Conservar');expect(c.conflict()).toBe(true);await c.create();expect(api.create).toHaveBeenCalledTimes(1);await fixture.whenStable();c.refreshCreateSlot();expect(c.contactName).toBe('Conservar');expect(c.conflict()).toBe(false);});
 it('expired/revoked rights block actions, retries keep fields, downgrade permits status only',async()=>{c.openSlot(c.days()[0].slots[0]);c.contactName='Conservar';const value=caps();value.entitlements.validUntil=new Date(Date.now()-1).toISOString();c.capabilities.set(value as any);expect(c.allowed()).toBe(false);await c.create();expect(api.create).not.toHaveBeenCalled();clinics.getCapabilities.mockReturnValue(of({...caps(),entitlements:{...caps().entitlements,clinicManagement:false}}));await c.retryCapabilities();expect(c.allowed()).toBe(false);expect(c.contactName).toBe('Conservar');c.capabilities.set({...caps(),entitlements:{...caps().entitlements,max_clinics:0}} as any);expect(c.canBook()).toBe(false);expect(c.allowed()).toBe(true);});
 it('clears patient and booking data when owner changes',async()=>{await c.openBooking(b);user.set(null);fixture.detectChanges();await fixture.whenStable();expect(c.selected()).toBeNull();expect(c.days()).toEqual([]);expect(c.clinics()).toEqual([]);});
 it('shows the persisted specialty and clinic in calendar and detail',async()=>{await c.openBooking(b);fixture.detectChanges();expect(fixture.nativeElement.textContent).toContain('Medicina General histórica');expect(fixture.nativeElement.textContent).toContain('Sede original');expect(c.selected()?.specialtyContextId).toBe('101');});
 it('keeps agenda actions separate from a legacy clinical link',async()=>{
  const booking={...b,patientId:'44',specialtyContextId:'202'};
  api.get.mockReturnValueOnce(of(booking));
  api.events.mockReturnValueOnce(of({items:[
   {kind:'CREATED',version:'1',actorId:'owner',occurredAt:b.start,before:null,after:b},
   {kind:'PATIENT_LINKED',version:'2',actorId:'owner',occurredAt:b.start,before:b,after:booking},
  ]}));
  await c.openBooking(booking);fixture.detectChanges();
  const detail=fixture.nativeElement.querySelector('.editor') as HTMLElement;
  expect(detail.textContent).toContain('Solicitante');
  expect(detail.textContent).toContain('Cancelar turno');
  expect(detail.textContent).toContain('Reprogramar');
  expect(detail.textContent).not.toMatch(/ficha|historia clínica/i);
  expect(detail.querySelector('a[href*="/records/"]')).toBeNull();
  expect(c.events().map(event=>event.kind)).toEqual(['CREATED']);
 });
 it('disambiguates DST repeated hours and groups civil dates per clinic',()=>{expect(localTime('2026-11-01T05:30:00Z','America/New_York')).toBe('01:30');expect(localTime('2026-11-01T06:30:00Z','America/New_York')).toBe('01:30');expect(offsetLabel('2026-11-01T05:30:00Z','America/New_York')).not.toBe(offsetLabel('2026-11-01T06:30:00Z','America/New_York'));expect(civilDate('2026-11-01T01:00:00Z','America/Argentina/Buenos_Aires')).toBe('2026-10-31');expect(civilDate('2026-11-01T01:00:00Z','Pacific/Auckland')).toBe('2026-11-01');});
 it('searches previous booking contacts by DNI and autocompletes only active form answers',async()=>{
  api.form.mockReturnValue(of({version:'2',questions:[{key:'obra_social',label:'Obra social',required:false}]}));
  api.searchContacts.mockReturnValue(of({items:[{
   bookingId:'77',
   contactName:'María Gómez',
   contactPhone:'+5491155552222',
   attendeeName:'Lucas Gómez',
   differentPerson:true,
   document:'34123456',
   email:'maria@example.test',
   answers:{obra_social:'OSDE 210',obsoleta:'Valor viejo'},
   lastBookingStart:'2026-11-14T13:00:00Z',
   lastClinicName:'Sede 1',
  }]}));
  c.openSlot(c.days()[0].slots[0]);
  await fixture.whenStable();
  fixture.detectChanges();
  await c.runContactSearch('34.123.456');
  fixture.detectChanges();
  const page=fixture.nativeElement as HTMLElement;
  const option=page.querySelector<HTMLButtonElement>('#booking-contact-option-0')!;
  expect(option).not.toBeNull();
  expect(option.textContent).toContain('Lucas Gómez');
  expect(option.textContent).toContain('DNI 34.123.456');
  option.click();
  fixture.detectChanges();
  expect(c.contactName).toBe('María Gómez');
  expect(c.contactPhone).toBe('+5491155552222');
  expect(c.differentPerson).toBe(true);
  expect(c.attendeeName).toBe('Lucas Gómez');
  expect(c.portalDraft).toEqual({document:'34123456',email:'maria@example.test',answers:{obra_social:'OSDE 210'}});
  expect(page.querySelector('.applied-contact-banner')?.textContent).toContain('Datos cargados');
  page.querySelector<HTMLButtonElement>('.applied-contact-clear')!.click();
  fixture.detectChanges();
  expect(c.contactName).toBe('');
  expect(c.portalDraft.document).toBe('');
 });
 it('prefills a new booking from an existing booking detail across date navigation',async()=>{
  api.form.mockReturnValue(of({version:'2',questions:[{key:'obra_social',label:'Obra social',required:false}]}));
  api.publicDetails.mockReturnValue(of({
   reference:'ref-1',formVersion:'1',form:{version:'1',questions:[]},
   answers:{obra_social:'Swiss Medical'},documentCountry:'AR',documentType:'DNI',document:'30111222',email:'pac@example.test',
  }));
  await c.openBooking(b);
  fixture.detectChanges();
  const page=fixture.nativeElement as HTMLElement;
  page.querySelector<HTMLButtonElement>('#booking-repeat')!.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(c.pendingRepeatContact()?.document).toBe('30111222');
  expect(page.querySelector('.repeat-contact-banner')?.textContent).toContain('Persona atendida');
  c.changeDate('2030-01-14');
  await fixture.whenStable();
  fixture.detectChanges();
  expect(c.pendingRepeatContact()?.document).toBe('30111222');
  c.openSlot(c.days()[0].slots[0]);
  await fixture.whenStable();
  fixture.detectChanges();
  expect(c.pendingRepeatContact()).toBeNull();
  expect(c.contactName).toBe('Solicitante');
  expect(c.differentPerson).toBe(true);
  expect(c.attendeeName).toBe('Persona atendida');
  expect(c.portalDraft).toEqual({document:'30111222',email:'pac@example.test',answers:{obra_social:'Swiss Medical'}});
 });
 it('offers to copy a valid DNI when no previous booking matches',async()=>{
  api.searchContacts.mockReturnValue(of({items:[]}));
  c.openSlot(c.days()[0].slots[0]);
  await fixture.whenStable();
  c.contactSearchModel.set({query:'38.456.789'});
  await c.runContactSearch('38.456.789');
  fixture.detectChanges();
  const page=fixture.nativeElement as HTMLElement;
  const copyBtn=page.querySelector<HTMLButtonElement>('.contact-lookup-action')!;
  expect(copyBtn.textContent).toContain('38.456.789');
  copyBtn.click();
  fixture.detectChanges();
  expect(c.portalDraft.document).toBe('38456789');
 });
 it('bridges a booking with DNI to create or open the patient record',async()=>{
  const router=TestBed.inject(Router);
  const navSpy=vi.spyOn(router,'navigate').mockResolvedValue(true);
  api.publicDetails.mockReturnValue(of({
   reference:'ref-2',formVersion:'1',form:{version:'1',questions:[{key:'q_nac',label:'Nacionalidad',required:false}]},
   answers:{q_nac:'Argentina'},documentCountry:'AR',documentType:'DNI',document:'31222333',email:'nuevo@example.test',
  }));
  api.contactFromBooking.mockReturnValueOnce(of({items:[{
   bookingId:'1',contactName:'Solicitante',contactPhone:'123',attendeeName:'Persona atendida',differentPerson:true,
   document:'31222333',email:'nuevo@example.test',answers:{q_nac:'Argentina'},lastBookingStart:b.start,lastClinicName:'Sede 1',
  }]}));
  await c.openBooking(b);
  fixture.detectChanges();
  const page=fixture.nativeElement as HTMLElement;
  const bridgeBtn=page.querySelector<HTMLButtonElement>('#booking-patient-bridge')!;
  expect(bridgeBtn.textContent).toContain('Registrar paciente');
  bridgeBtn.click();
  await fixture.whenStable();
  expect(navSpy).toHaveBeenCalledWith(['/patients/new']);
  const draft=TestBed.inject(PatientPrefillService).takeDraft('doctor');
  expect(draft?.candidate.document).toBe('31222333');
  expect(draft?.candidate.questionLabels?.['q_nac']).toBe('Nacionalidad');

  api.contactFromBooking.mockReturnValueOnce(of({items:[{
   bookingId:'1',registeredRecordId:'88',contactName:'Solicitante',contactPhone:'123',attendeeName:'Persona atendida',
   differentPerson:true,document:'31222333',email:'nuevo@example.test',answers:{},lastBookingStart:b.start,lastClinicName:'Sede 1',
  }]}));
  await c.openBooking(b);
  fixture.detectChanges();
  const viewBtn=page.querySelector<HTMLButtonElement>('#booking-patient-bridge')!;
  expect(viewBtn.textContent).toContain('Ver paciente');
  viewBtn.click();
  await fixture.whenStable();
  expect(navSpy).toHaveBeenCalledWith(['/patients',88]);
 });
 it('searches patient bookings globally, shows stats, and batch-cancels selected confirmed bookings',async()=>{
  const secondBooking:Booking={...b,id:'2',start:'2030-01-08T10:00:00Z',end:'2030-01-08T10:30:00Z',version:'3'};
  const candidate={
   bookingId:'1',contactName:'Solicitante',contactPhone:'+5491155551111',attendeeName:'Persona atendida',
   differentPerson:true,document:'34123456',email:'pac@example.test',upcomingCount:2,totalCount:4,
   lastBookingStart:b.start,lastClinicName:'Sede 1',
  };
  api.searchPatientBookings.mockReturnValue(of({patients:[candidate]}));
  api.patientBookingsDetail.mockReturnValue(of({
   patient:candidate,
   stats:{total:4,upcoming:2,attended:1,noShow:1,cancelled:0,lastBookingStart:'2030-01-02T09:00:00Z'},
   upcoming:[b,secondBooking],
   recent:[],
  }));
  api.batchCancel.mockReturnValue(of({cancelled:[{...b,status:'CANCELLED',version:'2'},{...secondBooking,status:'CANCELLED',version:'4'}],count:2}));

  const page=fixture.nativeElement as HTMLElement;
  const searchInput=page.querySelector<HTMLInputElement>('#agenda-patient-search')!;
  expect(searchInput).not.toBeNull();
  searchInput.value='34123456';
  searchInput.dispatchEvent(new Event('input'));
  fixture.detectChanges();
  await new Promise(resolve=>setTimeout(resolve,300));
  fixture.detectChanges();

  const option=page.querySelector<HTMLButtonElement>('#global-patient-option-0')!;
  expect(option).not.toBeNull();
  expect(option.textContent).toContain('2 vigentes');
  option.click();
  await fixture.whenStable();
  fixture.detectChanges();

  expect(page.querySelector('.patient-stats')?.textContent).toContain('02/01/2030');
  const checkboxes=page.querySelectorAll<HTMLInputElement>('.patient-booking-row input[type="checkbox"]');
  expect(checkboxes.length).toBe(2);
  page.querySelector<HTMLButtonElement>('.select-all-btn')!.click();
  fixture.detectChanges();

  const reasonEl=page.querySelector<HTMLTextAreaElement>('#batch-cancel-reason')!;
  expect(reasonEl).not.toBeNull();
  const submitBtn=page.querySelector<HTMLButtonElement>('.batch-cancel-submit')!;
  expect(submitBtn.disabled).toBe(true);
  reasonEl.value='Cambio de agenda del profesional.';
  reasonEl.dispatchEvent(new Event('input'));
  fixture.detectChanges();
  expect(submitBtn.disabled).toBe(false);

  submitBtn.click();
  await fixture.whenStable();
  fixture.detectChanges();
  expect(api.batchCancel).toHaveBeenCalledWith(
   [{id:'1',expectedVersion:'1'},{id:'2',expectedVersion:'3'}],
   'Cambio de agenda del profesional.',
   expect.any(String),
  );
 });
 it('creates an overbooking at any date/time/duration and renders distinct overbooking badge and styling',async()=>{
  const overbooking:Booking={
   ...b,id:'99',start:'2030-01-12T22:15:00Z',end:'2030-01-12T22:35:00Z',
   contactName:'Paciente Sobreturno',attendeeName:'Paciente Sobreturno',
   isOverbooking:true,provenance:{kind:'OVERBOOKING',slotMinutes:20,timezone:'UTC'},
  };
  api.create.mockReturnValueOnce(of(overbooking));
  api.list.mockReturnValue(of({items:[b,overbooking],totalElements:2}));
  const page=fixture.nativeElement as HTMLElement;
  const overBtn=page.querySelector<HTMLButtonElement>('#agenda-add-overbooking')!;
  expect(overBtn).not.toBeNull();
  overBtn.click();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();

  expect(c.overbookingMode()).toBe(true);
  c.overbookingModel.set({clinicId:'1',specialtyContextId:'101',date:'2030-01-12',time:'22:15',durationMinutes:'20'});
  c.contactName='Paciente Sobreturno';
  c.contactPhone='+5491155551234';
  c.portalDraft={document:'34123456',email:'sobre@example.test',answers:{}};
  await c.create();
  fixture.detectChanges();

  expect(api.create).toHaveBeenCalledWith(
   expect.objectContaining({
    clinicId:'1',
    start:'2030-01-12T22:15:00.000Z',
    isOverbooking:true,
    durationMinutes:20,
    specialtyContextId:'101',
   }),
   expect.any(String),
  );
  const gridEvent=page.querySelector('.event[data-booking-id="99"]');
  expect(gridEvent?.classList.contains('is-overbooking')).toBe(true);
  expect(gridEvent?.textContent).toContain('Sobreturno');
  expect(page.querySelector('.detail-summary-badges')?.textContent).toContain('Sobreturno');
 });

});
