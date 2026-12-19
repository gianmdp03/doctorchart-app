import type { AppointmentModality } from '../clinics/clinics.models';
import { isArgentineTimezone } from '../../core/date/user-time-zone';

export type BookingStatus = 'CONFIRMED'|'CHECKED_IN'|'COMPLETED'|'NO_SHOW'|'CANCELLED';
export type RescheduleResponse = 'AWAITING_PATIENT'|'PATIENT_ACCEPTED';
export type BookingState = BookingStatus|'AWAITING_PATIENT';
export interface Booking {
 id:string;clinicId:string;start:string;end:string;status:BookingStatus;version:string;
 contactName:string;contactPhone:string;attendeeName?:string;createdAt:string;updatedAt:string;
 rescheduleResponse?:RescheduleResponse;
 meetingUrl?:string;
 meetingStatus?:'PENDING'|'READY'|'FAILED'|'CANCELLED';
 // Optional only for replay receipts issued before schema 14.
 specialtyContextId?:string;specialty?:{id:string;code:string;name:string};
 clinicSnapshot?:{modality?:AppointmentModality;name:string;address:string;publicAddress:string;timezone:string};
 provenance?:{kind:'SCHEDULE_BLOCK'|'LEGACY_CONTEXT_ONLY';blockId?:string;scheduleVersion?:string;weekday?:number;exceptionId?:string;from?:string;through?:string;startMinute?:number;endMinute?:number;slotMinutes?:number;timezone?:string};
}
export interface BookingEvent {version:string;kind:string;actorId:string;occurredAt:string;before:Booking|null;after:Booking & {changeReason?:string};}
export interface BookingPage {items:Booking[];page:number;size:number;totalElements:number;}
export interface BookingPortalIdentity {document:string;email:string;answers:Record<string,string>;}
export interface BookingCreate {clinicId:string;start:string;contactName:string;contactPhone:string;attendeeName:string;specialtyContextId?:string;portal?:BookingPortalIdentity & {formVersion:string};}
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
