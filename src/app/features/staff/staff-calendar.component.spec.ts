import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { CalendarPageComponent } from '../calendar/calendar-page.component';
import { BookingsService } from '../calendar/bookings.service';
import { ClinicsService } from '../clinics/clinics.service';
import { SchedulesService } from '../schedules/schedules.service';
import { Assignment, StaffPermission, StaffService } from './staff.service';

const assignment: Assignment = {
  ownerId: 'doctor', accessId: 'access', clinicId: '1', clinicName: 'Consultorio',
  timezone: 'UTC', permissions: ['view', 'create', 'cancel', 'status', 'reschedule'], validUntil: '2099-01-01T00:00:00Z',
};
const start = '2030-01-07T09:00:00Z';
const booking = {
  id: '1', clinicId: '1', start, end: '2030-01-07T09:30:00Z', status: 'CONFIRMED', version: '1',
  contactName: 'Solicitante', contactPhone: '123', createdAt: '', updatedAt: '', specialtyContextId: '101',
};
const slot = { start, end: booking.end, specialtyContextId: '101' };
const availability = { days: [{ date: '2030-01-07', slots: [slot] }] };
const portal = { version: '1', questions: [] };

describe('Shared calendar for Secretaría', () => {
  const ownerCalls = vi.fn(() => { throw Error('Unexpected medical API'); });
  let api: Record<'assignments' | 'bookings' | 'availability' | 'bookingForm' | 'searchBookingContacts' | 'bookingContactFromBooking' | 'searchPatientBookings' | 'patientBookingsDetail' | 'batchCancel' | 'create' | 'reschedule' | 'status', ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    api = {
      assignments: vi.fn().mockResolvedValue({items: [assignment]}),
      bookings: vi.fn().mockResolvedValue({items: [booking], hasMore: false}),
      availability: vi.fn().mockResolvedValue(availability),
      bookingForm: vi.fn().mockResolvedValue(portal),
      searchBookingContacts: vi.fn().mockResolvedValue({items: []}),
      bookingContactFromBooking: vi.fn().mockResolvedValue({items: []}),
      searchPatientBookings: vi.fn().mockResolvedValue({patients: []}),
      patientBookingsDetail: vi.fn(),
      batchCancel: vi.fn(),
      create: vi.fn(), reschedule: vi.fn(), status: vi.fn(),
    };
    TestBed.configureTestingModule({
      imports: [CalendarPageComponent],
      providers: [
        provideRouter([]),
        {provide: ActivatedRoute, useValue: {snapshot: {data: {staffAgenda: true}}, root: null}},
        {provide: StaffService, useValue: {...api, activationRecovery: signal('')}},
        {provide: AuthService, useValue: {currentUser: ownerCalls}},
        {provide: WorkspaceStore, useValue: {loadContexts: ownerCalls}},
        {provide: ClinicsService, useValue: {getCapabilities: ownerCalls, listClinics: ownerCalls}},
        {provide: BookingsService, useValue: {list: ownerCalls, get: ownerCalls, form: ownerCalls, create: ownerCalls}},
        {provide: SchedulesService, useValue: {availability: ownerCalls}},
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    ownerCalls.mockClear();
    document.defaultView?.localStorage?.removeItem('doctorchart.staff.lastAgenda');
  });

  async function open(permissions: StaffPermission[] = assignment.permissions) {
    api.assignments.mockResolvedValue({items: [{...assignment, permissions}]});
    const fixture = TestBed.createComponent(CalendarPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const component = fixture.componentInstance;
    component.changeDate('2030-01-07');
    await fixture.whenStable();
    fixture.detectChanges();
    return {fixture, component};
  }

  it('shares calendar and booking details while hiding writes and clinical links in read-only mode', async () => {
    const {fixture, component} = await open(['view']);
    expect(component.staff?.assignment()?.clinicId).toBe('1');
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelectorAll('.day-header button').length).toBe(7);
    expect(element.querySelector('.manual-booking')).toBeNull();
    expect(element.querySelector<HTMLButtonElement>('.calendar-board .available-slot')?.disabled).toBe(true);
    expect(element.textContent).not.toContain('Gestionar consultorios');
    element.querySelector<HTMLButtonElement>('.calendar-board [data-booking-id="1"]')!.click();
    fixture.detectChanges();
    expect(element.querySelector('.editor')).not.toBeNull();
    expect(element.textContent).not.toMatch(/Abrir ficha|Reprogramar|Cancelar turno|Historial de modificaciones/);
    await component.status('CANCELLED');
    expect(api.status).not.toHaveBeenCalled();
    expect(ownerCalls).not.toHaveBeenCalled();
  });

  it('allows rescheduling without granting manual booking or status changes', async () => {
    const {fixture, component} = await open(['view', 'reschedule']);
    await component.openBooking(component.days()[0].bookings[0]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#booking-move')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.manual-form')).toBeNull();
    await component.beginMove();
    expect(component.targetSlots()[0].specialtyContextId).toBe('101');
    component.moveStart = start;
    api.reschedule.mockResolvedValue(booking);
    await component.move();
    expect(api.reschedule).not.toHaveBeenCalled();
    component.changeReason = '  Cambio de disponibilidad del profesional.  ';
    await component.move();
    expect(api.reschedule).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ownerId: assignment.ownerId}), expect.objectContaining({id: booking.id}),
      assignment.clinicId, start, expect.any(String), 'Cambio de disponibilidad del profesional.',
    );
    expect(api.status).not.toHaveBeenCalled();
    expect(ownerCalls).not.toHaveBeenCalled();
  });

  it('sends the cancellation reason using the delegated staff endpoint', async () => {
    const {component} = await open(['view', 'cancel']);
    await component.openBooking(component.days()[0].bookings[0]);
    api.status.mockResolvedValue({...booking, status:'CANCELLED', version:'2'});
    await component.status('CANCELLED');
    expect(component.editor()).toBe('cancel');
    await component.status('CANCELLED');
    expect(api.status).not.toHaveBeenCalled();
    component.changeReason = 'El consultorio estará cerrado.';
    await component.status('CANCELLED');
    expect(api.status).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ownerId: assignment.ownerId}), expect.objectContaining({id: booking.id}),
      'CANCELLED', expect.any(String), 'El consultorio estará cerrado.',
    );
    expect(ownerCalls).not.toHaveBeenCalled();
  });

  it('keeps the shared manual draft after a conflict and prevents a second submission', async () => {
    const {component} = await open();
    component.openSlot(component.days()[0].slots[0]);
    await component.loadBookingForm();
    component.contactName = 'Solicitante';
    component.contactPhone = '+5491123456789';
    component.portalDraft = {document: '90000001', email: 'example@example.test', answers: {}};
    let reject!: (error: unknown) => void;
    api.create.mockReturnValue(new Promise((_, fail) => {reject = fail;}));
    const first = component.create();
    void component.create();
    expect(api.create).toHaveBeenCalledOnce();
    expect(api.create.mock.calls[0][1]).toMatchObject({specialtyContextId: '101'});
    reject({status: 409, error: {code: 'BOOKING_SLOT_UNAVAILABLE'}});
    await first;
    expect(component.contactName).toBe('Solicitante');
    expect(component.conflict()).toBe(true);
    expect(component.editorError()).toContain('se conservaron');
  });

  it('auto-selects the first doctor and clinic and switches cleanly between doctors and clinics', async () => {
    const first = {...assignment, doctorName: 'Dra. Álvarez'};
    const second = {...assignment, ownerId: 'other', accessId: 'other-access', clinicId: '2', clinicName: 'Norte', doctorName: 'Dr. Blanco'};
    const third = {...second, clinicId: '3', clinicName: 'Sur'};
    api.assignments.mockResolvedValue({items: [first, second, third]});
    const fixture = TestBed.createComponent(CalendarPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise(resolve => setTimeout(resolve, 0));
    fixture.detectChanges();

    const component = fixture.componentInstance;
    expect(component.staff?.doctorId()).toBe(first.ownerId);
    expect(component.staff?.assignment()?.clinicId).toBe('1');
    expect(api.bookings.mock.lastCall?.[0]).toEqual(first);

    component.changeStaffDoctor(second.ownerId);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.staff?.doctorId()).toBe(second.ownerId);
    expect(component.staff?.assignment()?.clinicId).toBe('2');
    expect(api.bookings.mock.lastCall?.[0]).toEqual(second);

    component.changeStaffAssignment('other|3');
    await fixture.whenStable();
    expect(api.bookings.mock.lastCall?.[0]).toEqual(third);

    api.assignments.mockResolvedValue({items: [first]});
    await component.load();
    expect(component.staff?.doctorId()).toBe(first.ownerId);
    expect(component.staff?.assignment()?.clinicId).toBe('1');
  });

  it('blocks expired access and ignores a late result from a different assignment', async () => {
    const {fixture, component} = await open();
    const second = {...assignment, clinicId: '2', clinicName: 'Otro consultorio'};
    api.assignments.mockResolvedValue({items: [assignment, second]});
    let resolve!: (value: typeof availability) => void;
    api.availability.mockReturnValueOnce(new Promise(done => {resolve = done;}))
      .mockResolvedValue({days: []});
    const pending = component.load();
    await Promise.resolve();
    component.changeStaffAssignment('doctor|2');
    await fixture.whenStable();
    resolve(availability);
    await pending;
    expect(component.staff?.assignment()?.clinicId).toBe('2');
    expect(component.days().every(day => !day.slots.length && !day.bookings.length)).toBe(true);
    component.staff!.assignments.set([{...second, validUntil: '2000-01-01T00:00:00Z'}]);
    expect(component.allowed()).toBe(false);
    expect(component.canBook()).toBe(false);
  });

  it('proactively renews a 60s staff lease before expiry and preserves calendar access after saving a booking', async () => {
    vi.useFakeTimers();
    try {
      const baseMs = Date.parse('2030-01-07T08:00:00Z');
      vi.setSystemTime(baseMs);
      const lease = (offsetSeconds: number) => ({
        serverNow: new Date(Date.now()).toISOString(),
        items: [{...assignment, validUntil: new Date(Date.now() + offsetSeconds * 1000).toISOString()}],
      });
      api.assignments
        .mockResolvedValueOnce(lease(60))
        .mockResolvedValueOnce(lease(60));

      const fixture = TestBed.createComponent(CalendarPageComponent);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(0);
      fixture.detectChanges();
      const component = fixture.componentInstance;

      expect(component.allowed()).toBe(true);
      expect(api.assignments).toHaveBeenCalledTimes(1);

      // Advance 46s: proactive renewal fires at 45s (15s before 60s expiry) and refreshes validUntil.
      await vi.advanceTimersByTimeAsync(46_000);
      fixture.detectChanges();
      expect(api.assignments.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(component.allowed()).toBe(true);

      // Advance past the original 60s boundary (total 65s): calendar remains accessible, never showing the permission error.
      await vi.advanceTimersByTimeAsync(19_000);
      fixture.detectChanges();
      expect(component.allowed()).toBe(true);
      expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Acceso a la agenda no disponible');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps calendar usable under bounded grace on transient reload errors after saving, and revokes on 403', async () => {
    vi.useFakeTimers();
    try {
      const baseMs = Date.parse('2030-01-07T08:00:00Z');
      vi.setSystemTime(baseMs);
      api.assignments.mockResolvedValueOnce({
        serverNow: new Date(baseMs).toISOString(),
        items: [{...assignment, validUntil: new Date(baseMs + 5_000).toISOString()}],
      });
      const fixture = TestBed.createComponent(CalendarPageComponent);
      fixture.detectChanges();
      await vi.advanceTimersByTimeAsync(0);
      const component = fixture.componentInstance;
      expect(component.allowed()).toBe(true);

      // Simulate reload right after saving hitting a transient 503 while lease is about to expire.
      api.assignments.mockRejectedValueOnce({status: 503, error: {code: 'ENTITLEMENTS_UNAVAILABLE'}});
      await component.load();
      await vi.advanceTimersByTimeAsync(6_000);
      fixture.detectChanges();
      expect(component.allowed()).toBe(true);
      expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Acceso a la agenda no disponible');

      // Explicit 403 revocation must drop access immediately (no grace).
      api.assignments.mockRejectedValueOnce({status: 403, error: {code: 'SECRETARY_MANAGEMENT_DISABLED'}});
      await component.load();
      fixture.detectChanges();
      expect(component.allowed()).toBe(false);
      expect(component.error()).toContain('cobertura del profesional');
    } finally {
      vi.useRealTimers();
    }
  });

  it('autocompletes previous patients via delegated staff endpoints without calling medical APIs', async () => {
    const suggestion = {
      bookingId: '1',
      contactName: 'Laura Díaz',
      contactPhone: '+5491140001111',
      attendeeName: 'Laura Díaz',
      differentPerson: false,
      document: '28111222',
      email: 'laura@example.test',
      answers: {},
      lastBookingStart: start,
      lastClinicName: 'Consultorio',
    };
    api.searchBookingContacts.mockResolvedValue({items: [suggestion]});
    api.bookingContactFromBooking.mockResolvedValue({items: [suggestion]});
    const {fixture, component} = await open(['view', 'create']);

    component.openSlot(component.days()[0].slots[0]);
    await fixture.whenStable();
    await component.runContactSearch('28111222');
    fixture.detectChanges();
    expect(api.searchBookingContacts).toHaveBeenCalledWith(expect.objectContaining({clinicId: '1'}), '28111222', 8);
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('#booking-contact-option-0')!.click();
    fixture.detectChanges();
    expect(component.contactName).toBe('Laura Díaz');
    expect(component.portalDraft.document).toBe('28111222');

    await component.openBooking(component.days()[0].bookings[0]);
    fixture.detectChanges();
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('#booking-repeat')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.bookingContactFromBooking).toHaveBeenCalledWith(expect.objectContaining({clinicId: '1'}), '1');
    expect(component.pendingRepeatContact()?.document).toBe('28111222');
    expect(ownerCalls).not.toHaveBeenCalled();
  });

  it('uses delegated staff endpoints for global patient lookup and hides multi-cancel checkboxes without cancel permission', async () => {
    const candidate = {
      bookingId: '1', contactName: 'Solicitante', contactPhone: '123', attendeeName: 'Solicitante',
      differentPerson: false, document: '28111222', email: 'laura@example.test',
      upcomingCount: 1, totalCount: 1, lastBookingStart: start, lastClinicName: 'Consultorio',
    };
    api.searchPatientBookings.mockResolvedValue({patients: [candidate]});
    api.patientBookingsDetail.mockResolvedValue({
      patient: candidate,
      stats: {total: 1, upcoming: 1, attended: 0, noShow: 0, cancelled: 0, lastBookingStart: start},
      upcoming: [booking],
      recent: [],
    });

    const {fixture} = await open(['view']);
    const page = fixture.nativeElement as HTMLElement;
    const input = page.querySelector<HTMLInputElement>('#agenda-patient-search')!;
    input.value = '28111222';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 300));
    fixture.detectChanges();

    expect(api.searchPatientBookings).toHaveBeenCalledWith(expect.objectContaining({clinicId: '1'}), '28111222', 8);
    page.querySelector<HTMLButtonElement>('#global-patient-option-0')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(page.querySelector('.patient-panel')).not.toBeNull();
    expect(page.querySelectorAll('.patient-booking-row input[type="checkbox"]').length).toBe(0);
    expect(ownerCalls).not.toHaveBeenCalled();
  });

  it('hides overbooking creation in read-only mode and allows staff with create permission to create overbookings', async () => {
    const readonlyView = await open(['view']);
    expect((readonlyView.fixture.nativeElement as HTMLElement).querySelector('#agenda-add-overbooking')).toBeNull();
    readonlyView.fixture.destroy();

    const createdOverbooking = {
      ...booking, id: '55', start: '2030-01-07T09:00:00Z', end: '2030-01-07T09:15:00Z', isOverbooking: true,
    };
    api.create.mockResolvedValue(createdOverbooking);
    const {fixture, component} = await open(['view', 'create']);
    const page = fixture.nativeElement as HTMLElement;
    const addBtn = page.querySelector<HTMLButtonElement>('#agenda-add-overbooking')!;
    expect(addBtn).not.toBeNull();
    addBtn.click();
    fixture.detectChanges();
    await fixture.whenStable();

    component.overbookingModel.set({clinicId: '1', specialtyContextId: '', date: '2030-01-07', time: '09:00', durationMinutes: '15'});
    component.contactName = 'Urgencia Secretaría';
    component.contactPhone = '+5491155551234';
    component.portalDraft = {document: '32111222', email: 'urg@example.test', answers: {}};
    await component.create();

    expect(api.create).toHaveBeenCalledWith(
      expect.objectContaining({clinicId: '1'}),
      expect.objectContaining({isOverbooking: true, durationMinutes: 15, start: '2030-01-07T09:00:00.000Z'}),
      expect.any(String),
    );
    expect(ownerCalls).not.toHaveBeenCalled();
  });
});
