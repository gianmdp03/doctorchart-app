import { TestBed } from '@angular/core/testing';
import { ServerClockService } from './server-clock.service';

function makeJwt(payload: Record<string, unknown>): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).replace(/=+$/, '');
  const body = btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${header}.${body}.sig`;
}

describe('ServerClockService', () => {
  let service: ServerClockService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ServerClockService);
  });

  it('defaults to local wall clock until synchronized', () => {
    expect(service.synced()).toBe(false);
    expect(service.offsetMs()).toBe(0);
    expect(service.now(1_700_000_000_000)).toBe(1_700_000_000_000);
  });

  it('compensates for client clock ahead of server (e.g. +5 minutes)', () => {
    const serverMs = Date.parse('2026-12-16T13:00:00Z');
    const clientMs = Date.parse('2026-12-16T13:05:00Z');

    expect(service.syncFromIso('2026-12-16T13:00:00Z', clientMs)).toBe(true);
    expect(service.synced()).toBe(true);
    expect(service.offsetMs()).toBe(5 * 60_000);
    expect(service.now(clientMs)).toBe(serverMs);
    expect(service.now(clientMs + 30_000)).toBe(serverMs + 30_000);
  });

  it('compensates for client clock far behind server (e.g. -2 years)', () => {
    const serverMs = Date.parse('2026-12-16T13:00:00Z');
    const clientMs = Date.parse('2024-12-16T13:00:00Z');

    expect(service.syncFromIso('2026-12-16T13:00:00Z', clientMs)).toBe(true);
    expect(service.now(clientMs)).toBe(serverMs);
    expect(service.now(clientMs + 45_000)).toBe(serverMs + 45_000);
  });

  it('syncs from HTTP Date header and ignores invalid values', () => {
    const clientMs = Date.parse('2026-12-16T13:10:00Z');
    expect(service.syncFromDateHeader('not-a-date', clientMs)).toBe(false);
    expect(service.synced()).toBe(false);

    expect(service.syncFromDateHeader('Wed, 16 Dec 2026 13:00:00 GMT', clientMs)).toBe(true);
    expect(service.now(clientMs)).toBe(Date.parse('2026-12-16T13:00:00Z'));
  });

  it('syncs from fresh JWT iat claim and ignores malformed tokens', () => {
    const clientMs = Date.parse('2028-01-01T00:00:00Z');
    expect(service.syncFromFreshJwt('not-a-jwt', clientMs)).toBe(false);
    expect(service.synced()).toBe(false);

    const serverSec = Math.floor(Date.parse('2026-12-16T13:00:00Z') / 1000);
    expect(service.syncFromFreshJwt(makeJwt({ iat: serverSec }), clientMs)).toBe(true);
    expect(service.now(clientMs)).toBe(serverSec * 1000);
  });
});
