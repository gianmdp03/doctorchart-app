import type { AppointmentModality } from '../clinics/clinics.models';
import { isArgentineTimezone } from '../../core/date/user-time-zone';

export type BookingStatus = 'CONFIRMED'|'CHECKED_IN'|'COMPLETED'|'NO_SHOW'|'CANCELLED';
export type RescheduleResponse = 'AWAITING_PATIENT'|'PATIENT_ACCEPTED';
export type BookingState = BookingStatus|'AWAITING_PATIENT';
export interface Booking {
 id:string;clinicId:string;start:string;end:string;status:BookingStatus;version:string;
 contactName:string;contactPhone:string;attendeeName?:string;createdAt:string;updatedAt:string;
 isOverbooking?:boolean;
 rescheduleResponse?:RescheduleResponse;
 meetingUrl?:string;
 meetingStatus?:'PENDING'|'READY'|'FAILED'|'CANCELLED';
 // Optional only for replay receipts issued before schema 14.
 specialtyContextId?:string;specialty?:{id:string;code:string;name:string};
 clinicSnapshot?:{modality?:AppointmentModality;name:string;address:string;publicAddress:string;timezone:string};
 provenance?:{kind:'SCHEDULE_BLOCK'|'LEGACY_CONTEXT_ONLY'|'OVERBOOKING';blockId?:string;scheduleVersion?:string;weekday?:number;exceptionId?:string;from?:string;through?:string;startMinute?:number;endMinute?:number;slotMinutes?:number;timezone?:string};
}
export interface BookingEvent {version:string;kind:string;actorId:string;occurredAt:string;before:Booking|null;after:Booking & {changeReason?:string};}
export interface BookingPage {items:Booking[];page:number;size:number;totalElements:number;}
export interface BookingPortalIdentity {document:string;email:string;answers:Record<string,string>;}
export interface BookingCreate {clinicId:string;start:string;contactName:string;contactPhone:string;attendeeName:string;specialtyContextId?:string;isOverbooking?:boolean;durationMinutes?:number;portal?:BookingPortalIdentity & {formVersion:string};}
export interface BookingContactSuggestion {
 bookingId:string;
 source?:'BOOKING'|'PATIENT';
 registeredRecordId?:string;
 contactName:string;
 contactPhone:string;
 attendeeName:string;
 differentPerson:boolean;
 document:string;
 email:string;
 answers:Record<string,string>;
 lastBookingStart:string;
 lastClinicName:string;
}
export interface PatientBookingCandidate {
 bookingId:string;
 contactName:string;
 contactPhone:string;
 attendeeName:string;
 differentPerson:boolean;
 document:string;
 email:string;
 upcomingCount:number;
 totalCount:number;
 lastBookingStart:string;
 lastClinicName:string;
}
export interface PatientBookingStats {
 total:number;
 upcoming:number;
 attended:number;
 noShow:number;
 cancelled:number;
 lastBookingStart:string|null;
}
export interface PatientBookingsDetail {
 patient:PatientBookingCandidate;
 stats:PatientBookingStats;
 upcoming:Booking[];
 recent:Booking[];
}
export interface BatchCancelItem {
 id:string;
 expectedVersion:string;
}
export interface BatchCancelResponse {
 cancelled:Booking[];
 count:number;
}

export const STATUS_LABELS:Record<BookingState,string>={CONFIRMED:'Confirmado',AWAITING_PATIENT:'En espera del paciente',CHECKED_IN:'En consultorio',COMPLETED:'Atendido',NO_SHOW:'Ausente',CANCELLED:'Cancelado'};
export function bookingState(booking: Pick<Booking, 'status' | 'rescheduleResponse'>): BookingState {
  const response = booking.rescheduleResponse;
  return booking.status === 'CONFIRMED' && response === 'AWAITING_PATIENT'
    ? response : booking.status;
}
export function bookingStatusLabel(status: BookingState, modality?: AppointmentModality | ''): string {
  return status === 'CHECKED_IN' && modality !== 'IN_PERSON' ? 'Presente' : STATUS_LABELS[status];
}
export function transitions(status:BookingStatus):BookingStatus[]{return status==='CONFIRMED'?['CHECKED_IN','NO_SHOW','CANCELLED']:status==='CHECKED_IN'?['COMPLETED','CANCELLED']:[];}
export function addDays(date:string,delta:number):string {const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+delta);return d.toISOString().slice(0,10);}
export function civilDate(instant:string,zone:string):string {
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(instant));
 const get=(key:string)=>parts.find(p=>p.type===key)?.value;return `${get('year')}-${get('month')}-${get('day')}`;
}
export function localTime(instant:string,zone:string):string {return new Intl.DateTimeFormat('es-AR',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(instant));}
export function offsetLabel(instant:string,zone:string):string {return new Intl.DateTimeFormat('en',{timeZone:zone,timeZoneName:'shortOffset'}).formatToParts(new Date(instant)).find(p=>p.type==='timeZoneName')?.value??'';}
export function slotOffsetLabel(instant: string, zone: string): string {
  return isArgentineTimezone(zone) ? '' : offsetLabel(instant, zone);
}
export function displayDay(date:string):string {return date.split('-').reverse().join('/');}
export function localDateTimeToUtcIso(date: string, time: string, zone: string): string | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const tm = /^(\d{2}):(\d{2})$/.exec(time);
  if (!dm || !tm) return null;
  const year = Number(dm[1]), month = Number(dm[2]), day = Number(dm[3]);
  const hour = Number(tm[1]), minute = Number(tm[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (probe.toISOString().slice(0, 10) !== date) return null;
  let guess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  for (let i = 0; i < 3; i++) {
    const parts = fmt.formatToParts(new Date(guess));
    const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0);
    const rendered = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
    const target = Date.UTC(year, month - 1, day, hour, minute, 0);
    const diff = target - rendered;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess).toISOString();
}
