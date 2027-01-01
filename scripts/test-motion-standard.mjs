import assert from "node:assert/strict";
import fs from "node:fs/promises";

// Toda classe de entrada usada nas telas existe em Motion.css, dura de 120 a 220 ms e só move opacity/transform. Elas já ficaram meses
// sem definição nenhuma: as janelas abriam de uma vez e nenhum teste percebia.
const css = await fs.readFile("src/styles/Motion.css", "utf8"), files = (await fs.readdir("src", { recursive: true })).filter(f => f.endsWith(".tsx")), used = new Set();
for (const f of files) for (const line of (await fs.readFile(`src/${f}`, "utf8")).split("\n")) {
  if (/\banimate-in\b/.test(line)) for (const [name] of line.matchAll(/(?:md:)?(?:fade-in|zoom-in|slide-in-from-(?:top|bottom|left|right))(?:-[\w.]+)?/g)) used.add(name);
  assert(!/\btransition-all\b/.test(line), `${f}: transition-all anima também largura, altura e margem; use transition ou transition-transform`);
}
assert(used.size > 5);
for (const name of used) assert(css.includes(`.${name.replace(":", "\\:")} {`), `classe sem definição em Motion.css: ${name}`);
const times = [...css.matchAll(/--nvu-motion-(\w+): (\d+)ms/g)]; assert.equal(times.length, 4); for (const [, name, ms] of times) assert(ms >= 120 && ms <= 220, `${name}: ${ms} ms`);
for (const [, body] of css.matchAll(/@keyframes [\w-]+ \{ from \{([^}]*)\}/g)) assert(body.split(";").filter(p => p.trim()).every(p => /^\s*(opacity|transform):/.test(p)), body);
console.log(`motion-standard: PASS ${used.size} classes de entrada definidas, 120 a 220 ms, só opacity/transform`);
