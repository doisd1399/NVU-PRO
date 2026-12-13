import {spawnSync} from "node:child_process";
for (const file of ["scripts/test-adaptive-motion.mjs","scripts/test-rota-675-driver-ui.mjs","scripts/test-rota-675-central-ui.mjs"]) {
 const r=spawnSync(process.execPath,[file],{stdio:"inherit"});
 if(r.error || r.status!==0)process.exit(r.status || 1);
}
