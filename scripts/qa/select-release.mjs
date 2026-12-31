import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { devBranch, checkBranch, workflow, changesSince, devSteps } from './dev-release.mjs';

const repo = 'doisd1399/NVU-PRO';
const api = path => JSON.parse(execFileSync('gh', ['api', 'repos/' + repo + '/actions/' + path],
  { encoding: 'utf8', timeout: 15000, maxBuffer: 8 * 1024 * 1024 }));

export function approvedFull(jobs) {
  const passed = name => jobs.find(j => j.name === name && j.conclusion === 'success');
  const release = passed('qa-and-release');
  return Boolean(passed('visual-qa') && passed('web-extra') && release &&
    ['QA release completo (Firebase Emulator + Android AVD)', 'Publicar APK assinado e evidências']
      .every(name => release.steps?.some(s => s.name === name && s.conclusion === 'success')));
}

export function select(env, message, request = api, diff = changesSince) {
  const full = { mode: 'full' };
  if (env.GITHUB_REF === 'refs/heads/' + checkBranch) return { mode: 'check' };
  if (env.GITHUB_REF !== 'refs/heads/' + devBranch) return full;
  if (env.GITHUB_EVENT_NAME !== 'push') return full;
  if (message.includes('[nvu-full]')) return full;
  if (!message.includes('[nvu-auto]') && !message.includes('[nvu-dev]')) return { mode: 'idle' };
  try {
    const current = request('runs/' + env.GITHUB_RUN_ID);
    if (current.path !== workflow || current.head_sha !== env.GITHUB_SHA ||
        current.repository.full_name !== repo) return full;
    const { workflow_runs } = request('workflows/' + current.workflow_id +
      '/runs?event=push&status=success&per_page=30');
    for (const candidate of workflow_runs) {
      if (candidate.path !== workflow || candidate.workflow_id !== current.workflow_id ||
          candidate.repository.full_name !== repo || candidate.event !== 'push' ||
          candidate.conclusion !== 'success' || candidate.id === current.id ||
          !Number.isSafeInteger(candidate.id) || candidate.id <= 0) continue;
      const { jobs } = request('runs/' + candidate.id + '/jobs?per_page=100');
      if (!approvedFull(jobs)) continue;
      // Never use a preceding DEV build as baseline or step past an incompatible full build.
      const files = diff(candidate.head_sha, env.GITHUB_SHA);
      devSteps(files);
      return { mode: 'dev', base: candidate.head_sha, run: String(candidate.id) };
    }
  } catch {
    console.warn('Referência ausente, divergente ou fora do escopo visual. Exigindo QA completo.');
  }
  return full;
}

if (process.argv[1] === import.meta.filename) {
  const event = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const plan = select(process.env, event.head_commit?.message || '');
  for (const [key, value] of Object.entries(plan))
    fs.appendFileSync(process.env.GITHUB_OUTPUT, key + '=' + value + '\n');
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, 'Perfil Android **' + plan.mode +
    '**' + (plan.run ? ' · referência completa ' + plan.run + ' · ' + plan.base : '') + '\n');
  if (plan.mode === 'dev') {
    const files = changesSince(plan.base,process.env.GITHUB_SHA);
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      'Uso interno. ' + files.length + ' arquivo(s) desde a última aprovação completa. ' +
      'Testes selecionados além dos cinco cenários de Trabalho Atual e verificações de assinatura · ' +
      devSteps(files).join(', ') + '\n');
  }
}
