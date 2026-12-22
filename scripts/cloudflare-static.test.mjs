import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const rules = read('public/_redirects').trim().split(/\r?\n/).filter(Boolean).map(line => line.split(/\s+/));
const site = JSON.parse(read('src/app/core/config/site.config.json'));
const name = JSON.parse(read('package.json')).name;

test('Workers publishes only the Angular browser output with real 404s', () => {
  const config = JSON.parse(read('wrangler.json'));
  assert.equal(config.name, name);
  assert.equal(config.assets.directory, './dist/' + name + '/browser');
  assert.equal(config.assets.not_found_handling, '404-page');
  assert.equal(config.assets.run_worker_first, false);
  assert.equal(config.main, undefined);
  assert.match(read('public/404.html'), /noindex/);
});

test('Angular /app/* and /pricing routes have explicit rewrites or canonical redirects without catch-all', () => {
  const ruleMap = new Map(rules.map(rule => [rule[0], rule]));
  assert.deepEqual(ruleMap.get('/pricing'), ['/pricing', '/index.csr', '200']);
  assert.deepEqual(ruleMap.get('/app'), ['/app', '/index.csr', '200']);
  assert.deepEqual(ruleMap.get('/app/dashboard'), ['/app/dashboard', '/index.csr', '200']);
  assert.deepEqual(ruleMap.get('/app/login'), ['/app/login', '/index.csr', '200']);
  assert.deepEqual(ruleMap.get('/app/staff/login'), ['/app/staff/login', '/index.csr', '200']);
  assert.deepEqual(ruleMap.get('/app/staff/activate'), ['/app/staff/activate', '/index.csr', '200']);
  assert.deepEqual(ruleMap.get('/staff/activate'), ['/staff/activate', '/index.csr', '200']);
  assert.deepEqual(ruleMap.get('/app/clinics/google-callback'), ['/app/clinics/google-callback', '/index.csr', '200']);
  assert.deepEqual(ruleMap.get('/clinics/google-callback'), ['/clinics/google-callback', '/index.csr', '200']);
  for (const [from, to] of Object.entries(site.redirects)) {
    assert.deepEqual(ruleMap.get(from), [from, to, '301'], from);
  }
  assert.equal(rules.some(rule => rule[0] === '/*'), false);
  assert.equal(ruleMap.get('/'), undefined);
  assert.equal(ruleMap.get('/terms'), undefined);
  assert.equal(ruleMap.get('/privacy'), undefined);
  assert.equal(ruleMap.get('/withdrawal'), undefined);
  assert.equal(ruleMap.get('/appointments'), undefined);
  assert.match(read('public/_headers'), /\/index\.csr\s+X-Robots-Tag: noindex, follow/);
});
