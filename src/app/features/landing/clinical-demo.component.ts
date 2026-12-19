import {
  ChangeDetectionStrategy,
  Component,
  Injectable,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import {
  lucideClipboardList,
  lucideFileText,
  lucideFolderOpen,
  lucideCheck,
} from '@ng-icons/lucide';

@Injectable()
export class ClinicalDemoState {
  readonly reason = signal('Control de seguimiento');
  readonly evolution = signal('Se revisaron los estudios de la consulta anterior.');
  readonly saved = signal(false);
}

@Component({
  selector: 'app-clinical-demo',
  imports: [NgIcon],
  providers: [provideIcons({ lucideClipboardList, lucideFileText, lucideFolderOpen, lucideCheck })],
  templateUrl: './clinical-demo.component.html',
  styleUrl: './clinical-demo.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-step]': 'step()' },
})
export class ClinicalDemoComponent {
  readonly step = input(0);
  readonly instanceId = input.required<string>();
  readonly interactive = input(true);
  readonly stepChange = output<number>();
  readonly draft = inject(ClinicalDemoState);
  readonly saved = this.draft.saved;
  readonly studyOpen = signal(false);
  readonly tabs = ['Antecedentes', 'Consulta', 'Seguimiento'];

  save(): void {
    this.saved.set(true);
  }
}
