import { inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { SessionHintService } from '../../core/services/session-hint.service';
import type { BatchCancelItem, Booking, BookingContactSuggestion, BookingCreate, BookingStatus, PatientBookingCandidate, PatientBookingStats } from '../calendar/bookings.models';
import type { PublicBookingForm } from '../../core/models/booking-publication.model';
import type { AppointmentModality } from '../clinics/clinics.models';
import type { StaffPermission } from './staff-permissions';
import type { WorkspaceSetup } from '../../core/models/workspace.model';
import type {
  PatientDetailDTO,
  PatientDirectoryFilter,
  PatientListDTO,
  PatientUpdateRequestDTO,
} from '../../core/models/patient.model';
import type { PagedResponse } from '../../core/models/api-response.model';
import type { SavedPrescriptionRecord } from '../../core/models/prescription.model';
import type { PatientClinicalSummary } from '../../core/models/patient-clinical-summary.model';
import type { PatientPrefillCandidate } from '../../core/services/patient-prefill.service';

export type { StaffPermission } from './staff-permissions';

export type AdministrativeBooking = Omit<Booking, 'provenance' | 'clinicSnapshot'> & {
  clinicSnapshot?: { name: string; timezone: string; modality?: AppointmentModality };
};

export interface StaffSession {
  email: string;
  name: string;
  csrfToken: string;
  expiresAt: string;
  ownerId?: string;
}

export interface Assignment {
  modality?: AppointmentModality;
  doctorName?: string;
  ownerId: string;
  accessId: string;
  clinicId: string;
  clinicName: string;
  timezone: string;
  permissions: StaffPermission[];
  validUntil: string;
}

export interface StaffSpecialtyAssignment {
  id: number;
  specialtyId: number;
  code: string;
  name: string;
}

export interface StaffClinicAssignment {
  clinicId: string;
  clinicName: string;
  timezone: string;
  modality?: AppointmentModality;
}

export interface StaffDoctorAssignment {
  ownerId: string;
  accessId: string;
  doctorName: string;
  permissions: StaffPermission[];
  validUntil: string;
  clinics: StaffClinicAssignment[];
  specialties: StaffSpecialtyAssignment[];
}

export interface StaffUnavailableDoctor {
  ownerId: string;
  doctorName: string;
  reason: string;
}

export interface StaffPendingInvitation {
  accessId: string;
  ownerId: string;
  doctorName: string;
  expiresAt: string;
  agendas: string[];
  specialties: string[];
}

export interface StaffAssignmentsResponse {
  serverNow?: string;
  items: Assignment[];
  doctors?: StaffDoctorAssignment[];
  unavailable?: StaffUnavailableDoctor[];
  pendingInvitations?: StaffPendingInvitation[];
}

export interface StaffAccess {
  phone?: string;
  id: string;
  email: string;
  name: string;
  version: string;
  active: boolean;
  activated: boolean;
  permissions: StaffPermission[];
  clinicIds: string[];
  specialtyContextIds?: number[];
}

export interface SlotDay {
  date: string;
  slots: { start: string; end: string; specialtyContextId?: string }[];
  hours?: { start: string; end: string }[];
  closed?: boolean;
}

export function staffError(error: unknown): string {
  const e = error as HttpErrorResponse;
  const code = e?.error?.code;
  if (e?.status === 400 && code === 'INVALID_REQUEST' && typeof e.error.message === 'string') {
    return e.error.message;
  }
  if (e?.status === 401) {
    return 'Tu sesión venció o los datos de acceso no son válidos.';
  }
  if (e?.status === 403) {
    if (code === 'SECRETARY_MANAGEMENT_DISABLED') {
      return 'La cobertura del profesional no habilita el acceso de secretaría.';
    }
    return 'No tenés permisos vigentes para esta operación. Actualizá tus asignaciones.';
  }
  if (e?.status === 409) {
    if (code === 'STAFF_ACCESS_EXISTS') {
      return 'Esta secretaría ya activó su cuenta. Podés editar o reactivar su acceso desde la lista.';
    }
    if (code === 'SECRETARY_LIMIT_REACHED') {
      return 'Se alcanzó el cupo máximo de secretarías activas de tu plan.';
    }
    if (code === 'VERSION_CONFLICT') {
      return 'El registro cambió. Recargá los datos antes de modificarlo.';
    }
    if (typeof e.error?.message === 'string' && e.error.message.trim()) {
      return e.error.message;
    }
    return 'El horario o la solicitud cambió. Revisá la agenda; conservamos los datos ingresados.';
  }
  if (e?.status === 429) {
    return 'Demasiados intentos. Esperá unos minutos antes de reintentar.';
  }
  if (e?.status === 503) {
    return 'No se pudieron verificar los derechos del médico. Reintentá más tarde.';
  }
  return 'No pudimos completar la operación. Revisá los datos y reintentá.';
}

@Injectable({ providedIn: 'root' })
export class StaffService {
  private readonly http = inject(HttpClient);
  private readonly sessionHint = inject(SessionHintService);
  readonly session = signal<StaffSession | null>(null);
  private readonly base = environment.apiUrl.replace(/\/$/, '') + '/staff';

  private options(write = false, key?: string) {
    let headers = new HttpHeaders();
    if (write && this.session()) {
      headers = headers.set('X-CSRF-Token', this.session()!.csrfToken);
    }
    if (key) {
      headers = headers.set('Idempotency-Key', key);
    }
    return { withCredentials: true, transferCache: false, headers };
  }

  inspectInvitation(invitationCode: string) {
    return firstValueFrom(
      this.http.post<{
        email: string;
        name: string;
        expiresAt: string;
        existingAccount: boolean;
        doctorName?: string;
        agendas?: string[];
        specialties?: string[];
      }>(this.base + '/invitation', { invitationCode }, this.options()),
    );
  }

  async loadSession() {
    try {
      const s = await firstValueFrom(this.http.get<StaffSession>(this.base + '/session', this.options()));
      this.session.set(s);
      this.sessionHint.syncStaffSession(true);
      return s;
    } catch (error) {
      this.session.set(null);
      this.sessionHint.syncStaffSession(false);
      throw error;
    }
  }

  async authenticate(action: 'login' | 'activate', body: Record<string, string>) {
    const s = await firstValueFrom(this.http.post<StaffSession>(this.base + '/' + action, body, this.options()));
    this.session.set(s);
    this.sessionHint.syncStaffSession(true);
    return s;
  }

  requestRecoveryEmail(email: string) {
    return firstValueFrom(
      this.http.post<{ message: string }>(this.base + '/recovery-email', { email }, this.options()),
    );
  }

  verifyRecoveryEmail(email: string, emailCode: string) {
    return firstValueFrom(
      this.http.post<{ resetToken: string }>(this.base + '/recover-email', { email, emailCode }, this.options()),
    );
  }

  recoverEmail(email: string, resetToken: string, password: string) {
    return firstValueFrom(
      this.http.post<void>(this.base + '/recover-email', { email, resetToken, password }, this.options()),
    );
  }

  async logout() {
    await firstValueFrom(this.http.post(this.base + '/logout', {}, this.options(true)));
    this.session.set(null);
    this.sessionHint.syncStaffSession(false);
  }

  changePassword(currentPassword: string, password: string) {
    return firstValueFrom(
      this.http.post(this.base + '/password', { currentPassword, password }, this.options(true)),
    );
  }

  assignments() {
    return firstValueFrom(this.http.get<StaffAssignmentsResponse>(this.base + '/assignments', this.options()));
  }

  acceptPendingInvitation(accessId: string) {
    return firstValueFrom(
      this.http.post<{ accessId: string; ownerId: string; doctorName: string }>(
        `${this.base}/invitations/${encodeURIComponent(accessId)}/accept`,
        {},
        this.options(true),
      ),
    );
  }

  availability(a: Assignment, from: string, days: number) {
    return firstValueFrom(
      this.http.get<{ days: SlotDay[] }>(
        `${this.base}/owners/${encodeURIComponent(a.ownerId)}/clinics/${a.clinicId}/availability`,
        { ...this.options(), params: { from, days } },
      ),
    );
  }

  bookings(a: Assignment, from: string, to: string, page = 0) {
    return firstValueFrom(
      this.http.get<{ items: AdministrativeBooking[]; hasMore: boolean }>(
        `${this.base}/owners/${encodeURIComponent(a.ownerId)}/clinics/${a.clinicId}/bookings`,
        { ...this.options(), params: { from, to, page, size: 100 } },
      ),
    );
  }

  bookingForm(a: Assignment) {
    return firstValueFrom(
      this.http.get<PublicBookingForm>(
        `${this.base}/owners/${encodeURIComponent(a.ownerId)}/clinics/${a.clinicId}/booking-form`,
        this.options(),
      ),
    );
  }

  searchBookingContacts(a: Assignment, q: string, limit = 8) {
    return firstValueFrom(
      this.http.get<{ items: BookingContactSuggestion[] }>(
        `${this.base}/owners/${encodeURIComponent(a.ownerId)}/clinics/${a.clinicId}/booking-contacts`,
        { ...this.options(), params: new HttpParams().set('q', q).set('limit', limit) },
      ),
    );
  }

  bookingContactFromBooking(a: Assignment, bookingId: string) {
    return firstValueFrom(
      this.http.get<{ items: BookingContactSuggestion[] }>(
        `${this.base}/owners/${encodeURIComponent(a.ownerId)}/clinics/${a.clinicId}/booking-contacts`,
        { ...this.options(), params: new HttpParams().set('bookingId', bookingId) },
      ),
    );
  }

  searchPatientBookings(a: Assignment, q: string, limit = 8) {
    return firstValueFrom(
      this.http.get<{ patients: PatientBookingCandidate[] }>(
        `${this.base}/owners/${encodeURIComponent(a.ownerId)}/clinics/${a.clinicId}/patient-bookings`,
        { ...this.options(), params: new HttpParams().set('q', q).set('limit', limit) },
      ),
    );
  }

  patientBookingsDetail(a: Assignment, bookingId: string) {
    return firstValueFrom(
      this.http.get<{
        patient: PatientBookingCandidate;
        stats: PatientBookingStats;
        upcoming: AdministrativeBooking[];
        recent: AdministrativeBooking[];
      }>(
        `${this.base}/owners/${encodeURIComponent(a.ownerId)}/clinics/${a.clinicId}/patient-bookings`,
        { ...this.options(), params: new HttpParams().set('bookingId', bookingId) },
      ),
    );
  }

  batchCancel(a: Assignment, items: BatchCancelItem[], reason: string, key: string) {
    return firstValueFrom(
      this.http.post<{ cancelled: AdministrativeBooking[]; count: number }>(
        `${this.base}/owners/${encodeURIComponent(a.ownerId)}/bookings/batch-cancel`,
        { items, reason },
        this.options(true, key),
      ),
    );
  }

  create(a: Assignment, body: BookingCreate, key: string) {
    return firstValueFrom(
      this.http.post<AdministrativeBooking>(
        `${this.base}/owners/${encodeURIComponent(a.ownerId)}/bookings`,
        body,
        this.options(true, key),
      ),
    );
  }

  status(a: Assignment, b: AdministrativeBooking, status: BookingStatus, key: string, reason?: string) {
    return firstValueFrom(
      this.http.patch<AdministrativeBooking>(
        `${this.base}/owners/${encodeURIComponent(a.ownerId)}/bookings/${b.id}/status`,
        { expectedVersion: b.version, status, reason },
        this.options(true, key),
      ),
    );
  }

  reschedule(a: Assignment, b: AdministrativeBooking, clinicId: string, start: string, key: string, reason?: string, durationMinutes?: number) {
    return firstValueFrom(
      this.http.post<AdministrativeBooking>(
        `${this.base}/owners/${encodeURIComponent(a.ownerId)}/bookings/${b.id}/reschedule`,
        durationMinutes !== undefined
          ? { expectedVersion: b.version, clinicId, start, reason, durationMinutes }
          : { expectedVersion: b.version, clinicId, start, reason },
        this.options(true, key),
      ),
    );
  }

  // --- Delegated clinical & document endpoints ---

  patientForm(ownerId: string, specialtyContextId: number) {
    return firstValueFrom(
      this.http.get<WorkspaceSetup>(
        `${this.base}/owners/${encodeURIComponent(ownerId)}/patient-form`,
        { ...this.options(), params: { specialtyContextId: String(specialtyContextId) } },
      ),
    );
  }

  patients(
    ownerId: string,
    specialtyContextId: number,
    page = 0,
    size = 12,
    search?: string,
    filter: PatientDirectoryFilter = 'ALL',
  ) {
    let params = new HttpParams()
      .set('specialtyContextId', String(specialtyContextId))
      .set('page', String(page))
      .set('size', String(size))
      .set('sort', 'fullName,asc');
    if (search?.trim()) {
      params = params.set('search', search.trim());
    }
    if (filter && filter !== 'ALL' && filter !== 'VACCINE_PENDING') {
      params = params.set('filter', filter);
    }
    return firstValueFrom(
      this.http.get<PagedResponse<PatientListDTO>>(
        `${this.base}/owners/${encodeURIComponent(ownerId)}/patients`,
        { ...this.options(), params },
      ),
    );
  }

  checkPatientDni(ownerId: string, specialtyContextId: number, nationalId: string) {
    return firstValueFrom(
      this.http.post<{ duplicate: boolean; patientId: number | null; prefillCandidates?: PatientPrefillCandidate[] }>(
        `${this.base}/owners/${encodeURIComponent(ownerId)}/patients/check-dni`,
        { nationalId },
        { ...this.options(true), params: { specialtyContextId: String(specialtyContextId) } },
      ),
    );
  }

  createPatient(
    ownerId: string,
    specialtyContextId: number,
    payload: { workspaceVersion: number; values: Record<string, unknown> },
  ) {
    return firstValueFrom(
      this.http.post<PatientDetailDTO & { created?: boolean }>(
        `${this.base}/owners/${encodeURIComponent(ownerId)}/patients`,
        payload,
        { ...this.options(true), params: { specialtyContextId: String(specialtyContextId) } },
      ),
    );
  }

  getPatient(ownerId: string, specialtyContextId: number, patientId: number) {
    return firstValueFrom(
      this.http.get<PatientDetailDTO>(
        `${this.base}/owners/${encodeURIComponent(ownerId)}/patients/${patientId}`,
        { ...this.options(), params: { specialtyContextId: String(specialtyContextId) } },
      ),
    );
  }

  updatePatient(ownerId: string, specialtyContextId: number, patientId: number, payload: PatientUpdateRequestDTO) {
    return firstValueFrom(
      this.http.put<PatientDetailDTO>(
        `${this.base}/owners/${encodeURIComponent(ownerId)}/patients/${patientId}`,
        payload,
        { ...this.options(true), params: { specialtyContextId: String(specialtyContextId) } },
      ),
    );
  }

  patientPrescriptions(ownerId: string, specialtyContextId: number, patientId: number) {
    return firstValueFrom(
      this.http.get<SavedPrescriptionRecord[]>(
        `${this.base}/owners/${encodeURIComponent(ownerId)}/patients/${patientId}/prescriptions`,
        { ...this.options(), params: { specialtyContextId: String(specialtyContextId) } },
      ),
    );
  }

  prescriptionPdf(ownerId: string, specialtyContextId: number, patientId: number, recordId: number) {
    return firstValueFrom(
      this.http.get(
        `${this.base}/owners/${encodeURIComponent(ownerId)}/patients/${patientId}/prescriptions/${recordId}/pdf`,
        {
          ...this.options(),
          params: { specialtyContextId: String(specialtyContextId) },
          responseType: 'blob',
        },
      ),
    );
  }

  patientClinicalSummaries(ownerId: string, specialtyContextId: number, patientId: number) {
    return firstValueFrom(
      this.http.get<PatientClinicalSummary[]>(
        `${this.base}/owners/${encodeURIComponent(ownerId)}/patients/${patientId}/clinical-summaries`,
        { ...this.options(), params: { specialtyContextId: String(specialtyContextId) } },
      ),
    );
  }

  clinicalSummaryPdf(ownerId: string, specialtyContextId: number, patientId: number, summaryId: number) {
    return firstValueFrom(
      this.http.get(
        `${this.base}/owners/${encodeURIComponent(ownerId)}/patients/${patientId}/clinical-summaries/${summaryId}/pdf`,
        {
          ...this.options(),
          params: { specialtyContextId: String(specialtyContextId) },
          responseType: 'blob',
        },
      ),
    );
  }
}
