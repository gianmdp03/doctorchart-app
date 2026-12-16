import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, InjectionToken, inject } from '@angular/core';
import { Observable, map, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ServerClockService } from '../../core/services/server-clock.service';
import {
  Clinic,
  ClinicCapabilities,
  ClinicListResponse,
  ClinicsListQuery,
  ClinicsTransport,
  CreateClinicRequest,
  TeleconsultationSetting,
  UpdateClinicRequest,
  UpdateClinicStatusRequest,
} from './clinics.models';

export const CLINICS_TRANSPORT = new InjectionToken<ClinicsTransport>('CLINICS_TRANSPORT');

@Injectable({
  providedIn: 'root',
})
export class ClinicsService implements ClinicsTransport {
  private readonly http = inject(HttpClient, { optional: true });
  private readonly customTransport = inject(CLINICS_TRANSPORT, { optional: true });
  private readonly serverClock = inject(ServerClockService, { optional: true });
  private readonly baseUrl = `${environment.apiUrl}/clinics`;

  listTeleconsultations(): Observable<TeleconsultationSetting[]> {
    if (this.customTransport) return this.customTransport.listTeleconsultations();
    return this.requireHttp().get<TeleconsultationSetting[]>(`${environment.apiUrl}/teleconsultations`);
  }

  setTeleconsultation(contextId: string, enabled: boolean): Observable<TeleconsultationSetting> {
    if (this.customTransport) return this.customTransport.setTeleconsultation(contextId, enabled);
    return this.requireHttp().put<TeleconsultationSetting>(
      `${environment.apiUrl}/teleconsultations/${encodeURIComponent(contextId)}`, { enabled },
    );
  }

  listClinics(query?: ClinicsListQuery): Observable<ClinicListResponse> {
    if (this.customTransport) {
      return this.customTransport.listClinics(query).pipe(this.cloneResponse());
    }
    let params = new HttpParams();
    if (query?.page !== undefined) params = params.set('page', String(query.page));
    if (query?.size !== undefined) params = params.set('size', String(query.size));
    if (query?.status !== undefined) params = params.set('status', query.status);
    return this.requireHttp()
      .get<ClinicListResponse>(this.baseUrl, { params })
      .pipe(this.cloneResponse());
  }

  getCapabilities(): Observable<ClinicCapabilities> {
    return (this.customTransport
      ? this.customTransport.getCapabilities()
      : this.requireHttp().get<ClinicCapabilities>(`${this.baseUrl}/capabilities`)
    ).pipe(
      tap(res => this.serverClock?.syncFromIso(res?.serverNow)),
      this.cloneResponse(),
    );
  }

  getClinic(id: string): Observable<Clinic> {
    return (this.customTransport
      ? this.customTransport.getClinic(id)
      : this.requireHttp().get<Clinic>(`${this.baseUrl}/${encodeURIComponent(id)}`)
    ).pipe(this.cloneResponse());
  }

  createClinic(payload: CreateClinicRequest): Observable<Clinic> {
    const shared = { name: payload.name.trim(), timezone: payload.timezone.trim() };
    const body: CreateClinicRequest = payload.modality === 'TELECONSULTATION'
      ? { ...shared, modality: payload.modality }
      : {
        ...shared,
        country: payload.country.trim(),
        province: payload.province.trim(),
        city: payload.city.trim(),
        address: payload.address.trim(),
        ...(payload.specialtyContextIds ? { specialtyContextIds: payload.specialtyContextIds } : {}),
      };
    return (this.customTransport
      ? this.customTransport.createClinic(body)
      : this.requireHttp().post<Clinic>(this.baseUrl, body)
    ).pipe(this.cloneResponse());
  }

  updateClinic(id: string, payload: UpdateClinicRequest): Observable<Clinic> {
    const body: UpdateClinicRequest = {
      expectedVersion: payload.expectedVersion.trim(),
    };
    if (payload.name !== undefined) body.name = payload.name.trim();
    if (payload.country !== undefined) body.country = payload.country.trim();
    if (payload.province !== undefined) body.province = payload.province.trim();
    if (payload.city !== undefined) body.city = payload.city.trim();
    if (payload.address !== undefined) body.address = payload.address.trim();
    if (payload.timezone !== undefined) body.timezone = payload.timezone.trim();
    if (payload.specialtyContextIds !== undefined) body.specialtyContextIds = [...payload.specialtyContextIds];

    return (this.customTransport
      ? this.customTransport.updateClinic(id, body)
      : this.requireHttp().patch<Clinic>(`${this.baseUrl}/${encodeURIComponent(id)}`, body)
    ).pipe(this.cloneResponse());
  }

  updateClinicStatus(id: string, payload: UpdateClinicStatusRequest): Observable<Clinic> {
    const body: UpdateClinicStatusRequest = {
      expectedVersion: payload.expectedVersion.trim(),
      status: payload.status,
    };
    return (this.customTransport
      ? this.customTransport.updateClinicStatus(id, body)
      : this.requireHttp().patch<Clinic>(`${this.baseUrl}/${encodeURIComponent(id)}/status`, body)
    ).pipe(this.cloneResponse());
  }

  private cloneResponse<T>() {
    return map((res: T) => structuredClone(res));
  }

  private requireHttp(): HttpClient {
    if (!this.http) {
      throw new Error('HttpClient is required when CLINICS_TRANSPORT is not provided.');
    }
    return this.http;
  }
}
