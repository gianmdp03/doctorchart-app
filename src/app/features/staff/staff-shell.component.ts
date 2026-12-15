import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCalendarDays, lucideUserPlus, lucideUsers } from '@ng-icons/lucide';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';
import { StaffAccountComponent } from './staff-account.component';
import { StaffPortalService } from './staff-portal.service';

@Component({
  selector: 'app-staff-shell',
  imports: [
    FormsModule,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    NgIcon,
    ThemeToggleComponent,
    StaffAccountComponent,
  ],
  providers: [provideIcons({ lucideCalendarDays, lucideUsers, lucideUserPlus })],
  templateUrl: './staff-shell.component.html',
  styleUrl: './staff-shell.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StaffShellComponent implements OnInit {
  readonly portal = inject(StaffPortalService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly showAgendaTab = computed(
    () => this.portal.hasPermission('view') && this.portal.doctorClinicAssignments().length > 0,
  );
  readonly showPatientsTab = computed(
    () => this.portal.hasPermission('patients_view') && this.portal.doctorSpecialties().length > 0,
  );
  readonly showNewPatientTab = computed(
    () => this.portal.hasPermission('patients_create') && this.portal.doctorSpecialties().length > 0,
  );
  readonly showSpecialtySelector = computed(() => this.portal.doctorSpecialties().length > 1);
  readonly activeSpecialtyName = computed(() => this.portal.activeSpecialty()?.name ?? '');

  constructor() {
    effect(() => {
      if (!this.portal.loaded()) return;
      const doc = this.portal.activeDoctor();
      if (!doc) return;
      const url = this.router.url.split(/[?#]/)[0];
      const onAgenda = url === '/staff/calendar';
      const onPatientsList = url === '/staff/patients';
      const onNewPatient = url === '/staff/patients/new';
      const onEditPatient = /^\/staff\/patients\/\d+\/edit$/.test(url);
      const onPatientDetail = /^\/staff\/patients\/\d+$/.test(url);

      if (url === '/staff' || url === '/staff/') {
        void this.router.navigateByUrl(this.portal.firstAllowedRoute(), { replaceUrl: true });
        return;
      }
      if (onAgenda && !this.showAgendaTab()) {
        const target = this.portal.firstAllowedRoute();
        if (target !== '/staff/calendar') void this.router.navigateByUrl(target, { replaceUrl: true });
      } else if (onPatientsList && !this.showPatientsTab()) {
        void this.router.navigateByUrl(this.portal.firstAllowedRoute(), { replaceUrl: true });
      } else if (onNewPatient && !this.showNewPatientTab()) {
        void this.router.navigateByUrl(this.portal.firstAllowedRoute(), { replaceUrl: true });
      } else if (onEditPatient && !this.portal.canClinical('patients_edit')) {
        void this.router.navigateByUrl(this.portal.firstAllowedRoute(), { replaceUrl: true });
      } else if (
        onPatientDetail &&
        !(
          this.portal.canClinical('patients_view') &&
          (this.portal.canClinical('prescriptions_print') || this.portal.canClinical('summaries_download'))
        )
      ) {
        void this.router.navigateByUrl(this.portal.firstAllowedRoute(), { replaceUrl: true });
      }
    });
  }

  ngOnInit(): void {
    void this.portal.load();
    const timer = setInterval(() => {
      if (!this.portal.busy()) {
        void this.portal.load(true);
      }
    }, 25_000);
    this.destroyRef.onDestroy(() => clearInterval(timer));
  }

  onDoctorChange(ownerId: string): void {
    if (this.portal.busy()) return;
    this.portal.selectDoctor(ownerId);
    const url = this.router.url.split(/[?#]/)[0];
    if (url.startsWith('/staff/patients/') && url !== '/staff/patients/new') {
      void this.router.navigateByUrl(this.portal.firstAllowedRoute());
    }
  }

  onSpecialtyChange(rawId: string): void {
    if (this.portal.busy()) return;
    const id = Number(rawId);
    if (Number.isInteger(id) && id > 0) {
      this.portal.selectSpecialty(id);
      const url = this.router.url.split(/[?#]/)[0];
      if (/^\/staff\/patients\/\d+/.test(url)) {
        void this.router.navigateByUrl(this.showPatientsTab() ? '/staff/patients' : this.portal.firstAllowedRoute());
      }
    }
  }
}
