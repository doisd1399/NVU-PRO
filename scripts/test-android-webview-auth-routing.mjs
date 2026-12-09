import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const authSource = fs.readFileSync(
  path.join(root, "src/services/googleAuthService.ts"),
  "utf8",
);
const loginSource = fs.readFileSync(path.join(root, "src/pages/Login.tsx"), "utf8");

const checks = [
  [
    "detects Android WebView separately from browser Chrome",
    authSource.includes("function isAndroidWebView()") &&
      authSource.includes("Version\\/4\\.0") &&
      authSource.includes("Mobile"),
  ],
  [
    "uses native Android runtime for provider selection",
    authSource.includes("const environment: GoogleAuthEnvironment = isNativeAndroidRuntime()"),
  ],
  [
    "does not preload GIS inside Android WebView",
    authSource.includes("if (!isNativeAppRuntime())"),
  ],
  [
    "restores native session through the shared service",
    authSource.includes("restoreNativeGoogleSession") &&
      authSource.includes("FirebaseAuthentication.getCurrentUser"),
  ],
  [
    "keeps explicit login in the Login page behind the shared boundary",
    loginSource.includes("signInWithGoogleAccount()"),
  ],
  [
    "keeps Firebase popup fallback in the browser path, after Android selects native auth",
    (() => {
      const start = authSource.indexOf("export async function signInWithGoogleAccount()");
      const end = authSource.indexOf("\\n}\\n", start);
      const body = start >= 0 && end >= 0 ? authSource.slice(start, end) : "";
      const popupStart = authSource.indexOf("async function signInWithWebPopup");
      const popupEnd = authSource.indexOf("\\n}\\n", popupStart);
      const popupBody = popupStart >= 0 && popupEnd >= 0 ? authSource.slice(popupStart, popupEnd) : "";
      const androidBranch = body.indexOf('if (environment === "android")');
      const browserFallback = body.indexOf("return await signInWithWebPopup(attempt)");
      return authSource.includes("signInWithPopup(auth, provider)") &&
        popupBody.includes("signInWithPopup(auth, provider)") &&
        androidBranch >= 0 && browserFallback > androidBranch &&
        body.includes("return await signInWithNative(attempt)");
    })(),
  ],
];

for (const [name, passed] of checks) {
  if (!passed) {
    console.error(`FAIL ${name}`);
    process.exitCode = 1;
  } else {
    console.log(`PASS ${name}`);
  }
}

if (!process.exitCode) {
  console.log(`android-webview-auth-routing: PASS ${checks.length}/${checks.length}`);
}
