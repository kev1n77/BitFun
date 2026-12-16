import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manifest } from './manifest.mjs';

for (const v of ['2.0.0-beta.5', '2.0.0-beta.6', '1.0.13', '2.0.0-preview']) {
  test('expected update formats for ' + v, t => {
    const dir = mkdtempSync(join(tmpdir(), 'obf-feed-'));
    t.after(() => rmSync(dir, {recursive:true, force:true}));
    const files = ['macos-arm64.dmg','macos-arm64.app.tar.gz','windows-x64.exe'];
    if (v !== '1.0.13') files.push('windows-x64.zip','linux-x64.tar.gz');
    if (v === '1.0.13' || v === '2.0.0-preview') files.push('linux-x64.deb');
    if (v === '2.0.0-preview') files.push('windows-x64-from-v1.exe');
    for (const suffix of files) {
      const file = join(dir, `OpenBitFun-Desktop-${v}-${suffix}`);
      writeFileSync(file, suffix);
      writeFileSync(file+'.sig', Buffer.from('untrusted comment: '+suffix).toString('base64'));
    }
    const {platforms: p} = manifest(v,dir);
    for (const asset of Object.values(p)) {
      assert.ok(asset.url.startsWith('https://github.com/kev1n77/BitFun/releases/download/v'+v+'/'));
    }
    if (v !== '1.0.13') {
      assert.deepEqual(p['darwin-aarch64'],p['darwin-aarch64-nsh']);
      assert.ok(p['windows-x86_64-nsh'].url.endsWith('.zip'));
      assert.ok(p['windows-x86_64-nsh'].setup.url.endsWith('windows-x64.exe'));
      assert.ok(p['linux-x86_64-nsh'].url.endsWith('.tar.gz'));
    }
    if (v.includes('-beta.')) {
      assert.equal(p['windows-x86_64'], undefined);
      assert.equal(p['linux-x86_64-deb'], undefined);
    } else {
      assert.ok(p['linux-x86_64-deb'].url.endsWith('.deb'));
      assert.ok(p['windows-x86_64'].url.endsWith(v==='1.0.13'?'windows-x64.exe':'from-v1.exe'));
    }
    rmSync(join(dir, `OpenBitFun-Desktop-${v}-windows-x64.exe.sig`));
    assert.throws(() => manifest(v,dir));
  });
}
