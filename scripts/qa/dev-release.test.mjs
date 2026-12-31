import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateGate } from './gate.mjs';
import { changesSince, devBranch, checkBranch, workflow, devSteps, devContext, validateDev } from './dev-release.mjs';
import { select, approvedFull } from './select-release.mjs';

const base = 'a'.repeat(40), head = 'b'.repeat(40);
const repo = 'doisd1399/NVU-PRO';
const env = { GITHUB_ACTIONS:'true', GITHUB_REPOSITORY:repo, GITHUB_EVENT_NAME:'push',
  GITHUB_REF:'refs/heads/'+devBranch, GITHUB_SHA:head, GITHUB_RUN_ID:'12', GITHUB_RUN_ATTEMPT:'1',
  GITHUB_WORKFLOW_REF:repo+'/'+workflow+'@refs/heads/'+devBranch,
  NVU_BASE_RUN:'10', NVU_BASE_SHA:base, NVU_ANDROID_MODE:'dev' };
const diff = () => ['src/pages/driver/theme.css'];
const current = { path:workflow, workflow_id:7, id:12, head_sha:head, repository:{full_name:repo} };
const prior = { ...current, id:10, head_sha:base, event:'push', conclusion:'success' };
const ok = name => ({name,conclusion:'success'});
const jobs = [ok('visual-qa'),ok('web-extra'),{...ok('qa-and-release'),steps:[
  ok('QA release completo (Firebase Emulator + Android AVD)'),ok('Publicar APK assinado e evidências')]}];
function api(path) {
  if (path === 'runs/12') return current;
  if (path.startsWith('workflows/7/runs?')) return {workflow_runs:[prior]};
  if (path.startsWith('runs/10/jobs?')) return { jobs };
  throw Error('unexpected');
}

test('only an explicit dev push with a successful full ancestor selects DEV', () => {
  assert.deepEqual(select(env,'[nvu-dev]',api,diff), {mode:'dev',base,run:'10'});
  assert.equal(select(env,'normal',api,diff).mode, 'idle');
  assert.equal(select(env,'[nvu-dev] [nvu-full]',api,diff).mode, 'full');
  assert.equal(select({...env,GITHUB_EVENT_NAME:'workflow_dispatch'},'[nvu-dev]',api,diff).mode,'full');
  assert.equal(select({...env,GITHUB_REF:'refs/heads/integration/x'},'[nvu-dev]',api,diff).mode,'full');
  assert.equal(select({...env,GITHUB_REF:'refs/heads/'+checkBranch},'[nvu-dev]',api,diff).mode,'check');
  assert.equal(select(env,'[nvu-dev]',()=>{throw Error('API offline')},diff).mode,'full');
  assert.equal(select(env,'[nvu-dev]',api,()=>{throw Error('not ancestor')}).mode,'full');
  for (const job of jobs) assert.equal(approvedFull(jobs.filter(j => j !== job)), false);
  for (const step of jobs[2].steps) {
    const incomplete = structuredClone(jobs);
    incomplete[2].steps.find(s => s.name === step.name).conclusion='skipped';
    assert.equal(approvedFull(incomplete),false);
  }
});

test('unknown, mixed, sensitive or executable changes require full QA', () => {
  for (const file of ['src/page.tsx','functions/a.css','public/active.svg','android/a.png','src/login.css',
    'src/Carteira.css','public/intelligence.webp','src/a.css.js','src/a\nb.css','qa/config.json','firestore.rules']) {
    assert.equal(select(env,'[nvu-dev]',api,()=>[...diff(),file]).mode,'full',file);
  }
  assert.throws(()=>devSteps([]));
  assert.throws(()=>devSteps(diff(),{profiles:{release:[]},steps:{}}));
  assert.ok(devSteps(['src/Ranking.css']).includes('profile-ranking-ui'));
  assert.ok(!devSteps(['src/Ranking.css']).includes('chat-ui'));
  assert.ok(devSteps(['src/styles/global.css']).includes('chat-ui'));
  assert.ok(devSteps(diff()).includes('android-device'));
  assert.ok(!devSteps(diff()).some(id=>id.startsWith('windows-')));
});

test('refuse deletions, links, mode changes, malformed diffs and a different checkout', () => {
  const raw = line => cmd => cmd === 'rev-parse' ? head : cmd === 'diff' ? line : '';
  const ok = ':100644 100644 abc1234 abc1235 M\0src/a.css\0';
  assert.deepEqual(changesSince(base,head,raw(ok)),['src/a.css']);
  for (const s of [ok.replace('100644','120000'),ok.replace(' M',' D'),ok.slice(0,-1)])
    assert.throws(()=>changesSince(base,head,raw(s)));
  assert.throws(()=>changesSince(base,base,raw(ok)));
});

test('no local, other branch or manual dev approvals', () => {
  for (const key of Object.keys(env)) assert.throws(()=>devContext({...env,[key]:''},diff),key);
});

test('DEV rejects missing checks, stale evidence, changed source, blockers, replay and timeouts', () => {
  const context = devContext(env,diff);
  const report = {schema:1,profile:'release-dev',status:'PASS',sourceFingerprint:'now',sourceUnchanged:true,
    projectId:'demo-nvu-v36-4-staging',releaseApproved:false,developmentApproved:true,
    development:structuredClone(context),finishedAt:new Date().toISOString(),
    steps:context.required.map(id=>({id,status:'PASS',required:true,exitCode:0,timedOut:false}))};
  assert.equal(validateDev(report,'now',[],context),null);
  assert.ok(validateGate(report,'now'));
  assert.ok(validateGate({...report,releaseApproved:true},'now'));
  assert.ok(validateDev(report,'changed',[],context));
  assert.ok(validateDev(report,'now',[{severity:'P1'}],context));
  for (const mutate of [r=>r.steps.pop(),r=>r.steps[1]=r.steps[0],r=>r.steps[0].timedOut=true,
    r=>r.steps[0].exitCode=1,r=>r.steps[0].status='BLOCKED',r=>r.development.attempt='2',
    r=>r.development.run='99',r=>r.development.commit=base,r=>r.development.base=head,
    r=>r.finishedAt='2000-01-01',r=>r.finishedAt='2099-01-01',r=>r.profile='release',
    r=>r.releaseApproved=true,r=>r.developmentApproved=false,r=>r.sourceUnchanged=false]){
    const copy=structuredClone(report); mutate(copy);
    assert.ok(validateDev(copy,'now',[],context));
  }
});

test('dry run is excluded from signing and the official name is preserved', () => {
  const y = readFileSync(workflow,'utf8');
  const block=y.slice(y.indexOf('Confirmar disponibilidade da assinatura'),y.indexOf('id: signing'));
  assert.ok(block.includes("github.ref != 'refs/heads/"+checkBranch+"'"));
  assert.ok(block.includes("needs.plan.outputs.mode == 'full' || needs.plan.outputs.mode == 'dev'"));
  assert.ok(y.includes('DEV-RELEASE.apk'));
  assert.ok(y.includes('node scripts/qa/android-release-smoke.mjs'));
  assert.ok(y.includes("steps.signing.outputs.ready == 'true'"));
});

import { guideReady } from './guide-results.mjs';
test('all five visual jobs must pass on this commit, run and attempt', () => {
  const matrix=['tela','acoes','v','h','d'].map(part=>({
    name:'guide-'+part, head_sha:head, run_id:12, run_attempt:1,
    status:'completed',conclusion:'success',steps:[ok('Validar Trabalho Atual')]
  }));
  assert.ok(guideReady(matrix,env));
  assert.equal(guideReady(matrix.slice(1),env),false);
  for(const change of [{head_sha:base},{run_id:11},{run_attempt:2},{conclusion:'failure'},
    {conclusion:'skipped'},{steps:[]}]) {
    const copy=structuredClone(matrix);
    Object.assign(copy[0],change);
    assert.throws(()=>guideReady(copy,env));
  }
  assert.throws(()=>guideReady([...matrix,matrix[1]],env));
});

test('seleção automática preserva o escopo cumulativo e a prioridade do Release completo', () => {
  const choose = (...files) => select(env,'[nvu-auto]',api,()=>files).mode;
  const rank = 'src/components/RankingPremiumPodium.tsx';
  const guide = 'src/components/driver/guide/framing.ts';
  assert.equal(choose(rank,guide,'src/components/RankingPodiumStage.css'),'dev');
  assert.ok(devSteps([rank,guide]).includes('ranking-standing-policy'));
  assert.ok(devSteps([rank,guide]).includes('personal-area-ui'));
  assert.ok(devSteps(['src/components/common/ActivityIndicator.tsx']).includes('activity-ui'));
  assert.ok(devSteps(['src/components/chat/ChatAvatar.tsx']).includes('chat-ui'));
  for (const file of ['src/pages/RankingGlobal.tsx','src/lib/rankingAggregates.ts',
    'src/components/RankingPremiumPodium.tsx.js','functions/src/a.ts','android/app/build.gradle',
    'src/components/driver/guide/unknown.ts','scripts/qa/run.mjs','src/components/payments.css'])
    assert.equal(choose(rank,file),'full',file);
  assert.equal(select(env,'[nvu-auto] [nvu-full]',api,diff).mode,'full');
  assert.equal(choose(),'full');
  assert.throws(()=>changesSince(base,head,cmd=>cmd==='rev-parse' ? head :
    cmd==='diff' ? ':000000 100644 0000000 abc1234 A\0'+rank+'\0' : ''));
});
