import assert from "node:assert/strict";
import { createRequire } from "node:module";
const projectId="demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT,projectId);
assert.match(process.env.FIRESTORE_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST||"",/^127\.0\.0\.1:\d+$/);
const require=createRequire(new URL("../functions/package.json",import.meta.url));
const admin=require(process.cwd()+"/functions/lib/firebaseAdmin.js");
if(!admin.apps.length) admin.initializeApp({projectId});
const db=admin.firestore(),auth=admin.auth();
const {registerGtoProReceipt}=require(process.cwd()+"/functions/lib/registerGtoProReceipt.js");
const {registerCanonicalSimpleTrip}=require(process.cwd()+"/functions/lib/registerCanonicalSimpleTrip.js");
const {listProIntegrityReviews,decideProIntegrityReview}=require(process.cwd()+"/functions/lib/proIntegrityReviewCommands.js");
const uid="qa-integrity-driver",senior="qa-integrity-senior",companyId="qa-integrity-company",jobId="qa-integrity-job",contractId="qa-integrity-contract";
await Promise.all([auth.createUser({uid,email:"integrity-driver@example.invalid"}),auth.createUser({uid:senior,email:"integrity-senior@example.invalid"})]);
await Promise.all([
  db.doc("users/"+uid).set({name:"QA Driver",role:"driver",status:"active"}),
  db.doc("users/"+senior).set({name:"QA Senior",role:"senior",status:"active"}),
  db.doc("frotas/"+companyId).set({name:"QA Company",simulatorId:"gto",status:"active"}),
  db.doc("companyMembers/"+uid+"_"+companyId).set({userId:uid,companyId,roles:["driver"],status:"active"}),
  db.doc("contratos/"+contractId).set({companyId,totalDeliveries:12}),
  db.doc("trabalhos/"+jobId).set({driverId:uid,companyId,contractId,status:"active",progress:0,totalDeliveries:12,operationReconciliationVersion:4})
]);
const context={auth:{uid,token:{auth_time:Math.ceil(Date.now()/1000)}}};
const seniorContext={auth:{uid:senior,token:{senior:true,auth_time:Math.ceil(Date.now()/1000)}}};
const t=Date.now()-600000;
const base={jobId,companyId,contractId,driverId:uid,attemptId:"qa-attempt-first",contextEpoch:"global-truck:qa-context-1",
  origin:"Origem A",destination:"Destino B",simulatorKey:"global-truck",simulatorCode:"GTO",packageId:"com.stargamesapps.gto",
  amountCents:2243500,currency:"BRL",bonusEvidence:"NONE",receiptText:"VALOR A RECEBER R$ 22.435,00",capturedAt:t,
  proCycleId:"11111111-2222-4333-8444-555555555555",proTripStartedAt:t-120000,proElapsedMs:120000,
  proCaptureDiagnostic:{imageHash:"1".repeat(64)}};
const asCanonical=(r,tripId)=>({trip:{tripId,canonicalTripId:tripId,idempotencyKey:r.attemptId,driverId:r.driverId,companyId:r.companyId,contractId:r.contractId,
  jobId:r.jobId,origin:r.origin,destination:r.destination,valorCents:r.amountCents,valor:r.amountCents/100,
  currency:r.currency,receiptText:r.receiptText,simulatorKey:r.simulatorKey,simulatorCode:r.simulatorCode,
  simpleAutomation:true,simpleReceiptResultScreenConfirmed:true,simpleReceiptBonusEvidence:r.bonusEvidence,
  simpleReceiptCapturedAt:r.capturedAt,simpleReceiptCaptureAttemptId:r.attemptId,simpleReceiptCaptureContextEpoch:r.contextEpoch,
  ...(r.proCycleId?{proCycleId:r.proCycleId,proTripStartedAt:r.proTripStartedAt,proElapsedMs:r.proElapsedMs}:{}),
  ...(r.proCaptureDiagnostic?{proCaptureDiagnostic:r.proCaptureDiagnostic}:{})}});
const first=await registerGtoProReceipt.run(base,context);
assert.equal(first.registered,true);
const second={...base,attemptId:"qa-attempt-second",origin:"Origem C",destination:"Destino D",capturedAt:t+121000,
  proCycleId:"22222222-2222-4333-8444-555555555555",proTripStartedAt:t+1000,proCaptureDiagnostic:{imageHash:"2".repeat(64)}};
assert.equal((await registerCanonicalSimpleTrip.run(asCanonical(second,"qa-trip-second"),context)).registered,true);
// Same value 30 s after another route, with no capture evidence: held for the Senior.
const uncertain={...base,attemptId:"qa-attempt-uncertain",capturedAt:t+151000};
delete uncertain.proCycleId;delete uncertain.proTripStartedAt;delete uncertain.proElapsedMs;delete uncertain.proCaptureDiagnostic;
await assert.rejects(registerGtoProReceipt.run(uncertain,context),e=>e.details?.reasonCode==="PRO_CONSECUTIVE_VALUE");
const pending=(await db.collection("pro_integrity_reviews").where("driverId","==",uid).get()).docs;
assert.equal(pending.length,1);const review=pending[0];
const fv=admin.firestore.FieldValue;
await review.ref.update({version:1,fingerprint:fv.delete(),captureEvidence:fv.delete()});
const decision={reviewId:review.id,decision:"approved",reason:"Comprovante distinto conferido em QA",confirmation:"CONFIRMO VIAGEM DISTINTA"};
await assert.rejects(decideProIntegrityReview.run(decision,context),e=>e.code==="permission-denied");
await assert.rejects(decideProIntegrityReview.run(decision,seniorContext),e=>e.code==="failed-precondition");
await assert.rejects(registerGtoProReceipt.run({...uncertain,destination:"Alterado"},context),e=>e.details?.reasonCode==="PRO_CONSECUTIVE_VALUE");
assert.equal((await review.ref.get()).get("fingerprint"),undefined);
await assert.rejects(registerGtoProReceipt.run(uncertain,context),e=>e.details?.reasonCode==="PRO_CONSECUTIVE_VALUE");
assert.ok((await review.ref.get()).get("fingerprint"));
const listed=await listProIntegrityReviews.run({status:"pending_review"},seniorContext);
assert.ok(listed.reviews.some(r=>r.id===review.id&&r.bound));
await assert.rejects(listProIntegrityReviews.run({},context),e=>e.code==="permission-denied");
assert.equal((await decideProIntegrityReview.run(decision,seniorContext)).status,"approved");
assert.equal((await db.doc("trabalhos/"+jobId).get()).get("progress"),2,"approval is not a trip write");
await assert.rejects(registerGtoProReceipt.run({...uncertain,receiptText:uncertain.receiptText+"\nOBS"},context),e=>e.details?.reasonCode==="PRO_CONSECUTIVE_VALUE");
const results=await Promise.all([registerGtoProReceipt.run(uncertain,context),registerCanonicalSimpleTrip.run(asCanonical(uncertain,"qa-trip-third"),context)]);
assert.ok(results.every(r=>r.registered));assert.equal(results[0].tripId,results[1].tripId);
assert.equal((await review.ref.get()).get("status"),"registered");
assert.equal((await db.doc("trabalhos/"+jobId).get()).get("progress"),3);
assert.equal((await db.collection("historico_viagens").where("jobId","==",jobId).get()).size,3);
const repeat={...base,attemptId:"qa-attempt-duplicate",capturedAt:t+360000,amountCents:2243501,receiptText:"VALOR A RECEBER R$ 22.435,01"};
await assert.rejects(registerGtoProReceipt.run(repeat,context),e=>e.details?.reasonCode==="PRO_CONSECUTIVE_VALUE");
const strong=(await db.collection("pro_integrity_reviews").where("driverId","==",uid).get()).docs.find(d=>d.get("strongConflict")===true);
assert.ok(strong);
await assert.rejects(decideProIntegrityReview.run({...decision,reviewId:strong.id},seniorContext),e=>e.code==="failed-precondition");
assert.equal((await db.doc("trabalhos/"+jobId).get()).get("progress"),3);
// Production case: the same route again minutes later, same value and receipt text.
const again={...base,attemptId:"qa-attempt-again",capturedAt:t+420000,proCycleId:"44444444-2222-4333-8444-555555555555",
  proTripStartedAt:t+300000,proElapsedMs:120000,proCaptureDiagnostic:{imageHash:"4".repeat(64)}};
const againAck=await registerGtoProReceipt.run(again,context);
assert.equal(againAck.registered,true);assert.equal(againAck.duplicate,false,"repeated route registers as a new delivery");
assert.equal((await db.doc("trabalhos/"+jobId).get()).get("progress"),4);
// The same result screen captured again 10 s later returns the confirmed trip.
const dupe={...again,attemptId:"qa-attempt-again-dup",capturedAt:t+430000,proCycleId:"55555555-2222-4333-8444-555555555555",
  proTripStartedAt:t+425000,proElapsedMs:5000,proCaptureDiagnostic:{imageHash:"5".repeat(64)}};
const dupeAck=await registerGtoProReceipt.run(dupe,context);
assert.deepEqual([dupeAck.registered,dupeAck.duplicate,dupeAck.duplicateCapture,dupeAck.tripId],[true,true,true,againAck.tripId]);
assert.equal((await registerGtoProReceipt.run(dupe,context)).tripId,againAck.tripId,"merged attempt replays");
assert.equal((await db.doc("trabalhos/"+jobId).get()).get("progress"),4,"a merged capture is never counted twice");
assert.equal((await db.collection("historico_viagens").where("jobId","==",jobId).get()).size,4);
assert.equal((await db.collection("pro_integrity_reviews").where("driverId","==",uid).get()).size,2,"no review for repeated routes or merged captures");
console.log("PRO_INTEGRITY_EMULATOR_PASS: both writers, equal-value distinct capture, legacy recovery, scoped senior approval, concurrent replay, exact duplicate rejection, repeated route accepted, re-capture merged");
await db.terminate();
