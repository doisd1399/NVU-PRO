// Isolated Android QA only: temporary bubble capture with NVU left upright and the simulator lying down.
// Runs ProTemporaryCaptureOrientationInstrumentationTest on the single emulator and keeps the frames
// the capture actually read (qa/results/pro-bolha) next to the test XML and the log line of each case.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { root, isolatedEnv } from "./common.mjs";
const env=isolatedEnv(), pkg="com.nvu.operacional.qa";
const sdk=env.ANDROID_HOME || env.ANDROID_SDK_ROOT;
if(!sdk) throw Error("Android SDK unavailable");
const adb=path.join(sdk,"platform-tools","adb"+(process.platform==="win32"?".exe":""));
function run(command,args,cwd=root,timeout=180000,opts={}){
  const r=spawnSync(command,args,{cwd,env,encoding:opts.binary?"buffer":"utf8",timeout,maxBuffer:64*1024*1024});
  if(!opts.binary){ if(r.stdout) console.log(r.stdout); if(r.stderr) console.error(r.stderr); }
  if(r.error || r.status!==0) throw Error(String(r.error || "Exit "+r.status+": "+command+" "+args.join(" ")));
  return r.stdout || "";
}
const devices=run(adb,["devices"]).split("\n").filter(line=>/^emulator-\d+\s+device$/.test(line.trim()));
assert.equal(devices.length,1,"Requires exactly one isolated Android emulator; no physical device");
const serial=devices[0].trim().split(/\s+/)[0];
const args=["-s",serial];
const evidence=path.join(root,"qa/results/pro-bolha");
fs.mkdirSync(evidence,{recursive:true});
const testClass="com.nvu.operacional.ProTemporaryCaptureOrientationInstrumentationTest";
const names=[
  "legacySizingIsRecorded",
  "driverResultScreenIsConfirmedByTheProductionReader",
  "driverPaymentDialogIsConfirmedByTheProductionReader",
  "reportedContentSizeReadsTheLyingResultAndConfirmsIt",
  "letterboxedFrameIsRealignedAndTheResultConfirmed",
];
let failure;
try {
  run(adb,[...args,"logcat","-c"]);
  run(adb,[...args,"shell","rm","-rf","/data/local/tmp/nvu-qa"]);
  try {
    run("bash",["./gradlew",":app:connectedQaAndroidTest","-Pandroid.testInstrumentationRunnerArguments.class="+testClass,"--no-daemon","--console=plain"],path.join(root,"android"),1200000);
  } catch (error) { failure=error; }
  const results=path.join(root,"android/app/build/outputs/androidTest-results/connected");
  const read=(dir)=>fs.existsSync(dir)?fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?read(path.join(dir,e.name)):e.name.endsWith(".xml")?[path.join(dir,e.name)]:[]):[];
  const xml=read(results).map(f=>fs.readFileSync(f,"utf8")).join("\n");
  fs.writeFileSync(path.join(evidence,"instrumentation.xml"),xml);
  const log=run(adb,[...args,"logcat","-d","-s","NVU_PRO_QA:I","NVU_PRO_TIMING:I","NVU-Pro:W","*:S"]);
  fs.writeFileSync(path.join(evidence,"cases.txt"),log);
  // Frames and screen captures live in a shell-owned directory, so they survive the test APK uninstall.
  try { run(adb,[...args,"pull","/data/local/tmp/nvu-qa/.",evidence],root,300000); }
  catch (error) { console.error("frames not pulled: "+error.message); }
  if(failure) throw failure;
  for(const name of names) assert.match(xml,new RegExp('name="'+name+'"'),"Missing actual Android test result "+name);
  assert.doesNotMatch(xml,/<(?:failure|error)(?:\s|>)/i);
  assert.match(log,/temporaryCaptureOrientation case=legacy/);
  assert.match(log,/driverResultScreen semantic=true/);
  assert.match(log,/driverPaymentDialog semantic=true/);
  assert.match(log,/temporaryCaptureOrientation case=reported/);
  assert.match(log,/temporaryCaptureOrientation case=realigned/);
  console.log("PASS: temporary bubble capture reads the lying GTO result (reported size and realignment); legacy sizing reproduces the failure");
} finally {
  try { run(adb,[...args,"shell","am","force-stop",pkg]); } catch {}
  try { run(adb,[...args,"shell","cmd","appops","set",pkg,"SYSTEM_ALERT_WINDOW","default"]); } catch {}
  try { run(adb,[...args,"shell","cmd","appops","set",pkg,"PROJECT_MEDIA","default"]); } catch {}
}
