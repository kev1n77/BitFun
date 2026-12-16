import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  compareReleaseVersions,
  desktopReleaseBranch,
  resolveReleaseChannel,
  validateReleaseVersion,
} from './release-channel.mjs';
import { decodeMinisignPublicKey } from './write-minisign-public-key.mjs';

const RAW_PUBLIC_KEY = `untrusted comment: minisign public key E3E0874CEC1C22C3
RWTDIhzsTIfg41w2Gwiei0zNDKaLYm9dQVpEWNQ/Ulpyt2mbS2JE1U2M`;

test('stable and beta channels resolve to isolated updater feeds', () => {
  const stable = resolveReleaseChannel('stable');
  const beta = resolveReleaseChannel('beta');
  assert.match(stable.primaryUpdaterEndpoint, /releases\/latest\/download/);
  assert.match(beta.primaryUpdaterEndpoint, /releases\/download\/channel-v1-beta/);
  assert.equal(beta.fallbackUpdaterEndpoint, 'https://openbitfun.com/release/beta/latest-v1.json');
  assert.notEqual(beta.primaryUpdaterEndpoint, stable.primaryUpdaterEndpoint);
  const beta2 = resolveReleaseChannel('beta', '2.0.0-beta.1');
  assert.equal(beta2.githubChannelTag, 'channel-v2-beta');
  assert.match(beta2.primaryUpdaterEndpoint, /releases\/download\/channel-v2-beta/);
  assert.equal(beta2.fallbackUpdaterEndpoint, 'https://openbitfun.com/release/v2/beta/latest-v1.json');
  assert.equal(desktopReleaseBranch('v2.0.0-beta.1'), '2.0.0-beta-prerelease');
  assert.equal(desktopReleaseBranch('v1.0.13'), 'main');
  assert.equal(desktopReleaseBranch('v1.0.13-beta.1'), 'main');
  for (const config of [stable, beta, beta2]) {
    assert.ok(config.primaryUpdaterEndpoint.endsWith('/latest-v1.json'));
    assert.ok(config.fallbackUpdaterEndpoint.endsWith('/latest-v1.json'));
  }
});

test('beta.6 publishes on the old feed but reads only the new feed', () => {
  const old = resolveReleaseChannel('beta', '2.0.0-beta.5');
  const bridge = resolveReleaseChannel('beta', '2.0.0-beta.6');
  assert.equal(old.updaterTag, old.githubChannelTag);
  assert.equal(bridge.githubChannelTag, old.updaterTag);
  assert.equal(bridge.updaterTag, 'channel-v2-preview');
  assert.ok(bridge.primaryUpdaterEndpoint.endsWith('/channel-v2-preview/latest-v1.json'));
  assert.ok(bridge.fallbackUpdaterEndpoint.endsWith('/v2/preview/latest-v1.json'));
});

test('channel promotion follows SemVer including beta precedence', () => {
  assert.equal(compareReleaseVersions('1.0.0-beta.2', '1.0.0-beta.1'), 1);
  assert.equal(compareReleaseVersions('1.0.0-beta', '0.2.19'), 1);
  assert.equal(compareReleaseVersions('1.0.0-beta', '1.0.0-beta.4'), -1);
  assert.equal(compareReleaseVersions('1.0.0', '1.0.0-beta'), 1);
  assert.equal(compareReleaseVersions('1.0.0-beta', '1.0.0-beta'), 0);
  assert.equal(compareReleaseVersions('1.0.0', '1.0.0-beta.9'), 1);
  assert.equal(compareReleaseVersions('1.0.1-beta.1', '1.0.0'), 1);
  assert.equal(compareReleaseVersions('1.0.0', '1.0.1-beta.1'), -1);
  assert.equal(compareReleaseVersions('1.0.0-beta.2', '1.0.0-beta.2'), 0);
});

test('release versions must match their channel', () => {
  assert.equal(validateReleaseVersion('stable', '1.0.0'), '1.0.0');
  assert.equal(validateReleaseVersion('stable', '1.0.0-beta'), '1.0.0-beta');
  assert.throws(() => validateReleaseVersion('beta', '1.0.0-beta'));
  assert.throws(() => validateReleaseVersion('stable', '1.1.0-beta'));
  assert.equal(validateReleaseVersion('beta', '1.0.0-beta.1'), '1.0.0-beta.1');
  assert.throws(() => validateReleaseVersion('stable', '1.0.0-beta.1'));
  assert.throws(() => validateReleaseVersion('beta', '1.0.0'));
  assert.throws(() => validateReleaseVersion('beta', '1.0.0-beta.0'));
  assert.throws(() => validateReleaseVersion('stable', '0.2.19'));
  assert.equal(
    validateReleaseVersion('nightly', '1.0.0-nightly.20260811'),
    '1.0.0-nightly.20260811',
  );
});

test('release public key export accepts raw and legacy base64 values', () => {
  const expected = `${RAW_PUBLIC_KEY}\n`;
  assert.equal(decodeMinisignPublicKey(RAW_PUBLIC_KEY), expected);
  assert.equal(
    decodeMinisignPublicKey(Buffer.from(expected).toString('base64')),
    expected,
  );
  assert.throws(() => decodeMinisignPublicKey('not-a-key'));
});

test('build version projection and verification work without npm workspace lockfiles', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'openbitfun-build-version-'));
  const jsonFiles = [
    'package.json',
    'src/apps/desktop-nsh/nsh.json',
    'src/miniapp-market-web/package.json',
  ];
  for (const relative of jsonFiles) {
    const file = path.join(root, relative);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ version: '1.0.0' }));
  }
  writeFixture(
    root,
    'Cargo.toml',
    `[package]
name = "build-version-fixture"
version.workspace = true
edition = "2021"

[workspace]
members = ["src/crates/execution/runtime", "src/crates/execution/stream"]
exclude = ["src/apps/relay-server"]

[workspace.package]
version = "1.0.0" # x-release-please-version
`,
  );
  writeFixture(root, 'src/lib.rs', 'pub fn fixture() {}\n');
  for (const name of ['runtime', 'stream']) {
    const member = `src/crates/execution/${name}`;
    const deps = name === 'runtime'
      ? '[dependencies]\nopenbitfun-stream = { version = "1.0.0", path = "../stream", optional = true }\n'
      : '';
    writeFixture(root, `${member}/Cargo.toml`,
      `[package]\nname = "openbitfun-${name}"\nversion.workspace = true\nedition = "2021"\n${deps}`);
    writeFixture(root, `${member}/src/lib.rs`, '');
  }
  writeFixture(
    root,
    'src/apps/relay-server/Cargo.toml',
    'version = "1.0.0" # x-release-please-version\n',
  );
  writeFixture(root, 'src/crates/services/relay-service/Cargo.toml', 'version = "1.0.0"\n');
  writeFixture(
    root,
    'src/crates/services/page-function-runtime/Cargo.toml',
    'version = "1.0.0"\n',
  );
  writeFixture(
    root,
    'src/apps/mobile/android/app/build.gradle.kts',
    '        versionName = "1.0.0"\n',
  );
  writeFixture(
    root,
    'src/apps/mobile/ios/OpenBitFun/Info.plist',
    '<key>CFBundleShortVersionString</key>\n<string>1.0.0</string>\n',
  );
  writeFixture(
    root,
    'src/apps/mobile/harmonyos/AppScope/app.json5',
    '{\n  "app": {\n    "versionName": "1.0.0"\n  }\n}\n',
  );
  const initialLock = spawnSync('cargo', ['generate-lockfile'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(initialLock.status, 0, initialLock.stderr);

  const projector = '.workflow/tools/set-build-version.mjs';
  writeFixture(root, projector, readFileSync(new URL('./set-build-version.mjs', import.meta.url), 'utf8'));
  const projected = spawnSync(process.execPath, [
    path.join(root, projector), '--root', root, '--version', '1.1.0-beta.2',
  ], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(projected.status, 0, projected.stderr);

  for (const relative of jsonFiles) {
    const data = JSON.parse(readFileSync(path.join(root, relative), 'utf8'));
    assert.equal(data.version, '1.1.0-beta.2');
  }
  for (const relative of [
    'package-lock.json',
  ]) {
    assert.equal(existsSync(path.join(root, relative)), false, relative);
  }
  const versionCheck = spawnSync(process.execPath, [
    path.resolve('scripts/verify-release-version-sync.mjs'),
    '--version', '1.1.0-beta.2',
  ], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(versionCheck.status, 0, versionCheck.stderr);
  assert.match(readFileSync(path.join(root, 'Cargo.toml'), 'utf8'), /1\.1\.0-beta\.2/);
  assert.match(
    readFileSync(path.join(root, 'src/crates/execution/runtime/Cargo.toml'), 'utf8'),
    /openbitfun-stream = \{ version = "1\.1\.0-beta\.2", path = "\.\.\/stream", optional = true \}/,
  );
  assert.match(
    readFileSync(path.join(root, 'src/apps/relay-server/Cargo.toml'), 'utf8'),
    /1\.1\.0-beta\.2/,
  );
  assert.match(
    readFileSync(path.join(root, 'src/crates/services/relay-service/Cargo.toml'), 'utf8'),
    /1\.1\.0-beta\.2/,
  );
  assert.match(
    readFileSync(path.join(root, 'src/crates/services/page-function-runtime/Cargo.toml'), 'utf8'),
    /1\.1\.0-beta\.2/,
  );
  assert.match(
    readFileSync(path.join(root, 'src/apps/mobile/android/app/build.gradle.kts'), 'utf8'),
    /versionName = "1\.0\.0"/,
  );
  assert.match(
    readFileSync(path.join(root, 'src/apps/mobile/ios/OpenBitFun/Info.plist'), 'utf8'),
    /<string>1\.0\.0<\/string>/,
  );
  assert.match(
    readFileSync(path.join(root, 'src/apps/mobile/harmonyos/AppScope/app.json5'), 'utf8'),
    /"versionName": "1\.0\.0"/,
  );
  assert.match(
    readFileSync(path.join(root, 'Cargo.lock'), 'utf8'),
    /name = "build-version-fixture"\nversion = "1\.1\.0-beta\.2"/,
  );
  const lockedMetadata = spawnSync('cargo', ['metadata', '--locked', '--no-deps'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(lockedMetadata.status, 0, lockedMetadata.stderr);
});

function writeFixture(root, relative, content) {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}


test('Desktop and CLI updaters consume the versioned stable feeds', () => {
  const stable = resolveReleaseChannel('stable');
  const desktop = readFileSync(new URL('../src/apps/desktop/src/api/system_api.rs', import.meta.url), 'utf8');
  assert.ok(desktop.includes(stable.primaryUpdaterEndpoint));
  assert.ok(desktop.includes(stable.fallbackUpdaterEndpoint));
  assert.doesNotMatch(desktop, /https:[^"\s]+\/latest\.json/);
  const dispatch = readFileSync(new URL('../src/crates/services/services-integrations/src/remote_ssh/dispatch_ssh.rs', import.meta.url), 'utf8');
  assert.ok(!dispatch.includes(stable.primaryUpdaterEndpoint));
  assert.ok(!dispatch.includes(stable.fallbackUpdaterEndpoint));
  const cli = readFileSync(new URL('../src/apps/cli/src/self_update.rs', import.meta.url), 'utf8');
  assert.ok(cli.includes(new URL('linux-binaries-v1.json', stable.primaryUpdaterEndpoint).href));
  assert.ok(cli.includes('https://openbitfun.com/release/linux-binaries-v1.json'));
  assert.ok(cli.includes(new URL('cli-binaries-v1.json', stable.primaryUpdaterEndpoint).href));
  assert.ok(cli.includes('https://openbitfun.com/release/cli-binaries-v1.json'));
});
