import { takeUntil } from 'rxjs';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';
import { AccountReadScope } from '../../core/services/account-read-scope';
import { displayLocalDate } from '../../core/date/display-date';
import { extractInitials } from '../../core/utils/extract-initials';
import {
  Component,
  computed,
  ElementRef,
  inject,
  OnDestroy,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideSearch,
  lucideUser,
  lucideLogOut,
  lucideCreditCard,
  lucideShield,
  lucideStethoscope,
  lucideUserPlus,
  lucideX,
  lucideSliders,
  lucidePenTool,
  lucideLifeBuoy,
  lucideType,
  lucideCalendarDays,
} from '@ng-icons/lucide';
import { AuthService } from '../../core/services/auth.service';
import { ActivePatientService } from '../../core/services/active-patient.service';
import { PatientService } from '../../core/services/patient.service';
import { DoctorProfileService } from '../../core/services/doctor-profile.service';
import { AccessibilityService } from '../../core/services/accessibility.service';
import { PatientListDTO } from '../../core/models/patient.model';
import { BycodeAvatarComponent } from '../../shared/components/bycode-avatar/bycode-avatar';
import { BycodeAccountService } from '../../core/services/bycode-account.service';
import { FEATURE_FLAGS } from '../../core/config/feature-flags';

@Component({
  selector: 'app-header',
  imports: [NgIcon, ThemeToggleComponent, BycodeAvatarComponent, RouterLink],
  providers: [
    provideIcons({
      lucideSearch,
      lucideUser,
      lucideLogOut,
      lucideCreditCard,
      lucideShield,
      lucideStethoscope,
      lucideUserPlus,
      lucideX,
      lucideSliders,
      lucidePenTool,
      lucideLifeBuoy,
      lucideType,
      lucideCalendarDays,
    }),
  ],
  templateUrl: './header.component.html',
  styleUrl: './header.component.css',
  host: {
    '(window:keydown)': 'handleGlobalShortcut($event)',
    '(document:click)': 'onDocumentClick($event)',
  },
})
export class HeaderComponent implements OnDestroy {
  readonly staffEnabled = FEATURE_FLAGS.STAFF_ENABLED;
  readonly bycodeAccount = inject(BycodeAccountService);
  readonly authService = inject(AuthService);
  readonly activePatientService = inject(ActivePatientService);
  private readonly patientService = inject(PatientService);
  readonly doctorProfileService = inject(DoctorProfileService);
  readonly accessibilityService = inject(AccessibilityService);
  private readonly router = inject(Router);
  private readonly elementRef = inject(ElementRef);

  readonly searchInputRef = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  readonly profileTrigger = viewChild<ElementRef<HTMLButtonElement>>('profileTrigger');

  readonly searchQuery = signal('');
  readonly searchResults = signal<PatientListDTO[]>([]);
  readonly isSearching = signal(false);
  readonly searchError = signal<string | null>(null);
  readonly displayDate = displayLocalDate;
  readonly isSearchOpen = signal(false);
  readonly isProfileMenuOpen = signal(false);


  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly searchReads = new AccountReadScope(() => this.clearSearch());

  readonly planBadgeLabel = computed(() => {
    switch (this.authService.doctorchartPlanTier()) {
      case 'FREE_TRIAL': return 'Prueba gratuita';
      case 'BASIC': return 'Plan Básico';
      case 'PRO': return 'Plan Pro';
      case 'UNLIMITED': return 'Plan Ilimitado';
      case 'ENTERPRISE': return 'Plan Enterprise';
      case 'SUPER_ADMIN': return 'Super Admin';
      default: return 'Sin plan activo';
    }
  });

  readonly clinicianInitials = computed(() =>
    this.authService.isLoggedIn() ? extractInitials(this.authService.userName(), 'DC') : 'DC',
  );

  handleGlobalShortcut(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      const input = this.searchInputRef()?.nativeElement;
      if (input && !event.defaultPrevented) {
        event.preventDefault();
        input.focus();
        input.select();
      }
    }
  }

  onSearchInput(event: Event): void {
    this.search((event.target as HTMLInputElement).value);
  }
  retrySearch(): void { this.search(this.searchQuery()); }
  private search(q: string): void {
    if (this.authService.isSuperAdmin()) { this.clearSearch(); return; }
    const current = this.searchReads.begin();
    this.searchResults.set([]); this.searchError.set(null);
    this.searchQuery.set(q);

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    if (!q || !q.trim()) {
      this.searchResults.set([]);
      this.isSearchOpen.set(false);
      this.isSearching.set(false);
      return;
    }

    this.isSearching.set(true);
    this.isSearchOpen.set(true);

    this.debounceTimer = setTimeout(() => {
      if (!current() || this.authService.isSuperAdmin() || !this.searchReads.authenticated()) { this.isSearching.set(false); return; }
      this.patientService.getPatients(0, 8, 'fullName,asc', q.trim()).pipe(takeUntil(this.searchReads.canceled)).subscribe({
        next: (res) => {
          if (!current()) return;
          this.searchResults.set(res?.content || []);
          this.isSearching.set(false);
        },
        error: () => {
          if (!current()) return;
          this.searchError.set('No se pudo realizar la búsqueda.');
          this.searchResults.set([]);
          this.isSearching.set(false);
        },
      });
    }, 250);
  }

  onSearchFocus(): void {
    if (this.searchQuery().trim().length > 0) {
      this.isSearchOpen.set(true);
    }
  }

  selectPatient(patient: PatientListDTO): void {
    this.activePatientService.loadPatient(patient.id);
    this.clearSearch();
    this.router.navigate(['/app/patients', patient.id]);
  }

  clearSearch(event?: Event): void {
    this.searchReads.cancel();
    if (this.debounceTimer) { clearTimeout(this.debounceTimer); this.debounceTimer = null; }
    this.isSearching.set(false);
    this.searchError.set(null);
    if (event) event.stopPropagation();
    this.searchQuery.set('');
    this.searchResults.set([]);
    this.isSearchOpen.set(false);
  }

  closeProfileOnFocusExit(event: FocusEvent): void {
    const container = event.currentTarget as HTMLElement;
    if (event.relatedTarget instanceof Node && !container.contains(event.relatedTarget)) {
      this.isProfileMenuOpen.set(false);
    }
  }

  closeProfileOnEscape(event: Event): void {
    if (!this.isProfileMenuOpen()) return;
    event.preventDefault();
    event.stopPropagation();
    this.isProfileMenuOpen.set(false);
    this.profileTrigger()?.nativeElement.focus();
  }

  toggleProfileMenu(event: Event): void {
    event.stopPropagation();
    this.isProfileMenuOpen.update((v) => !v);
  }

  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (!this.elementRef.nativeElement.contains(target)) {
      this.isSearchOpen.set(false);
      this.isProfileMenuOpen.set(false);
    }
  }

  ngOnDestroy(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
  }

  async handleSignOut(): Promise<void> {
    this.isProfileMenuOpen.set(false);
    const result = await this.authService.signOut();
    if (!result?.error && this.router.config.some((route) => route.path === 'login')) {
      await this.router.navigateByUrl('/app/login');
    }
  }
}
