import {inject,Injectable} from '@angular/core';
import {HttpClient,HttpParams} from '@angular/common/http';
import {environment} from '../../../environments/environment';
import {PublicBookingDetails,PublicBookingForm} from '../../core/models/booking-publication.model';
import {BatchCancelItem,BatchCancelResponse,Booking,BookingContactSuggestion,BookingCreate,BookingEvent,BookingPage,BookingStatus,PatientBookingCandidate,PatientBookingsDetail} from './bookings.models';
@Injectable({providedIn:'root'})
export class BookingsService {
 private readonly http=inject(HttpClient);private readonly base=environment.apiUrl+'/bookings';
 list(from:string,to:string,page=0){return this.http.get<BookingPage>(this.base,{params:new HttpParams().set('from',from).set('to',to).set('page',page).set('size',100)});}
 get(id:string){return this.http.get<Booking>(`${this.base}/${encodeURIComponent(id)}`);}
 publicDetails(id:string){return this.http.get<PublicBookingDetails|null>(`${this.base}/${encodeURIComponent(id)}/public-details`);}
 events(id:string){return this.http.get<{items:BookingEvent[]}>(`${this.base}/${encodeURIComponent(id)}/events`);}
 form(){return this.http.get<PublicBookingForm>(this.base+'/form',{transferCache:false});}
 searchContacts(q:string,limit=8){return this.http.get<{items:BookingContactSuggestion[]}>(this.base+'/contacts',{params:new HttpParams().set('q',q).set('limit',limit),transferCache:false});}
 contactFromBooking(bookingId:string){return this.http.get<{items:BookingContactSuggestion[]}>(this.base+'/contacts',{params:new HttpParams().set('bookingId',bookingId),transferCache:false});}
 searchPatientBookings(q:string,limit=8){return this.http.get<{patients:PatientBookingCandidate[]}>(this.base+'/patient-bookings',{params:new HttpParams().set('q',q).set('limit',limit),transferCache:false});}
 patientBookingsDetail(bookingId:string){return this.http.get<PatientBookingsDetail>(this.base+'/patient-bookings',{params:new HttpParams().set('bookingId',bookingId),transferCache:false});}
 batchCancel(items:BatchCancelItem[],reason:string,key:string){return this.http.post<BatchCancelResponse>(this.base+'/batch-cancel',{items,reason},{headers:{'Idempotency-Key':key}});}
 create(body:BookingCreate,key:string){return this.http.post<Booking>(this.base,body,{headers:{'Idempotency-Key':key}});}
 status(id:string,expectedVersion:string,status:BookingStatus,key:string,reason?:string){return this.http.patch<Booking>(`${this.base}/${encodeURIComponent(id)}/status`,{expectedVersion,status,reason},{headers:{'Idempotency-Key':key}});}
 reschedule(id:string,body:{expectedVersion:string;clinicId:string;start:string;reason?:string;durationMinutes?:number},key:string){return this.http.post<Booking>(`${this.base}/${encodeURIComponent(id)}/reschedule`,body,{headers:{'Idempotency-Key':key}});}
}
