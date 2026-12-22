import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { NgIconComponent, provideIcons } from '@ng-icons/core';
import { lucideAlertCircle, lucideCheckCircle2, lucideLoader2, lucideVideo } from '@ng-icons/lucide';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { BrowserUiStorageService } from '../../core/services/browser-ui-storage.service';
import { GoogleMeetService } from '../../core/services/google-meet.service';
import { InteractionStatusService } from '../../core/services/interaction-status.service';
import { httpErrorMessage } from '../../core/utils/user-error';
import { labelForTurnosUrl, sanitizeTurnosReturnUrl } from '../scheduling/turnos-nav.service';

type CallbackState = 'processing' | 'success' | 'cancelled' | 'error';

@Component({
  selector: 'app-google-callback-page',
  imports: [NgIconComponent],
  providers: [
    provideIcons({
      lucideAlertCircle,
      lucideCheckCircle2,
      lucideLoader2,
      lucideVideo,
    }),
  ],
  templateUrl: './google-callback-page.component.html',
  styleUrl: './google-callback-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoogleCallbackPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly googleMeet = inject(GoogleMeetService);
  private readonly interaction = inject(InteractionStatusService);
  private readonly auth = inject(AuthService, { optional: true });
  private readonly storage = inject(BrowserUiStorageService, { optional: true });

  readonly state = signal<CallbackState>('processing');
  readonly connectedEmail = signal<string>('');
  readonly errorMessage = signal<string>('');
  readonly retrying = signal(false);
  readonly returnUrl = signal<string>('/app/clinics');
  readonly returnLabel = signal<string>('Consultorios y teleconsulta');

  private resolveReturnTarget(): { url: string; label: string; isWizard: boolean } {
    const owner = this.auth?.currentUser?.()?.id ?? '';
    const raw = owner ? this.storage?.readGoogleOAuthReturn(owner) : null;
    const safe = sanitizeTurnosReturnUrl(raw);
    if (safe && safe.startsWith('/app/scheduling/setup')) {
      return { url: safe, label: labelForTurnosUrl(safe), isWizard: true };
    }
    return { url: '/app/clinics', label: 'Consultorios y teleconsulta', isWizard: false };
  }

  private clearReturnTarget(): void {
    const owner = this.auth?.currentUser?.()?.id ?? '';
    if (owner) this.storage?.writeGoogleOAuthReturn(owner, null);
  }

  private withGoogleOutcome(url: string, outcome: 'connected' | 'cancelled' | 'error'): string {
    const [path, query] = url.split('?');
    const params = new URLSearchParams(query ?? '');
    params.set('google', outcome);
    return `${path}?${params.toString()}`;
  }

  async ngOnInit(): Promise<void> {
    const target = this.resolveReturnTarget();
    this.returnUrl.set(target.url);
    this.returnLabel.set(target.label);

    const params = this.route.snapshot.queryParamMap;
    const oauthError = params.get('error');
    const code = params.get('code')?.trim() ?? '';
    const oauthState = params.get('state')?.trim() ?? '';

    if (oauthError) {
      if (target.isWizard) {
        this.returnUrl.set(this.withGoogleOutcome(target.url, oauthError === 'access_denied' ? 'cancelled' : 'error'));
      }
      if (oauthError === 'access_denied') {
        this.state.set('cancelled');
      } else {
        this.state.set('error');
        this.errorMessage.set(`Google no pudo autorizar la vinculación. Intentá nuevamente desde ${target.label}.`);
      }
      return;
    }

    if (!code || !oauthState) {
      if (target.isWizard) {
        this.returnUrl.set(this.withGoogleOutcome(target.url, 'error'));
      }
      this.state.set('error');
      this.errorMessage.set('El enlace de retorno de Google está incompleto o venció. Iniciá la vinculación nuevamente.');
      return;
    }

    try {
      const status = await firstValueFrom(this.googleMeet.completeOAuth(code, oauthState));
      this.connectedEmail.set(status.email ?? '');
      this.state.set('success');
      this.clearReturnTarget();
      this.interaction.notifySuccess(
        status.email
          ? `Cuenta de Google (${status.email}) vinculada para teleconsultas.`
          : 'Cuenta de Google vinculada para teleconsultas.',
      );
      if (target.isWizard) {
        await this.router.navigateByUrl(this.withGoogleOutcome(target.url, 'connected'), { replaceUrl: true });
      } else {
        await this.router.navigate(['/app/clinics'], { replaceUrl: true });
      }
    } catch (error) {
      if (target.isWizard) {
        this.returnUrl.set(this.withGoogleOutcome(target.url, 'error'));
      }
      this.state.set('error');
      this.errorMessage.set(
        httpErrorMessage(
          error,
          'No pudimos completar la vinculación con Google. Verificá que hayas aceptado el permiso de Google Meet e intentá nuevamente.',
        ),
      );
    }
  }

  async navigateBack(event?: MouseEvent): Promise<void> {
    if (event && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0)) return;
    event?.preventDefault();
    this.clearReturnTarget();
    await this.router.navigateByUrl(this.returnUrl(), { replaceUrl: true });
  }

  async retryConnect(): Promise<void> {
    if (this.retrying()) return;
    this.retrying.set(true);
    this.errorMessage.set('');
    try {
      const response = await firstValueFrom(this.googleMeet.startOAuth());
      if (typeof window !== 'undefined' && response.authUrl) {
        window.location.assign(response.authUrl);
      }
    } catch (error) {
      this.retrying.set(false);
      this.state.set('error');
      this.errorMessage.set(
        httpErrorMessage(error, 'No pudimos iniciar nuevamente la vinculación con Google.'),
      );
    }
  }
}
