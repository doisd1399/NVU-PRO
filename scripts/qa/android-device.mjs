import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {root,isolatedEnv,atomicJson} from './common.mjs';
import {findUiNodeCenter} from './android-ui.mjs';
import {inspectSystemAnrDialog} from './android-release-ui-contract.mjs';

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
function call(cmd,args,cwd=root,timeout=120000){
  const r=run(cmd,args,cwd,timeout);
  if(r.error||r.status!==0)throw Error(r.error?.message||r.stderr||r.stdout||('Comando falhou: '+cmd));
  return r.stdout||'';
}
function adbCall(args,timeout=120000){
  return call(adb,['-s',serial,...args],root,timeout);
}
const pkg='com.nvu.operacional.qa';
const activity=pkg+'/com.nvu.operacional.MainActivity';
const app=path.join(root,'android/app/build/outputs/apk/qa/app-qa.apk');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

function diagnostics(name){
  try{fs.writeFileSync(path.join(dir,name+'-devices.log'),call(adb,['devices','-l'],root,15000));}catch(error){fs.writeFileSync(path.join(dir,name+'-devices-error.log'),String(error));}
  try{fs.writeFileSync(path.join(dir,name+'-logcat.log'),adbCall(['logcat','-d','-v','threadtime'],90000));}catch(error){fs.writeFileSync(path.join(dir,name+'-logcat-error.log'),String(error));}
  for(const [label,args] of [
    ['exit-info',['shell','dumpsys','activity','exit-info',pkg]],
    ['activities',['shell','dumpsys','activity','activities']],
    ['package',['shell','dumpsys','package',pkg]]
  ]){
    try{fs.writeFileSync(path.join(dir,name+'-'+label+'.log'),adbCall(args,30000));}catch(error){fs.writeFileSync(path.join(dir,name+'-'+label+'-error.log'),String(error));}
  }
  try{
    const shot=run(adb,['-s',serial,'exec-out','screencap','-p'],root,30000,null);
    if(!shot.error&&shot.status===0&&shot.stdout?.length)fs.writeFileSync(path.join(dir,name+'-screen.png'),shot.stdout);
  }catch{}
}

function blockEnvironment(message){
  diagnostics('environment');
  atomicJson(path.join(dir,'result.json'),{status:'BLOCKED',package:pkg,serial,reason:message});
  console.error('QA_ANDROID_UNAVAILABLE: '+message);
  process.exit(2);
}

async function waitForPackageManager(){
  const deadline=Date.now()+120000;
  let last='O serviço PackageManager ainda não respondeu.';
  while(Date.now()<deadline){
    const state=run(adb,['-s',serial,'get-state'],root,10000);
    if(!state.error&&state.status===0&&String(state.stdout||'').trim()==='device'){
      const check=run(adb,['-s',serial,'shell','cmd','package','list','packages'],root,15000);
      const output=String(check.stdout||'')+'\n'+String(check.stderr||'');
      if(!check.error&&check.status===0&&/^package:/m.test(output))return;
      last=output.trim().slice(-1000)||String(check.error||'comando package sem resposta');
      if(/Can't find service: package/.test(last)){
        const recent=run(adb,['-s',serial,'logcat','-d','-t','500'],root,12000);
        const log=String(recent.stdout||'')+'\n'+String(recent.stderr||'');
        if(/Fatal signal.*system_server|Cmdline: system_server|Process: system_server.*died/i.test(log)){
          blockEnvironment('O Android Emulator perdeu o system_server/PackageManager antes da instalação. O teste foi interrompido como falha do AVD, não do APK. Última resposta: '+last);
        }
      }
    }else{
      last=String(state.stdout||'')+' '+String(state.stderr||'')+' '+String(state.error||'device ainda não está online');
    }
    await pause(2000);
  }
  blockEnvironment('O AVD não disponibilizou o PackageManager em 120 segundos. Última resposta: '+last);
}

async function openAndVerify(name,restart){
  let previousPid='';
  if(restart){
    try{previousPid=adbCall(['shell','pidof',pkg]).trim();}catch{}
    adbCall(['shell','am','force-stop',pkg],30000);
    await pause(1500);
  }
  adbCall(['logcat','-c'],30000);
  const started=adbCall(['shell','am','start','-W','-n',activity],90000);
  fs.writeFileSync(path.join(dir,name+'-start.log'),started);
  let resumed=false;
  let activityState='';
  for(let attempt=0;attempt<45;attempt++){
    activityState=adbCall(['shell','dumpsys','activity','activities'],30000);
    const top=activityState.split('\n').find(line=>/mResumedActivity|topResumedActivity|Resumed: ActivityRecord/.test(line))||'';
    if(top.includes(pkg)&&top.includes('MainActivity')){resumed=true;break;}
    await pause(2000);
  }
  if(!resumed){
    fs.writeFileSync(path.join(dir,name+'-activities-last.log'),activityState);
    diagnostics(name);
    const log=fs.existsSync(path.join(dir,name+'-logcat.log'))?fs.readFileSync(path.join(dir,name+'-logcat.log'),'utf8'):'';
    if(/ANR in com\.google\.android\.bluetooth|ANR in com\.android\.phone|ANR in system_server|Fatal signal.*system_server/i.test(log)){
      blockEnvironment('O AVD travou em um serviço do próprio Android durante a abertura do APK; o teste foi interrompido como falha do ambiente, sem aprovar a liberação.');
    }
    throw Error('A MainActivity não chegou ao estado resumed em 90 segundos: '+name);
  }

  async function readWindow(label){
    // Never reuse a prior XML after a timed-out UIAutomator dump.
    adbCall(['shell','rm','-f','/sdcard/nvu-qa-window.xml'],15000);
    adbCall(['shell','uiautomator','dump','--compressed','/sdcard/nvu-qa-window.xml'],30000);
    const local=path.join(dir,name+'-'+label+'.xml');
    call(adb,['-s',serial,'pull','/sdcard/nvu-qa-window.xml',local],root,30000);
    return fs.readFileSync(local,'utf8');
  }
  let androidUiRecoveries=0;
  async function waitForTexts(label,texts){
    for(let attempt=0;attempt<20;attempt++){
      let xml='';
      try{
        xml=await readWindow(label);
        if(xml.includes('package="'+pkg+'"')&&texts.every(value=>xml.includes('text="'+value+'"')))return xml;
      }catch{}
      // Headless CI can leave Quickstep/Pixel Launcher stuck while NVU is
      // already resumed. Stop only that launcher process; never kill System UI
      // or the NVU process. For other Android system ANRs, use the safe Wait action.
      const androidUiAnr = inspectSystemAnrDialog(xml);
      if(androidUiAnr.isSystemAnr){
        if(androidUiRecoveries>=2)blockEnvironment('A interface do próprio Android voltou a travar durante o teste.');
        diagnostics(name+'-android-ui-anr-'+androidUiRecoveries);
        androidUiRecoveries++;
        let recovered=false;
        if(androidUiAnr.launcherPackage){
          const launcher=run(adb,['-s',serial,'shell','pm','path',androidUiAnr.launcherPackage],root,15000);
          if(!launcher.error&&launcher.status===0&&/^package:/m.test(String(launcher.stdout||''))){
            adbCall(['shell','am','force-stop',androidUiAnr.launcherPackage],30000);
            fs.writeFileSync(path.join(dir,name+'-launcher-recovery-'+androidUiRecoveries+'.txt'),
              'launcher='+androidUiAnr.launcherPackage+'\nrecovery=force-stop-launcher-only\n');
            await pause(5000);
            recovered=true;
          }
        }
        if(!recovered){
          const wait=androidUiAnr.waitTap||findUiNodeCenter(xml,'Wait');
          if(!wait)blockEnvironment('ANR da interface Android sem botão Wait acessível.');
          adbCall(['shell','input','tap',String(wait.x),String(wait.y)],30000);
          await pause(15000);
        }
        // Keep the intended screen on login/return; re-open only if displaced.
        const state=adbCall(['shell','dumpsys','activity','activities'],30000);
        const top=state.split('\n').find(line=>/mResumedActivity|topResumedActivity|Resumed: ActivityRecord/.test(line))||'';
        if(!top.includes(pkg))adbCall(['shell','am','start','-W','-n',activity],90000);
      }
      await pause(2000);
    }
    diagnostics(name);
    throw Error('A tela esperada não apareceu no WebView ('+label+'): '+texts.join(', '));
  }
  function tapText(xml,value){
    const center=findUiNodeCenter(xml,value);
    if(!center)throw Error('Botão visível sem alvo de toque: '+value);
    adbCall(['shell','input','tap',String(center.x),String(center.y)],30000);
  }

  // A primeira rota do app é a tela inicial de acesso. O botão Google
  // pertence à rota /login e só aparece depois de tocar em "Fazer Login".
  let xml=await waitForTexts('home-window',['Gestão Operacional de Logística','Fazer Login','Quero me inscrever']);
  fs.writeFileSync(path.join(dir,name+'-home-verified.txt'),'visibleText=Gestão Operacional de Logística; Fazer Login; Quero me inscrever');
  tapText(xml,'Fazer Login');
  // O Android lê o texto como ele aparece: o título da página de login é desenhado em maiúsculas.
  xml=await waitForTexts('login-window',['FAZER LOGIN','Entrar com Google','Voltar']);
  fs.writeFileSync(path.join(dir,name+'-login-verified.txt'),'visibleText=FAZER LOGIN; Entrar com Google; Voltar');
  tapText(xml,'Voltar');
  xml=await waitForTexts('return-window',['Gestão Operacional de Logística','Fazer Login','Quero me inscrever']);
  fs.writeFileSync(path.join(dir,name+'-return-verified.txt'),'visibleText=Gestão Operacional de Logística; Fazer Login; Quero me inscrever');

  let currentPid='';
  try{currentPid=adbCall(['shell','pidof',pkg]).trim();}catch{}
  if(restart&&previousPid&&currentPid&&previousPid===currentPid)throw Error('O processo Android não mudou após force-stop e nova abertura.');
  fs.writeFileSync(path.join(dir,name+'-verified.txt'),[
    'package='+pkg,
    'activity='+activity,
    'previousPid='+previousPid,
    'currentPid='+currentPid,
    'visibleScreens=home; login; return'
  ].join('\n'));
}

try{
  if(!fs.existsSync(app)||fs.statSync(app).size<1024*1024){
    throw Error('APK QA pré-compilado não encontrado ou inválido. O workflow deve executar o passo de compilação antes de iniciar o AVD: '+app);
  }
  await waitForPackageManager();
  adbCall(['install','-r',app],180000);
  const installed=adbCall(['shell','pm','path',pkg],30000);
  if(!installed.includes('package:'))throw Error('O PackageManager não confirmou a instalação do APK QA.');
  adbCall(['shell','pm','clear',pkg],30000);
  await openAndVerify('firstBoot',false);
  await openAndVerify('afterProcessRestart',true);
  atomicJson(path.join(dir,'result.json'),{
    status:'PASS',package:pkg,serial,cases:['firstBoot','afterProcessRestart'],
    coverage:'APK QA pré-compilado antes do AVD; instalação real, abertura da MainActivity, tela inicial real, navegação para /login, botão Google visível, retorno à tela inicial e nova abertura após force-stop. Não declara OAuth nem interação com o jogo GTO como testados.'
  });
  console.log('QA_ANDROID_PASS',2);
}catch(error){
  const message=String(error);
  if(/Can't find service: package|adb: device offline|device not found|device is offline|device unauthorized/i.test(message)){
    blockEnvironment('O AVD perdeu a conexão ou o serviço PackageManager durante o teste. '+message);
  }
  diagnostics('failure');
  atomicJson(path.join(dir,'result.json'),{status:'FAIL',package:pkg,serial,reason:message});
  throw error;
}
