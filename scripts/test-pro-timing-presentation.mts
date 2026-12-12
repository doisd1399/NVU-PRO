import assert from "node:assert/strict";
import { actionableProTimingFlags, hasActionableProTimingReview } from "../src/lib/proTimingReview";

assert.equal(hasActionableProTimingReview({reviewStatus:"reported",flags:[]}),false);
assert.equal(hasActionableProTimingReview({reviewStatus:"review",flags:["CAPTURE_DURING_REPORTED_CYCLE"]}),false);
assert.equal(hasActionableProTimingReview({reviewStatus:"review",flags:["SHORT_REPORTED_DURATION"]}),false);
assert.equal(hasActionableProTimingReview({reviewStatus:"review",flags:["START_NOT_RECORDED","DELAYED_SYNC"]}),false);
assert.equal(hasActionableProTimingReview({reviewStatus:"review",flags:["CAPTURES_UNDER_ONE_MINUTE"]}),true);
assert.equal(hasActionableProTimingReview({reviewStatus:"review",flags:["CAPTURE_DURING_REPORTED_CYCLE","REPEATED_OCR_NEARBY"]}),true);
assert.deepEqual(actionableProTimingFlags({flags:["CAPTURE_DURING_REPORTED_CYCLE","REPEATED_OCR_NEARBY","SHORT_REPORTED_DURATION"]}),["REPEATED_OCR_NEARBY"]);
assert.equal(hasActionableProTimingReview({reviewStatus:"review"}),true,"unknown legacy records remain visible");
console.log("PRO_TIMING_REVIEW_PRESENTATION_PASS");
