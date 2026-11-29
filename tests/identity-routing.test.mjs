import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

test('Nexus Pass keeps Bank, FOREVYE ID and Micro-Klima crystal APIs on their own Workers', () => {
  const sandbox = { window: {} };
  vm.runInNewContext(read('assets/config.js'), sandbox);
  const c = sandbox.window.NEXUS_PASS_CONFIG;
  assert.equal(c.API_BASE, 'https://forevye-nexus.forevyenexus.workers.dev');
  assert.equal(c.ID_API_BASE, 'https://mikroklimakontrolmerkezi.forevye.workers.dev');
  assert.equal(c.KRISTAL_API_BASE, 'https://mikroklimakontrolmerkezi.forevye.workers.dev');
  assert.equal(c.ID_URL, 'https://mhaforevye.github.io/forevye-id/');
  assert.equal(c.ID_REDIRECT_URI, 'https://mhaforevye.github.io/nexus-pass/');
  assert.equal(c.ZAMAN_URL, 'https://mhaforevye.github.io/zamanlayici/');
  assert.equal(c.RETRO_URL, 'https://mhaforevye.github.io/retro-camera/');
});

test('Pass identity client uses ID app-token routes, not the legacy Site-ID secret for normal requests', () => {
  const source = read('assets/identity.js');
  assert.match(source, /\/identity\/token\/exchange/);
  assert.match(source, /\/identity\/app\/refresh/);
  assert.match(source, /\/api\/npass\/id\/subscriptions\/purchase/);
  assert.match(source, /\/api\/npass\/id\/pack\/purchase/);
  assert.doesNotMatch(source, /\/api\/npass\/id\/crystal\/transfer/);
  assert.match(source, /\/api\/npass\/link\/status/);
  assert.match(source, /walletLinked \? \{\} : \{ hesap: legacyPair\(\) \}/);
});

test('Pass membership screen explains that external apps still need the on-demand share code', () => {
  const subscriptions = read('assets/subscriptions.js');
  const ui = read('assets/kr-ui.js');
  assert.match(subscriptions, /doğrudan ID üyelik doğrulamasına bağlanmadı/);
  assert.match(subscriptions, /Paylaşım kodunu/);
  assert.match(ui, /paylaşım kodunu oluşturup ilgili uygulamada kullanabilirsin/);
});


test('Pass KRS balance and crystal purchases are Bank-only; no legacy local sync fallback', () => {
  const wallet = read('assets/kristal.js');
  const identity = read('assets/identity.js');
  const ui = read('assets/kr-ui.js');
  assert.match(wallet, /NPID\.sync\(null\)/);
  assert.doesNotMatch(wallet, /api\(creds \? '\/sync' : '\/init'/);
  assert.match(wallet, /NPID\.packPurchase/);
  assert.match(identity, /\/api\/npass\/id\/pack\/purchase/);
  assert.match(ui, /Nexus Bank kristal bakiyem/);
  assert.doesNotMatch(ui, /Bankaya aktar/);
  assert.doesNotMatch(ui, /Site ID/);
  assert.match(wallet, /d\.identity\.crystalSource === 'nexus_bank'/);
});
