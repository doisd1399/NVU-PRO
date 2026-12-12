import * as admin from "./firebaseAdmin";
import * as functions from "firebase-functions/v1";
import { CALLABLE_REGIONS } from "./callableRegions";
import { requireActiveSenior } from "./seniorAccountCommands";

const db = admin.firestore();
const reviews = () => db.collection("pro_integrity_reviews");
const idPattern = /^[a-f0-9]{64}$/;
const fail = (code:functions.https.FunctionsErrorCode,message:string):never => {throw new functions.https.HttpsError(code,message);};
const safeText=(v:unknown,max=180)=>typeof v==="string"?v.slice(0,max):"";
function view(id:string,d:FirebaseFirestore.DocumentData) {
  const e=d.captureEvidence || {}, a=d.adjacentEvidence || {};
  return {id,status:safeText(d.status),driverId:safeText(d.driverId),companyId:safeText(d.companyId),jobId:safeText(d.jobId),
    simulator:safeText(d.simulator),currency:safeText(d.currency,10),amountCents:Number(d.amountCents)||0,
    origin:safeText(d.origin),destination:safeText(d.destination),capturedAt:Number(d.capturedAt)||0,
    receivedAt:Number(d.receivedAt)||0,adjacentTripId:safeText(d.adjacentTripId),
    adjacentCapturedAt:Number(d.adjacentCapturedAt)||0,adjacentOrigin:safeText(a.origin),
    adjacentDestination:safeText(a.destination),bound:typeof d.fingerprint==="string" && idPattern.test(d.fingerprint),
    strongConflict:d.strongConflict===true,
    distinctImages:Boolean(e.imageHash && a.imageHash && e.imageHash!==a.imageHash),
    separateCycles:Boolean(e.cycleId && a.cycleId && e.cycleId!==a.cycleId),
    decisionReason:safeText(d.decisionReason,500),registeredTripId:safeText(d.registeredTripId)};
}
export const listProIntegrityReviews=functions.region(...CALLABLE_REGIONS).https.onCall(async(raw,context)=>{
  await requireActiveSenior(context);
  const status=String(raw?.status || "pending_review");
  if(!["pending_review","approved","rejected","registered"].includes(status))return fail("invalid-argument","Estado inválido.");
  const cursor=String(raw?.cursor || "");
  if(cursor && !idPattern.test(cursor))return fail("invalid-argument","Cursor inválido.");
  let query=reviews().where("status","==",status).orderBy(admin.firestore.FieldPath.documentId()).limit(51);
  if(cursor)query=query.startAfter(cursor);
  const snapshot=await query.get(), page=snapshot.docs.slice(0,50);
  return {reviews:page.map(d=>view(d.id,d.data())),nextCursor:snapshot.docs.length>50?page[page.length-1].id:null};
});
/** No creation of trips or money here. Approval authorizes one exact sealed
 * attempt; the ordinary registration transaction still validates all scope,
 * history, evidence, slots and idempotency and consumes the approval atomically. */
export const decideProIntegrityReview=functions.region(...CALLABLE_REGIONS).https.onCall(async(raw,context)=>{
  const actor=await requireActiveSenior(context);
  const id=String(raw?.reviewId || ""),decision=String(raw?.decision || "");
  const reason=typeof raw?.reason==="string"?raw.reason.trim():"";
  if(!idPattern.test(id) || !["approved","rejected"].includes(decision) || reason.length<10 || reason.length>500 ||
    raw?.confirmation!==(decision==="approved"?"CONFIRMO VIAGEM DISTINTA":"CONFIRMO DUPLICIDADE"))
    return fail("invalid-argument","Informe motivo e confirmação explícita.");
  const ref=reviews().doc(id);
  return db.runTransaction(async tx=>{
    const snap=await tx.get(ref),d=snap.data();
    if(!d)return fail("not-found","Revisão não encontrada.");
    if(d.status===decision)return {success:true,status:decision,duplicate:true};
    if(d.status!=="pending_review")return fail("failed-precondition","Revisão já decidida; atualize a lista.");
    if(decision==="approved" && (!idPattern.test(String(d.fingerprint || "")) || d.strongConflict===true))
      return fail("failed-precondition","A captura ainda precisa ser vinculada pelo reenvio original, ou tem evidência de duplicidade exata.");
    if(d.driverId===actor.uid)return fail("permission-denied","Não é permitido decidir a própria viagem.");
    tx.update(ref,{status:decision,decisionReason:reason,decidedBy:actor.uid,decidedAt:admin.firestore.FieldValue.serverTimestamp()});
    return {success:true,status:decision,duplicate:false};
  });
});
