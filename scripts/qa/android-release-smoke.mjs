import fs from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
const root=process.cwd();
const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT;
if(!sdk)throw Error("ANDROID_HOME ausente");
const adb=path.join(sdk,"platform-tools",process.platform==="win32"?"adb.exe":"adb");
const apk=path.join(root,"dist-apk","NVU-PRO-1.0.687-RELEASE.apk");
if(!fs.existsSync(apk)||fs.statSync(apk).size<1024*1024)throw Error("APK release ausente/inválido");
function run(args,timeout=30000){const r=spawnSync(adb,args,{encoding:"utf8",timeout,maxBuffer:8*1024*1024});if(r.error||r.status!==0)throw Error(r.error?.message||r.stderr||r.stdout||"adb falhou");return r.stdout||"";}
const devices=run(["devices"]).split("\n").filter(x=>/^\S+\s+device$/.test(x.trim()));
if(!devices.length)throw Error("Nenhum AVD conectado");
const serial=devices[0].split(/\s/)[0];
function call(args,timeout=60000){return run(["-s",serial,...args],timeout);}
call(["install","-r",apk],180000);
const installed=call(["shell","pm","path","com.nvu.operacional"]);
if(!installed.includes("package:"))throw Error("PackageManager não confirmou com.nvu.operacional");
call(["shell","am","force-stop","com.nvu.operacional"]);
call(["logcat","-c"]);
const started=call(["shell","am","start","-W","-n","com.nvu.operacional/com.nvu.operacional.MainActivity"],90000);
if(!started.includes("Status: ok"))throw Error("MainActivity não iniciou: "+started);
let resumed="";
for(let i=0;i<30;i++){const state=call(["shell","dumpsys","activity","activities"]);resumed=state.split("\n").find(x=>/mResumedActivity|topResumedActivity|Resumed: ActivityRecord/.test(x))||"";if(resumed.includes("com.nvu.operacional")&&resumed.includes("MainActivity"))break;await new Promise(r=>setTimeout(r,1000));}
if(!resumed.includes("com.nvu.operacional")||!resumed.includes("MainActivity"))throw Error("MainActivity não permaneceu em primeiro plano: "+resumed);
call(["shell","rm","-f","/sdcard/nvu-release-window.xml"]);
call(["shell","uiautomator","dump","--compressed","/sdcard/nvu-release-window.xml"],45000);
const local=path.join(root,"dist-apk","release-window.xml");
const pulled=spawnSync(adb,["-s",serial,"pull","/sdcard/nvu-release-window.xml",local],{encoding:"utf8",timeout:45000});
if(pulled.error||pulled.status!==0)throw Error(pulled.stderr||"Não foi possível capturar UI do APK release");
const xml=fs.readFileSync(local,"utf8");
if(!xml.includes('package="com.nvu.operacional"')||!xml.includes('text="Acesse sua conta"')||!xml.includes('text="Fazer Login"'))throw Error("Tela inicial do APK release não confirmou o conteúdo esperado");
const logs=call(["logcat","-d","-v","brief"],45000);
if(/FATAL EXCEPTION.*com\.nvu\.operacional|Process: com\.nvu\.operacional.*died|ANR in com\.nvu\.operacional/i.test(logs))throw Error("Crash/ANR detectado no logcat do APK release");
console.log("ANDROID_RELEASE_SMOKE_PASS: installed signed production package, MainActivity resumed, login home visible, no app crash/ANR.");
