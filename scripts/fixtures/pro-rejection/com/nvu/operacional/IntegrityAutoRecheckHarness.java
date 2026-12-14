package com.nvu.operacional;
/** Receipts held by the consecutive-value review are re-evaluated automatically,
 * with a bounded schedule, without rewriting the immutable receipt. */
final class IntegrityAutoRecheckHarness {
 static void check(boolean value,String label){if(!value)throw new AssertionError(label);}
 static ProRejectionHarness.Prefs held(ProRejectionHarness.Ctx c,ProRejectionHarness.Prefs index,int owner){
  ProRejectionHarness.Prefs p=GtoRecoveryMultiOwnerHarness.seed(c,index,owner);
  p.data.put("reasonCode","PRO_CONSECUTIVE_VALUE");
  p.data.put("lastQueueErrorCode","GTO_PRO_REGISTRATION_FAILED:FAILED_PRECONDITION:PRO_CONSECUTIVE_VALUE: Captura com possível duplicidade");
  p.data.put("lastQueueError","PRO_CONSECUTIVE_VALUE: Captura com possível duplicidade");
  return p;
 }
 public static void main(String[] args){
  check(ProPendingTripStore.isIntegrityAutoRecheckDue(0,0L,1L),"first re-evaluation is immediate");
  check(!ProPendingTripStore.isIntegrityAutoRecheckDue(1,1_000L,1_000L+29L*60_000L),"second waits 30 minutes");
  check(ProPendingTripStore.isIntegrityAutoRecheckDue(1,1_000L,1_000L+30L*60_000L),"second after 30 minutes");
  check(!ProPendingTripStore.isIntegrityAutoRecheckDue(ProPendingTripStore.INTEGRITY_AUTO_RECHECK_DELAYS_MS.length,0L,Long.MAX_VALUE/2),"bounded schedule");
  ProRejectionHarness.Ctx c=new ProRejectionHarness.Ctx();ProRejectionHarness.Prefs index=new ProRejectionHarness.Prefs();
  ProRejectionHarness.Prefs p=held(c,index,21);
  String receipt=p.getString("receiptText",""),attempt=p.getString("captureAttemptId","");long captured=p.getLong("receiptCapturedAt",0L);
  GtoFirebaseRuntime.user=new com.google.firebase.auth.FirebaseUser("other-user");
  ProPendingTripStore.recoverAutomatically(c,index);
  check("FAILED".equals(p.getString("queueStatus","")),"another account never resubmits the receipt");
  GtoFirebaseRuntime.user=new com.google.firebase.auth.FirebaseUser("synthetic-owner-21");
  int scheduled=ProPendingTripJobService.scheduled;
  ProPendingTripStore.recoverAutomatically(c,index);
  check("WAITING".equals(p.getString("queueStatus","")),"held receipt is queued again automatically");
  check(ProPendingTripJobService.scheduled>scheduled,"automatic re-evaluation is scheduled");
  check(p.getInt("integrityAutoRecheckCount",0)==1,"attempt counted");
  check("PRO_CONSECUTIVE_VALUE".equals(p.getString("previousIntegrityReviewReason","")),"previous verdict kept for diagnosis");
  check(receipt.equals(p.getString("receiptText",""))&&attempt.equals(p.getString("captureAttemptId",""))&&captured==p.getLong("receiptCapturedAt",0L),"receipt, attempt and capture time unchanged");
  // Same verdict again: no loop, waits for the next slot.
  p.data.put("queueStatus","FAILED");p.data.put("outboxState","FAILED");p.data.put("reasonCode","PRO_CONSECUTIVE_VALUE");
  ProPendingTripStore.recoverAutomatically(c,index);
  check("FAILED".equals(p.getString("queueStatus",""))&&p.getInt("integrityAutoRecheckCount",0)==1,"blocked again waits for the next slot");
  p.data.put("integrityAutoRecheckAt",System.currentTimeMillis()-31L*60_000L);
  ProPendingTripStore.recoverAutomatically(c,index);
  check("WAITING".equals(p.getString("queueStatus",""))&&p.getInt("integrityAutoRecheckCount",0)==2,"next slot re-evaluates again");
  p.data.put("queueStatus","FAILED");p.data.put("outboxState","FAILED");p.data.put("reasonCode","PRO_CONSECUTIVE_VALUE");
  p.data.put("integrityAutoRecheckCount",ProPendingTripStore.INTEGRITY_AUTO_RECHECK_DELAYS_MS.length);p.data.put("integrityAutoRecheckAt",0L);
  ProPendingTripStore.recoverAutomatically(c,index);
  check("FAILED".equals(p.getString("queueStatus","")),"schedule exhausted: manual check remains");
  p=held(c,index,22);GtoFirebaseRuntime.user=new com.google.firebase.auth.FirebaseUser("synthetic-owner-22");
  p.data.put("reasonCode","OPERATION_LIMIT_REACHED");
  ProPendingTripStore.recoverAutomatically(c,index);
  check("FAILED".equals(p.getString("queueStatus","")),"other permanent rejections are not resubmitted");
  p=held(c,index,23);GtoFirebaseRuntime.user=new com.google.firebase.auth.FirebaseUser("synthetic-owner-23");
  p.data.put("operationClosed",true);
  ProPendingTripStore.recoverAutomatically(c,index);
  check("FAILED".equals(p.getString("queueStatus","")),"closed operation is not resubmitted");
  System.out.println("INTEGRITY_AUTO_RECHECK_JVM_PASS 15 assertions; owner-only, bounded, immutable receipt");
 }
}
