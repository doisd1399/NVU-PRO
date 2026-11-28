package com.nvu.operacional;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import org.junit.Test;

public class ProOverlayAuthorizationPolicyTest {
    @Test public void activeProjectionRestoresTemporaryGrantWithoutCachedActivity() {
        assertTrue(ProOverlayAuthorizationPolicy.isAuthorized(null, false, true));
        assertTrue(ProOverlayAuthorizationPolicy.isAuthorized(false, false, true));
    }
    @Test public void endedProjectionCannotLeaveAStalePermission() {
        assertFalse(ProOverlayAuthorizationPolicy.isAuthorized(true, true, false));
    }
    @Test public void persistentGrantSurvivesProjectionEnding() {
        assertTrue(ProOverlayAuthorizationPolicy.isAuthorized(true, false, false));
    }
    @Test public void permissionAbsentNeverAuthorizesTheBubble() {
        assertFalse(ProOverlayAuthorizationPolicy.isAuthorized(null, false, false));
        assertFalse(ProOverlayAuthorizationPolicy.isAuthorized(false, false, false));
    }

    // --- permanent and temporary bubble together -------------------------------------------

    @Test public void readingWithoutASessionIsTheDriversOwnPermission() {
        assertEquals(Boolean.TRUE, ProOverlayAuthorizationPolicy.nextPersistentGrant(null, true, false));
        assertEquals(Boolean.FALSE, ProOverlayAuthorizationPolicy.nextPersistentGrant(Boolean.TRUE, false, false));
    }
    @Test public void readingDuringASessionNeverChangesThePersistentValue() {
        // canDrawOverlays is true here only because the capture lends it: it proves nothing.
        assertNull(ProOverlayAuthorizationPolicy.nextPersistentGrant(null, true, true));
        assertEquals(Boolean.FALSE, ProOverlayAuthorizationPolicy.nextPersistentGrant(Boolean.FALSE, true, true));
        assertEquals(Boolean.TRUE, ProOverlayAuthorizationPolicy.nextPersistentGrant(Boolean.TRUE, true, true));
    }
    @Test public void temporaryBubbleWithoutThePermanentOneEndsWithItsSession() {
        Boolean persistent = ProOverlayAuthorizationPolicy.nextPersistentGrant(Boolean.FALSE, true, true);
        boolean temporary = ProOverlayAuthorizationPolicy.isTemporaryGrant(true, true, persistent);
        assertTrue(temporary);
        assertTrue(ProOverlayAuthorizationPolicy.isAuthorized(true, temporary, true));
        assertFalse(ProOverlayAuthorizationPolicy.isAuthorized(true, temporary, false));
    }
    @Test public void permanentBubbleSurvivesTheEndOfATemporarySession() {
        // The driver already had the permission when the capture started: the grant is not temporary.
        Boolean persistent = ProOverlayAuthorizationPolicy.nextPersistentGrant(null, true, false);
        boolean temporary = ProOverlayAuthorizationPolicy.isTemporaryGrant(true, true, persistent);
        assertFalse(temporary);
        assertTrue(ProOverlayAuthorizationPolicy.isAuthorized(true, temporary, true));
        assertTrue(ProOverlayAuthorizationPolicy.isAuthorized(true, temporary, false));
    }
    @Test public void unknownPersistentValueDuringASessionIsTreatedAsTemporary() {
        assertTrue(ProOverlayAuthorizationPolicy.isTemporaryGrant(true, true, null));
    }
    @Test public void noGrantIsNeverTemporary() {
        assertFalse(ProOverlayAuthorizationPolicy.isTemporaryGrant(false, true, null));
        assertFalse(ProOverlayAuthorizationPolicy.isTemporaryGrant(false, false, Boolean.FALSE));
    }
    @Test public void readingAfterTheSessionEndedRestoresTheTruth() {
        // Session over, permission really off: the stale temporary reading is replaced by false.
        Boolean persistent = ProOverlayAuthorizationPolicy.nextPersistentGrant(Boolean.FALSE, false, false);
        assertFalse(ProOverlayAuthorizationPolicy.isAuthorized(false, false, false));
        assertFalse(ProOverlayAuthorizationPolicy.isPersistentGrant(persistent));
    }
    @Test public void statusReportsOnlyTheRealPermission() {
        assertTrue(ProOverlayAuthorizationPolicy.isPersistentGrant(Boolean.TRUE));
        assertFalse(ProOverlayAuthorizationPolicy.isPersistentGrant(Boolean.FALSE));
        assertFalse(ProOverlayAuthorizationPolicy.isPersistentGrant(null));
    }
}

