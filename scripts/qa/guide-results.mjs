import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { appendFileSync } from 'node:fs';
import { guideProof } from './dev-release.mjs';

const parts = ['tela','acoes','v','h','d'];
export function guideReady(jobs, env) {
  let ready = true;
  for (const part of parts) {
    const name = 'guide-' + part;
    const found = jobs.filter(job => job.name === name);
    if (!found.length) { ready = false; continue; }
    const [job] = found;
    if (found.length !== 1 || job.head_sha !== env.GITHUB_SHA ||
        String(job.run_id) !== env.GITHUB_RUN_ID || String(job.run_attempt) !== env.GITHUB_RUN_ATTEMPT)
      throw Error('Identidade inválida: ' + name);
    if (job.status !== 'completed') { ready = false; continue; }
    if (job.conclusion !== 'success' ||
        !job.steps.some(step => step.name === 'Validar Trabalho Atual' && step.conclusion === 'success'))
      throw Error('Verificação sem aprovação: ' + name);
  }
  return ready;
}

if (process.argv[1] === import.meta.filename) {
  const env = process.env;
  const path = 'repos/' + env.GITHUB_REPOSITORY + '/actions/runs/' + env.GITHUB_RUN_ID +
    '/attempts/' + env.GITHUB_RUN_ATTEMPT + '/jobs?per_page=100';
  for (let count = 0; ; count++) {
    const { jobs } = JSON.parse(execFileSync('gh', ['api',path], { encoding:'utf8', timeout:20000 }));
    if (guideReady(jobs,env)) break;
    if (count >= 40) throw Error('Resultados do painel incompletos');
    await delay(15000);
  }
  appendFileSync(env.GITHUB_ENV,'NVU_GUIDE_APPROVAL=' + guideProof(env) + '\n');
  appendFileSync(env.GITHUB_STEP_SUMMARY,'Trabalho Atual · tela, ações e três formatos aprovados no mesmo commit e tentativa.\n');
}
