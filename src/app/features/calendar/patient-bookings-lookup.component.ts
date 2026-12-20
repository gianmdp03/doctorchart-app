import { AsyncPipe } from '@angular/common';
import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import {
  FormField,
  disabled as formDisabled,
  form,
  maxLength,
  required,
} from '@angular/forms/signals';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import {
  lucideBuilding2,
  lucideCalendar,
  lucideExternalLink,
  lucideRefreshCw,
  lucideSearch,
  lucideTrash2,
  lucideUser,
  lucideVideo,
  lucideX,
} from '@ng-icons/lucide';
import { firstValueFrom } from 'rxjs';
import { PhoneDisplayPipe } from '../../shared/phone-input/phone-display.pipe';
import { formatClinicWithModality, parseClinicHttpError } from '../clinics/clinics.models';
import { StaffAgenda } from '../staff/staff-agenda';
import { staffError } from '../staff/staff.service';
import {
  BatchCancelItem,
  Booking,
  PatientBookingCandidate,
  PatientBookingsDetail,
  bookingState,
  bookingStatusLabel,
  civilDate,
  displayDay,
  localTime,
} from './bookings.models';
import { BookingsService } from './bookings.service';

@Component({
  selector: 'app-patient-bookings-lookup',
  imports: [AsyncPipe, FormField, NgIconComponent, PhoneDisplayPipe],
  providers: [
    provideIcons({
      lucideBuilding2,
      lucideCalendar,
      lucideExternalLink,
      lucideRefreshCw,
      lucideSearch,
      lucideTrash2,
      lucideUser,
      lucideVideo,
      lucideX,
    }),
  ],
  templateUrl: './patient-bookings-lookup.component.html',
  styleUrls: ['./agenda-colors.css', './patient-bookings-lookup.component.css'],
})
export class PatientBookingsLookupComponent {
  private readonly api = inject(BookingsService);
  private readonly destroy = inject(DestroyRef);

  readonly staff = input<StaffAgenda | null>(null);
  readonly zone = input.required<string>();
  readonly canCancel = input(false);
  readonly busy = input(false);
  readonly contextKey = input('');

  readonly bookingSelected = output<Booking>();
  readonly bookingsCancelled = output<number>();

  readonly reasonLimit = 500;

  readonly searchModel = signal({ query: '' });
  readonly searchForm = form(this.searchModel, p => {
    formDisabled(p.query, () => this.busy());
  });

  readonly batchCancelModel = signal({ reason: '' });
  readonly batchCancelForm = form(this.batchCancelModel, p => {
    required(p.reason);
    maxLength(p.reason, this.reasonLimit);
    formDisabled(p.reason, () => this.cancelling() || this.busy());
  });

  readonly candidates = signal<PatientBookingCandidate[]>([]);
  readonly searchBusy = signal(false);
  readonly searchError = signal('');
  readonly completedQuery = signal('');
  readonly dropdownOpen = signal(false);
  readonly activeIndex = signal(-1);

  readonly detail = signal<PatientBookingsDetail | null>(null);
  readonly detailBusy = signal(false);
  readonly detailError = signal('');

  readonly selectedIds = signal<string[]>([]);
  readonly cancelling = signal(false);
  readonly cancelError = signal('');
  readonly cancelFeedback = signal('');

  private searchEpoch = 0;
  private detailEpoch = 0;
  private cancelReceipt: { signature: string; key: string } | null = null;
  private lastContextKey = '';

  readonly activeOptionId = computed(() => {
    const idx = this.activeIndex();
    return this.dropdownOpen() && idx >= 0 && idx < this.candidates().length
      ? `global-patient-option-${idx}`
      : null;
  });

  readonly cancellableUpcoming = computed(() =>
    (this.detail()?.upcoming ?? []).filter(b => b.status === 'CONFIRMED'),
  );

  readonly allCancellableSelected = computed(() => {
    const list = this.cancellableUpcoming();
    if (!list.length) return false;
    const picked = new Set(this.selectedIds());
    return list.every(b => picked.has(b.id));
  });

  readonly selectedCount = computed(() => this.selectedIds().length);

  readonly canSubmitBatchCancel = computed(() => {
    const reason = this.batchCancelModel().reason.trim();
    return (
      this.canCancel() &&
      !this.busy() &&
      !this.cancelling() &&
      !this.detailBusy() &&
      this.selectedIds().length > 0 &&
      reason.length > 0 &&
      reason.length <= this.reasonLimit
    );
  });

  readonly bookingState = bookingState;
  readonly statusLabel = bookingStatusLabel;
  readonly formatClinicWithModality = formatClinicWithModality;

  constructor() {
    effect(() => {
      const ctx = this.contextKey();
      if (this.lastContextKey !== '' && ctx !== this.lastContextKey) {
        this.resetAll();
      }
      this.lastContextKey = ctx;
    });

    effect(onCleanup => {
      const trimmed = this.searchModel().query.trim();
      if (trimmed.length < 2) {
        this.searchEpoch++;
        this.searchBusy.set(false);
        this.searchError.set('');
        this.candidates.set([]);
        this.completedQuery.set('');
        this.activeIndex.set(-1);
        this.dropdownOpen.set(false);
        return;
      }
      const timer = setTimeout(() => {
        void this.runSearch(trimmed);
      }, 250);
      onCleanup(() => clearTimeout(timer));
    });

    this.destroy.onDestroy(() => {
      this.searchEpoch++;
      this.detailEpoch++;
    });
  }

  resetAll(): void {
    this.searchEpoch++;
    this.detailEpoch++;
    this.searchModel.set({ query: '' });
    this.candidates.set([]);
    this.searchBusy.set(false);
    this.searchError.set('');
    this.completedQuery.set('');
    this.dropdownOpen.set(false);
    this.activeIndex.set(-1);
    this.detail.set(null);
    this.detailBusy.set(false);
    this.detailError.set('');
    this.clearSelection();
    this.cancelFeedback.set('');
  }

  closePanel(): void {
    this.detailEpoch++;
    this.detail.set(null);
    this.detailBusy.set(false);
    this.detailError.set('');
    this.clearSelection();
    this.cancelFeedback.set('');
  }

  formatDni(raw: string): string {
    const clean = raw.trim();
    if (!/^[0-9]{6,8}$/.test(clean)) return clean;
    return clean.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  bookingZone(booking: Booking): string {
    return booking.clinicSnapshot?.timezone || this.zone();
  }

  bookingDateLabel(instant: string | null | undefined, zone = this.zone()): string {
    if (!instant) return '—';
    return displayDay(civilDate(instant, zone));
  }

  bookingTimeRange(booking: Booking): string {
    const z = this.bookingZone(booking);
    return `${localTime(booking.start, z)} – ${localTime(booking.end, z)}`;
  }

  bookingClinicName(booking: Booking): string {
    return booking.clinicSnapshot?.name || 'Consultorio';
  }

  bookingModality(booking: Booking) {
    return booking.clinicSnapshot?.modality ?? 'IN_PERSON';
  }

  async runSearch(query: string): Promise<void> {
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    const epoch = ++this.searchEpoch;
    this.searchBusy.set(true);
    this.searchError.set('');
    try {
      const staff = this.staff();
      const assignment = staff?.assignment();
      let response: { patients: PatientBookingCandidate[] } | null = null;
      if (staff) {
        if (assignment && typeof staff.api.searchPatientBookings === 'function') {
          response = await staff.api.searchPatientBookings(assignment, trimmed, 8);
        }
      } else if (typeof this.api.searchPatientBookings === 'function') {
        response = await firstValueFrom(this.api.searchPatientBookings(trimmed, 8));
      }
      if (epoch !== this.searchEpoch) return;
      const items = response?.patients ?? [];
      this.candidates.set(items);
      this.completedQuery.set(trimmed);
      this.dropdownOpen.set(true);
      this.activeIndex.set(items.length > 0 ? 0 : -1);
    } catch (error) {
      if (epoch !== this.searchEpoch) return;
      this.candidates.set([]);
      this.completedQuery.set('');
      this.dropdownOpen.set(true);
      this.activeIndex.set(-1);
      this.searchError.set(
        this.staff()
          ? staffError(error)
          : parseClinicHttpError(error, 'No pudimos buscar pacientes en la agenda.').userMessage,
      );
    } finally {
      if (epoch === this.searchEpoch) this.searchBusy.set(false);
    }
  }

  retrySearch(): void {
    const trimmed = this.searchModel().query.trim();
    if (trimmed.length >= 2) void this.runSearch(trimmed);
  }

  onSearchFocus(): void {
    if (this.candidates().length > 0 || this.searchError() || this.completedQuery()) {
      this.dropdownOpen.set(true);
    }
  }

  onLookupFocusOut(event: FocusEvent): void {
    const container = event.currentTarget as HTMLElement | null;
    const next = event.relatedTarget as Node | null;
    if (container && next && container.contains(next)) return;
    this.dropdownOpen.set(false);
    this.activeIndex.set(-1);
  }

  onSearchKeydown(event: KeyboardEvent): void {
    const items = this.candidates();
    if (event.key === 'ArrowDown') {
      if (!items.length) return;
      event.preventDefault();
      this.dropdownOpen.set(true);
      const next = this.activeIndex() + 1;
      this.activeIndex.set(next >= items.length ? 0 : next);
      return;
    }
    if (event.key === 'ArrowUp') {
      if (!items.length) return;
      event.preventDefault();
      this.dropdownOpen.set(true);
      const prev = this.activeIndex() - 1;
      this.activeIndex.set(prev < 0 ? items.length - 1 : prev);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (this.dropdownOpen() && items.length > 0) {
        const idx = this.activeIndex() >= 0 ? this.activeIndex() : 0;
        if (items[idx]) void this.selectCandidate(items[idx]);
      }
      return;
    }
    if (event.key === 'Escape') {
      if (this.dropdownOpen() || this.searchModel().query) {
        event.preventDefault();
        event.stopPropagation();
        if (this.dropdownOpen()) {
          this.dropdownOpen.set(false);
          this.activeIndex.set(-1);
        } else {
          this.searchModel.set({ query: '' });
        }
      }
    }
  }

  async selectCandidate(candidate: PatientBookingCandidate): Promise<void> {
    this.dropdownOpen.set(false);
    this.activeIndex.set(-1);
    this.searchModel.set({ query: '' });
    this.candidates.set([]);
    this.completedQuery.set('');
    this.cancelFeedback.set('');
    await this.loadPatientDetail(candidate.bookingId);
  }

  async reloadDetail(): Promise<void> {
    const bookingId = this.detail()?.patient.bookingId;
    if (!bookingId) return;
    await this.loadPatientDetail(bookingId);
  }

  async loadPatientDetail(bookingId: string): Promise<void> {
    const epoch = ++this.detailEpoch;
    this.detailBusy.set(true);
    this.detailError.set('');
    this.clearSelection();
    try {
      const staff = this.staff();
      const assignment = staff?.assignment();
      let result: PatientBookingsDetail | null = null;
      if (staff) {
        if (assignment && typeof staff.api.patientBookingsDetail === 'function') {
          const raw = await staff.api.patientBookingsDetail(assignment, bookingId);
          result = {
            patient: raw.patient,
            stats: raw.stats,
            upcoming: raw.upcoming.map(b => staff.booking(b)),
            recent: raw.recent.map(b => staff.booking(b)),
          };
        }
      } else if (typeof this.api.patientBookingsDetail === 'function') {
        result = await firstValueFrom(this.api.patientBookingsDetail(bookingId));
      }
      if (epoch !== this.detailEpoch) return;
      this.detail.set(result);
    } catch (error) {
      if (epoch !== this.detailEpoch) return;
      this.detailError.set(
        this.staff()
          ? staffError(error)
          : parseClinicHttpError(error, 'No pudimos cargar el historial de turnos del paciente.').userMessage,
      );
    } finally {
      if (epoch === this.detailEpoch) this.detailBusy.set(false);
    }
  }

  isSelected(id: string): boolean {
    return this.selectedIds().includes(id);
  }

  toggleBooking(booking: Booking): void {
    if (!this.canCancel() || booking.status !== 'CONFIRMED' || this.cancelling()) return;
    this.cancelError.set('');
    this.cancelReceipt = null;
    this.selectedIds.update(current =>
      current.includes(booking.id)
        ? current.filter(item => item !== booking.id)
        : [...current, booking.id],
    );
  }

  toggleSelectAll(): void {
    if (!this.canCancel() || this.cancelling()) return;
    this.cancelError.set('');
    this.cancelReceipt = null;
    if (this.allCancellableSelected()) {
      this.selectedIds.set([]);
    } else {
      this.selectedIds.set(this.cancellableUpcoming().map(b => b.id));
    }
  }

  clearSelection(): void {
    this.selectedIds.set([]);
    this.batchCancelModel.set({ reason: '' });
    this.cancelError.set('');
    this.cancelReceipt = null;
  }

  openInCalendar(booking: Booking): void {
    if (this.busy() || this.cancelling()) return;
    this.bookingSelected.emit(booking);
  }

  async submitBatchCancel(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSubmitBatchCancel()) return;
    const currentDetail = this.detail();
    if (!currentDetail) return;

    const picked = new Set(this.selectedIds());
    const items: BatchCancelItem[] = currentDetail.upcoming
      .filter(b => picked.has(b.id) && b.status === 'CONFIRMED')
      .map(b => ({ id: b.id, expectedVersion: b.version }));
    if (!items.length) return;

    const reason = this.batchCancelModel().reason.trim();
    const signature = JSON.stringify({ items, reason });
    if (this.cancelReceipt?.signature !== signature) {
      this.cancelReceipt = { signature, key: crypto.randomUUID() };
    }
    const key = this.cancelReceipt.key;

    this.cancelling.set(true);
    this.cancelError.set('');
    this.cancelFeedback.set('');
    try {
      const staff = this.staff();
      const assignment = staff?.assignment();
      let count = items.length;
      if (staff) {
        if (!assignment) return;
        const res = await staff.api.batchCancel(assignment, items, reason, key);
        count = res.count;
      } else {
        const res = await firstValueFrom(this.api.batchCancel(items, reason, key));
        count = res.count;
      }
      this.cancelReceipt = null;
      this.clearSelection();
      this.cancelFeedback.set(
        count === 1
          ? 'Se canceló 1 turno correctamente.'
          : `Se cancelaron ${count} turnos correctamente.`,
      );
      this.bookingsCancelled.emit(count);
      await this.loadPatientDetail(currentDetail.patient.bookingId);
    } catch (error) {
      const code = (error as { error?: { code?: string } })?.error?.code;
      if (code === 'VERSION_CONFLICT' || code === 'BOOKING_STATE_CONFLICT') {
        this.cancelReceipt = null;
        this.cancelError.set('Alguno de los turnos cambió recientemente. Actualizá la lista y volvé a intentarlo.');
      } else {
        this.cancelError.set(
          this.staff()
            ? staffError(error)
            : parseClinicHttpError(error, 'No pudimos cancelar los turnos seleccionados. Reintentá.').userMessage,
        );
      }
    } finally {
      this.cancelling.set(false);
    }
  }
}
