import { AUTH_REQUIRED, signInErrorMessage } from '../../core/utils/user-error';
import { GOOGLE_AUTH_ENABLED } from '../../auth-policy';
import { isPlatformBrowser } from '@angular/common';
import { ThemeToggleComponent } from '../../shared/components/theme-toggle/theme-toggle.component';
import { afterNextRender, Component, ElementRef, Injector, inject, PLATFORM_ID, signal } from '@angular/core';
import { FormField, email, form, minLength, required, submit } from '@angular/forms/signals';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { FEATURE_FLAGS } from '../../core/config/feature-flags';

@Component({
  selector: 'app-login-page',
  imports: [FormField, ThemeToggleComponent, RouterLink],
  templateUrl: './login-page.component.html',
  styleUrl: './login-page.component.css',
})
export class LoginPageComponent {
  readonly googleAuthEnabled = GOOGLE_AUTH_ENABLED;
  readonly staffEnabled = FEATURE_FLAGS.STAFF_ENABLED;
  readonly publicAppointmentsEnabled = FEATURE_FLAGS.PUBLIC_APPOINTMENTS_ENABLED;

  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly authService = inject(AuthService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly router = inject(Router);

  readonly isSubmitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(inject(ActivatedRoute).snapshot.queryParamMap.get('reason') === 'auth_required' ? AUTH_REQUIRED : null);
  readonly successMessage = signal<string | null>(null);
  readonly showPassword = signal<boolean>(false);

  readonly loginModel = signal({ email: '', password: '' });
  readonly loginForm = form(this.loginModel, p => {
    required(p.email);
    email(p.email);
    required(p.password);
    minLength(p.password, 6);
  });

  togglePasswordVisibility(): void {
    this.showPassword.update((val) => !val);
  }

  readonly loginAttempted = signal(false);
  isLoginInvalid(controlName: 'email' | 'password'): boolean {
    return this.loginForm[controlName]().invalid() && this.loginAttempted();
  }

  async onLoginSubmit(): Promise<void> {
    if (this.isSubmitting()) return;
    this.loginAttempted.set(true);
    const submitted = await submit(this.loginForm, async () => {
      this.isSubmitting.set(true);
      this.errorMessage.set(null);
      this.successMessage.set(null);

      const { email: emailValue, password } = this.loginModel();

      let authenticated = false;
      try {
        const response = await this.authService.signInWithPassword({
          email: emailValue.trim(),
          password,
        });

        if (response.error) {
          this.errorMessage.set(signInErrorMessage(response.error));
          this.isSubmitting.set(false);
          return;
        }

        authenticated = true;

        if (isPlatformBrowser(this.platformId)) {
          window.dispatchEvent(
            new CustomEvent('auth-success', { detail: { user: response.data.user } })
          );
        }

        const targetUrl = this.loginDestination();
        if (await this.router.navigateByUrl(targetUrl, { onSameUrlNavigation: 'reload' })) {
          this.successMessage.set('¡Inicio de sesión exitoso!');
        }
      } catch (err: unknown) {
        this.errorMessage.set(authenticated
          ? 'Tu sesión se inició. Recargá esta página para continuar.'
          : signInErrorMessage(err));
      } finally {
        this.isSubmitting.set(false);
      }
    });

    if (!submitted && this.loginForm().invalid()) {
      this.errorMessage.set('Revisá los campos marcados para iniciar sesión.');
      const id = this.loginForm.email().invalid() ? 'login-email' : 'login-password';
      afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('#' + id)?.focus(), { injector: this.injector });
    }
  }

  async handleGoogleOAuth(): Promise<void> {
    if (!GOOGLE_AUTH_ENABLED) return;
    if (!isPlatformBrowser(this.platformId)) return;

    this.isSubmitting.set(true);
    this.errorMessage.set(null);

    try {
      const response = await this.authService.signInWithOAuth('google');
      if (response.error) {
        this.errorMessage.set(signInErrorMessage(response.error));
        this.isSubmitting.set(false);
      }
    } catch (err: unknown) {
      this.isSubmitting.set(false);
      this.errorMessage.set(signInErrorMessage(err));
    }
  }

  private loginDestination(): string {
    const requested = this.router.parseUrl(this.router.url).queryParams['returnUrl'];
    if (
      typeof requested === 'string' &&
      requested.startsWith('/') &&
      !requested.startsWith('//') &&
      !/[\\\u0000-\u001f\u007f]/.test(requested) &&
      !['/', '/app', '/app/login'].includes(requested.split(/[?#]/)[0])
    ) {
      return requested;
    }
    return '/app/dashboard';
  }

}
