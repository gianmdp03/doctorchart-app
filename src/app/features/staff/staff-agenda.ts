import { Injectable, inject } from '@angular/core';
import { AdministrativeBooking, Assignment, StaffPermission } from './staff.service';
import { StaffPortalService } from './staff-portal.service';
import type { Booking } from '../calendar/bookings.models';
import type { Clinic } from '../clinics/clinics.models';

export type CalendarClinic = Pick<Clinic, 'id' | 'name' | 'status' | 'timezone' | 'modality'>;

@Injectable()
export class StaffAgenda {
  readonly portal = inject(StaffPortalService);
  readonly api = this.portal.api;
  readonly assignments = this.portal.assignments;
  readonly selectedKey = this.portal.selectedClinicKey;
  readonly doctorId = this.portal.doctorId;
  readonly doctors = this.portal.doctorOptions;
  readonly doctorAssignments = this.portal.doctorClinicAssignments;
  readonly assignment = this.portal.activeClinicAssignment;

  key(item: Assignment): string {
    return this.portal.clinicKey(item);
  }

  selectDoctor(id: string): void {
    this.portal.selectDoctor(id);
  }

  select(key: string): void {
    this.portal.selectClinic(key);
  }

  can(permission: StaffPermission, now: number): boolean {
    return this.portal.canAgenda(permission, now);
  }

  clinic(item: Assignment): CalendarClinic {
    return {
      id: item.clinicId,
      name: item.clinicName,
      timezone: item.timezone,
      modality: item.modality,
      status: 'ACTIVE',
    };
  }

  booking(booking: AdministrativeBooking): Booking {
    return {
      ...booking,
      clinicSnapshot: booking.clinicSnapshot && { ...booking.clinicSnapshot, address: '', publicAddress: '' },
    };
  }

  async bookings(item: Assignment, from: string, to: string, current: () => boolean): Promise<Booking[]> {
    const results: Booking[] = [];
    let page = 0;
    while (current()) {
      const response = await this.api.bookings(item, from, to, page++);
      if (!current()) break;
      results.push(
        ...response.items
          .filter(booking => booking.clinicId === item.clinicId)
          .map(booking => this.booking(booking)),
      );
      if (!response.hasMore) break;
    }
    return results;
  }

  invalidateSession(): void {
    this.portal.invalidateSession();
  }
}
