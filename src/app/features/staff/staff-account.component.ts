import { CdkMenuModule } from '@angular/cdk/menu';
import { Component, inject, input, signal } from '@angular/core';
import { FormField, form, maxLength, minLength, required } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import { lucideKeyRound, lucideLogOut, lucideUserRound } from '@ng-icons/lucide';
import { StaffService, staffError } from './staff.service';
import { StaffPortalService } from './staff-portal.service';

@Component({
  selector: 'app-staff-account',
  imports: [CdkMenuModule, FormField, NgIconComponent],
  providers: [provideIcons({lucideKeyRound, lucideLogOut, lucideUserRound})],
  templateUrl: './staff-account.component.html',
  styleUrl: './staff-account.component.css',
})
export class StaffAccountComponent {
  private readonly api = inject(StaffService);
  private readonly portal = inject(StaffPortalService);
  private readonly router = inject(Router);
  readonly session = this.api.session;
  readonly locked = input(false);
  readonly busy = signal(false);
  readonly passwordError = signal('');
  readonly notice = signal('');
  readonly logoutError = signal('');
  readonly passwordModel = signal({ currentPassword: '', newPassword: '' });
  readonly passwordForm = form(this.passwordModel, p => {
    required(p.currentPassword);
    required(p.newPassword);
    minLength(p.newPassword, 6);
    maxLength(p.newPassword, 72);
  });

  get currentPassword(): string { return this.passwordModel().currentPassword; }
  set currentPassword(value: string) { this.passwordModel.update(m => ({ ...m, currentPassword: value })); }
  get newPassword(): string { return this.passwordModel().newPassword; }
  set newPassword(value: string) { this.passwordModel.update(m => ({ ...m, newPassword: value })); }

  resetPassword(): void {
    this.passwordForm().reset({ currentPassword: '', newPassword: '' });
    this.passwordError.set('');
  }

  async updatePassword(dialog: HTMLDialogElement): Promise<void> {
    if (this.busy() || this.locked() || this.passwordForm().invalid()) return;
    this.busy.set(true);
    this.passwordError.set('');
    this.notice.set('');
    try {
      const { currentPassword, newPassword } = this.passwordModel();
      await this.api.changePassword(currentPassword, newPassword);
      this.notice.set('Contraseña actualizada.');
      dialog.close();
    } catch (error) {
      this.passwordError.set((error as {status?: number})?.status === 401
        ? 'Revisá la contraseña actual. Si tu sesión venció, volvé a ingresar.'
        : staffError(error));
    } finally {
      this.busy.set(false);
    }
  }

  async logout(): Promise<void> {
    if (this.busy() || this.locked()) return;
    this.busy.set(true);
    this.logoutError.set('');
    try {
      await this.api.logout();
      this.portal.reset();
      await this.router.navigateByUrl('/app/staff/login');
    } catch (error) {
      this.logoutError.set(staffError(error));
    } finally {
      this.busy.set(false);
    }
  }
}
