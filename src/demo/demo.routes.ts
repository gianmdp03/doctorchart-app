import { inject } from '@angular/core';
import { CanActivateFn, RedirectFunction, Router, Routes } from '@angular/router';
import { clinicalContextGuard, clinicalLeaveGuard } from '../app/core/guards/clinical-context.guard';
import { doctorOnboardingGuard, doctorWizardGuard } from '../app/core/guards/doctor-onboarding.guard';
import { lazyGuard, orderedGuards } from '../app/core/routing/route-guards';

const clinicalNavigationGuard = (
  module: Parameters<typeof import('../app/core/guards/clinical-navigation.guard').clinicalNavigationGuard>[0],
) =>
  lazyGuard(() =>
    import('../app/core/guards/clinical-navigation.guard').then((m) => m.clinicalNavigationGuard(module)),
  );

const loadHelp = () => import('../app/features/help/help-page.component').then((m) => m.HelpPageComponent);
const loadTurnosOverview = () =>
  import('../app/features/scheduling/turnos-overview.component').then((m) => m.TurnosOverviewComponent);
const loadGenerator = () =>
  import('./demo-patient-generator-page.component').then((m) => m.DemoPatientGeneratorPageComponent);

const redirectDemoClinicScheduleToSetup: RedirectFunction = (route) => {
  const router = inject(Router);
  const clinicId = route.paramMap.get('id');
  const teleContextId =
    route.queryParamMap.get('teleconsultationContextId') ?? route.queryParamMap.get('specialtyContextId');
  const returnTo = route.queryParamMap.get('returnTo');
  return router.createUrlTree(['/app/scheduling/setup'], {
    queryParams: {
      step: 'schedules',
      ...(clinicId ? { clinicId } : {}),
      ...(teleContextId ? { teleconsultationContextId: teleContextId } : {}),
      ...(returnTo ? { returnTo } : {}),
    },
  });
};

const baseDemoRoutes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  {
    path: 'dashboard',
    title: 'Panel clínico | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: () => import('../app/features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
  },
  {
    path: 'patients',
    title: 'Directorio de pacientes | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: () => import('../app/features/patient-list/patient-list.component').then((m) => m.PatientListComponent),
  },
  {
    path: 'patients/new',
    title: 'Generador de pacientes | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: loadGenerator,
  },
  {
    path: 'patients/:id/edit',
    title: 'Generador de pacientes | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: loadGenerator,
  },
  {
    path: 'records/:id/edit',
    title: 'Generador de pacientes | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: loadGenerator,
  },
  {
    path: 'patients/access-audit',
    title: 'Auditoría de accesos | DemoChart',
    canActivate: [doctorOnboardingGuard],
    data: { audit: true },
    loadComponent: () =>
      import('../app/features/patient-list/patient-administration-page.component').then(
        (m) => m.PatientAdministrationPageComponent,
      ),
  },
  {
    path: 'patients/archived',
    title: 'Fichas anuladas | DemoChart',
    canActivate: [doctorOnboardingGuard],
    loadComponent: () =>
      import('../app/features/patient-list/patient-administration-page.component').then(
        (m) => m.PatientAdministrationPageComponent,
      ),
  },
  {
    path: 'patients/:id',
    title: 'Ficha clínica | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: () =>
      import('../app/features/patient-record/patient-record.component').then((m) => m.PatientRecordComponent),
  },
  {
    path: 'records',
    title: 'Ficha clínica | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: () =>
      import('../app/features/patient-record/patient-record.component').then((m) => m.PatientRecordComponent),
  },
  {
    path: 'records/:id',
    title: 'Ficha clínica | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: () =>
      import('../app/features/patient-record/patient-record.component').then((m) => m.PatientRecordComponent),
  },
  {
    path: 'encounters',
    title: 'Historial de consultas | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: () => import('../app/features/consultas/consultas.component').then((m) => m.ConsultasComponent),
  },
  {
    path: 'encounters/:id',
    title: 'Detalle de la consulta | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: () =>
      import('../app/features/encounter-detail/encounter-detail-page.component').then(
        (m) => m.EncounterDetailPageComponent,
      ),
  },
  {
    path: 'vaccination-calendar',
    title: 'Calendario de vacunación | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard, clinicalNavigationGuard('VACCINATION')],
    loadComponent: () =>
      import('../app/features/vaccination-calendar/calendario-vacunacion.component').then(
        (m) => m.VaccinationCalendarComponent,
      ),
  },
  {
    path: 'specialties',
    title: 'Mis especialidades | DemoChart',
    loadComponent: () =>
      import('../app/features/specialties/my-specialties.component').then((m) => m.MySpecialtiesComponent),
  },
  {
    path: 'onboarding/select-specialty',
    title: 'Selección de especialidad | DemoChart',
    redirectTo: 'specialties',
    pathMatch: 'full',
  },
  {
    path: 'onboarding/setup',
    title: 'Personalizar fichas y consultas | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorWizardGuard],
    loadComponent: () =>
      import('../app/features/onboarding/onboarding-wizard/onboarding-wizard.component').then(
        (m) => m.OnboardingWizardComponent,
      ),
  },
  {
    path: 'scheduling/overview',
    title: 'Panel de turnos (Vista visual) | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: loadTurnosOverview,
  },
  {
    path: 'scheduling/setup',
    title: 'Configurar turnos (Vista visual) | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: () =>
      import('../app/features/scheduling/turnos-setup-wizard.component').then(
        (m) => m.TurnosSetupWizardComponent,
      ),
  },
  {
    path: 'calendar',
    title: 'Agenda de turnos (Vista visual) | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    loadComponent: () =>
      import('../app/features/calendar/calendar-page.component').then((m) => m.CalendarPageComponent),
  },
  {
    path: 'clinics',
    title: 'Consultorios y teleconsulta (Vista visual) | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    data: { defaultTab: 'clinics' },
    loadComponent: loadTurnosOverview,
  },
  {
    path: 'clinics/new',
    pathMatch: 'full',
    redirectTo: () => inject(Router).createUrlTree(['/scheduling/setup'], { queryParams: { step: 'modalities', newClinic: '1' } }),
  },
  {
    path: 'clinics/:id/edit',
    pathMatch: 'full',
    redirectTo: (route) =>
      inject(Router).createUrlTree(['/scheduling/setup'], {
        queryParams: { step: 'modalities', editClinic: route.paramMap.get('id') ?? undefined },
      }),
  },
  {
    path: 'clinics/:id/schedule',
    pathMatch: 'full',
    redirectTo: redirectDemoClinicScheduleToSetup,
  },
  {
    path: 'schedules',
    title: 'Mapa semanal | DemoChart',
    runGuardsAndResolvers: 'always',
    canActivate: [doctorOnboardingGuard],
    data: { defaultTab: 'weekly' },
    loadComponent: loadTurnosOverview,
  },
  {
    path: 'booking-publication',
    title: 'Reservas online (Vista visual) | DemoChart',
    canActivate: [doctorOnboardingGuard],
    data: { defaultTab: 'publication' },
    loadComponent: loadTurnosOverview,
  },
  {
    path: 'secretaries',
    title: 'Secretaría (Vista visual) | DemoChart',
    canActivate: [doctorOnboardingGuard],
    data: { defaultTab: 'secretaries' },
    loadComponent: loadTurnosOverview,
  },
  {
    path: 'profile',
    title: 'Perfil profesional | DemoChart',
    canActivate: [doctorOnboardingGuard],
    loadComponent: () =>
      import('../app/features/auth/user-profile-page.component').then((m) => m.UserProfilePageComponent),
  },
  { path: 'help', title: 'Ayuda | DemoChart', loadComponent: loadHelp },
  { path: 'help/appointments', title: 'Guía de turnos | DemoChart', loadComponent: loadHelp, data: { helpGuide: 'appointments' } },
  { path: 'help/secretaries', title: 'Guía de secretaría | DemoChart', loadComponent: loadHelp, data: { helpGuide: 'secretaries' } },
  { path: 'help/account', title: 'Guía de cuenta | DemoChart', loadComponent: loadHelp, data: { helpGuide: 'account' } },
  { path: 'help/clinical', title: 'Guía de clínica | DemoChart', loadComponent: loadHelp, data: { helpGuide: 'clinical' } },
];

const clinicalPaths = new Set([
  'dashboard',
  'patients',
  'patients/new',
  'patients/access-audit',
  'patients/archived',
  'patients/:id/edit',
  'patients/:id',
  'records',
  'records/:id/edit',
  'records/:id',
  'encounters',
  'encounters/:id',
  'vaccination-calendar',
  'onboarding/setup',
]);

const demoChildRoutes: Routes = baseDemoRoutes.map((route) => {
  const clinical = clinicalPaths.has(route.path ?? '');
  if (clinical) {
    route.data = { ...route.data, clinicalContext: true, allowPending: route.path === 'onboarding/setup' };
    route.canDeactivate = [clinicalLeaveGuard];
  }
  if (clinical || route.canActivate?.includes(doctorOnboardingGuard)) {
    const existingGuards = (route.canActivate ?? []) as CanActivateFn[];
    const guards: CanActivateFn[] = [
      clinicalContextGuard,
      ...existingGuards.filter((g) => !clinical || g !== doctorOnboardingGuard),
    ];
    route.canActivate = [orderedGuards(guards)];
    route.runGuardsAndResolvers = 'always';
  }
  return route;
});

export const demoRoutes: Routes = [
  { path: 'app', children: demoChildRoutes },
  { path: '', pathMatch: 'full', redirectTo: '/app/dashboard' },
  { path: '**', redirectTo: '/app/dashboard' },
];
