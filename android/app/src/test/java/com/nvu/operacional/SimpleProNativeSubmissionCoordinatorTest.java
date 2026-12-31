package com.nvu.operacional;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

import org.junit.Test;

/** Regression for first-attempt result validation. */
public class SimpleProNativeSubmissionCoordinatorTest {
    @Test
    public void preservesToeCurrencyAndWholePayout() {
        SimpleProNativeSubmissionCoordinator.Receipt receipt =
            SimpleProNativeSubmissionCoordinator.parseReceipt("toe-3", "RENDA TOTAL: USD 6,547");
        assertNotNull(receipt);
        assertEquals(654700, receipt.amountCents);
        assertEquals("USD", receipt.currency);
    }
    @Test
    public void keepsAValidPayoutWhenCurrencyIsNotExplicit() {
        SimpleProNativeSubmissionCoordinator.Receipt receipt =
            SimpleProNativeSubmissionCoordinator.parseReceipt("toe-3", "RENDA TOTAL: 6,547");
        assertNotNull(receipt);
        assertEquals(654700, receipt.amountCents);
        assertEquals("", receipt.currency);
    }
    @Test
    public void parsesAmountWhenOcrSeparatesLabelButtonsCurrencyAndAmount() {
        SimpleProNativeSubmissionCoordinator.Receipt receipt =
            SimpleProNativeSubmissionCoordinator.parseReceipt(
                "global-truck",
                "Concluido Valor a receber:\nReceber\nDobrar valor (ADS)\nR$\n6.547,00"
            );
        assertNotNull("native parser must recover a valid result without a second user attempt", receipt);
        assertEquals(654700, receipt.amountCents);
    }

    @Test
    public void keepsConfirmedGtoCentsThroughSubmissionAndRejectsHud() {
        String label = "Concluído Valor a receber: ";
        String buttons = "Receber\nDobrar valor (ADS)\n";
        for (String prefix : new String[]{"", buttons}) {
            SimpleProNativeSubmissionCoordinator.Receipt receipt =
                SimpleProNativeSubmissionCoordinator.parseReceipt("global-truck", label + prefix + "R$\n44 710,00");
            assertNotNull(receipt);
            assertEquals(4471000, receipt.amountCents);
            assertEquals("BRL", receipt.currency);
        }
        for (String invalid : new String[]{"FPS 44", "44,00", "R$ 44", "R$ 44,00 km", "Ganhos R$ 44,00"}) {
            assertNull(SimpleProNativeSubmissionCoordinator.parseReceipt("global-truck", label + buttons + invalid));
        }
    }

    @Test
    public void distinguishesLegitimateLowPayoutFromSplitThousandsAtSubmission() {
        String label = "Concluído Valor a receber: R$ ";
        SimpleProNativeSubmissionCoordinator.Receipt low =
            SimpleProNativeSubmissionCoordinator.parseReceipt("global-truck", label + "44,00");
        SimpleProNativeSubmissionCoordinator.Receipt split =
            SimpleProNativeSubmissionCoordinator.parseReceipt("global-truck", label + "44. 710,00");
        assertNotNull(low);
        assertNotNull(split);
        assertEquals(4400, low.amountCents);
        assertEquals(4471000, split.amountCents);
    }

    @Test
    public void acceptsStaticAdsOfferWithoutTreatingItAsDoubledValue() {
        SimpleProNativeSubmissionCoordinator.Receipt receipt =
            SimpleProNativeSubmissionCoordinator.parseReceipt(
                "global-truck",
                "Concluido Valor a receber: R$ 6.547,00 Receber Dobrar valor (ADS)"
            );
        assertNotNull(receipt);
        assertEquals(654700, receipt.amountCents);
    }

    @Test
    public void classifiesFirestoreSdkCodesForQueueDiagnosis() {
        assertEquals("PERMISSION_DENIED", SimpleProNativeSubmissionCoordinator.classifyFirestoreCode("PERMISSION_DENIED"));
        assertEquals("UNAUTHENTICATED", SimpleProNativeSubmissionCoordinator.classifyFirestoreCode("UNAUTHENTICATED"));
        assertEquals("NETWORK_TRANSIENT", SimpleProNativeSubmissionCoordinator.classifyFirestoreCode("UNAVAILABLE"));
        assertEquals("FAILED_PRECONDITION", SimpleProNativeSubmissionCoordinator.classifyFirestoreCode("FAILED_PRECONDITION"));
    }
}
