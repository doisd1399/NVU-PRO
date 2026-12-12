import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { root, isolatedEnv } from "./common.mjs";
const env=isolatedEnv(), pkg="com.nvu.operacional.qa";
const sdk=env.ANDROID_HOME || env.ANDROID_SDK_ROOT;
if(!sdk) throw Error("Android SDK unavailable");
const adb=path.join(sdk,"platform-tools","adb"+(process.platform==="win32"?".exe":""));
function run(command,args,cwd=root,timeout=180000){
  const r=spawnSync(command,args,{cwd,env,encoding:"utf8",timeout,maxBuffer:32*1024*1024});
  if(r.stdout) console.log(r.stdout);
  if(r.stderr) console.error(r.stderr);
  if(r.error || r.status!==0) throw Error(String(r.error || "Exit "+r.status+": "+command));
  return r.stdout || "";
}
const devices=run(adb,["devices"]).split("\n").filter(line=>/^emulator-\d+\s+device$/.test(line.trim()));
assert.equal(devices.length,1,"Requires exactly one isolated Android emulator; no physical device");
const serial=devices[0].trim().split(/\s+/)[0];
const args=["-s",serial];
assert.match(run(adb,[...args,"shell","pm","path",pkg]),/package:/);
run(adb,[...args,"shell","cmd","appops","set",pkg,"SYSTEM_ALERT_WINDOW","allow"]);
run(adb,[...args,"shell","cmd","appops","set",pkg,"GET_USAGE_STATS","allow"]);
const testClass="com.nvu.operacional.ProAdaptiveStabilityInstrumentationTest";
const evidence=path.join(root,"qa/results/pro-adaptive");
fs.mkdirSync(evidence,{recursive:true});
try {
  run("bash",["./gradlew",":app:connectedQaAndroidTest","-Pandroid.testInstrumentationRunnerArguments.class="+testClass,"--no-daemon","--console=plain"],path.join(root,"android"),600000);
  const results=path.join(root,"android/app/build/outputs/androidTest-results/connected");
  const read=(dir)=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?read(path.join(dir,e.name)):e.name.endsWith(".xml")?[path.join(dir,e.name)]:[]);
  const xml=read(results).map(f=>fs.readFileSync(f,"utf8")).join("\n");
  for(const name of ["transientWindowFailureRetriesWithoutChangingAnchorOrTouchability","nativeServiceRespondsToPressureAndSurvivesBackgroundReturn","compareActualDetectorWorkUnderAdaptiveCadence"]) {
    assert.match(xml,new RegExp('name="'+name+'"'),"Missing actual Android test result "+name);
  }
  assert.doesNotMatch(xml,/<(?:failure|error)(?:\s|>)/i);
  fs.writeFileSync(path.join(evidence,"instrumentation.xml"),xml);
  const log=run(adb,[...args,"logcat","-d","-s","NVU_PRO_QA:I","*:S"]);
  fs.writeFileSync(path.join(evidence,"resource-samples.txt"),log);
  assert.match(log,/serviceSample/);
  assert.match(log,/detectorSample/);
  console.log("PASS: native pressure, background service, bubble retry and controlled detector benchmark");
} finally {
  try { run(adb,[...args,"shell","am","force-stop",pkg]); } catch {}
  try { run(adb,[...args,"shell","cmd","appops","set",pkg,"SYSTEM_ALERT_WINDOW","default"]); } catch {}
  try { run(adb,[...args,"shell","cmd","appops","set",pkg,"GET_USAGE_STATS","default"]); } catch {}
}
