import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { routes } from '../../app.routes';

describe('Forms stay in the routed page', () => {
  it('has no application dialogs, form backdrops or browser confirmation calls', () => {
    const violations: string[] = [];
    const inspect = (directory: string) => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const file = join(directory, entry.name);
        if (entry.isDirectory()) inspect(file);
        else if (/\.(html|ts)$/.test(file) && !file.endsWith('.spec.ts')) {
          const source = readFileSync(file, 'utf8');
          // M5 requires an accessible unsaved-changes decision; it contains no editor form.
          if(file.endsWith('clinical-switch-dialog.component.ts')){expect(source).not.toMatch(/<form|<input|<textarea/);continue;}
          // PDF preview modal displays a read-only PDF preview with a signature selector; it contains no editor form.
          if(file.endsWith('pdf-preview-modal.component.html')){expect(source).not.toMatch(/<form|<input|<textarea/);continue;}
          // The shared clock picker only chooses a value for the routed input.
          if (file.endsWith('time-picker.component.ts')) {
            const picker = source.split('<ng-template cdkConnectedOverlay')[1]?.split('</ng-template>')[0];
            expect(picker).toContain('class="time-panel"');
            expect(picker).not.toMatch(/<form|<textarea|type="submit"/);
            for (const input of picker.matchAll(/<input\b[^>]*>/g)) expect(input[0]).toContain('type="radio"');
            continue;
          }
          // The unsaved-changes confirmation modal in the scheduling wizard contains no editor form.
          if (file.endsWith('turnos-setup-wizard.component.html')) {
            const marker = '@if (pendingUnsavedAction(); as pendingAction)';
            const idx = source.indexOf(marker);
            expect(idx).toBeGreaterThan(-1);
            const before = source.slice(0, idx);
            const modalBlock = source.slice(idx);
            expect(modalBlock).toContain('data-testid="unsaved-step-modal"');
            expect(modalBlock).not.toMatch(/<form|<input|<textarea/);
            if (/aria-modal\s*=|role\s*=\s*["'](?:alertdialog|dialog)["']|class\s*=\s*["'][^"']*(?:modal-backdrop|dialog-backdrop)|\b(?:window\.)?(?:confirm|alert|prompt)\s*\(|open-[\w-]*modal/.test(before)) violations.push(file);
            continue;
          }
          if (/aria-modal\s*=|role\s*=\s*["'](?:alertdialog|dialog)["']|class\s*=\s*["'][^"']*(?:modal-backdrop|dialog-backdrop)|\b(?:window\.)?(?:confirm|alert|prompt)\s*\(|open-[\w-]*modal/.test(source)) violations.push(file);
        }
      }
    };
    inspect('src/app');
    expect(violations).toEqual([]);
  });

  it('registers guarded pages and serves their URLs on refresh', () => {
    const config = JSON.parse(readFileSync('src/app/core/config/site.config.json', 'utf8'));
    for (const [path, url] of [['encounters/:id', '/encounters/77'], ['profile', '/profile'], ['signatures', '/signatures'], ['clinics', '/clinics']]) {
      const route = routes.find(route => route.path === path)!;
      expect(route.loadComponent).toBeDefined(); expect(route.canActivate?.length).toBeGreaterThan(0);
      expect(config.clientPatterns.some((pattern: string) => new RegExp(pattern).test(url))).toBe(true);
    }
    for (const [path, url] of [['clinics/new', '/clinics/new'], ['clinics/:id/edit', '/clinics/103/edit']]) {
      const route = routes.find(route => route.path === path)!;
      expect(route.redirectTo).toBeDefined();
      expect(config.clientPatterns.some((pattern: string) => new RegExp(pattern).test(url))).toBe(true);
    }
  });
});
