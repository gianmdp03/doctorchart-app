import { Injectable, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import type { AppointmentModality, ClinicStatusFilter } from '../clinics/clinics.models';
import type { AgendaView } from '../calendar/agenda.component';

export interface CalendarViewState {
  date: string;
  selectedDay: string;
  view: AgendaView;
  clinicId: string;
  modalityFilter: AppointmentModality | '';
  contextFilter: string;
  statusFilter: string;
}

export interface ClinicsViewState {
  statusFilter: ClinicStatusFilter;
  viewMode: 'all' | 'map' | 'locations';
  modalityFilter: 'ALL' | AppointmentModality;
  allSpecialties: boolean;
}

export interface ReturnDestination {
  url: string;
  label: string;
}

const ALLOWED_RETURN_PREFIXES: readonly { prefix: string; label: string }[] = [
  { prefix: '/app/scheduling/setup', label: 'Configurar turnos' },
  { prefix: '/app/scheduling/overview', label: 'Panel de turnos' },
  { prefix: '/app/calendar', label: 'Agenda de turnos' },
  { prefix: '/app/booking-publication', label: 'Reservas online' },
  { prefix: '/app/schedules', label: 'Mapa semanal' },
  { prefix: '/app/secretaries', label: 'Secretaría' },
  { prefix: '/app/clinics', label: 'Consultorios y horarios' },
];

export function sanitizeTurnosReturnUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || /[\r\n]/.test(trimmed)) return null;
  const pathOnly = trimmed.split(/[?#]/)[0];
  if (!ALLOWED_RETURN_PREFIXES.some(item => pathOnly === item.prefix || pathOnly.startsWith(item.prefix + '/'))) {
    return null;
  }
  return trimmed;
}

export function labelForTurnosUrl(url: string): string {
  const pathOnly = url.split(/[?#]/)[0];
  const match = ALLOWED_RETURN_PREFIXES.find(
    item => pathOnly === item.prefix || pathOnly.startsWith(item.prefix + '/'),
  );
  return match?.label ?? 'Consultorios y horarios';
}

@Injectable({ providedIn: 'root' })
export class TurnosNavService {
  readonly calendarState = signal<CalendarViewState | null>(null);
  readonly clinicsState = signal<ClinicsViewState | null>(null);

  saveCalendarState(state: CalendarViewState): void {
    this.calendarState.set({ ...state });
  }

  saveClinicsState(state: ClinicsViewState): void {
    this.clinicsState.set({ ...state });
  }

  clearAll(): void {
    this.calendarState.set(null);
    this.clinicsState.set(null);
  }

  resolveReturn(
    route: ActivatedRoute | null | undefined,
    fallbackUrl = '/app/clinics',
    fallbackLabel = 'Consultorios y horarios',
  ): ReturnDestination {
    const raw = route?.snapshot?.queryParamMap?.get('returnTo');
    const safe = sanitizeTurnosReturnUrl(raw);
    if (safe) {
      return { url: safe, label: labelForTurnosUrl(safe) };
    }
    return { url: fallbackUrl, label: fallbackLabel };
  }

  calendarReturnUrl(): string {
    const state = this.calendarState();
    if (!state) return '/app/calendar';
    const params = new URLSearchParams();
    if (state.selectedDay) params.set('day', state.selectedDay);
    if (state.view && state.view !== '7') params.set('view', state.view);
    if (state.clinicId) params.set('clinic', state.clinicId);
    if (state.modalityFilter) params.set('modality', state.modalityFilter);
    if (state.contextFilter) params.set('specialty', state.contextFilter);
    if (state.statusFilter) params.set('status', state.statusFilter);
    const qs = params.toString();
    return qs ? `/app/calendar?${qs}` : '/app/calendar';
  }
}
