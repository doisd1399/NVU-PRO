import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {root,isolatedEnv,atomicJson} from './common.mjs';

const dir=path.join(root,'qa/results/android');
fs.mkdirSync(dir,{recursive:true});
const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT;
const blocked=message=>{
  atomicJson(path.join(dir,'result.json'),{status:'BLOCKED',reason:message});
  console.error('QA_ANDROID_UNAVAILABLE: '+message);
  process.exit(2);
};
if(!sdk)blocked('ANDROID_HOME não definido.');
const env=isolatedEnv();
const adb=path.join(sdk,'platform-tools','adb'+(process.platform==='win32'?'.exe':''));
const devices=spawnSync(adb,['devices'],{encoding:'utf8',env});
if(devices.error)blocked('adb indisponível.');
const online=(devices.stdout||'').split('\n').filter(s=>/^\S+\s+device$/.test(s.trim())).map(s=>s.split(/\s/)[0]);
const serial=process.env.NVU_QA_ANDROID_SERIAL||online[0];
if(!serial||!online.includes(serial))blocked('Nenhum Android/AVD conectado.');
if(online.length>1&&!process.env.NVU_QA_ANDROID_SERIAL)blocked('Defina NVU_QA_ANDROID_SERIAL quando houver mais de um dispositivo.');

function run(cmd,args,cwd=root,timeout=120000,encoding='utf8'){
  return spawnSync(cmd,args,{cwd,env,encoding,timeout,maxBuffer:32*1024*1024});
}
function call(cmd,args,cwd=root){
  const r=run(cmd,args,cwd,720000);
  if(r.error||r.status!==0)throw Error(r.error?.message||r.stderr||r.stdout||('Comando falhou: '+cmd));
  return r.stdout||'';
}
function adbCall(args,timeout=120000){
  return call(adb,['-s',serial,...args],root);
}
const pkg='com.nvu.operacional.qa';
const activity=pkg+'/com.nvu.operacional.MainActivity';
const app=path.join(root,'android/app/build/outputs/apk/qa/app-qa.apk');

function diagnostics(name){
  try{fs.writeFileSync(path.join(dir,name+'-logcat.log'),adbCall(['logcat','-d','-v','threadtime'],90000));}catch(error){fs.writeFileSync(path.join(dir,name+'-logcat-error.log'),String(error));}
  for(const [label,args] of [
    ['exit-info',['shell','dumpsys','activity','exit-info',pkg]],
    ['activities',['shell','dumpsys','activity','activities']],
    ['package',['shell','dumpsys','package',pkg]]
  ]){
    try{fs.writeFileSync(path.join(dir,name+'-'+label+'.log'),adbCall(args,90000));}catch(error){fs.writeFileSync(path.join(dir,name+'-'+label+'-error.log'),String(error));}
  }
  try{
    const shot=run(adb,['-s',serial,'exec-out','screencap','-p'],root,30000,null);
    if(!shot.error&&shot.status===0&&shot.stdout?.length)fs.writeFileSync(path.join(dir,name+'-screen.png'),shot.stdout);
  }catch{}
  try{
    adbCall(['shell','uiautomator','dump','--compressed','/sdcard/nvu-qa-window.xml'],60000);
    call(adb,['-s',serial,'pull','/sdcard/nvu-qa-window.xml',path.join(dir,name+'-window.xml')]);
  }catch(error){fs.writeFileSync(path.join(dir,name+'-uiautomator-error.log'),String(error));}
}
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function openAndVerify(name,restart){
  let previousPid='';
  if(restart){
    try{previousPid=adbCall(['shell','pidof',pkg]).trim();}catch{}
    adbCall(['shell','am','force-stop',pkg]);
    await pause(1500);
  }
  adbCall(['logcat','-c']);
  const started=adbCall(['shell','am','start','-W','-n',activity],90000);
  fs.writeFileSync(path.join(dir,name+'-start.log'),started);
  let resumed=false;
  let activityState='';
  for(let attempt=0;attempt<45;attempt++){
    activityState=adbCall(['shell','dumpsys','activity','activities'],60000);
    const top=activityState.split('\n').find(line=>/mResumedActivity|topResumedActivity|Resumed: ActivityRecord/.test(line))||'';
    if(top.includes(pkg)&&top.includes('MainActivity')){resumed=true;break;}
    await pause(2000);
  }
  if(!resumed){
    fs.writeFileSync(path.join(dir,name+'-activities-last.log'),activityState);
    diagnostics(name);
    const log=fs.existsSync(path.join(dir,name+'-logcat.log'))?fs.readFileSync(path.join(dir,name+'-logcat.log'),'utf8'):'';
    if(/ANR in com\.google\.android\.bluetooth|ANR in com\.android\.phone|ANR in system_server/.test(log)){
      atomicJson(path.join(dir,'result.json'),{status:'BLOCKED',package:pkg,serial,reason:'O AVD apresentou ANR em serviços do próprio Android durante a inicialização do app; teste interrompido como ambiente instável, sem aprovar a liberação.'});
      process.exit(2);
    }
    throw Error('A MainActivity não chegou ao estado resumed em 90 segundos: '+name);
  }

  let xml='';
  for(let attempt=0;attempt<12;attempt++){
    try{
      adbCall(['shell','uiautomator','dump','--compressed','/sdcard/nvu-qa-window.xml'],60000);
      const local=path.join(dir,name+'-window.xml');
      call(adb,['-s',serial,'pull','/sdcard/nvu-qa-window.xml',local]);
      xml=fs.readFileSync(local,'utf8');
      if(xml.includes('Fazer Login')&&xml.includes('Entrar com Google'))break;
    }catch{}
    await pause(2000);
  }
  if(!xml.includes('Fazer Login')||!xml.includes('Entrar com Google')){
    diagnostics(name);
    throw Error('O APK abriu a Activity, mas a tela de login do WebView não foi confirmada na árvore de acessibilidade: '+name);
  }
  let currentPid='';
  try{currentPid=adbCall(['shell','pidof',pkg]).trim();}catch{}
  if(restart&&previousPid&&currentPid&&previousPid===currentPid)throw Error('O processo Android não mudou após force-stop e nova abertura.');
  fs.writeFileSync(path.join(dir,name+'-verified.txt'),[
    'package='+pkg,
    'activity='+activity,
    'previousPid='+previousPid,
    'currentPid='+currentPid,
    'visibleText=Fazer Login; Entrar com Google'
  ].join('\n'));
}

try{
  call(process.execPath,['node_modules/@capacitor/cli/bin/capacitor','sync','android']);
  call(process.execPath,['scripts/prepare-capacitor-assets.mjs']);
  const gradle=process.platform==='win32'?'gradlew.bat':'bash';
  const args=process.platform==='win32'?[]:['./gradlew'];
  const build=call(gradle,[...args,':app:testQaUnitTest',':app:assembleQa','--no-daemon','--console=plain'],path.join(root,'android'));
  fs.writeFileSync(path.join(dir,'gradle.log'),build);
  if(!fs.existsSync(app))throw Error('APK QA não foi gerado: '+app);
  adbCall(['install','-r',app],180000);
  // This is the isolated .qa package; production app data is never cleared.
  adbCall(['shell','pm','clear',pkg],60000);
  await openAndVerify('firstBoot',false);
  await openAndVerify('afterProcessRestart',true);
  atomicJson(path.join(dir,'result.json'),{
    status:'PASS',package:pkg,serial,cases:['firstBoot','afterProcessRestart'],
    coverage:'Instalação do APK QA isolado, abertura real da MainActivity, tela de login visível no WebView por UIAutomator e nova abertura após force-stop. Não declara OAuth nem interação com o jogo GTO como testados.'
  });
  console.log('QA_ANDROID_PASS',2);
}catch(error){
  diagnostics('failure');
  atomicJson(path.join(dir,'result.json'),{status:'FAIL',package:pkg,serial,reason:String(error)});
  throw error;
}
