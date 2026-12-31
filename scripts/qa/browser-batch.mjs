import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { execFileSync } from 'node:child_process';
import { root, config, atomicJson, run, sourceFingerprint } from './common.mjs';

// Only isolated Chromium scenarios with controlled data. Firebase and device tests stay serial.
export const scenarios = ['driver-guide', 'driver-guide-actions', 'driver-guide-adjust',
  'competitions-ui', 'arena-cinematic-ui'];

function identity(env) {
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_REPOSITORY !== 'doisd1399/NVU-PRO' ||
      !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA) ||
      ![env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT].every(v => /^[1-9]\d*$/.test(v)) ||
      !['full','check'].includes(env.NVU_ANDROID_MODE)) throw Error('Contexto de QA paralelo inválido');
  return { commit:env.GITHUB_SHA, run:env.GITHUB_RUN_ID, attempt:env.GITHUB_RUN_ATTEMPT,
    mode:env.NVU_ANDROID_MODE, project:config.projectId };
}

function scenario(id) {
  const step = config.steps[id];
  if (!scenarios.includes(id) || !config.profiles.release.includes(id) ||
      step?.kind !== 'browser-controlled' || step.command || !Array.isArray(step.args) ||
      !(step.timeoutMs > 0)) throw Error('Cenário inválido: ' + id);
  return step;
}

export function verifyBatch(directory, env) {
  const context = identity(env);
  const entries = fs.readdirSync(directory);
  if (entries.length !== scenarios.length) throw Error('Lote de navegador incompleto ou duplicado');
  return new Map(scenarios.map(id => {
    const step = scenario(id);
    const folder = path.join(directory, 'browser-' + context.run + '-' + context.attempt + '-' + id);
    const result = JSON.parse(fs.readFileSync(path.join(folder, 'result.json'), 'utf8'));
    const log = fs.readFileSync(path.join(folder, id + '.log'));
    if (!isDeepStrictEqual(result.context,context) || !isDeepStrictEqual(result.step,step) ||
        result.id !== id || result.sourceUnchanged !== true || result.status !== 'PASS' ||
        result.exitCode !== 0 || result.timedOut !== false ||
        !Number.isSafeInteger(result.durationMs) || result.durationMs < 0)
      throw Error('Resultado de navegador inválido: ' + id);
    return [id, { result, log }];
  }));
}

export function loadBatch(env = process.env) {
  const context = identity(env);
  if (execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim() !== context.commit)
    throw Error('Checkout diferente do lote de testes');
  return verifyBatch(path.join(env.RUNNER_TEMP,'nvu-browser'),env);
}

if (process.argv[1] === import.meta.filename) {
  if (process.argv[2] === 'verify') {
    console.log('Testes de navegador conferidos:', [...loadBatch().keys()].join(', '));
  } else {
    const id = process.argv[2], step = scenario(id), context = identity(process.env);
    if (execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim() !== context.commit)
      throw Error('Checkout inesperado');
    const out = path.join(process.env.RUNNER_TEMP,'browser-result');
    fs.mkdirSync(out);
    const before = sourceFingerprint(), start = performance.now();
    const r = await run(process.execPath,step.args,{log:path.join(out,id+'.log'),timeoutMs:step.timeoutMs});
    const durationMs = Math.round(performance.now()-start);
    if (r.code !== 0 || r.timedOut || r.error || before !== sourceFingerprint()) {
      console.error(fs.readFileSync(path.join(out,id+'.log'),'utf8').slice(-2000));
      throw Error('Cenário reprovado ou fonte alterada: ' + id);
    }
    atomicJson(path.join(out,'result.json'),{ context, id, step, sourceUnchanged:true,
      status:'PASS', exitCode:r.code, timedOut:r.timedOut, durationMs });
    console.log(id, durationMs, 'ms');
  }
}
