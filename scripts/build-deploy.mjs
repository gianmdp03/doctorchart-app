import { writeFileSync, unlinkSync, mkdirSync, readdirSync, renameSync, existsSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { spawnSync } from 'node:child_process';
import site from '../src/app/core/config/site.config.json' with { type: 'json' };
import { validateProduction } from './production-config.mjs';
import { readProductionConfig, environmentSource } from './frontend-config.mjs';

function organizeDeployUrlAssets(browserRoot) {
  const appDir = resolve(browserRoot, 'app');
  mkdirSync(appDir, { recursive: true });
  const keepAtRoot = new Set(['_headers', '_redirects', '404.html', 'index.html', 'index.csr.html', 'app']);
  for (const entry of readdirSync(browserRoot, { withFileTypes: true })) {
    if (keepAtRoot.has(entry.name)) continue;
    const ext = extname(entry.name);
    if (entry.isDirectory() && entry.name === 'media') {
      const target = resolve(appDir, 'media');
      if (!existsSync(target)) renameSync(resolve(browserRoot, entry.name), target);
      continue;
    }
    if (entry.isFile() && ['.js', '.css', '.map', '.txt', '.ico'].includes(ext)) {
      renameSync(resolve(browserRoot, entry.name), resolve(appDir, entry.name));
    }
  }
}

const config = readProductionConfig(site);
try { validateProduction(config); } catch (error) { console.error(error.message); process.exit(1); }
const source = environmentSource(config, 'doctorchart', true);
writeFileSync('src/environments/environment.deploy.ts', source);
try {
  const build = spawnSync(process.execPath, ['node_modules/@angular/cli/bin/ng.js', 'build', '--configuration', 'production,deployment'], { stdio: 'inherit', windowsHide: true });
  if (build.status !== 0) process.exitCode = build.status || 1;
  else {
    organizeDeployUrlAssets(resolve('dist/doctorchart-frontend/browser'));
    const result = spawnSync(process.execPath, ['scripts/generate-hosting.mjs'], { stdio: 'inherit', windowsHide: true });
    process.exitCode = result.status ?? 1;
  }
} finally { unlinkSync('src/environments/environment.deploy.ts'); }
