import {readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {join} from 'node:path';

export function manifest(version, dir, now = new Date()) {
  const preview = version === '2.0.0-preview';
  const legacy = version === '1.0.13';
  assert.ok(legacy || preview || ['2.0.0-beta.5','2.0.0-beta.6'].includes(version));
  const stem = 'OpenBitFun-Desktop-' + version + '-';
  const url = 'https://github.com/kev1n77/BitFun/releases/download/v' + version + '/';
  const referenced = new Set();
  function asset(suffix) {
    const name = stem + suffix;
    assert.ok(existsSync(join(dir,name)), name);
    const signature = readFileSync(join(dir,name+'.sig'),'utf8').trim();
    assert.ok(Buffer.from(signature,'base64').toString().startsWith('untrusted comment:'));
    referenced.add(name);
    return {url:url + name,signature};
  }
  function manual(file) {
    const {url} = asset(file);
    return {url,signature_url:url+'.sig'};
  }
  const platforms = {'darwin-aarch64':asset('macos-arm64.app.tar.gz')};
  if (!legacy) {
    platforms['darwin-aarch64-nsh'] = platforms['darwin-aarch64'];
    platforms['windows-x86_64-nsh'] = {...asset('windows-x64.zip'),setup:asset('windows-x64.exe')};
    platforms['linux-x86_64-nsh'] = asset('linux-x64.tar.gz');
  }
  if (legacy || preview) {
    platforms['windows-x86_64'] = asset(preview ? 'windows-x64-from-v1.exe' : 'windows-x64.exe');
    platforms['linux-x86_64-deb'] = asset('linux-x64.deb');
  }
  const manual_installers = {
    'darwin-aarch64':manual('macos-arm64.dmg'),
    'windows-x86_64':manual('windows-x64.exe'),
    'linux-x86_64':manual(legacy ? 'linux-x64.deb' : 'linux-x64.tar.gz')
  };
  assert.deepEqual([...referenced].sort(),readdirSync(dir).filter(x=>x.startsWith(stem)&&!x.endsWith('.sig')).sort());
  return {version,notes:'OpenBitFun '+version+' · Desktop upgrade test (kev1n77/BitFun)',pub_date:now.toISOString(),platforms,manual_installers};
}

if (import.meta.filename === process.argv[1]) {
  const result = manifest(process.env.VERSION,'rehearsal-files');
  writeFileSync('rehearsal-files/latest-v1.json',JSON.stringify(result,null,2)+'\n');
}
