import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { config } from './common.mjs';
import { scenarios, verifyBatch } from './browser-batch.mjs';

const env = { GITHUB_ACTIONS:'true', GITHUB_SHA:'a'.repeat(40), GITHUB_REPOSITORY:'doisd1399/NVU-PRO',
  GITHUB_RUN_ID:'202', GITHUB_RUN_ATTEMPT:'2', NVU_ANDROID_MODE:'full' };
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'nvu-browser-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const folder = id => path.join(dir,'browser-202-2-'+id);
  function write(id, change=()=>{}) {
    const result = { id, context:{commit:env.GITHUB_SHA,run:'202',attempt:'2',mode:'full',project:config.projectId},
      step:structuredClone(config.steps[id]),sourceUnchanged:true,exitCode:0,timedOut:false,status:'PASS',durationMs:123 };
    change(result);
    fs.mkdirSync(folder(id),{recursive:true});
    fs.writeFileSync(path.join(folder(id),'result.json'),JSON.stringify(result));
    fs.writeFileSync(path.join(folder(id),id+'.log'),'test');
  }
  for (const id of scenarios) write(id);
  return { dir, folder, write };
}

test('cada cenário controlado continua obrigatório e usa o comando do catálogo', t => {
  const {dir} = fixture(t);
  const batch = verifyBatch(dir,env);
  const local = config.profiles.release.filter(id=>!batch.has(id));
  assert.equal(batch.size,5);
  assert.deepEqual(new Set([...local,...batch.keys()]),new Set(config.profiles.release));
  assert.equal(local.length+batch.size,config.profiles.release.length);
  for (const id of ['android-device','pro-native-adaptive','emulators','auth-full-regression'])
    assert.ok(local.includes(id));
  const y = fs.readFileSync('.github/workflows/unified-qa.yml','utf8');
  assert.ok(y.includes('scenario: ['+scenarios.join(', ')+']'));
  assert.ok(y.includes("needs.browser.result == 'success'"));
  assert.ok(y.includes('node scripts/qa/browser-batch.mjs verify'));
  assert.ok(y.includes("pattern: browser-${{ github.run_id }}-${{ github.run_attempt }}-*"));
  assert.ok(!y.includes('sleep 60;'));
});

test('sem aprovação para evidência incompleta, trocada, repetida ou de outro contexto', t => {
  const {dir,folder,write} = fixture(t);
  const id=scenarios[0];
  for(const mutate of [r=>r.context.attempt='1',r=>r.context.commit='b'.repeat(40),
    r=>r.context.run='201',r=>r.context.project='wrong',r=>r.context.mode='check',
    r=>r.timedOut=true,r=>r.exitCode=1,r=>r.status='SKIPPED',r=>r.sourceUnchanged=false,
    r=>r.step.args.pop(),r=>r.id=scenarios[1],r=>r.durationMs=-1]) {
    write(id,mutate);
    assert.throws(()=>verifyBatch(dir,env));
  }
  write(id);
  for(const key of Object.keys(env)) assert.throws(()=>verifyBatch(dir,{...env,[key]:''}));
  fs.mkdirSync(path.join(dir,'extra'));
  assert.throws(()=>verifyBatch(dir,env));
  fs.rmdirSync(path.join(dir,'extra'));
  fs.unlinkSync(path.join(folder(id),id+'.log'));
  assert.throws(()=>verifyBatch(dir,env));
  fs.rmSync(folder(id),{recursive:true});
  assert.throws(()=>verifyBatch(dir,env));
});

test('o emulador precisa confirmar a interface e os serviços, mesmo depois do boot',t=>{
  const {dir} = fixture(t);
  fs.writeFileSync(path.join(dir,'adb'),`#!/bin/bash
echo "$*" >> "$TRACE"
case "$*" in
  "shell getprop sys.boot_completed") echo 1 ;;
  "shell pm path android") echo package:/system/framework/framework-res.apk ;;
  "shell test -s "*) if [[ ! -f "$TRACE.ready" ]]; then touch "$TRACE.ready"; exit 1; fi ;;
esac
`,{mode:0o755});
  fs.writeFileSync(path.join(dir,'sleep'),'#!/bin/bash\nexit 0\n',{mode:0o755});
  const TRACE=path.join(dir,'trace');
  const probe=spawnSync('bash',['scripts/qa/avd-ready.sh'],{encoding:'utf8',timeout:5000,
    env:{...process.env,TRACE,PATH:dir+':'+process.env.PATH}});
  assert.equal(probe.status,0,probe.stderr);
  assert.equal(fs.readFileSync(TRACE,'utf8').match(/uiautomator dump/g)?.length,2);
});
