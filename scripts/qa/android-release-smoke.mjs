import fs from "node:fs";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {
  inspectPortalUiXml,
  inspectSystemAnrDialog,
} from "./android-release-ui-contract.mjs";

const root = process.cwd();
const outputDir = path.join(root, "dist-apk");
fs.mkdirSync(outputDir, { recursive: true });
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!sdk) throw Error("ANDROID_HOME ausente");
const adb = path.join(sdk, "platform-tools", process.platform === "win32" ? "adb.exe" : "adb");
// A versão vem de NVU_RELEASE_METADATA.json, a mesma fonte de scripts/android-release.sh (que nomeia o APK).
const release = JSON.parse(fs.readFileSync(path.join(root, "NVU_RELEASE_METADATA.json"), "utf8"));
const version = String(release.androidVersion || "");
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error("androidVersion inválido em NVU_RELEASE_METADATA.json");
const apk = path.join(outputDir, `NVU-PRO-${version}-RELEASE.apk`);
if (!fs.existsSync(apk) || fs.statSync(apk).size < 1024 * 1024) {
  throw Error("APK release ausente/inválido");
}

function run(args, timeout = 30000) {
  const result = spawnSync(adb, args, {
    encoding: "utf8",
    timeout,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw Error(result.error?.message || result.stderr || result.stdout || "adb falhou");
  }
  return result.stdout || "";
}
const devices = run(["devices"]).split("\n").filter((line) => /^\S+\s+device$/.test(line.trim()));
if (!devices.length) throw Error("Nenhum AVD conectado");
const serial = devices[0].split(/\s/)[0];
function call(args, timeout = 60000) {
  return run(["-s", serial, ...args], timeout);
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function pull(remote, local) {
  const result = spawnSync(adb, ["-s", serial, "pull", remote, local], {
    encoding: "utf8",
    timeout: 30000,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    throw Error(result.error?.message || result.stderr || "adb pull falhou");
  }
}
function safeCall(args, timeout = 45000) {
  try {
    return call(args, timeout);
  } catch (error) {
    return "COMMAND FAILED: " + String(error?.message || error);
  }
}
function captureDiagnostics(label) {
  const sections = [];
  const collect = (name, args) => {
    sections.push("===== " + name + " =====\n" + safeCall(args));
  };
  collect("device", ["shell", "getprop"]);
  collect("resumed activities", ["shell", "dumpsys", "activity", "activities"]);
  collect("last ANR", ["shell", "dumpsys", "activity", "lastanr"]);
  collect("focused window", ["shell", "dumpsys", "window", "windows"]);
  collect("NVU process", ["shell", "pidof", "com.nvu.operacional"]);
  sections.push("===== logcat =====\n" + safeCall(["logcat", "-d", "-v", "threadtime"], 45000));
  fs.writeFileSync(path.join(outputDir, "release-diagnostics-" + label + ".txt"), sections.join("\n\n"));
  try {
    const remote = "/sdcard/nvu-release-" + label + ".png";
    call(["shell", "screencap", "-p", remote], 30000);
    pull(remote, path.join(outputDir, "release-screen-" + label + ".png"));
  } catch (error) {
    fs.appendFileSync(
      path.join(outputDir, "release-diagnostics-" + label + ".txt"),
      "\n\nScreenshot capture failed: " + String(error?.message || error),
    );
  }
}

async function captureOrientation(label, rotation, expected) {
  call(["shell", "settings", "put", "system", "accelerometer_rotation", "0"]);
  call(["shell", "settings", "put", "system", "user_rotation", String(rotation)]);
  await sleep(6500);

  const remoteXml = "/sdcard/nvu-release-" + label + ".xml";
  const localXml = path.join(outputDir, "release-window-" + label + ".xml");
  let xml = "";
  let inspection = null;
  let lastError = "";

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      call(["shell", "rm", "-f", remoteXml]);
      call(["shell", "uiautomator", "dump", "--compressed", remoteXml], 20000);
      pull(remoteXml, localXml);
      xml = fs.readFileSync(localXml, "utf8");

      const bounds = [...xml.matchAll(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)]
        .map((match) => ({
          width: Number(match[3]) - Number(match[1]),
          height: Number(match[4]) - Number(match[2]),
        }))
        .sort((a, b) => (b.width * b.height) - (a.width * a.height))[0];
      if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
        throw Error("Não foi possível ler os limites da janela após a rotação.");
      }
      const orientationMatches = expected === "landscape"
        ? bounds.width > bounds.height
        : bounds.height > bounds.width;
      if (!orientationMatches) {
        throw Error("A janela não entrou em " + expected + ": " + bounds.width + "x" + bounds.height);
      }

      inspection = inspectPortalUiXml(xml);
      if (inspection.ok) break;
      lastError = JSON.stringify(inspection);
    } catch (error) {
      lastError = String(error?.message || error);
    }
    await sleep(2500);
  }

  if (!inspection?.ok) {
    captureDiagnostics("orientation-" + label + "-failed");
    throw Error("Falha ao validar NVU em " + expected + ". " + lastError);
  }

  const remotePng = "/sdcard/nvu-release-" + label + ".png";
  call(["shell", "screencap", "-p", remotePng], 30000);
  pull(remotePng, path.join(outputDir, "release-screen-" + label + ".png"));

  const resumedState = await waitForMainActivity();
  if (!resumedState.includes("com.nvu.operacional") || !resumedState.includes("MainActivity")) {
    captureDiagnostics("orientation-" + label + "-activity-lost");
    throw Error("MainActivity saiu do primeiro plano após rotação para " + expected);
  }
  return inspection;
}

call(["shell", "getprop", "sys.boot_completed"]);
await sleep(20000);
call(["install", "-r", apk], 180000);
const installed = call(["shell", "pm", "path", "com.nvu.operacional"]);
if (!installed.includes("package:")) throw Error("PackageManager não confirmou com.nvu.operacional");
const packageInfo = call(["shell", "dumpsys", "package", "com.nvu.operacional"]);
if (!packageInfo.includes(`versionName=${version}`)) {
  throw Error(`Versão instalada não corresponde ao release ${version}`);
}
if (!packageInfo.includes(`versionCode=${release.androidVersionCode} `)) {
  throw Error(`versionCode instalado não corresponde ao release ${release.androidVersionCode}`);
}
call(["shell", "am", "force-stop", "com.nvu.operacional"]);
call(["logcat", "-c"]);
const started = call(
  ["shell", "am", "start", "-W", "-n", "com.nvu.operacional/com.nvu.operacional.MainActivity"],
  90000,
);
if (!started.includes("Status: ok")) {
  captureDiagnostics("launch-failed");
  throw Error("MainActivity não iniciou: " + started);
}

async function waitForMainActivity() {
  let resumed = "";
  for (let attempt = 0; attempt < 45; attempt++) {
    const state = call(["shell", "dumpsys", "activity", "activities"]);
    resumed = state.split("\n").find((line) =>
      /mResumedActivity|topResumedActivity|Resumed: ActivityRecord/.test(line),
    ) || "";
    if (resumed.includes("com.nvu.operacional") && resumed.includes("MainActivity")) return resumed;
    await sleep(1000);
  }
  return resumed;
}

let resumed = await waitForMainActivity();
if (!resumed.includes("com.nvu.operacional") || !resumed.includes("MainActivity")) {
  captureDiagnostics("main-activity-not-resumed");
  throw Error("MainActivity não permaneceu em primeiro plano: " + resumed);
}

// Give the WebView and first native frame time to settle before accessibility inspection.
await sleep(15000);
const localXml = path.join(outputDir, "release-window.xml");
let xml = "";
let inspection = null;
let lastUiError = "";
let recoveredSystemAnr = false;

for (let attempt = 0; attempt < 6; attempt++) {
  try {
    call(["shell", "rm", "-f", "/sdcard/nvu-release-window.xml"]);
    call(
      ["shell", "uiautomator", "dump", "--compressed", "/sdcard/nvu-release-window.xml"],
      20000,
    );
    pull("/sdcard/nvu-release-window.xml", localXml);
    xml = fs.readFileSync(localXml, "utf8");
  } catch (error) {
    lastUiError = String(error?.message || error);
    await sleep(4000);
    continue;
  }

  const systemAnr = inspectSystemAnrDialog(xml);
  if (systemAnr.isSystemAnr) {
    captureDiagnostics("system-anr-" + attempt);
    if (attempt < 3 && (systemAnr.launcherPackage || systemAnr.waitTap)) {
      // A launcher ANR is isolated to the AVD: stop only the launcher package.
      // System UI and the NVU process are never force-stopped here.
      let recovered = false;
      if (systemAnr.launcherPackage) {
        const launcherPath = safeCall(["shell", "pm", "path", systemAnr.launcherPackage]);
        if (launcherPath.includes("package:")) {
          call(["shell", "am", "force-stop", systemAnr.launcherPackage]);
          await sleep(5000);
          recovered = true;
        }
      }
      if (!recovered && systemAnr.waitTap) {
        call([
          "shell",
          "input",
          "tap",
          String(systemAnr.waitTap.x),
          String(systemAnr.waitTap.y),
        ]);
        await sleep(10000);
      }
      resumed = await waitForMainActivity();
      if (!resumed.includes("com.nvu.operacional") || !resumed.includes("MainActivity")) {
        call(
          ["shell", "am", "start", "-W", "-n", "com.nvu.operacional/com.nvu.operacional.MainActivity"],
          90000,
        );
        resumed = await waitForMainActivity();
      }
      if (!resumed.includes("com.nvu.operacional") || !resumed.includes("MainActivity")) {
        captureDiagnostics("main-activity-lost-after-system-anr");
        throw Error("O Android AVD perdeu a MainActivity após um ANR do sistema.");
      }
      recoveredSystemAnr = true;
      continue;
    }
    throw Error(
      "O Android AVD apresentou ANR do sistema (" + systemAnr.kind +
      ") durante a captura. Isso não comprova crash do NVU; consulte as evidências release-diagnostics-system-anr-*.",
    );
  }

  inspection = inspectPortalUiXml(xml);
  if (inspection.ok) break;
  lastUiError = JSON.stringify(inspection);
  await sleep(4000);
}

if (!inspection?.ok) {
  captureDiagnostics("portal-check-failed");
  throw Error(
    "A tela inicial do NVU não confirmou o portal e uma ação válida. Diagnóstico: " +
    lastUiError + "; XML: " + xml.slice(0, 6000),
  );
}

await captureOrientation("landscape", 1, "landscape");
await captureOrientation("portrait-return", 0, "portrait");
call(["shell", "settings", "put", "system", "accelerometer_rotation", "1"]);

const logs = call(["logcat", "-d", "-v", "threadtime"], 45000);
const hasNvuFatal = /FATAL EXCEPTION/.test(logs) && /Process: com\.nvu\.operacional/.test(logs);
const hasNvuAnr = /ANR in com\.nvu\.operacional/.test(logs);
if (hasNvuFatal || hasNvuAnr) {
  captureDiagnostics("nvu-crash-or-anr");
  throw Error("Crash/ANR detectado no processo com.nvu.operacional");
}
resumed = await waitForMainActivity();
if (!resumed.includes("com.nvu.operacional") || !resumed.includes("MainActivity")) {
  captureDiagnostics("main-activity-lost-after-portal");
  throw Error("MainActivity deixou o primeiro plano após a validação do portal.");
}

console.log(
  `ANDROID_RELEASE_SMOKE_PASS: signed production package ${version} (versionCode ${release.androidVersionCode}) installed;` + " MainActivity resumed; NVU portal visible with action " +
  inspection.availableActions.join(", ") +
  "; landscape + portrait-return layouts verified; no NVU crash/ANR." +
  (recoveredSystemAnr ? " A transient Android system ANR was captured and recovered." : ""),
);
