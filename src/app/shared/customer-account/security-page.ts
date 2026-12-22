import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormField, email, form, maxLength, minLength, required } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { CUSTOMER_ACCOUNT } from './account-context';
import { CustomerAccountApi } from './account-api';

@Component({
  selector: 'app-customer-account-security',
  imports: [FormField, RouterLink],
  providers: [CustomerAccountApi],
  templateUrl: './security-page.html',
  styleUrls: ['./account.css', './security-page.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerSecurityPage {
  private readonly context = inject(CUSTOMER_ACCOUNT);
  private readonly api = inject(CustomerAccountApi);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly emailModel = signal({ email: '', currentPassword: '' });
  readonly emailForm = form(this.emailModel, p => {
    required(p.email);
    email(p.email);
    maxLength(p.email, 254);
    required(p.currentPassword);
    maxLength(p.currentPassword, 128);
  });
  readonly passwordModel = signal({ password: '', confirmation: '' });
  readonly passwordForm = form(this.passwordModel, p => {
    required(p.password);
    minLength(p.password, 8);
    maxLength(p.password, 128);
    required(p.confirmation);
    maxLength(p.confirmation, 128);
  });

  async changeEmail(): Promise<void> {
    await this.run(async () => {
      const nextEmail = this.emailModel().email.trim();
      const password = this.emailModel().currentPassword;
      this.emailModel.update(m => ({ ...m, currentPassword: '' }));
      await this.api.authorizeEmail(nextEmail, password);
      const result = await this.context.auth().auth.updateUser({ email: nextEmail },
        { emailRedirectTo: new URL('/app/email-change-success', window.location.origin).href });
      if (result.error) throw result.error;
      this.emailModel.set({ email: '', currentPassword: '' });
      this.notice.set('Revisá los correos de confirmación para completar el cambio.');
    }, 'No pudimos solicitar el cambio. Revisá el correo o volvé a iniciar sesión.');
  }

  async changePassword(): Promise<void> {
    const { password, confirmation } = this.passwordModel();
    if (password !== confirmation || password.length < 8 || password.length > 128) {
      this.error.set('Ingresá la misma contraseña en los dos campos. Debe tener entre 8 y 128 caracteres.');
      return;
    }
    await this.run(async () => {
      const result = await this.context.auth().auth.updateUser({ password });
      if (result.error) throw result.error;
      this.passwordModel.set({ password: '', confirmation: '' });
      this.notice.set('Contraseña actualizada. Usala la próxima vez que inicies sesión.');
    }, 'No pudimos actualizar la contraseña. Volvé a iniciar sesión y reintentá.');
  }

  private async run(work: () => Promise<void>, failure: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try { await work(); }
    catch { this.error.set(failure); }
    finally { this.busy.set(false); }
  }
}
