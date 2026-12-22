import { PhoneDisplayPipe } from '../../shared/phone-input/phone-display.pipe';
import { PhoneInputComponent } from '../../shared/phone-input/phone-input.component';
import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  computed,
  effect,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { FormField, form, maxLength, required } from '@angular/forms/signals';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import {
  lucideBuilding2,
  lucideCalendarPlus,
  lucideCheck,
  lucideClock,
  lucideCopy,
  lucideExternalLink,
  lucidePlus,
  lucideRefreshCw,
  lucideSearch,
  lucideSlidersHorizontal,
  lucideUserCheck,
  lucideUserPlus,
  lucideVideo,
  lucideX,
} from '@ng-icons/lucide';
import { firstValueFrom } from 'rxjs';
import { DatePickerComponent } from '../../shared/date-picker/date-picker.component';
import {
  SearchableSelectComponent,
  SearchableSelectOption,
} from '../../shared/searchable-select/searchable-select.component';
import { AuthService } from '../../core/services/auth.service';
import { ServerClockService } from '../../core/services/server-clock.service';
import { WorkspaceStore } from '../../core/services/workspace.store';
import { ClinicsService } from '../clinics/clinics.service';
import {
  AppointmentModality,
  Clinic,
  ClinicCapabilities,
  formatClinicWithModality,
  invalidateCapabilitiesForError,
  isCapabilityVerified,
  modalityLabel,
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
import { SchedulesService } from '../schedules/schedules.service';
import { BookingsService } from './bookings.service';
import { GoogleMeetService } from '../../core/services/google-meet.service';
import { httpErrorMessage } from '../../core/utils/user-error';
import { FEATURE_FLAGS } from '../../core/config/feature-flags';
import { PublicBookingDetails, PublicBookingForm } from '../../core/models/booking-publication.model';
import { BookingPortalFieldsComponent, bookingPortalIntake, isBookingPortalValid } from './booking-portal-fields.component';
import {
  Booking,
  BookingContactSuggestion,
  BookingEvent,
  BookingPortalIdentity,
  BookingState,
  BookingStatus,
  STATUS_LABELS,
  bookingState,
  bookingStatusLabel,
  transitions,
  addDays,
  civilDate,
  localTime,
  localDateTimeToUtcIso,
  displayDay,
  slotOffsetLabel,
} from './bookings.models';
import { CalendarClinic, StaffAgenda } from '../staff/staff-agenda';
import { AgendaComponent, type AgendaView } from './agenda.component';
import { PatientBookingsLookupComponent } from './patient-bookings-lookup.component';
import type { AgendaDay } from './agenda-timeline';
import { staffError } from '../staff/staff.service';
import { TurnosNavService } from '../scheduling/turnos-nav.service';
import { TurnosReadinessBannerComponent } from '../scheduling/turnos-readiness-banner.component';
import { TurnosSubnavComponent } from '../scheduling/turnos-subnav.component';
import {
  PatientPrefillCandidate,
  PatientPrefillService,
  foldFieldLabel,
} from '../../core/services/patient-prefill.service';

interface Slot {
  clinic: CalendarClinic;
  start: string;
  end: string;
  specialtyContextId?: string;
}
interface Day extends AgendaDay<Slot> {
  bookings: Booking[];
}

export interface ActiveFilterChip {
  key: 'clinic' | 'modality' | 'specialty' | 'status';
  label: string;
}

@Component({
  selector: 'app-calendar-page',
  imports: [
    AgendaComponent,
    PatientBookingsLookupComponent,
    AsyncPipe,
    PhoneDisplayPipe,
    FormField,
    PhoneInputComponent,
    BookingPortalFieldsComponent,
    RouterLink,
    DatePickerComponent,
    SearchableSelectComponent,
    NgIconComponent,
    TurnosSubnavComponent,
    TurnosReadinessBannerComponent,
  ],
  providers: [
    StaffAgenda,
    provideIcons({
      lucideBuilding2,
      lucideCalendarPlus,
      lucideCheck,
      lucideClock,
      lucideCopy,
      lucideExternalLink,
      lucidePlus,
      lucideRefreshCw,
      lucideSearch,
      lucideSlidersHorizontal,
      lucideUserCheck,
      lucideUserPlus,
      lucideVideo,
      lucideX,
    }),
  ],
  host: {
    '(keydown.escape)': 'handleEscape($event)',
  },
  templateUrl: './calendar-page.component.html',
  styleUrls: ['./agenda-colors.css', './calendar-page.component.css'],
})
export class CalendarPageComponent {
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly turnosNav = inject(TurnosNavService);
  readonly staff = this.route?.snapshot?.data?.['staffAgenda'] ? inject(StaffAgenda) : null;
  readonly workspace = inject(WorkspaceStore);
  private readonly api = inject(BookingsService);
  private readonly googleMeet = inject(GoogleMeetService, { optional: true });
  private readonly clinicsApi = inject(ClinicsService);
  private readonly schedules = inject(SchedulesService);
  private readonly auth = inject(AuthService);
  private readonly patientPrefill = inject(PatientPrefillService);
  private readonly serverClock = inject(ServerClockService);
  private readonly destroy = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly contactInput = viewChild<ElementRef<HTMLInputElement>>('contactInput');
  private readonly contactSearchInput = viewChild<ElementRef<HTMLInputElement>>('contactSearchInput');
  private readonly calendarBoard = viewChild<ElementRef<HTMLElement>>('calendarBoard');
  private readonly detailHeading = viewChild<ElementRef<HTMLElement>>('detailHeading');
  private readonly cancellationReason = viewChild<ElementRef<HTMLTextAreaElement>>('cancellationReason');
  private readonly moveHeading = viewChild<ElementRef<HTMLElement>>('moveHeading');
  readonly staffAssignmentOptions = computed<readonly SearchableSelectOption[]>(() =>
    (this.staff?.doctorAssignments() ?? []).map(a => ({
      value: this.staff!.key(a),
      label: formatClinicWithModality(a.clinicName, a.modality),
    })),
  );
  readonly calendarClinicOptions = computed<readonly SearchableSelectOption[]>(() =>
    this.clinics().map(c => ({
      value: c.id,
      label: `${formatClinicWithModality(c.name, c.modality)}${c.status === 'ACTIVE' ? '' : ' · Desactivado'}`,
    })),
  );
  readonly moveClinicOptions = computed<readonly SearchableSelectOption[]>(() =>
    this.clinics()
      .filter(c => c.status === 'ACTIVE' && this.canMoveTo(c))
      .map(c => ({
        value: c.id,
        label: formatClinicWithModality(c.name, c.modality),
      })),
  );
  readonly overbookingClinicOptions = computed<readonly SearchableSelectOption[]>(() =>
    this.clinics()
      .filter(c => c.status === 'ACTIVE' && this.canBook(c))
      .map(c => ({
        value: c.id,
        label: formatClinicWithModality(c.name, c.modality),
      })),
  );
  readonly canCreateOverbooking = computed(() =>
    this.clinics().some(c => c.status === 'ACTIVE' && this.canBook(c)),
  );
  readonly overbookingDurationOptions = ['10', '15', '20', '30', '45', '60', '90', '120'] as const;
  readonly targetSlotOptions = computed<readonly SearchableSelectOption[]>(() =>
    this.targetSlots().map(s => {
      const offset = slotOffsetLabel(s.start, s.clinic.timezone);
      return {
        value: s.start,
        label: localTime(s.start, s.clinic.timezone) + (offset ? ` · ${offset}` : ''),
      };
    }),
  );
  readonly draftSlotOptions = computed<readonly SearchableSelectOption[]>(() =>
    this.draftSlots().map(replacement => ({
      value: `${replacement.clinic.id}|${replacement.start}`,
      label: `${displayDay(civilDate(replacement.start, replacement.clinic.timezone))} ${localTime(replacement.start, replacement.clinic.timezone)} · ${replacement.clinic.name}`,
    })),
  );
  private readonly pickers = viewChildren(DatePickerComponent);
  private generation = 0;
  private editorEpoch = 0;
  private capEpoch = 0;
  private contactSearchEpoch = 0;
  private pendingContactAnswers: Record<string, string> | null = null;
  private owner: string | null = null;
  private receipt: { signature: string; key: string } | null = null;
  private expiry: ReturnType<typeof setTimeout> | null = null;
  private capRenewalTimer: ReturnType<typeof setTimeout> | null = null;
  private capRetryCount = 0;
  private capRenewalInFlight = false;
  private readonly onCapabilitiesResume = () => {
    if (this.staff || !this.owner || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
    if (this.capRetryCount > 0 || !this.allowed()) {
      void this.retryCapabilities(0);
    }
  };

  readonly clinics = signal<CalendarClinic[]>([]);
  readonly days = signal<Day[]>([]);
  readonly loading = signal(false);
  readonly writing = signal(false);
  readonly detailBusy = signal(false);
  readonly selectedDay = signal(this.dateToday());
  readonly filtersOpen = signal(false);

  activeFilterCount() {
    return [this.contextFilter, this.statusFilter, this.clinicId, this.modalityFilter].filter(Boolean).length;
  }

  activeFilterChips(): ActiveFilterChip[] {
    const chips: ActiveFilterChip[] = [];
    if (this.modalityFilter) {
      chips.push({ key: 'modality', label: `Modalidad: ${modalityLabel(this.modalityFilter)}` });
    }
    if (this.clinicId) {
      const name = this.clinic(this.clinicId)?.name ?? 'Consultorio';
      chips.push({ key: 'clinic', label: `Agenda: ${name}` });
    }
    if (this.contextFilter) {
      const name =
        this.workspace.contexts().find(c => String(c.id) === this.contextFilter)?.specialty.name ??
        'Especialidad';
      chips.push({ key: 'specialty', label: `Especialidad: ${name}` });
    }
    if (this.statusFilter) {
      const label = bookingStatusLabel(
        this.statusFilter as BookingState,
        this.modalityFilter || this.clinic(this.clinicId)?.modality,
      );
      chips.push({ key: 'status', label: `Estado: ${label}` });
    }
    return chips;
  }

  clearFilter(key: ActiveFilterChip['key']): void {
    if (key === 'clinic') this.clinicId = '';
    else if (key === 'modality') this.modalityFilter = '';
    else if (key === 'specialty') this.contextFilter = '';
    else if (key === 'status') this.statusFilter = '';
    this.persistViewState();
    this.close();
    void this.load();
  }

  clearAllFilters(): void {
    this.clinicId = '';
    this.modalityFilter = '';
    this.contextFilter = '';
    this.statusFilter = '';
    this.persistViewState();
    this.close();
    void this.load();
  }

  setModalityFilter(modality: AppointmentModality | ''): void {
    if (this.writing() || this.modalityFilter === modality) return;
    this.modalityFilter = modality;
    this.persistViewState();
    this.close();
    void this.load();
  }

  calendarReturnUrl(): string {
    return this.turnosNav.calendarReturnUrl();
  }

  readonly visibleDays = computed(() => {
    const days = this.days();
    const selected = days.find(day => day.date === this.selectedDay()) ?? days[0];
    return selected ? [selected] : [];
  });

  selectDay(date: string) {
    if (!this.writing()) {
      this.selectedDay.set(date);
      this.persistViewState();
    }
  }

  readonly agendaView = signal<AgendaView>('7');
  readonly agendaGuideInitiallyOpen = signal(true);
  readonly agendaBookings = computed(() => this.days().flatMap(day => day.bookings));
  readonly agendaSlotKey = (slot: Slot) => slot.clinic.id + '|' + slot.start + '|' + (slot.specialtyContextId ?? '');
  readonly agendaAllowSlot = (slot: Slot) => this.canBook(slot.clinic);
  readonly agendaSlotSelected = (slot: Slot) => this.isSelectedSlot(slot);
  readonly agendaSlotContext = (slot: Slot) =>
    this.clinicId || this.staff ? this.slotSpecialty(slot) : slot.clinic.name;
  readonly agendaBookingContext = (booking: Booking) =>
    formatClinicWithModality(this.bookingClinic(booking), this.bookingModality(booking));
  readonly formatClinicWithModality = formatClinicWithModality;
  readonly agendaBookingStatus = (booking: Booking) =>
    bookingStatusLabel(bookingState(booking), this.bookingModality(booking));

  setAgendaView(view: AgendaView): void {
    if (!this.writing()) {
      this.agendaView.set(view);
      this.persistViewState();
    }
  }

  openAgendaBooking(booking: Booking): void {
    this.meetingCopied.set(false);
    this.meetingError.set('');
    this.selectDay(civilDate(booking.start, this.calendarZone));
    void this.openBooking(booking);
  }

  patientLookupContextKey(): string {
    return this.staff ? `${this.staff.doctorId()}::${this.staff.selectedKey()}` : (this.owner ?? '');
  }

  async jumpToPatientBooking(booking: Booking): Promise<void> {
    if (this.writing()) return;
    if (this.staff) {
      const active = this.staff.assignment();
      if (active && booking.clinicId !== active.clinicId) {
        const match = this.staff.doctorAssignments().find(a => a.clinicId === booking.clinicId);
        if (match) {
          this.staff.select(this.staff.key(match));
        }
      }
    } else {
      if (this.clinicId && this.clinicId !== booking.clinicId) this.clinicId = '';
      if (this.modalityFilter && this.modalityFilter !== this.bookingModality(booking)) this.modalityFilter = '';
      if (this.contextFilter && this.contextFilter !== booking.specialtyContextId) this.contextFilter = '';
      if (this.statusFilter && this.statusFilter !== bookingState(booking)) this.statusFilter = '';
    }
    const day = civilDate(booking.start, this.calendarZone);
    this.date = this.startOfWeek(day);
    this.selectedDay.set(day);
    this.persistViewState();
    await this.load();
    await this.openBooking(booking);
  }

  onBatchCancelled(count: number): void {
    this.close();
    this.feedback.set(
      count === 1
        ? 'Se canceló 1 turno. La disponibilidad se actualizó.'
        : `Se cancelaron ${count} turnos. La disponibilidad se actualizó.`,
    );
    void this.load();
  }

  private async loadLinkedGoogleEmail(owner: string): Promise<void> {
    if (this.staff || !this.googleMeet) return;
    try {
      const status = await firstValueFrom(this.googleMeet.getStatus());
      if (this.owner === owner) {
        this.linkedGoogleEmail.set(status.connected && status.email ? status.email : '');
      }
    } catch {
      if (this.owner === owner) this.linkedGoogleEmail.set('');
    }
  }

  async copyMeetLink(url: string): Promise<void> {
    if (!url || typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(url);
      this.meetingCopied.set(true);
      if (this.meetingCopyTimer) clearTimeout(this.meetingCopyTimer);
      this.meetingCopyTimer = setTimeout(() => this.meetingCopied.set(false), 3000);
    } catch {
      this.meetingError.set('No pudimos copiar el enlace. Podés abrirlo o copiarlo manualmente.');
    }
  }

  async retryBookingMeet(booking: Booking): Promise<void> {
    if (this.staff || !this.googleMeet || this.meetingRetryBusy()) return;
    this.meetingRetryBusy.set(true);
    this.meetingError.set('');
    try {
      const updated = await firstValueFrom(this.googleMeet.retryBookingMeeting(booking.id));
      const patched: Booking = {
        ...booking,
        meetingStatus: updated.status,
        meetingUrl: updated.meetingUrl || undefined,
      };
      if (this.selected()?.id === booking.id) {
        this.selected.set(patched);
      }
      this.days.update(days =>
        days.map(day => ({
          ...day,
          bookings: day.bookings.map(item => (item.id === booking.id ? patched : item)),
        })),
      );
      this.feedback.set(
        updated.meetingUrl
          ? 'Enlace de Google Meet generado correctamente.'
          : 'Reintento enviado. El enlace se actualizará en unos segundos.',
      );
    } catch (error) {
      this.meetingError.set(
        httpErrorMessage(error, 'No pudimos generar el enlace de Google Meet. Verificá tu cuenta de Google en Consultorios y teleconsulta.'),
      );
    } finally {
      this.meetingRetryBusy.set(false);
    }
  }

  openAgendaSlot(slot: Slot): void {
    this.selectDay(civilDate(slot.start, this.calendarZone));
    this.openSlot(slot);
  }

  slotGroups(day: Day) {
    const groups = new Map<
      string,
      { key: string; name: string; modality: AppointmentModality; specialty: string; slots: Slot[] }
    >();
    for (const slot of day.slots) {
      const key = slot.clinic.id + '|' + slot.specialtyContextId;
      if (!groups.has(key))
        groups.set(key, {
          key,
          name: formatClinicWithModality(slot.clinic.name, slot.clinic.modality),
          modality: slot.clinic.modality ?? 'IN_PERSON',
          specialty: this.slotSpecialty(slot),
          slots: [],
        });
      groups.get(key)!.slots.push(slot);
    }
    return [...groups.values()];
  }

  readonly capabilities = signal<ClinicCapabilities | null>(null);
  readonly clock = signal(Date.now());
  readonly error = signal('');
  readonly feedback = signal('');
  readonly editorError = signal('');
  readonly conflict = signal(false);
  readonly selected = signal<Booking | null>(null);
  readonly linkedGoogleEmail = signal<string>('');
  readonly meetingRetryBusy = signal(false);
  readonly meetingCopied = signal(false);
  readonly meetingError = signal('');
  private meetingCopyTimer: ReturnType<typeof setTimeout> | null = null;
  readonly slot = signal<Slot | null>(null);
  readonly publicDetails = signal<PublicBookingDetails | null>(null);
  readonly events = signal<BookingEvent[]>([]);
  readonly editor = signal<'create' | 'detail' | 'move' | 'cancel' | null>(null);
  readonly overbookingMode = signal(false);
  readonly overbookingModel = signal({
    clinicId: '',
    specialtyContextId: '',
    date: this.dateToday(),
    time: '09:00',
    durationMinutes: '30',
  });
  readonly overbookingForm = form(this.overbookingModel, p => {
    required(p.clinicId);
    required(p.date);
    required(p.time);
    required(p.durationMinutes);
  });
  readonly moveOverbookingModel = signal({
    time: '09:00',
    durationMinutes: '30',
  });
  readonly moveOverbookingForm = form(this.moveOverbookingModel, p => {
    required(p.time);
    required(p.durationMinutes);
  });
  readonly reasonLimit = 500;
  changeReason = '';
  readonly targetSlots = signal<Slot[]>([]);
  readonly targetBusy = signal(false);
  private targetEpoch = 0;
  contextFilter = '';
  statusFilter = '';
  modalityFilter: AppointmentModality | '' = '';
  date = this.startOfWeek(this.dateToday());
  clinicId = '';
  readonly createAttempted = signal(false);
  readonly createModel = signal({
    contactName: '',
    contactPhone: null as string | null,
    attendeeName: '',
    differentPerson: false,
  });
  readonly createForm = form(this.createModel, p => {
    required(p.contactName);
    maxLength(p.contactName, 160);
    required(p.contactPhone);
    required(p.attendeeName, { when: () => this.createModel().differentPerson });
    maxLength(p.attendeeName, 160);
  });
  get contactName(): string {
    return this.createModel().contactName;
  }
  set contactName(value: string) {
    this.createModel.update(m => ({ ...m, contactName: value }));
  }
  get contactPhone(): string | null {
    return this.createModel().contactPhone;
  }
  set contactPhone(value: string | null) {
    this.createModel.update(m => ({ ...m, contactPhone: value }));
  }
  get attendeeName(): string {
    return this.createModel().attendeeName;
  }
  set attendeeName(value: string) {
    this.createModel.update(m => ({ ...m, attendeeName: value }));
  }
  get differentPerson(): boolean {
    return this.createModel().differentPerson;
  }
  set differentPerson(value: boolean) {
    this.createModel.update(m => ({ ...m, differentPerson: value }));
  }
  moveDate = this.date;
  moveClinic = '';
  moveStart = '';
  readonly portalDraftModel = signal<BookingPortalIdentity>({ document: '', email: '', answers: {} });
  get portalDraft(): BookingPortalIdentity {
    return this.portalDraftModel();
  }
  set portalDraft(value: BookingPortalIdentity) {
    this.portalDraftModel.set(value);
  }
  readonly contactSearchModel = signal({ query: '' });
  readonly contactSearchForm = form(this.contactSearchModel);
  readonly contactSuggestions = signal<BookingContactSuggestion[]>([]);
  readonly contactSearchBusy = signal(false);
  readonly contactSearchError = signal('');
  readonly contactSearchCompletedQuery = signal('');
  readonly contactDropdownOpen = signal(false);
  readonly activeContactIndex = signal(-1);
  readonly appliedContact = signal<BookingContactSuggestion | null>(null);
  readonly contactAnnouncement = signal('');
  readonly pendingRepeatContact = signal<BookingContactSuggestion | null>(null);
  readonly repeatBusy = signal(false);
  readonly selectedContactMatch = signal<BookingContactSuggestion | null>(null);
  readonly patientBridgeBusy = signal(false);
  readonly activeContactOptionId = computed(() => {
    const index = this.activeContactIndex();
    return this.contactDropdownOpen() && index >= 0 && index < this.contactSuggestions().length
      ? `booking-contact-option-${index}`
      : null;
  });
  readonly bookingForm = signal<PublicBookingForm | null>(null);
  readonly formError = signal('');
  readonly statuses = Object.keys(STATUS_LABELS) as BookingState[];
  readonly bookingState = bookingState;
  readonly statusLabel = bookingStatusLabel;
  readonly displayDay = displayDay;
  readonly localTime = localTime;
  readonly slotOffsetLabel = slotOffsetLabel;
  readonly civilDay = civilDate;
  readonly modalityLabel = modalityLabel;
  private readonly browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  get calendarZone() {
    return this.staff ? this.staff.assignment()?.timezone || 'America/Argentina/Buenos_Aires' : this.browserZone;
  }
  dateToday() {
    return civilDate(
      new Date().toISOString(),
      this.staff?.assignment()?.timezone ||
        (this.staff ? 'America/Argentina/Buenos_Aires' : Intl.DateTimeFormat().resolvedOptions().timeZone),
    );
  }
  weekday(date: string) {
    return new Intl.DateTimeFormat('es-AR', { weekday: 'long', timeZone: 'UTC' }).format(
      new Date(date + 'T12:00:00Z'),
    );
  }
  eventDate(instant: string, zone = this.selected() ? this.bookingZone(this.selected()!) : 'UTC') {
    return displayDay(civilDate(instant, zone)) + ' ' + localTime(instant, zone);
  }
  eventLabel(event: BookingEvent) {
    const response = event.after.rescheduleResponse;
    if (response === 'AWAITING_PATIENT') return 'El consultorio propuso un horario';
    if (response === 'PATIENT_ACCEPTED') return 'El paciente confirmó el horario';
    if (event.kind === 'RESCHEDULED' && event.actorId === 'PUBLIC_PATIENT')
      return 'El paciente reprogramó el turno';
    return (
      ({
        CREATED: 'Turno creado',
        STATUS_CHANGED: 'Estado actualizado',
        RESCHEDULED: 'Turno reprogramado',
      } as Record<string, string>)[event.kind] ?? event.kind
    );
  }
  draftSlots() {
    return this.days().flatMap(d => d.slots);
  }
  chooseDraftSlot(value: string) {
    const s = this.draftSlots().find(s => s.clinic.id + '|' + s.start === value);
    if (s) this.openSlot(s);
  }
  refreshCreateSlot() {
    const current = this.slot();
    if (current && this.draftSlots().some(s => s.clinic.id === current.clinic.id && s.start === current.start)) {
      this.conflict.set(false);
      this.editorError.set('');
    } else
      this.editorError.set('El horario original ya no está libre. Seleccioná otro horario actualizado debajo.');
  }

  constructor() {
    if (!this.staff) {
      this.restoreViewState();
    }
    afterNextRender(() => {
      if (window.innerWidth <= 768) {
        if (!this.route?.snapshot?.queryParamMap?.get('view')) {
          this.agendaView.set('1');
        }
        this.agendaGuideInitiallyOpen.set(false);
      }
    });
    if (this.staff) {
      let lastKey = '';
      void this.load();
      effect(() => {
        const loaded = this.staff!.portal.loaded();
        const key = this.staff!.selectedKey();
        const doctor = this.staff!.doctorId();
        const combined = `${doctor}::${key}`;
        if (!loaded) return;
        if (lastKey === '') {
          lastKey = combined;
          return;
        }
        if (combined !== lastKey) {
          lastKey = combined;
          if (!doctor && !key) {
            this.clearPendingRepeatContact();
            this.close();
            this.clinics.set([]);
            this.days.set([]);
            if (this.staff!.portal.error()) {
              this.error.set(this.staff!.portal.error());
            }
            return;
          }
          this.reloadStaffSelection();
        }
      });
      effect(() => {
        this.staff!.portal.busy.set(this.writing());
      });
    } else
      effect(() => {
        const owner = this.auth.currentUser()?.id ?? null;
        if (owner !== this.owner) {
          this.owner = owner;
          this.generation++;
          this.capEpoch++;
          this.clearPendingRepeatContact();
          this.close();
          this.clinics.set([]);
          this.days.set([]);
          this.linkedGoogleEmail.set('');
          this.setCaps(null);
          if (owner) {
            void this.load();
            void this.loadLinkedGoogleEmail(owner);
          }
        }
      });
    effect(onCleanup => {
      const editing = this.editor() === 'create';
      const trimmed = this.contactSearchModel().query.trim();
      if (!editing || trimmed.length < 2) {
        this.contactSearchEpoch++;
        this.contactSearchBusy.set(false);
        this.contactSearchError.set('');
        this.contactSuggestions.set([]);
        this.contactSearchCompletedQuery.set('');
        this.activeContactIndex.set(-1);
        this.contactDropdownOpen.set(false);
        return;
      }
      const timer = setTimeout(() => {
        void this.runContactSearch(trimmed);
      }, 250);
      onCleanup(() => clearTimeout(timer));
    });
    const timer = setInterval(() => {
      this.clock.set(Date.now());
    }, 1000);
    const refresh = setInterval(() => {
      if (this.writing() || this.loading()) return;
      if (this.staff) void this.loadStaff(true);
      else if (this.owner) {
        if (this.days().some(day => day.bookings.some(booking => bookingState(booking) !== booking.status)))
          void this.load(true);
        else void this.retryCapabilities();
      }
    }, 30000);
    if (!this.staff) {
      if (typeof window !== 'undefined') {
        window.addEventListener('online', this.onCapabilitiesResume);
        window.addEventListener('focus', this.onCapabilitiesResume);
      }
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.onCapabilitiesResume);
      }
    }
    this.destroy.onDestroy(() => {
      this.generation++;
      this.editorEpoch++;
      this.capEpoch++;
      this.targetEpoch++;
      this.contactSearchEpoch++;
      clearInterval(timer);
      clearInterval(refresh);
      if (this.expiry) clearTimeout(this.expiry);
      if (this.capRenewalTimer) clearTimeout(this.capRenewalTimer);
      if (!this.staff) {
        if (typeof window !== 'undefined') {
          window.removeEventListener('online', this.onCapabilitiesResume);
          window.removeEventListener('focus', this.onCapabilitiesResume);
        }
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', this.onCapabilitiesResume);
        }
      }
    });
  }

  private restoreViewState(): void {
    const params = this.route?.snapshot?.queryParamMap;
    const saved = this.turnosNav.calendarState();
    const dayParam = params?.get('day') ?? saved?.selectedDay ?? '';
    if (dayParam && this.validDate(dayParam)) {
      this.selectedDay.set(dayParam);
      this.date = this.startOfWeek(dayParam);
    }
    const viewParam = params?.get('view') ?? saved?.view;
    if (viewParam === '1' || viewParam === '7') {
      this.agendaView.set(viewParam);
    }
    const clinicParam = params?.get('clinic') ?? saved?.clinicId ?? '';
    if (clinicParam) this.clinicId = clinicParam;
    const modParam = params?.get('modality') ?? saved?.modalityFilter ?? '';
    if (modParam === 'IN_PERSON' || modParam === 'TELECONSULTATION') {
      this.modalityFilter = modParam;
    }
    const specParam = params?.get('specialty') ?? saved?.contextFilter ?? '';
    if (specParam) this.contextFilter = specParam;
    const statusParam = params?.get('status') ?? saved?.statusFilter ?? '';
    if (statusParam && statusParam in STATUS_LABELS) {
      this.statusFilter = statusParam;
    }
    this.turnosNav.saveCalendarState({
      date: this.date,
      selectedDay: this.selectedDay(),
      view: this.agendaView(),
      clinicId: this.clinicId,
      modalityFilter: this.modalityFilter,
      contextFilter: this.contextFilter,
      statusFilter: this.statusFilter,
    });
  }

  private persistViewState(): void {
    if (this.staff) return;
    this.turnosNav.saveCalendarState({
      date: this.date,
      selectedDay: this.selectedDay(),
      view: this.agendaView(),
      clinicId: this.clinicId,
      modalityFilter: this.modalityFilter,
      contextFilter: this.contextFilter,
      statusFilter: this.statusFilter,
    });
    if (this.router && this.route?.snapshot?.url?.length) {
      const queryParams: Record<string, string | null> = {
        day: this.selectedDay() !== this.dateToday() ? this.selectedDay() : null,
        view: this.agendaView() !== '7' ? this.agendaView() : null,
        clinic: this.clinicId || null,
        modality: this.modalityFilter || null,
        specialty: this.contextFilter || null,
        status: this.statusFilter || null,
      };
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams,
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
  }

  handleEscape(event: Event): void {
    if (this.writing()) return;
    if (this.editor() === 'create' && this.contactDropdownOpen()) {
      event.preventDefault();
      this.contactDropdownOpen.set(false);
      this.activeContactIndex.set(-1);
      return;
    }
    const state = this.editor();
    if (!state) return;
    event.preventDefault();
    if (state === 'move' || state === 'cancel') {
      this.backToBooking();
    } else if (state === 'create') {
      this.cancelCreate();
    } else {
      this.close();
    }
  }

  private current(g: number, owner = this.owner) {
    return g === this.generation && owner === (this.auth.currentUser()?.id ?? null);
  }
  private clearCapTimers() {
    if (this.expiry) {
      clearTimeout(this.expiry);
      this.expiry = null;
    }
    if (this.capRenewalTimer) {
      clearTimeout(this.capRenewalTimer);
      this.capRenewalTimer = null;
    }
  }
  private scheduleCapRenewal(delayMs: number, attempt = 0) {
    if (this.capRenewalTimer) clearTimeout(this.capRenewalTimer);
    this.capRenewalTimer = setTimeout(() => {
      this.capRenewalTimer = null;
      void this.retryCapabilities(attempt);
    }, delayMs);
  }
  private setCaps(caps: ClinicCapabilities | null, preserveRetryCount = false) {
    this.clearCapTimers();
    if (!preserveRetryCount) this.capRetryCount = 0;
    this.serverClock.syncFromIso(caps?.serverNow);
    this.capabilities.set(caps);
    const now = this.serverClock.now();
    this.clock.set(Date.now());
    if (caps?.entitlements.status === 'VERIFIED') {
      const proactive = computeProactiveRenewalDelayMs(caps.entitlements.validUntil, now);
      if (proactive !== null) this.scheduleCapRenewal(proactive, this.capRetryCount);
      const remaining = Date.parse(caps.entitlements.validUntil ?? '') - now;
      if (remaining > 0) {
        this.expiry = setTimeout(() => {
          this.expiry = null;
          const current = this.capabilities();
          if (this.capRetryCount < MAX_SILENT_CAPABILITY_RETRIES && canKeepVerifiedGrace(current, this.auth)) {
            this.capabilities.set(extendVerifiedGrace(current, this.serverClock.now()));
          }
          this.clock.set(Date.now());
          if (!this.capRenewalTimer && !this.capRenewalInFlight) void this.retryCapabilities(this.capRetryCount);
        }, Math.min(remaining + 5, 2147483647));
      }
    } else if (
      caps?.entitlements.status === 'UNAVAILABLE' &&
      this.capRetryCount < MAX_SILENT_CAPABILITY_RETRIES
    ) {
      this.scheduleCapRenewal(capabilityRetryDelayMs(this.capRetryCount + 1), this.capRetryCount);
    }
  }
  allowed() {
    this.clock();
    return this.staff ? this.staff.can('view', Date.now()) : isCapabilityVerified(this.capabilities(), this.serverClock.now());
  }
  canBook(clinic?: CalendarClinic) {
    if (this.staff) return this.staff.can('create', this.clock()) && this.allowed();
    const c = this.capabilities(),
      max = c?.entitlements.max_clinics;
    return (
      this.allowed() &&
      (clinic?.modality === 'TELECONSULTATION' ||
        (max != null && (max === -1 || (c?.usage.counted ?? Infinity) <= max)))
    );
  }
  canReschedule() {
    return this.staff
      ? this.staff.can('reschedule', this.clock()) && this.allowed()
      : this.clinics().some(c => c.status === 'ACTIVE' && this.canBook(c));
  }
  canMoveTo(clinic?: CalendarClinic) {
    return this.staff
      ? this.canReschedule() && clinic?.id === this.staff.assignment()?.clinicId
      : !!clinic && this.canBook(clinic);
  }
  canSetStatus(status: BookingStatus) {
    return this.allowed() && (!this.staff || this.staff.can(status === 'CANCELLED' ? 'cancel' : 'status', this.clock()));
  }
  clinic(id: string) {
    return this.clinics().find(c => c.id === id);
  }
  bookingZone(b: Booking) {
    return b.clinicSnapshot?.timezone || this.clinic(b.clinicId)?.timezone || 'UTC';
  }
  bookingClinic(b: Booking) {
    return b.clinicSnapshot?.name || this.clinic(b.clinicId)?.name || 'Consultorio';
  }
  bookingModality(b: Booking) {
    return b.clinicSnapshot?.modality ?? this.clinic(b.clinicId)?.modality ?? 'IN_PERSON';
  }
  statusAction(status: BookingStatus, modality: AppointmentModality): string {
    if (status === 'CANCELLED') return 'Cancelar turno';
    if (status === 'CHECKED_IN' && modality === 'TELECONSULTATION') return 'Marcar presente';
    return 'Marcar: ' + bookingStatusLabel(status, modality);
  }
  allowedTransitions(booking: Booking): BookingStatus[] {
    const state = bookingState(booking);
    if (state === 'AWAITING_PATIENT') return ['CANCELLED'];
    return transitions(booking.status);
  }
  specialtyName(b: Booking) {
    return b.specialty?.name || 'Especialidad sin registro histórico';
  }
  time(b: Booking) {
    return localTime(b.start, this.bookingZone(b));
  }
  private validDate(date: string) {
    return (
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(date + 'T12:00:00Z')) &&
      new Date(date + 'T12:00:00Z').toISOString().slice(0, 10) === date
    );
  }
  startOfWeek(date: string) {
    const day = new Date(date + 'T12:00:00Z').getUTCDay();
    return addDays(date, -((day + 6) % 7));
  }
  changeDate(value: string) {
    if (!this.validDate(value) || this.writing()) return;
    this.date = this.startOfWeek(value);
    this.selectedDay.set(value);
    this.persistViewState();
    this.close();
    void this.load();
  }
  changeClinic(id: string) {
    this.clinicId = id;
    this.persistViewState();
    this.close();
    void this.load();
  }
  async retryCapabilities(attempt = 0) {
    const epoch = ++this.capEpoch,
      owner = this.owner,
      previous = this.capabilities();
    this.capRenewalInFlight = true;
    try {
      const raw = await firstValueFrom(this.clinicsApi.getCapabilities());
      if (epoch !== this.capEpoch || owner !== this.owner) return;
      if (isExplicitCapabilityDenial(raw)) {
        this.capRetryCount = 0;
        this.setCaps({ ...raw, entitlements: { ...raw.entitlements, status: 'DENIED', clinicManagement: false } });
        return;
      }
      this.serverClock.syncFromIso(raw?.serverNow);
      const caps = normalizeCapabilities(raw, this.serverClock.now());
      if (caps.entitlements.status !== 'UNAVAILABLE') {
        this.capRetryCount = 0;
        this.setCaps(caps);
        return;
      }
    } catch (error) {
      if (epoch !== this.capEpoch || owner !== this.owner) return;
      if (isAuthOrDenialCapabilityError(error)) {
        const parsed = parseClinicHttpError(error, '');
        this.capRetryCount = 0;
        this.setCaps(invalidateCapabilitiesForError(previous, parsed));
        return;
      }
    } finally {
      if (epoch === this.capEpoch) this.capRenewalInFlight = false;
    }
    if (epoch !== this.capEpoch || owner !== this.owner) return;
    const nextAttempt = attempt + 1;
    this.capRetryCount = nextAttempt;
    if (nextAttempt <= MAX_SILENT_CAPABILITY_RETRIES) {
      if (canKeepVerifiedGrace(previous, this.auth)) {
        const now = this.serverClock.now();
        if (!isCapabilityVerified(previous, now)) {
          this.capabilities.set(extendVerifiedGrace(previous, now));
        }
        this.clock.set(Date.now());
      }
      this.scheduleCapRenewal(capabilityRetryDelayMs(nextAttempt), nextAttempt);
      return;
    }
    this.setCaps(null, true);
  }
  changeFilters() {
    this.persistViewState();
    this.close();
    void this.load();
  }
  slotSpecialty(slot: Slot) {
    return this.staff
      ? this.days()
          .flatMap(day => day.bookings)
          .find(booking => booking.specialtyContextId === slot.specialtyContextId)?.specialty?.name ?? ''
      : this.workspace.contexts().find(c => String(c.id) === slot.specialtyContextId)?.specialty.name ??
          'Especialidad';
  }
  async load(background = false) {
    if (this.staff) return this.loadStaff(background);
    const g = ++this.generation,
      owner = this.owner,
      date = this.date,
      count = 7,
      id = this.clinicId;
    if (!background) {
      this.loading.set(true);
      this.error.set('');
      this.days.set([]);
    }
    try {
      await this.workspace.loadContexts();
      const clinics: Clinic[] = [];
      let page = 0,
        total = 1;
      while (clinics.length < total) {
        const next = await firstValueFrom(this.clinicsApi.listClinics({ page: page++, size: 100 }));
        if (!this.current(g, owner)) return;
        clinics.push(...next.items);
        total = next.totalElements;
        if (!next.items.length) break;
      }
      this.clinics.set(clinics);
      void this.retryCapabilities();
      const from = addDays(date, -2) + 'T00:00:00Z',
        to = addDays(date, count + 2) + 'T00:00:00Z';
      const bookings: Booking[] = [];
      page = 0;
      total = 1;
      while (bookings.length < total) {
        const next = await firstValueFrom(this.api.list(from, to, page++));
        if (!this.current(g, owner)) return;
        bookings.push(...next.items);
        total = next.totalElements;
        if (!next.items.length) break;
      }
      const slots: Slot[] = [];
      const hoursByDate = new Map<string, Map<string, string>>();
      const closedByDate = new Map<string, Set<string>>();
      const visible = clinics.filter(
        c =>
          (!id || c.id === id) &&
          c.status === 'ACTIVE' &&
          (!this.modalityFilter || (c.modality ?? 'IN_PERSON') === this.modalityFilter),
      );
      const failures: string[] = [];
      await Promise.all(
        visible.map(async clinic => {
          try {
            const dates = clinic.timezone === this.calendarZone ? [date] : [addDays(date, -2), addDays(date, 5)];
            const results = await Promise.all(
              dates.map(day => firstValueFrom(this.schedules.availability(clinic.id, day, 7))),
            );
            for (const result of results)
              for (const day of result.days) {
                for (const slot of day.slots) slots.push({ ...slot, clinic });
                if (clinic.timezone !== this.calendarZone) continue;
                const hours = hoursByDate.get(day.date) ?? new Map<string, string>();
                for (const hour of day.hours ?? []) {
                  if ((hours.get(hour.start) ?? '') < hour.end) hours.set(hour.start, hour.end);
                }
                hoursByDate.set(day.date, hours);
                if (day.closed) {
                  const closed = closedByDate.get(day.date) ?? new Set<string>();
                  closed.add(clinic.id);
                  closedByDate.set(day.date, closed);
                }
              }
          } catch (e) {
            failures.push(
              `${clinic.name}: ${parseClinicHttpError(e, 'No se pudo consultar la disponibilidad.').userMessage}`,
            );
          }
        }),
      );
      if (!this.current(g, owner)) return;
      const unique = [...new Map(bookings.map(b => [b.id, b])).values()];
      this.days.set(
        Array.from({ length: count }, (_, i) => {
          const d = addDays(date, i);
          return {
            date: d,
            hours: [...(hoursByDate.get(d) ?? [])].map(([start, end]) => ({ start, end })),
            closed: visible.length > 0 && closedByDate.get(d)?.size === visible.length,
            bookings: unique
              .filter(
                b =>
                  (!this.contextFilter || b.specialtyContextId === this.contextFilter) &&
                  (!this.statusFilter || bookingState(b) === this.statusFilter) &&
                  (!id || b.clinicId === id) &&
                  (!this.modalityFilter || this.bookingModality(b) === this.modalityFilter) &&
                  civilDate(b.start, this.calendarZone) === d,
              )
              .sort((a, b) => Date.parse(a.start) - Date.parse(b.start)),
            slots: slots
              .filter(
                s =>
                  (!this.contextFilter || s.specialtyContextId === this.contextFilter) &&
                  civilDate(s.start, this.calendarZone) === d,
              )
              .sort((a, b) => Date.parse(a.start) - Date.parse(b.start)),
          };
        }),
      );
      this.error.set(failures.join(' · '));
      if (background) void this.refreshSelected(unique);
    } catch (e) {
      if (this.current(g, owner))
        this.error.set(parseClinicHttpError(e, 'No pudimos cargar el calendario.').userMessage);
    } finally {
      if (this.current(g, owner)) this.loading.set(false);
    }
  }

  changeStaffDoctor(id: string): void {
    if (!this.staff || this.writing() || id === this.staff.doctorId()) return;
    this.staff.selectDoctor(id);
    this.reloadStaffSelection();
  }
  changeStaffAssignment(key: string): void {
    if (!this.staff || this.writing() || key === this.staff.selectedKey()) return;
    this.staff.select(key);
    this.reloadStaffSelection();
  }
  private reloadStaffSelection(): void {
    this.clearPendingRepeatContact();
    this.close();
    this.feedback.set('');
    this.clinics.set([]);
    this.days.set([]);
    const today = this.dateToday();
    this.date = this.startOfWeek(today);
    this.selectedDay.set(today);
    void this.load();
  }
  private async loadStaff(background = false): Promise<void> {
    const staff = this.staff;
    if (!staff) return;
    const generation = ++this.generation;
    const current = () => generation === this.generation;
    if (!background) {
      this.loading.set(true);
      this.error.set('');
      this.days.set([]);
    }
    try {
      await staff.portal.load(background);
      if (!current()) return;
      const selected = staff.assignment();
      if (!selected || !this.allowed()) {
        if (staff.portal.error()) {
          this.error.set(staff.portal.error());
        }
        this.clinics.set([]);
        this.days.set([]);
        this.close();
        return;
      }
      const clinic = staff.clinic(selected),
        date = this.date;
      this.clinics.set([clinic]);
      const [availability, bookings] = await Promise.all([
        staff.api.availability(selected, date, 7),
        staff.bookings(selected, addDays(date, -2) + 'T00:00:00Z', addDays(date, 9) + 'T00:00:00Z', current),
      ]);
      if (!current()) return;
      this.error.set('');
      this.days.set(
        Array.from({ length: 7 }, (_, index) => {
          const day = addDays(date, index);
          const schedule = availability.days.find(item => item.date === day);
          return {
            date: day,
            hours: schedule?.hours,
            closed: schedule?.closed,
            bookings: bookings.filter(b => civilDate(b.start, clinic.timezone) === day),
            slots: (schedule?.slots ?? []).map(slot => ({ ...slot, clinic })),
          };
        }),
      );
      if (background) void this.refreshSelected(bookings);
    } catch (error) {
      if (!current()) return;
      this.error.set(staffError(error));
      this.days.set([]);
      const status = (error as { status?: number }).status ?? 0;
      if (status === 401) {
        this.days.set([]);
        this.clinics.set([]);
        this.close();
        staff.invalidateSession();
      } else if (status === 403) {
        this.close();
        void staff.portal.load(true);
      }
    } finally {
      if (current()) this.loading.set(false);
    }
  }
  private async refreshSelected(bookings: Booking[]) {
    const selected = this.selected();
    if (!selected || this.editor() !== 'detail' || this.detailBusy() || this.writing()) return;
    const current = bookings.find(booking => booking.id === selected.id);
    if (!current || current.version === selected.version) return;
    this.selected.set(current);
    if (this.staff) return;
    const epoch = this.editorEpoch;
    try {
      const { items } = await firstValueFrom(this.api.events(current.id));
      if (epoch === this.editorEpoch && this.selected()?.version === current.version)
        this.events.set(items.filter(event => event.kind !== 'PATIENT_LINKED'));
    } catch {
      if (epoch === this.editorEpoch) this.editorError.set('No pudimos actualizar el historial del turno.');
    }
  }
  close() {
    this.editorEpoch++;
    this.targetEpoch++;
    this.editor.set(null);
    this.overbookingMode.set(false);
    this.selected.set(null);
    this.slot.set(null);
    this.events.set([]);
    this.publicDetails.set(null);
    this.targetSlots.set([]);
    this.editorError.set('');
    this.conflict.set(false);
    this.receipt = null;
    this.detailBusy.set(false);
    this.targetBusy.set(false);
    this.createAttempted.set(false);
    this.contactName = '';
    this.contactPhone = null;
    this.attendeeName = '';
    this.differentPerson = false;
    this.changeReason = '';
    this.portalDraft = { document: '', email: '', answers: {} };
    this.bookingForm.set(null);
    this.formError.set('');
    this.resetContactLookup();
  }
  private resetContactLookup() {
    this.contactSearchEpoch++;
    this.pendingContactAnswers = null;
    this.contactSearchModel.set({ query: '' });
    this.contactSuggestions.set([]);
    this.contactSearchBusy.set(false);
    this.contactSearchError.set('');
    this.contactSearchCompletedQuery.set('');
    this.contactDropdownOpen.set(false);
    this.activeContactIndex.set(-1);
    this.appliedContact.set(null);
    this.contactAnnouncement.set('');
    this.repeatBusy.set(false);
    this.selectedContactMatch.set(null);
    this.patientBridgeBusy.set(false);
  }
  clearPendingRepeatContact() {
    this.pendingRepeatContact.set(null);
  }
  formatDni(raw: string): string {
    const clean = raw.trim();
    if (!/^[0-9]{6,8}$/.test(clean)) return clean;
    return clean.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  contactLastDate(suggestion: BookingContactSuggestion): string {
    return suggestion.lastBookingStart ? displayDay(civilDate(suggestion.lastBookingStart, this.calendarZone)) : '';
  }
  extractedSearchDni(): string {
    const raw = this.contactSearchModel().query.trim();
    if (!raw || /[a-zA-Z]/.test(raw)) return '';
    const digits = raw.replace(/[.\s-]/g, '');
    return /^[0-9]{5,8}$/.test(digits) ? digits : '';
  }
  useSearchedDni() {
    const dni = this.extractedSearchDni();
    if (!dni) return;
    this.portalDraft = {
      ...this.portalDraft,
      document: dni,
      answers: { ...this.portalDraft.answers },
    };
    this.contactSearchModel.set({ query: '' });
    this.contactDropdownOpen.set(false);
    this.contactAnnouncement.set(`DNI ${this.formatDni(dni)} copiado al formulario.`);
  }
  private filterAnswersForForm(answers: Record<string, string>, form: PublicBookingForm | null): Record<string, string> {
    if (!form) return {};
    const filtered: Record<string, string> = {};
    for (const question of form.questions) {
      const value = answers[question.key]?.trim();
      if (value) filtered[question.key] = value;
    }
    return filtered;
  }
  async runContactSearch(query: string) {
    const trimmed = query.trim();
    if (trimmed.length < 2 || this.editor() !== 'create') return;
    const epoch = ++this.contactSearchEpoch;
    const editorEpoch = this.editorEpoch;
    const owner = this.owner;
    const current = () =>
      epoch === this.contactSearchEpoch &&
      editorEpoch === this.editorEpoch &&
      owner === this.owner &&
      this.editor() === 'create';
    this.contactSearchBusy.set(true);
    this.contactSearchError.set('');
    try {
      const staff = this.staff;
      const assignment = staff?.assignment();
      let response: { items: BookingContactSuggestion[] } | null = null;
      if (staff) {
        if (assignment && typeof staff.api.searchBookingContacts === 'function') {
          response = await staff.api.searchBookingContacts(assignment, trimmed, 8);
        }
      } else if (typeof this.api.searchContacts === 'function') {
        response = await firstValueFrom(this.api.searchContacts(trimmed, 8));
      }
      if (!current()) return;
      const items = response?.items ?? [];
      this.contactSuggestions.set(items);
      this.contactSearchCompletedQuery.set(trimmed);
      this.contactDropdownOpen.set(true);
      this.activeContactIndex.set(items.length > 0 ? 0 : -1);
    } catch (error) {
      if (!current()) return;
      this.contactSuggestions.set([]);
      this.contactSearchCompletedQuery.set('');
      this.contactDropdownOpen.set(true);
      this.activeContactIndex.set(-1);
      this.contactSearchError.set(
        this.staff
          ? staffError(error)
          : parseClinicHttpError(error, 'No pudimos buscar turnos anteriores. Podés cargar los datos manualmente.').userMessage,
      );
    } finally {
      if (epoch === this.contactSearchEpoch) this.contactSearchBusy.set(false);
    }
  }
  retryContactSearch() {
    const trimmed = this.contactSearchModel().query.trim();
    if (trimmed.length >= 2) void this.runContactSearch(trimmed);
  }
  onContactSearchFocus() {
    if (this.contactSuggestions().length > 0 || this.contactSearchError() || this.contactSearchCompletedQuery()) {
      this.contactDropdownOpen.set(true);
    }
  }
  onContactLookupFocusOut(event: FocusEvent) {
    const container = event.currentTarget as HTMLElement | null;
    const next = event.relatedTarget as Node | null;
    if (container && next && container.contains(next)) return;
    this.contactDropdownOpen.set(false);
    this.activeContactIndex.set(-1);
  }
  onContactSearchKeydown(event: KeyboardEvent) {
    const items = this.contactSuggestions();
    if (event.key === 'ArrowDown') {
      if (!items.length) return;
      event.preventDefault();
      this.contactDropdownOpen.set(true);
      const next = this.activeContactIndex() + 1;
      this.activeContactIndex.set(next >= items.length ? 0 : next);
      return;
    }
    if (event.key === 'ArrowUp') {
      if (!items.length) return;
      event.preventDefault();
      this.contactDropdownOpen.set(true);
      const prev = this.activeContactIndex() - 1;
      this.activeContactIndex.set(prev < 0 ? items.length - 1 : prev);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (this.contactDropdownOpen() && items.length > 0) {
        const idx = this.activeContactIndex() >= 0 ? this.activeContactIndex() : 0;
        if (items[idx]) this.applyContactSuggestion(items[idx]);
      }
      return;
    }
    if (event.key === 'Escape') {
      if (this.contactDropdownOpen() || this.contactSearchModel().query) {
        event.preventDefault();
        event.stopPropagation();
        if (this.contactDropdownOpen()) {
          this.contactDropdownOpen.set(false);
          this.activeContactIndex.set(-1);
        } else {
          this.contactSearchModel.set({ query: '' });
        }
      }
    }
  }
  applyContactSuggestion(suggestion: BookingContactSuggestion) {
    const different = suggestion.differentPerson;
    this.createModel.set({
      contactName: suggestion.contactName,
      contactPhone: suggestion.contactPhone.trim() ? suggestion.contactPhone : null,
      attendeeName: different ? suggestion.attendeeName : '',
      differentPerson: different,
    });
    const currentForm = this.bookingForm();
    const answers = currentForm ? this.filterAnswersForForm(suggestion.answers ?? {}, currentForm) : {};
    this.pendingContactAnswers = currentForm ? null : { ...(suggestion.answers ?? {}) };
    this.portalDraft = {
      document: suggestion.document ?? '',
      email: suggestion.email ?? '',
      answers,
    };
    this.appliedContact.set(suggestion);
    this.contactSearchModel.set({ query: '' });
    this.contactSuggestions.set([]);
    this.contactSearchCompletedQuery.set('');
    this.contactSearchError.set('');
    this.contactDropdownOpen.set(false);
    this.activeContactIndex.set(-1);
    this.createAttempted.set(false);
    this.receipt = null;
    this.contactAnnouncement.set(`Datos completados para ${suggestion.attendeeName || suggestion.contactName}.`);
  }
  clearAppliedContact() {
    this.pendingContactAnswers = null;
    this.appliedContact.set(null);
    this.createModel.set({
      contactName: '',
      contactPhone: null,
      attendeeName: '',
      differentPerson: false,
    });
    this.portalDraft = { document: '', email: '', answers: {} };
    this.createAttempted.set(false);
    this.receipt = null;
    this.contactAnnouncement.set('Datos limpiados.');
    this.focusAfterRender(this.contactSearchInput, false);
  }
  private suggestionFromBooking(booking: Booking, details: PublicBookingDetails | null): BookingContactSuggestion {
    const attendee = booking.attendeeName?.trim() || booking.contactName;
    const different = attendee.toLowerCase() !== booking.contactName.trim().toLowerCase();
    return {
      bookingId: booking.id,
      contactName: booking.contactName,
      contactPhone: booking.contactPhone ?? '',
      attendeeName: attendee,
      differentPerson: different,
      document: details?.documentType === 'DNI' ? details.document : '',
      email: details?.email ?? '',
      answers: details?.answers ? { ...details.answers } : {},
      lastBookingStart: booking.start,
      lastClinicName: this.bookingClinic(booking),
    };
  }
  async startRepeatBooking(booking: Booking) {
    if (this.writing() || this.repeatBusy() || (this.staff && !this.canBook())) return;
    const epoch = this.editorEpoch;
    const owner = this.owner;
    let suggestion: BookingContactSuggestion | null = null;
    if (!this.staff && this.publicDetails()) {
      suggestion = this.suggestionFromBooking(booking, this.publicDetails());
    } else {
      this.repeatBusy.set(true);
      try {
        const staff = this.staff;
        const assignment = staff?.assignment();
        let response: { items: BookingContactSuggestion[] } | null = null;
        if (staff) {
          if (assignment && typeof staff.api.bookingContactFromBooking === 'function') {
            response = await staff.api.bookingContactFromBooking(assignment, booking.id);
          }
        } else if (typeof this.api.contactFromBooking === 'function') {
          response = await firstValueFrom(this.api.contactFromBooking(booking.id));
        }
        if (epoch !== this.editorEpoch || owner !== this.owner) return;
        suggestion = response?.items?.[0] ?? this.suggestionFromBooking(booking, null);
      } catch {
        if (epoch !== this.editorEpoch || owner !== this.owner) return;
        suggestion = this.suggestionFromBooking(booking, null);
      } finally {
        if (epoch === this.editorEpoch) this.repeatBusy.set(false);
      }
    }
    this.pendingRepeatContact.set(suggestion);
    this.close();
    this.scrollToCalendar();
  }
  async openOrRegisterPatientFromBooking(booking: Booking) {
    if (this.staff || this.writing() || this.detailBusy() || this.patientBridgeBusy() || !this.router) return;
    const ownerId = this.auth.currentUser()?.id ?? '';
    if (!ownerId) return;
    const contextNum = Number(booking.specialtyContextId);
    const validContext = Number.isSafeInteger(contextNum) && contextNum > 0 ? contextNum : null;
    const registeredId = Number(this.selectedContactMatch()?.registeredRecordId ?? '');
    this.patientBridgeBusy.set(true);
    try {
      if (validContext && typeof (this.workspace as { activateContext?: (id: number) => Promise<unknown> }).activateContext === 'function') {
        await (this.workspace as { activateContext: (id: number) => Promise<unknown> }).activateContext(validContext);
      }
      if (Number.isSafeInteger(registeredId) && registeredId > 0) {
        await this.router.navigate(['/app/patients', registeredId]);
        return;
      }
      const details = this.publicDetails();
      const attendee = booking.attendeeName?.trim() || booking.contactName;
      const different = attendee.toLowerCase() !== booking.contactName.trim().toLowerCase();
      const dni =
        details?.documentType === 'DNI'
          ? details.document
          : this.selectedContactMatch()?.document ?? '';
      const questionLabels: Record<string, string> = {};
      for (const q of details?.form?.questions ?? []) {
        if (q.key && q.label) questionLabels[q.key] = q.label;
      }
      const answers = details?.answers ?? this.selectedContactMatch()?.answers ?? {};
      let insurance = '';
      let plan = '';
      let affiliateNumber = '';
      let address = '';
      for (const [k, rawVal] of Object.entries(answers)) {
        const val = rawVal?.trim() ?? '';
        if (!val) continue;
        const combined = foldFieldLabel(`${k} ${questionLabels[k] ?? ''}`);
        if (!affiliateNumber && (combined.includes('afiliad') || combined.includes('credencial') || combined.includes('socio'))) {
          affiliateNumber = val;
        } else if (
          !insurance &&
          (combined.includes('obra social') ||
            combined.includes('cobertura') ||
            combined.includes('prepaga') ||
            combined.includes('mutual') ||
            combined.includes('financiador'))
        ) {
          insurance = val;
        } else if (!plan && (combined === 'plan' || combined.startsWith('plan ') || combined.endsWith(' plan'))) {
          plan = val;
        } else if (!address && (combined.includes('domicilio') || combined.includes('direccion'))) {
          address = val;
        }
      }
      const candidate: PatientPrefillCandidate = {
        source: 'BOOKING',
        attendeeName: attendee,
        contactName: booking.contactName,
        differentPerson: different,
        document: dni,
        phone: booking.contactPhone || undefined,
        email: details?.email || this.selectedContactMatch()?.email || undefined,
        insurance: insurance || undefined,
        plan: plan || undefined,
        affiliateNumber: affiliateNumber || undefined,
        address: address || undefined,
        answers: { ...answers },
        questionLabels,
        lastBookingStart: booking.start,
      };
      this.patientPrefill.setDraft(ownerId, candidate, validContext);
      await this.router.navigate(['/app/patients/new']);
    } catch (err) {
      this.editorError.set(
        parseClinicHttpError(err, 'No pudimos abrir el registro del paciente.').userMessage,
      );
    } finally {
      this.patientBridgeBusy.set(false);
    }
  }
  private focusAfterRender(target: () => ElementRef<HTMLElement> | undefined, scroll = true) {
    afterNextRender(
      () => {
        const el = target()?.nativeElement;
        if (!el) return;
        if (scroll && typeof el.scrollIntoView === 'function') {
          const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
          el.scrollIntoView({ block: 'nearest', behavior: reduced ? 'instant' : 'smooth' });
        }
        el.focus({ preventScroll: scroll });
      },
      { injector: this.injector },
    );
  }
  scrollToCalendar() {
    const el = this.calendarBoard()?.nativeElement;
    if (!el) return;
    if (typeof el.scrollIntoView === 'function') {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'start', behavior: reduced ? 'instant' : 'smooth' });
    }
  }
  startNewBooking() {
    if (this.writing()) return;
    const candidate =
      this.visibleDays()[0]?.slots.find(s => this.canBook(s.clinic)) ??
      this.days()
        .flatMap(day => day.slots)
        .find(s => this.canBook(s.clinic));
    if (candidate) {
      this.openAgendaSlot(candidate);
      return;
    }
    this.feedback.set('No hay horarios libres en esta semana. Elegí otra fecha en el calendario.');
    this.scrollToCalendar();
  }
  cancelCreate() {
    this.close();
    this.scrollToCalendar();
  }
  isSelectedSlot(slot: Slot) {
    const current = this.slot();
    return this.editor() === 'create' && current?.clinic.id === slot.clinic.id && current.start === slot.start;
  }
  startOverbooking() {
    if (this.writing() || !this.canCreateOverbooking()) return;
    const activeClinics = this.clinics().filter(c => c.status === 'ACTIVE' && this.canBook(c));
    const preferredClinic =
      (this.clinicId ? activeClinics.find(c => c.id === this.clinicId) : undefined) ??
      (this.staff ? activeClinics.find(c => c.id === this.staff!.assignment()?.clinicId) : undefined) ??
      activeClinics[0];
    if (!preferredClinic) return;
    const opening = this.editor() !== 'create' || !this.overbookingMode();
    if (this.editor() !== 'create') {
      this.close();
    } else {
      this.conflict.set(false);
      this.editorError.set('');
      this.receipt = null;
    }
    const defaultContext = this.defaultOverbookingContext(preferredClinic);
    this.overbookingModel.set({
      clinicId: preferredClinic.id,
      specialtyContextId: defaultContext,
      date: this.selectedDay() || this.dateToday(),
      time: '09:00',
      durationMinutes: '30',
    });
    this.slot.set(null);
    this.overbookingMode.set(true);
    this.editor.set('create');
    if (opening) {
      const pending = this.pendingRepeatContact();
      if (pending) {
        this.pendingRepeatContact.set(null);
        this.applyContactSuggestion(pending);
      }
      void this.loadBookingForm();
    }
    this.focusAfterRender(this.contactInput);
  }
  private defaultOverbookingContext(clinic: CalendarClinic): string {
    if (this.staff) return '';
    const full = clinic as Clinic;
    const readyContexts = this.workspace.contexts().filter(c => c.ready);
    const assigned = full.specialtyContextIds?.find(id => readyContexts.some(c => String(c.id) === id));
    if (assigned) return assigned;
    if (this.contextFilter && readyContexts.some(c => String(c.id) === this.contextFilter)) {
      return this.contextFilter;
    }
    return readyContexts[0] ? String(readyContexts[0].id) : '';
  }
  updateOverbookingClinic(clinicId: string) {
    const clinic = this.clinic(clinicId);
    const defaultContext = clinic ? this.defaultOverbookingContext(clinic) : '';
    this.overbookingModel.update(m => ({
      ...m,
      clinicId,
      specialtyContextId: defaultContext || m.specialtyContextId,
    }));
    this.receipt = null;
  }
  updateOverbookingDate(date: string) {
    this.overbookingModel.update(m => ({ ...m, date }));
    this.receipt = null;
  }
  overbookingStartIso(): string | null {
    const m = this.overbookingModel();
    const clinic = this.clinic(m.clinicId);
    if (!clinic || !this.validDate(m.date)) return null;
    return localDateTimeToUtcIso(m.date, m.time, clinic.timezone);
  }
  overbookingEndPreview(): string {
    const startIso = this.overbookingStartIso();
    const m = this.overbookingModel();
    const clinic = this.clinic(m.clinicId);
    const duration = Number(m.durationMinutes);
    if (!startIso || !clinic || !Number.isFinite(duration) || duration < 5) return '';
    const endIso = new Date(Date.parse(startIso) + duration * 60_000).toISOString();
    return localTime(endIso, clinic.timezone);
  }
  openSlot(slot: Slot) {
    if (this.writing() || !this.canBook(slot.clinic)) return;
    const opening = this.editor() !== 'create';
    if (opening) this.close();
    else if (!this.isSelectedSlot(slot) || this.conflict() || this.overbookingMode()) {
      this.conflict.set(false);
      this.editorError.set('');
      this.receipt = null;
    }
    this.overbookingMode.set(false);
    this.slot.set(slot);
    this.editor.set('create');
    if (opening) {
      const pending = this.pendingRepeatContact();
      if (pending) {
        this.pendingRepeatContact.set(null);
        this.applyContactSuggestion(pending);
      }
    }
    this.focusAfterRender(this.contactInput);
    if (opening) void this.loadBookingForm();
  }
  async loadBookingForm() {
    const epoch = this.editorEpoch,
      owner = this.owner;
    const current = () => epoch === this.editorEpoch && owner === this.owner && this.editor() === 'create';
    this.bookingForm.set(null);
    this.formError.set('');
    try {
      const staff = this.staff,
        assignment = staff?.assignment();
      const form =
        staff && assignment
          ? await staff.api.bookingForm(assignment)
          : staff
            ? null
            : await firstValueFrom(this.api.form());
      if (current()) {
        this.bookingForm.set(form);
        if (form && this.pendingContactAnswers) {
          const mergedAnswers = { ...this.filterAnswersForForm(this.pendingContactAnswers, form) };
          for (const [key, value] of Object.entries(this.portalDraft.answers)) {
            if (value?.trim()) mergedAnswers[key] = value;
          }
          this.pendingContactAnswers = null;
          this.portalDraft = {
            ...this.portalDraft,
            answers: mergedAnswers,
          };
        }
      }
    } catch {
      if (current())
        this.formError.set('No pudimos cargar los datos de la reserva. Reintentá para confirmar el turno.');
    }
  }
  async openBooking(b: Booking) {
    if (this.writing() || (this.staff && !this.allowed())) return;
    this.close();
    const e = this.editorEpoch,
      owner = this.owner;
    this.selected.set(b);
    this.editor.set('detail');
    this.focusAfterRender(this.detailHeading);
    if (this.staff) return;
    this.detailBusy.set(true);
    try {
      const [current, events, details, contactInfo] = await Promise.all([
        firstValueFrom(this.api.get(b.id)),
        firstValueFrom(this.api.events(b.id)),
        FEATURE_FLAGS.PUBLIC_APPOINTMENTS_ENABLED
          ? firstValueFrom(this.api.publicDetails(b.id))
          : Promise.resolve(null),
        typeof this.api.contactFromBooking === 'function'
          ? firstValueFrom(this.api.contactFromBooking(b.id)).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (e === this.editorEpoch && owner === this.owner) {
        this.selected.set(current);
        this.events.set(events.items.filter(event => event.kind !== 'PATIENT_LINKED'));
        this.publicDetails.set(details);
        this.selectedContactMatch.set(contactInfo?.items?.[0] ?? null);
      }
    } catch (err) {
      if (e === this.editorEpoch && owner === this.owner)
        this.editorError.set(parseClinicHttpError(err, 'No pudimos cargar el turno.').userMessage);
    } finally {
      if (e === this.editorEpoch) this.detailBusy.set(false);
    }
  }
  validCreate() {
    const form = this.bookingForm();
    const baseValid =
      !this.writing() &&
      !this.conflict() &&
      !!form &&
      !this.createForm().invalid() &&
      !!this.contactPhone &&
      isBookingPortalValid(form, this.portalDraft) &&
      this.contactName.trim().length > 0 &&
      this.contactName.trim().length <= 160 &&
      (!this.differentPerson || (this.attendeeName.trim().length > 0 && this.attendeeName.trim().length <= 160));
    if (!baseValid) return false;
    if (this.overbookingMode()) {
      const m = this.overbookingModel();
      const clinic = this.clinic(m.clinicId);
      const duration = Number(m.durationMinutes);
      return (
        !!clinic &&
        clinic.status === 'ACTIVE' &&
        this.canBook(clinic) &&
        !!this.overbookingStartIso() &&
        Number.isInteger(duration) &&
        duration >= 5 &&
        duration <= 480
      );
    }
    return this.canBook(this.slot()?.clinic) && !!this.slot();
  }
  submitCreate(event: Event) {
    event.preventDefault();
    this.createAttempted.set(true);
    if (!this.validCreate()) return;
    void this.create();
  }
  async create() {
    const form = this.bookingForm();
    if (!form || !this.validCreate()) return;
    const isOver = this.overbookingMode();
    let body: {
      clinicId: string;
      start: string;
      specialtyContextId?: string;
      contactName: string;
      contactPhone: string;
      attendeeName: string;
      isOverbooking?: boolean;
      durationMinutes?: number;
      portal: ReturnType<typeof bookingPortalIntake>;
    };
    if (isOver) {
      const m = this.overbookingModel();
      const startIso = this.overbookingStartIso();
      if (!startIso) return;
      body = {
        clinicId: m.clinicId,
        start: startIso,
        specialtyContextId: m.specialtyContextId || undefined,
        contactName: this.contactName.trim(),
        contactPhone: this.contactPhone ?? '',
        attendeeName: this.differentPerson ? this.attendeeName.trim() : this.contactName.trim(),
        isOverbooking: true,
        durationMinutes: Number(m.durationMinutes),
        portal: bookingPortalIntake(form, this.portalDraft),
      };
    } else {
      const slot = this.slot();
      if (!slot) return;
      body = {
        clinicId: slot.clinic.id,
        start: slot.start,
        specialtyContextId: slot.specialtyContextId,
        contactName: this.contactName.trim(),
        contactPhone: this.contactPhone ?? '',
        attendeeName: this.differentPerson ? this.attendeeName.trim() : this.contactName.trim(),
        portal: bookingPortalIntake(form, this.portalDraft),
      };
    }
    const staff = this.staff,
      assignment = staff?.assignment();
    if (staff) {
      if (assignment)
        await this.write('create', body, async key => staff.booking(await staff.api.create(assignment, body, key)));
    } else await this.write('create', body, key => firstValueFrom(this.api.create(body, key)));
  }
  validReason() {
    const reason = this.changeReason.trim();
    return reason.length > 0 && reason.length <= this.reasonLimit;
  }
  backToBooking() {
    if (this.writing()) return;
    this.targetEpoch++;
    this.targetBusy.set(false);
    this.changeReason = '';
    this.editorError.set('');
    this.editor.set('detail');
    this.focusAfterRender(this.detailHeading);
  }
  async status(status: BookingStatus) {
    const booking = this.selected();
    if (
      !booking ||
      this.detailBusy() ||
      !this.canSetStatus(status) ||
      !this.allowedTransitions(booking).includes(status)
    )
      return;
    let reason: string | undefined;
    if (status === 'CANCELLED') {
      if (this.editor() !== 'cancel') {
        this.changeReason = '';
        this.editorError.set('');
        this.editor.set('cancel');
        this.focusAfterRender(this.cancellationReason);
        return;
      }
      if (!this.validReason()) return;
      reason = this.changeReason.trim();
    }
    const body = { id: booking.id, version: booking.version, status, reason };
    const reasonArgs: [] | [string] = reason ? [reason] : [];
    const staff = this.staff,
      assignment = staff?.assignment();
    if (staff) {
      if (assignment)
        await this.write('status', body, async key =>
          staff.booking(await staff.api.status(assignment, booking, status, key, ...reasonArgs)),
        );
    } else
      await this.write('status', body, key =>
        firstValueFrom(this.api.status(booking.id, booking.version, status, key, ...reasonArgs)),
      );
  }
  async beginMove() {
    const booking = this.selected();
    if (!booking || booking.status !== 'CONFIRMED' || !this.canReschedule()) return;
    this.changeReason = '';
    this.editorError.set('');
    this.editor.set('move');
    this.focusAfterRender(this.moveHeading);
    const original = this.clinic(booking.clinicId);
    this.moveClinic =
      original?.status === 'ACTIVE' && this.canMoveTo(original)
        ? original.id
        : this.clinics().find(c => c.status === 'ACTIVE' && this.canMoveTo(c))?.id ?? '';
    const moveZone = this.clinic(this.moveClinic)?.timezone ?? 'UTC';
    this.moveDate = civilDate(booking.start, moveZone);
    this.moveStart = '';
    if (booking.isOverbooking) {
      const mins = Math.max(5, Math.min(480, Math.round((Date.parse(booking.end) - Date.parse(booking.start)) / 60_000) || 30));
      this.moveOverbookingModel.set({
        time: localTime(booking.start, moveZone),
        durationMinutes: String(mins),
      });
      this.targetSlots.set([]);
      return;
    }
    await this.loadTargets();
  }
  canConfirmMove(): boolean {
    const booking = this.selected();
    if (!booking || !this.validReason() || this.writing() || !this.canMoveTo(this.clinic(this.moveClinic)) || this.conflict()) {
      return false;
    }
    if (booking.isOverbooking) {
      const clinic = this.clinic(this.moveClinic);
      const m = this.moveOverbookingModel();
      const duration = Number(m.durationMinutes);
      return (
        !!clinic &&
        this.validDate(this.moveDate) &&
        !!localDateTimeToUtcIso(this.moveDate, m.time, clinic.timezone) &&
        Number.isInteger(duration) &&
        duration >= 5 &&
        duration <= 480
      );
    }
    return !!this.moveStart && !this.targetBusy() && this.targetSlots().some(s => s.start === this.moveStart && s.clinic.id === this.moveClinic);
  }
  async loadTargets() {
    if (this.selected()?.isOverbooking) {
      this.targetSlots.set([]);
      this.targetBusy.set(false);
      return;
    }
    const epoch = ++this.targetEpoch,
      e = this.editorEpoch,
      owner = this.owner,
      id = this.moveClinic,
      date = this.moveDate;
    this.moveStart = '';
    this.targetSlots.set([]);
    if (!this.validDate(date) || this.pickers().some(p => p.error())) return;
    const clinic = this.clinic(id);
    if (!clinic || clinic.status !== 'ACTIVE' || !this.canMoveTo(clinic)) return;
    const staff = this.staff,
      assignment = staff?.assignment();
    if (staff && !assignment) return;
    this.targetBusy.set(true);
    try {
      const data =
        staff && assignment
          ? await staff.api.availability(assignment, date, 1)
          : await firstValueFrom(this.schedules.availability(id, date, 1));
      if (epoch === this.targetEpoch && e === this.editorEpoch && owner === this.owner) {
        const context = this.selected()?.specialtyContextId;
        this.targetSlots.set(
          data.days.flatMap(d =>
            d.slots.filter(s => s.specialtyContextId === context || (staff && !context)).map(s => ({ ...s, clinic })),
          ),
        );
      }
    } catch (err) {
      if (epoch === this.targetEpoch && e === this.editorEpoch)
        this.editorError.set(
          staff ? staffError(err) : parseClinicHttpError(err, 'No pudimos buscar horarios.').userMessage,
        );
    } finally {
      if (epoch === this.targetEpoch) this.targetBusy.set(false);
    }
  }
  async move() {
    const booking = this.selected();
    if (!booking || !this.canConfirmMove()) return;
    let start = this.moveStart;
    let durationMinutes: number | undefined;
    if (booking.isOverbooking) {
      const clinic = this.clinic(this.moveClinic);
      if (!clinic) return;
      const m = this.moveOverbookingModel();
      const computed = localDateTimeToUtcIso(this.moveDate, m.time, clinic.timezone);
      if (!computed) return;
      start = computed;
      durationMinutes = Number(m.durationMinutes);
    }
    const body = {
      expectedVersion: booking.version,
      clinicId: this.moveClinic,
      start,
      reason: this.changeReason.trim(),
      ...(durationMinutes !== undefined ? { durationMinutes } : {}),
    };
    const staff = this.staff,
      assignment = staff?.assignment();
    if (staff) {
      if (assignment)
        await this.write('move', { id: booking.id, ...body }, async key =>
          staff.booking(
            await staff.api.reschedule(
              assignment,
              booking,
              body.clinicId,
              body.start,
              key,
              body.reason,
              ...(durationMinutes !== undefined ? [durationMinutes] : []),
            ),
          ),
        );
    } else
      await this.write('move', { id: booking.id, ...body }, key =>
        firstValueFrom(this.api.reschedule(booking.id, body, key)),
      );
  }
  async reloadBooking(booking: Booking) {
    if (!this.staff) return this.openBooking(booking);
    const epoch = this.editorEpoch;
    await this.load();
    if (epoch !== this.editorEpoch) return;
    const current = this.days()
      .flatMap(day => day.bookings)
      .find(item => item.id === booking.id);
    if (current) void this.openBooking(current);
    else this.editorError.set('El turno ya no aparece en esta semana. Volvé a la agenda para buscarlo.');
  }
  private async write(kind: string, body: object, send: (key: string) => Promise<Booking>) {
    if (this.writing() || this.conflict() || !this.allowed()) return;
    const signature = JSON.stringify({ kind, body });
    if (this.receipt?.signature !== signature) this.receipt = { signature, key: crypto.randomUUID() };
    const key = this.receipt.key,
      e = this.editorEpoch,
      owner = this.owner;
    this.writing.set(true);
    this.editorError.set('');
    this.feedback.set('');
    try {
      const result = await send(key);
      if (e !== this.editorEpoch || owner !== this.owner) return;
      this.receipt = null;
      if (kind === 'create') {
        this.clearPendingRepeatContact();
        this.appliedContact.set(null);
      }
      this.feedback.set('Turno guardado. La disponibilidad se actualizó.');
      this.editor.set('detail');
      this.selected.set(result);
      this.events.set([]);
      await this.load();
      if (!this.staff && e === this.editorEpoch && owner === this.owner) {
        try {
          const events = await firstValueFrom(this.api.events(result.id));
          if (e === this.editorEpoch && owner === this.owner)
            this.events.set(events.items.filter(event => event.kind !== 'PATIENT_LINKED'));
        } catch {
          if (e === this.editorEpoch && owner === this.owner)
            this.editorError.set('El turno se guardó, pero no pudimos cargar su historial. Recargá el detalle.');
        }
      }
    } catch (err) {
      if (e !== this.editorEpoch || owner !== this.owner) return;
      const parsed = parseClinicHttpError(
        err,
        'No pudimos confirmar la operación. Tus datos se conservaron; podés reintentar.',
        true,
      );
      const code = (err as { error?: { code?: string } })?.error?.code;
      const messages: Record<string, string> = {
        BOOKING_SLOT_UNAVAILABLE:
          'Ese horario ya no está disponible. Actualizá y elegí otro; tus datos se conservaron.',
        BOOKING_STATE_CONFLICT: 'El estado del turno ya no permite esta operación. Recargá el detalle.',
        VERSION_CONFLICT: 'El turno cambió en otra sesión. Recargá el detalle antes de continuar.',
        IDEMPOTENCY_CONFLICT: 'Este intento corresponde a otra operación. Recargá el detalle para verificar el resultado.',
      };
      this.editorError.set(messages[code ?? ''] ?? (this.staff ? staffError(err) : parsed.userMessage));
      if (code === 'FORM_VERSION_CONFLICT') {
        this.receipt = null;
        this.editorError.set('El formulario cambió. Revisá las preguntas actualizadas.');
        void this.loadBookingForm();
        return;
      }
      if ((err as { status?: number }).status === 409) {
        this.conflict.set(true);
        this.receipt = null;
        void this.load();
      }
      if (this.staff) {
        const status = (err as { status?: number }).status;
        if (status === 401) this.staff.invalidateSession();
        if (status === 403) void this.load();
      } else if (parsed.shouldRefreshCapabilities || (err as { status?: number }).status === 403) {
        this.setCaps(null);
        void this.retryCapabilities();
      }
    } finally {
      this.writing.set(false);
      if (kind === 'create' && e === this.editorEpoch && this.editor() === 'detail')
        this.focusAfterRender(this.detailHeading);
    }
  }
}
