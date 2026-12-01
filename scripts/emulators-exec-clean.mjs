// Executa `firebase emulators:exec` sem as variáveis de proxy do ambiente (JVM e HTTP). Com elas, o emulador do Storage não consegue
// consultar o emulador do Firestore nas regras (firestore.get/exists → "Null value error") e TODO envio que depende de conta ativa ou
// vínculo é negado — o que fazia os testes de Storage parecerem "limitação do ambiente" (SKIP). Uso: node scripts/emulators-exec-clean.mjs <emuladores> "<comando>"
import { spawn } from "node:child_process";

const [only = "firestore,storage", command] = process.argv.slice(2);
if (!command) { console.error('uso: node scripts/emulators-exec-clean.mjs auth,firestore,storage "node scripts/x.mjs"'); process.exit(2); }
const env = { ...process.env };
for (const key of ["JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS", "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"]) delete env[key];
env.NO_PROXY = env.no_proxy = "127.0.0.1,localhost";
const child = spawn(process.execPath, ["./node_modules/firebase-tools/lib/bin/firebase.js", "emulators:exec", "--only", only, "--project", "demo-nvu-v36-4-staging", command], { stdio: "inherit", env });
child.on("exit", code => process.exit(code ?? 1));
