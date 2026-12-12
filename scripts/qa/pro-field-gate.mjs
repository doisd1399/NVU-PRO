import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { root, config, sourceFingerprint, atomicJson } from './common.mjs';
import { loadReleaseAuditBlockers } from './audit-policy.mjs';

assert.equal(process.env.NVU_PRO_FIELD_CANDIDATE, 'true', 'Explicit field candidate opt-in required');
const blockers = loadReleaseAuditBlockers(config.auditBlockersFile);
assert.equal(blockers.length, 0, 'Field candidate blocked by open critical audit findings');
const evidencePath = path.join(root, 'qa/results/pro-field-candidate.json');
const action = process.argv[2];
if (action === 'record') {
  // Called only after the candidate script's source checks and Web/Capacitor
  // build succeed. JVM tests and APK signing checks still follow.
  fs.mkdirSync(path.dirname(evidencePath), {recursive:true});
  atomicJson(evidencePath, {
    schema: 1, profile: 'pro-field-candidate', releaseApproved: false,
    androidDeviceTests: 'NOT_RUN', prebuildChecks: 'PASS',
    sourceFingerprint: sourceFingerprint(), recordedAt: Date.now()
  });
  console.log('FIELD_CANDIDATE_PREBUILD_EVIDENCE_RECORDED');
} else if (action === 'verify') {
  const report = JSON.parse(fs.readFileSync(evidencePath, 'utf8'));
  assert.equal(report.schema, 1);
  assert.equal(report.profile, 'pro-field-candidate');
  assert.equal(report.releaseApproved, false);
  assert.equal(report.androidDeviceTests, 'NOT_RUN');
  assert.equal(report.prebuildChecks, 'PASS');
  assert.equal(report.sourceFingerprint, sourceFingerprint(), 'Source changed after field prebuild checks');
  const age = Date.now() - report.recordedAt;
  assert(Number.isFinite(age) && age >= 0 && age < 60 * 60 * 1000, 'Field evidence expired');
  console.log('FIELD_CANDIDATE_GATE_PASS — NOT AN OFFICIAL QA RELEASE APPROVAL');
} else throw new Error('Expected record or verify');
