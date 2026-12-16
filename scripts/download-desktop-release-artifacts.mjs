import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopReleaseBranch, isDesktopReleaseRun } from './release-channel.mjs';

// Recovery runs must satisfy the same complete producer set as a normal run.
export function planReleaseArtifactDownloads(repository, tag, runs, linuxRunId = '') {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository) || !/^v\d+\.\d+\.\d+(?:-beta\.\d+)?$/.test(tag)) {
    throw new Error('Invalid release repository or tag');
  }
  const expected = [
    ...['windows-x64', 'linux-x64', 'linux-arm64', 'macos-arm64', 'macos-x64'].map((platform) => ({
      name: `openbitfun-${tag}-${platform}-bundle`,
      job: `Package (${platform})`, directory: `release-assets/${platform}`,
      linux: platform.startsWith('linux-'),
    })),
    ...['linux-x64', 'linux-arm64'].map((platform) => ({
      name: `openbitfun-linux-${tag}-${platform}`,
      job: `Linux CLI / Linux Binaries (${platform})`, directory: 'cli-release-assets', linux: true,
    })),
    ...['macos-arm64', 'macos-x64', 'windows-x64'].map((platform) => ({
      name: `openbitfun-cli-${tag}-${platform}`,
      job: `macOS and Windows CLI / Build (${platform})`, directory: 'cli-release-assets',
    })),
  ];
  if (linuxRunId && !runs.some(({ run }) => String(run.id) === linuxRunId)) {
    throw new Error('The Linux artifact run must appear in artifact_run_ids');
  }
  const found = new Map();
  for (const { run, jobs, artifacts } of runs) {
    if (!/^\d+$/.test(String(run.id)) || run.repository?.full_name !== repository ||
        run.head_repository?.full_name !== repository ||
        run.path !== '.github/workflows/desktop-package.yml' ||
        !isDesktopReleaseRun(run.event, tag) ||
        !/^[a-f0-9]{40}$/.test(run.head_sha) ||
        !jobs.some((job) => job.name === 'Prepare' && job.conclusion === 'success')) {
      throw new Error(`Untrusted or unprepared Desktop Package run: ${run.id}`);
    }
    for (const item of expected) {
      if (linuxRunId && item.linux && String(run.id) !== linuxRunId) continue;
      const artifact = artifacts.find((entry) => entry.name === item.name);
      if (!artifact) continue;
      if (artifact.expired !== false || !jobs.some((job) => job.name === item.job && job.conclusion === 'success')) {
        throw new Error(`Artifact lacks a successful producer: ${item.name}`);
      }
      if (found.has(item.name)) throw new Error(`Duplicate release artifact: ${item.name}`);
      found.set(item.name, { ...item, runId: String(run.id) });
    }
  }
  const missing = expected.filter((item) => !found.has(item.name));
  if (missing.length) throw new Error(`Missing verified release artifacts: ${missing.map((item) => item.name).join(', ')}`);
  return expected.map((item) => found.get(item.name));
}

function command(program, args, inherit = false) {
  return execFileSync(program, args, {
    encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
    ...(inherit ? { stdio: 'inherit' } : {}),
  });
}

function main() {
  const args = process.argv.slice(2);
  const option = (name) => {
    const index = args.indexOf(name);
    return index < 0 ? undefined : args[index + 1];
  };
  const repository = option('--repo');
  const tag = option('--tag');
  const runIds = option('--run-ids');
  if (!/^\d+(,\d+)*$/.test(runIds || '') || !repository || !tag) {
    throw new Error('Usage: --repo OWNER/REPO --tag TAG --run-ids RUN[,RUN] [--linux-run-id RUN]');
  }
  const api = (endpoint) => JSON.parse(command('gh', ['api', `repos/${repository}/${endpoint}`]));
  const runs = runIds.split(',').map((id) => ({
    run: api(`actions/runs/${id}`),
    jobs: api(`actions/runs/${id}/jobs?per_page=100`).jobs,
    artifacts: api(`actions/runs/${id}/artifacts?per_page=100`).artifacts,
  }));
  const plan = planReleaseArtifactDownloads(repository, tag, runs, option('--linux-run-id'));
  const branch = desktopReleaseBranch(tag);
  const origin = `origin/${branch}`;
  command('git', ['fetch', 'origin', branch, '--tags']);
  command('git', ['merge-base', '--is-ancestor', `${tag}^{commit}`, origin]);
  for (const { run } of runs) {
    command('git', ['merge-base', '--is-ancestor', run.head_sha, origin]);
    command('git', ['merge-base', '--is-ancestor', `${tag}^{commit}`, run.head_sha]);
    if (run.event === 'push' && command('git', ['rev-parse', `${tag}^{commit}`]).trim() !== run.head_sha) {
      throw new Error(`Tag push ${run.id} built a different commit`);
    }
  }
  for (const item of plan) {
    fs.mkdirSync(item.directory, { recursive: true });
    command('gh', ['run', 'download', item.runId, '--repo', repository, '--name', item.name, '--dir', item.directory], true);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
