import { HttpClient, HttpHeaders, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../environments/environment';
import { ServerClockService } from '../services/server-clock.service';
import { serverClockInterceptor } from './server-clock.interceptor';

describe('serverClockInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;
  let clock: ServerClockService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([serverClockInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
    clock = TestBed.inject(ServerClockService);
  });

  afterEach(() => {
    controller.verify();
    vi.restoreAllMocks();
  });

  it('syncs ServerClockService from serverNow in trusted API JSON responses', () => {
    const clientNow = Date.parse('2026-12-16T13:07:00Z');
    vi.spyOn(Date, 'now').mockReturnValue(clientNow);
    const url = `${environment.apiUrl.replace(/\/$/, '')}/clinics/capabilities`;

    http.get(url).subscribe();
    controller.expectOne(url).flush({
      serverNow: '2026-12-16T13:00:00Z',
      entitlements: { status: 'VERIFIED' },
    });

    expect(clock.synced()).toBe(true);
    expect(clock.now()).toBe(Date.parse('2026-12-16T13:00:00Z'));
  });

  it('falls back to HTTP Date header on trusted API responses and errors', () => {
    const clientNow = Date.parse('2026-12-16T13:07:00Z');
    vi.spyOn(Date, 'now').mockReturnValue(clientNow);
    const url = `${environment.apiUrl.replace(/\/$/, '')}/patients`;

    http.get(url).subscribe({ error: () => undefined });
    controller.expectOne(url).flush(
      { code: 'ENTITLEMENTS_UNAVAILABLE' },
      { status: 503, statusText: 'Service Unavailable', headers: new HttpHeaders({ Date: 'Wed, 16 Dec 2026 13:00:00 GMT' }) },
    );

    expect(clock.synced()).toBe(true);
    expect(clock.now()).toBe(Date.parse('2026-12-16T13:00:00Z'));
  });

  it('ignores untrusted third-party responses', () => {
    const url = 'https://untrusted.example.test/data';
    http.get(url).subscribe();
    controller.expectOne(url).flush({ serverNow: '2020-01-01T00:00:00Z' });

    expect(clock.synced()).toBe(false);
    expect(clock.offsetMs()).toBe(0);
  });
});
