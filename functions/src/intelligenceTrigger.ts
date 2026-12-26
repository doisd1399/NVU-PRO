import * as admin from "./firebaseAdmin";
import * as functions from "firebase-functions/v1";
import { notifyPlanEnd } from "./operationalQueues";

export const intelligencePlanCompleted = functions
  .region("us-central1")
  .runWith({ failurePolicy: true })
  .firestore.document("trabalhos/{jobId}")
  .onUpdate(async (change) => {
    if (
      change.before.get("status") === "completed" ||
      !change.after.get("intelligenceKind")
    )
      return;
    try {
      await notifyPlanEnd(admin.firestore(), change.after.data());
    } catch (error: any) {
      if (
        !["permission-denied", "failed-precondition", "not-found"].includes(
          error.code,
        )
      )
        throw error;
    }
  });
