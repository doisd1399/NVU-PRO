import type { Plugin } from "vite";

/**
 * QA emulator builds only (VITE_USE_FIREBASE_EMULATORS=true AND the demo project): prepend a Content-Security-Policy meta whose
 * connect-src is this origin plus loopback (HTTP/WebSocket), i.e. exactly what the Firebase emulators and Vite's own server need,
 * whose script-src-elem refuses remote <script> files, and whose img/media/font/frame/object directives keep every other resource load off the internet. Any fetch/XHR/WebSocket/EventSource to a remote host (Firebase production
 * included) is blocked by the WebView before it reaches the network, even if the config guard were bypassed. Production and every other build get no policy from this plugin.
 */
export const QA_EMULATOR_PROJECT = "demo-nvu-v36-4-staging";
export const QA_CONNECT_SRC = "connect-src 'self' data: blob: http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*";
// <script src> elements (index.html loads https://accounts.google.com/gsi/client) only from this origin / inline / blob workers.
// Eval and wasm stay governed by the (absent) script-src, so the OCR/wasm code keeps working.
export const QA_SCRIPT_SRC_ELEM = "script-src-elem 'self' 'unsafe-inline' blob:";
// Resource loads that are NOT fetch/XHR: the Firestore WebChannel connectivity probe requests https://www.google.com/images/cleardot.gif
// as an <img> when a connection fails (seen on-device in the negative test), which connect-src does not cover. Images, media, frames, fonts
// and objects therefore also stay on this origin / data / blob / loopback (Storage emulator download URLs are loopback).
export const QA_RESOURCE_SRC = [
  "img-src 'self' data: blob: http://127.0.0.1:* http://localhost:*",
  "media-src 'self' data: blob: http://127.0.0.1:* http://localhost:*",
  "font-src 'self' data:",
  "frame-src 'self' blob: http://127.0.0.1:* http://localhost:*",
  "object-src 'none'",
].join("; ");
export const QA_CSP = `${QA_CONNECT_SRC}; ${QA_SCRIPT_SRC_ELEM}; ${QA_RESOURCE_SRC}`;

export function isQaEmulatorBuild(env: Record<string, string | undefined>): boolean {
  return env.VITE_USE_FIREBASE_EMULATORS === "true" && env.VITE_FIREBASE_PROJECT_ID === QA_EMULATOR_PROJECT;
}

export function qaEmulatorCspPlugin(env: Record<string, string | undefined> = process.env): Plugin {
  const enabled = isQaEmulatorBuild(env);
  return {
    name: "nvu-qa-emulator-csp",
    transformIndexHtml: {
      order: "pre",
      handler: () => (enabled
        ? [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: QA_CSP }, injectTo: "head-prepend" as const }]
        : []),
    },
  };
}
