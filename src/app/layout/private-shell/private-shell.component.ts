import { environment } from '../../../environments/environment';
import { NoPlanComponent } from '../../features/auth/no-plan.component';
import { Component, inject, ViewEncapsulation } from '@angular/core';
import { ClinicalDocumentPrintService } from '../../core/services/clinical-document-print.service';
import { RouterOutlet } from '@angular/router';
import { HeaderComponent } from '../header/header.component';
import { SidebarComponent } from '../sidebar/sidebar.component';
import { LoginPageComponent } from '../../features/auth/login-page.component';
import { AuthService } from '../../core/services/auth.service';
import { SessionCoordinatorService } from '../../core/services/session-coordinator.service';
import { ClinicalSwitchDialogComponent } from '../../shared/clinical-switch-dialog.component';
import { PdfPreviewModalComponent } from '../../shared/pdf-preview-modal/pdf-preview-modal.component';

@Component({ selector: 'app-private-shell', imports: [ClinicalSwitchDialogComponent, PdfPreviewModalComponent, NoPlanComponent, RouterOutlet, HeaderComponent, SidebarComponent, LoginPageComponent], templateUrl: './private-shell.component.html', styleUrls: ['../../app.css', './material.scss', '../../../styles-m3-private.css'], encapsulation: ViewEncapsulation.None })
export class PrivateShellComponent {
  readonly logoSrc = environment.assetBasePath + '/brand/dc-glyph-color.svg';
  readonly logoDarkSrc = environment.assetBasePath + '/brand/dc-glyph-on-dark.svg';
  readonly documents = inject(ClinicalDocumentPrintService);
  readonly authService = inject(AuthService);
  readonly coordinator = inject(SessionCoordinatorService);
  readonly doctorProfileService = this.coordinator.doctorProfileService;
  readonly workspaceStore = this.coordinator.workspaceStore;
  retrySetup(): void { this.coordinator.retrySetup(); }
}
