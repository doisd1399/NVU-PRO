import assert from 'node:assert/strict';
import fs from 'node:fs';

const [productionPath, repositoryPath] = process.argv.slice(2);
assert(productionPath && repositoryPath, 'Expected production rules and repository rules');
const production = fs.readFileSync(productionPath, 'utf8');
const repository = fs.readFileSync(repositoryPath, 'utf8');
const start = '    match /arena_beta_access/{targetType}/targets/{targetId} {';
const audit = '    match /arena_beta_access_audits/{auditId} {';
const anchor = '    match /{document=**} {';
const tail = /    match \/\{document=\*\*\} \{\r?\n      allow read, write: if false;\r?\n    \}\r?\n  \}\r?\n\}\s*$/;
const count = (s, term) => s.split(term).length - 1;
assert.equal(count(repository, start), 1);
assert.equal(count(repository, audit), 1);
assert.equal(count(repository, anchor), 1);
assert(tail.test(repository), 'Unexpected repository default-deny block');
assert(tail.test(production), 'Unexpected production default-deny block; manual review required');
assert.equal(count(production, anchor), 1, 'Ambiguous insertion point');
const block = repository.slice(repository.indexOf(start), repository.indexOf(anchor));
assert(block.startsWith(start) && block.includes(audit), 'Missing approved Beta rules');
for (const signature of ['function isSenior()', 'function isAuthenticated()', 'function isCompanyManager(companyId)']) {
  assert(production.includes(signature), 'Production helper absent: ' + signature);
}
let merged;
if (production.includes('/arena_beta_access') || production.includes('/arena_beta_access_audits')) {
  assert.equal(count(production, start), 1, 'Existing Beta rules need manual review');
  assert.equal(count(production, audit), 1, 'Existing audit rules need manual review');
  assert(production.includes(block), 'Different Beta rules in production; refusing overwrite');
  merged = production;
} else {
  const at = production.indexOf(anchor);
  assert(at >= 0);
  merged = production.slice(0, at) + block + production.slice(at);
  assert.equal(merged.slice(0, at) + merged.slice(at + block.length), production, 'Existing production rules changed');
}
fs.writeFileSync(repositoryPath, merged);
console.log('ARENA_BETA_RULES_MERGE_OK: existing production rules preserved; only approved Beta blocks added.');
