import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { environment } from '../../../environments/environment';
import { BookingPublicationService } from './booking-publication.service';

describe('BookingPublicationService', () => {
  let service: BookingPublicationService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(BookingPublicationService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('loads the doctor booking publication configuration', () => {
    let result: unknown;
    service.publication().subscribe(value => (result = value));
    const req = http.expectOne(environment.apiUrl + '/booking-publication');
    expect(req.request.method).toBe('GET');
    req.flush({
      version: '1',
      publicId: 'pub-123',
      name: 'Dra. Demo',
      description: 'Atención general',
      published: true,
      clinics: [],
      questions: [],
    });
    expect(result).toMatchObject({ publicId: 'pub-123', published: true });
  });

  it('saves trimmed publication fields with expectedVersion', () => {
    service
      .savePublication({
        version: '2',
        name: '  Dra. Demo  ',
        description: '  Consultorio céntrico  ',
        published: true,
        specialtyContextIds: ['101'],
        clinics: [{ clinicId: 'office', enabled: true, address: 'Av. Colón 123' }],
        questions: [{ key: 'q1', label: 'Obra social', required: false }],
      })
      .subscribe();

    const req = http.expectOne(environment.apiUrl + '/booking-publication');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      expectedVersion: '2',
      name: 'Dra. Demo',
      description: 'Consultorio céntrico',
      published: true,
      specialtyContextIds: ['101'],
      clinics: [{ clinicId: 'office', enabled: true, address: 'Av. Colón 123' }],
      questions: [{ key: 'q1', label: 'Obra social', required: false }],
    });
    req.flush({
      version: '3',
      publicId: 'pub-123',
      name: 'Dra. Demo',
      description: 'Consultorio céntrico',
      published: true,
      specialtyContextIds: ['101'],
      clinics: [{ clinicId: 'office', enabled: true, address: 'Av. Colón 123' }],
      questions: [{ key: 'q1', label: 'Obra social', required: false }],
    });
  });
});
