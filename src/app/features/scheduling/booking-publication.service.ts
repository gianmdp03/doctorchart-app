import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { Publication } from '../../core/models/booking-publication.model';

@Injectable({ providedIn: 'root' })
export class BookingPublicationService {
  private readonly http = inject(HttpClient);
  private readonly endpoint = environment.apiUrl + '/booking-publication';

  publication() {
    return this.http.get<Publication>(this.endpoint);
  }

  savePublication(p: Publication) {
    return this.http.put<Publication>(this.endpoint, {
      expectedVersion: p.version,
      name: p.name.trim(),
      description: p.description.trim(),
      published: p.published,
      specialtyContextIds: p.specialtyContextIds,
      clinics: p.clinics,
      questions: p.questions,
    });
  }
}
