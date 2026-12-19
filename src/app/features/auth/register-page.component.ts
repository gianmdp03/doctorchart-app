import { signUpErrorMessage } from '../../core/utils/user-error';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideArrowRight, lucideLogIn, lucideMail } from '@ng-icons/lucide';
import { afterNextRender, Component, ElementRef, Injector, inject, signal } from '@angular/core';
import { FormField, email, form, minLength, pattern, required, submit, validate } from '@angular/forms/signals';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

const registrationFields = [
  ['fullName', 'signup-name', 'Ingresá tu nombre completo.'],
  ['dni', 'signup-dni', 'Ingresá un DNI de 7 a 9 dígitos.'],
  ['email', 'signup-email', 'Ingresá un correo electrónico válido.'],
  ['password', 'signup-pass', 'Ingresá una contraseña de al menos 6 caracteres.'],
  ['confirmation', 'signup-confirm', 'Volvé a escribir la contraseña.'],
  ['acceptTerms', 'signup-terms', 'Debés aceptar los Términos y condiciones y la Política de privacidad para crear tu cuenta.'],
] as const;

type RegistrationControl = (typeof registrationFields)[number][0];

interface RegistrationModel {
  fullName: string;
  dni: string;
  email: string;
  password: string;
  confirmation: string;
  acceptTerms: boolean;
}

const INITIAL_REGISTRATION: RegistrationModel = {
  fullName: '',
  dni: '',
  email: '',
  password: '',
  confirmation: '',
  acceptTerms: false,
};

@Component({
  selector: 'app-register-page',
  imports: [NgIcon, FormField, RouterLink],
  providers: [provideIcons({ lucideArrowRight, lucideLogIn, lucideMail })],
  templateUrl: './register-page.component.html',
  styleUrl: './register-page.component.css',
})
export class RegisterPageComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly fromConfirmationLink = this.route.snapshot.data['confirmation'] === true;
  readonly submitting = signal(false);
  readonly error = signal('');
  readonly attempted = signal(false);
  readonly awaitingConfirmation = signal(false);
  readonly model = signal<RegistrationModel>({ ...INITIAL_REGISTRATION });
  readonly form = form(this.model, p => {
    required(p.fullName);
    minLength(p.fullName, 3);
    validate(p.fullName, ({ value }) => value().trim().length < 3 ? { kind: 'minLength' } : null);
    required(p.dni);
    pattern(p.dni, /^[0-9]{7,9}$/);
    required(p.email);
    email(p.email);
    required(p.password);
    minLength(p.password, 6);
    required(p.confirmation);
    validate(p.confirmation, ({ value, valueOf }) =>
      value() && value() !== valueOf(p.password) ? { kind: 'mismatch', message: 'Las contraseñas no coinciden.' } : null,
    );
    required(p.acceptTerms);
  });

  fieldError(control: RegistrationControl): string | null {
    if (!this.attempted()) return null;
    const fieldState = this.form[control]();
    if (fieldState.invalid()) {
      const mismatch = fieldState.errors().find(err => err.kind === 'mismatch');
      if (mismatch?.message) return mismatch.message;
      return registrationFields.find(([name]) => name === control)?.[2] ?? null;
    }
    return null;
  }

  private focusAfterRender(id: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('#' + id)?.focus(), { injector: this.injector });
  }

  async submit(): Promise<void> {
    if (this.submitting() || this.awaitingConfirmation() || this.fromConfirmationLink) return;
    this.error.set('');
    this.attempted.set(true);
    const submitted = await submit(this.form, async () => {
      const { fullName, dni, email: emailValue, password } = this.model();
      this.submitting.set(true);
      try {
        const response = await this.auth.signUp({
          email: emailValue.trim(), password, options: { data: { full_name: fullName.trim(), dni } },
        });
        if (response.error) throw response.error;
        if (!response.data.user) throw new Error();
        const signedIn = !!response.data.session;
        this.form().reset({ ...INITIAL_REGISTRATION });
        if (signedIn) {
          await this.router.navigateByUrl('/pricing');
        } else {
          this.awaitingConfirmation.set(true);
          this.focusAfterRender('register-title');
        }
      } catch (err) {
        const failure = err as { code?: string; status?: number; message?: string } | null;
        this.error.set(signUpErrorMessage(err));
        if (failure?.status === 409 && failure.message === 'DNI_ALREADY_IN_USE') this.focusAfterRender('signup-dni');
      } finally {
        this.submitting.set(false);
      }
    });

    if (!submitted && this.form().invalid()) {
      const firstInvalid = registrationFields.find(([control]) => this.fieldError(control));
      this.error.set('Revisá los campos marcados antes de continuar.');
      if (firstInvalid) this.focusAfterRender(firstInvalid[1]);
    }
  }
}
