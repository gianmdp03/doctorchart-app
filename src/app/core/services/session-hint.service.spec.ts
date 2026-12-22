import { TestBed } from '@angular/core/testing';
import { SESSION_HINT_COOKIE, SessionHintService } from './session-hint.service';

describe('SessionHintService', () => {
  let service: SessionHintService;

  beforeEach(() => {
    document.cookie = `${SESSION_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
    TestBed.configureTestingModule({});
    service = TestBed.inject(SessionHintService);
  });

  afterEach(() => {
    document.cookie = `${SESSION_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  });

  it('sets and clears doctor and admin hints', () => {
    service.syncDoctorSession('doctor');
    expect(service.readHint()).toBe('doctor');

    service.syncDoctorSession('admin');
    expect(service.readHint()).toBe('admin');

    service.syncDoctorSession(null);
    expect(service.readHint()).toBeNull();
  });

  it('sets and clears staff hint without wiping doctor session', () => {
    service.syncStaffSession(true);
    expect(service.readHint()).toBe('staff');

    // Checking Supabase with no doctor session must NOT clear an active staff hint.
    service.syncDoctorSession(null);
    expect(service.readHint()).toBe('staff');

    // Logging out of staff clears the staff hint.
    service.syncStaffSession(false);
    expect(service.readHint()).toBeNull();
  });

  it('applies deterministic precedence admin > doctor > staff when both sessions coexist', () => {
    service.syncStaffSession(true);
    expect(service.readHint()).toBe('staff');

    service.syncDoctorSession('doctor');
    expect(service.readHint()).toBe('doctor');

    // Staff logout must not erase the active doctor hint.
    service.syncStaffSession(false);
    expect(service.readHint()).toBe('doctor');

    // Re-activating staff while doctor is active keeps doctor precedence.
    service.syncStaffSession(true);
    expect(service.readHint()).toBe('doctor');

    // Doctor logout falls back cleanly to active staff hint.
    service.syncDoctorSession(null);
    expect(service.readHint()).toBe('staff');
  });

  it('does not erase an existing doctor cookie when an unauthenticated staff check fails', () => {
    document.cookie = `${SESSION_HINT_COOKIE}=doctor; Path=/; SameSite=Lax`;
    service.syncStaffSession(false);
    expect(service.readHint()).toBe('doctor');
  });
});
