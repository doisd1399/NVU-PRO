import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { config, root } from './common.mjs';

export const devBranch = 'build/nvu-android-716';
export const checkBranch = 'ci/nvu-release-dev-716';
export const workflow = '.github/workflows/unified-qa.yml';
const sha = /^[0-9a-f]{40}$/;
const digits = /^[1-9][0-9]*$/;
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', timeout: 20000 });

// Exact presentation modules only. Unlisted scripts, services and native code require full QA.
export const presentation = new Set([
  'src/components/RankingGamerDecor.tsx',
  'src/components/RankingPremiumPodium.tsx',
  'src/components/RankingVehicleSpotlight.tsx',
  'src/components/common/ActivityIndicator.tsx',
  'src/components/chat/ChatAvatar.tsx',
  'src/components/driver/DriverProfileToolbar.tsx',
  'src/components/driver/guide/GuideAdjust.tsx',
  'src/components/driver/guide/framing.ts',
  'src/components/driver/guide/scene.ts',
  'src/components/driver/guide/stage.ts'
]);

export function visualOnly(files) {
  // No program code, active SVG, HTML, configuration, native inputs or billing screens.
  return files.length > 0 && files.every(file =>
    /^(?:src|public)\/(?:[\w.-]+\/)*[\w.-]+\.(?:png|jpe?g|webp|avif|woff2?|css)$/i.test(file) &&
    !/(?:auth|login|permission|security|firebase|payment|pix|wallet|carteira|reward|pagament|checkout|admin|senior|arena|competition|intelligence|mission|missao|queue|fila|ocr|consent)/i.test(file));
}

export function changesSince(base, head, run = git) {
  if (!sha.test(base) || !sha.test(head) || run('rev-parse', 'HEAD').trim() !== head)
    throw Error('Commit de referência inválido');
  run('merge-base', '--is-ancestor', base, head);
  // Inspect both paths of renames and refuse symlinks, removals and mode changes.
  const raw = run('diff', '--raw', '--no-renames', '-z', base, head, '--').split('\0');
  if (raw.pop() !== '' || raw.length % 2) throw Error('Diff incompleto');
  const files = [];
  for (let i = 0; i < raw.length; i += 2) {
    if (!/^:(?:100644|000000) 100644 [0-9a-f]+ [0-9a-f]+ [AM]$/.test(raw[i]))
      throw Error('Alteração estrutural');
    const file = raw[i+1];
    if (presentation.has(file) && !raw[i].endsWith(' M')) throw Error('Novo módulo executável');
    files.push(file);
  }
  return files;
}

export function devSteps(files, catalog = config) {
  if (!files.length || !files.every(file => presentation.has(file) || visualOnly([file]))) throw Error('Requer validação completa');
  const required = [
    'harness', 'types', 'horizontal-layout', 'android-device', 'native-policies',
    'contracts', 'queue', 'durable-outbox', 'weak-network-session', 'auth-full-regression',
    'pro-integrity-ui', 'production-diagnostic-guard', 'driver-idle-panel', 'driver-operation-card'
  ];
  const groups = [
    [/rank|podium|standing/i, ['profile-ranking-ui', 'ranking-standing-client', 'ranking-standing-policy', 'ranking-history-confirmed', 'ranking-internal']],
    [/photo|foto|avatar|profile|perfil|vehicle|veiculo/i, ['profile-avatar-edit', 'vehicle-photo-frame', 'profile-upload-506-ui']],
    [/chat|message/i, ['chat-ui', 'chat-client']],
    [/voice|voz|assistant/i, ['voice-ui', 'voice-controls']],
    [/activity|atividade/i, ['activity-ui', 'activity-indicator']]
  ];
  for (const [pattern, ids] of groups)
    if (files.some(f => pattern.test(f) || /^(src\/styles\/|public\/)|global|theme|shared|common/i.test(f)))
      required.push(...ids);
  if (files.some(file => presentation.has(file)))
    required.push('stable-figures', 'personal-area-ui');
  if (new Set(required).size !== required.length ||
      required.some(id => !catalog.profiles.release.includes(id) || !catalog.steps[id]))
    throw Error('Catálogo de desenvolvimento incompleto');
  return required;
}

export function devContext(env = process.env, diff = changesSince) {
  const ref = 'refs/heads/' + devBranch;
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_EVENT_NAME !== 'push' ||
      env.GITHUB_REPOSITORY !== 'doisd1399/NVU-PRO' || env.GITHUB_REF !== ref ||
      env.GITHUB_WORKFLOW_REF !== env.GITHUB_REPOSITORY + '/' + workflow + '@' + ref ||
      env.NVU_ANDROID_MODE !== 'dev' || !sha.test(env.GITHUB_SHA) || !sha.test(env.NVU_BASE_SHA) ||
      ![env.NVU_BASE_RUN, env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT].every(v => digits.test(v)) ||
      env.NVU_BASE_RUN === env.GITHUB_RUN_ID)
    throw Error('Contexto de desenvolvimento não autorizado');
  const files = diff(env.NVU_BASE_SHA, env.GITHUB_SHA);
  return { commit: env.GITHUB_SHA, run: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT,
    base: env.NVU_BASE_SHA, baseRun: env.NVU_BASE_RUN, files, required: devSteps(files) };
}

export function guideProof(env) {
  return [env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT, env.GITHUB_SHA].join('-');
}

export function validateDev(report, fingerprint, blockers, context, now = Date.now()) {
  if (blockers.length) return 'QA_CRITICAL_AUDIT_OPEN';
  if (report?.schema !== 1 || report.profile !== 'release-dev' || report.status !== 'PASS' ||
      report.releaseApproved !== false || report.developmentApproved !== true ||
      report.sourceUnchanged !== true || report.projectId !== config.projectId ||
      !isDeepStrictEqual(report.development, context)) return 'QA_DEV_NOT_APPROVED';
  if (report.sourceFingerprint !== fingerprint) return 'QA_SOURCE_CHANGED';
  const age = now - Date.parse(report.finishedAt);
  if (!Number.isFinite(age) || age < 0 || age > 86400000) return 'QA_REPORT_EXPIRED';
  if (!Array.isArray(report.steps) || report.steps.length !== context.required.length ||
      context.required.some((id, i) => {
        const step = report.steps[i];
        return step?.id !== id || step.required !== true || step.status !== 'PASS' ||
          step.exitCode !== 0 || step.timedOut !== false;
      })) return 'QA_REQUIRED_STEP_MISSING';
  return null;
}
