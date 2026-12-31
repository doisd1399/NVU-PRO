package com.nvu.operacional;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

import org.junit.Test;

/** Regression tests for multi-frame/full-frame + modal-crop OCR consensus. */
public class GtoResultOcrConsensusPolicyTest {

    @Test
    public void gtoDoesNotTruncateThousandsOrAcceptHudNumbers() {
        for (String token : new String[]{"44 710,00", "44. 710,00", "44 .710, 00", "44,710.00"}) {
            String row = "Valor a receber: R$ " + token;
            assertEquals(Long.valueOf(4471000L), GtoResultOcrConsensusPolicy.findConsensusAmount(
                "global-truck", "Concluído\n" + row, row));
            assertEquals("R$ 44.710,00", GtoResultOcrConsensusPolicy.gtoResultValue(row));
        }
        for (String token : new String[]{"Receber FPS 44", "44%", "44 km", "R$ 44.", "44.7O0,00", "44,00 KM", "44,00%", "Ganhos R$ 44,00"}) {
            String row = "Concluído Valor a receber: " + token;
            assertNull(GtoResultOcrConsensusPolicy.extractAmountCents("global-truck", row));
            assertEquals("", GtoResultOcrConsensusPolicy.gtoResultValue(row));
        }
        assertEquals(Long.valueOf(4400L), GtoResultOcrConsensusPolicy.extractAmountCents("global-truck", "Valor a receber: R$ 44,00"));
        assertEquals(Long.valueOf(4471000L), GtoResultOcrConsensusPolicy.extractAmountCents("global-truck", "Você recebeu R$ 44 710,00"));
        String a = "Valor a receber R$ 44,00", b = "Valor a receber R$ 44.710,00";
        assertNull(GtoResultOcrConsensusPolicy.findFastPathAmountPair("global-truck", a, b, a, b));
        assertNull(GtoResultOcrConsensusPolicy.extractAmountCents("global-truck", a + "\n" + b));
    }

    @Test
    public void preservesCurrenciesNextToTheSimulatorEarningsField() {
        assertEquals("BRL", GtoResultOcrConsensusPolicy.extractCurrency("global-truck", "Concluído Valor a receber: R$ 4.099,00"));
        assertEquals("BRL", GtoResultOcrConsensusPolicy.extractCurrency("global-truck", "Valor a receber: R$ 100,00 Bônus Video ADS: 0"));
        assertEquals("EUR", GtoResultOcrConsensusPolicy.extractCurrency("global-truck", "Concluído Valor a receber: € 4,099.00"));
        assertEquals("USD", GtoResultOcrConsensusPolicy.extractCurrency("toe-3", "Renda total: USD 6,547"));
        assertEquals("", GtoResultOcrConsensusPolicy.extractCurrency("toe-3", "Renda total: $ 6,547"));
        assertEquals("", GtoResultOcrConsensusPolicy.extractCurrency("toe-3", "Renda total: 6.547,00"));
        assertEquals("", GtoResultOcrConsensusPolicy.extractCurrency("toe-3", "Renda total: R$ 6.547,00 EUR 6.547,00"));
    }

    @Test
    public void handlesWholeAmountsAndRejectsMalformedGrouping() {
        assertEquals(Long.valueOf(654700), GtoResultOcrConsensusPolicy.parseAmountCents("6,547"));
        assertEquals(Long.valueOf(1061400), GtoResultOcrConsensusPolicy.parseAmountCents("10614"));
        assertEquals(Long.valueOf(3051500), GtoResultOcrConsensusPolicy.parseAmountCents("30.515,00"));
        assertEquals(null, GtoResultOcrConsensusPolicy.parseAmountCents("12.34,56"));
        assertEquals(null, GtoResultOcrConsensusPolicy.parseAmountCents("-1,00"));
        assertEquals(null, GtoResultOcrConsensusPolicy.parseAmountCents("9223372036854775807"));
    }

    @Test
    public void acceptsReportedGtoResultWhenOcrIsFragmented() {
        String firstFrame = "Concluído\nValor a receber:";
        String secondFrame = "R$\n6.547,00\nReceber\nDobrar valor (ADS)";
        String merged = GtoResultOcrConsensusPolicy.mergeEvidence(firstFrame, secondFrame);

        assertTrue(GtoResultOcrConsensusPolicy.isSemanticallyComplete("global-truck", merged));
    }

    @Test
    public void acceptsTheExactGtoCompletionLayoutWithAdsButtonVisible() {
        String screenshotText = "Concluído\nValor a receber: R$ 33.257,00\nReceber\nDobrar valor (ADS)";
        assertTrue(GtoResultOcrConsensusPolicy.isSemanticallyComplete("global-truck", screenshotText));
        assertEquals(Long.valueOf(3325700L),
            GtoResultOcrConsensusPolicy.extractAmountCents("global-truck", screenshotText));
        assertEquals("R$ 33.257,00", GtoMoneyValue.canonical("33.257,00"));
    }

    @Test
    public void doesNotAcceptTitleWithoutAmount() {
        String text = "Concluído\nValor a receber:\nReceber\nDobrar valor (ADS)";
        assertFalse(GtoResultOcrConsensusPolicy.isSemanticallyComplete("global-truck", text));
    }

    @Test
    public void mergesDuplicateEvidenceWithoutGrowingForever() {
        String merged = GtoResultOcrConsensusPolicy.mergeEvidence(
            "Concluído\nValor a receber: R$ 6.547,00",
            "Concluído\nValor a receber: R$ 6.547,00"
        );
        assertEquals(2, merged.split("\\n", -1).length);
        assertTrue(merged.contains("Concluído"));
        assertTrue(merged.contains("6.547,00"));
    }
    @Test
    public void rejectsSingleRegionAmountAsInsufficientConsensus() {
        assertEquals(null, GtoResultOcrConsensusPolicy.findConsensusAmount(
            "global-truck",
            "Concluído Valor a receber: R$ 2.125.400,00",
            "Concluído Receber Dobrar valor (ADS)",
            "FPS 36 120 km/h"
        ));
    }

    @Test
    public void acceptsOnlyWhenTwoIndependentRegionsAgree() {
        assertEquals(Long.valueOf(777500L), GtoResultOcrConsensusPolicy.findConsensusAmount(
            "global-truck",
            "Concluído Valor a receber: R$ 7.775,00",
            "Valor a receber 7.775,00 Receber",
            "Dobrar valor ADS"
        ));
    }

    @Test
    public void parsesBrazilianThousandsAndDecimalSeparatorsWithout100xInflation() {
        assertEquals(Long.valueOf(1616600L), GtoResultOcrConsensusPolicy.extractAmountCents(
            "global-truck",
            "Concluído Valor a receber: R$ 16.166,00 Receber"
        ));
    }

    @Test
    public void keepsFiveDigitPayoutAs16166ReaisNot1616600Reais() {
        assertEquals("R$ 16.166,00", GtoMoneyValue.canonical("16.166,00"));
    }

    @Test
    public void acceptsSubHundredGtoPayoutWhenTwoRegionsAgree() {
        assertEquals(Long.valueOf(9990L), GtoResultOcrConsensusPolicy.findConsensusAmount(
            "global-truck",
            "Concluído Valor a receber: R$ 99,90",
            "Valor a receber 99,90 Receber",
            "Dobrar valor ADS"
        ));
    }


    // --- TOE 3 (resultado em €): relato "Não foi possível confirmar o valor do recebimento" ---
    // Tela: Distância 205 Km, Tempo 2 h 50 m, Combustível 168 l, Pena de dano - € 202, Penalidade de tempo -, Renda total € 3.503.
    private static final String TOE3_ROWS =
        "Resultados Distância acionada 205 Km Pena de dano - € 202 Tempo gasto 2 h 50 m Penalidade de tempo - "
        + "Combustível 168 l Renda total € 3.503 Continuar Remover Penalidades Bônus De 20%";
    private static final String TOE3_COLUMNS =
        "Distância acionada Tempo gasto Combustível 205 Km 2 h 50 m 168 l Pena de dano Penalidade de tempo Renda total "
        + "- € 202 - € 3.503 Continuar Remover Penalidades Bônus De 20%";

    @Test
    public void toe3PayoutIsTheRendaTotalRowWhateverTheOcrBlockOrder() {
        assertEquals(Long.valueOf(350300), GtoResultOcrConsensusPolicy.extractAmountCents("toe-3", TOE3_ROWS));
        // Agrupado por coluna: antes lia a Pena de dano (€ 202 -> 20200 centavos) como se fosse o ganho.
        assertEquals(Long.valueOf(350300), GtoResultOcrConsensusPolicy.extractAmountCents("toe-3", TOE3_COLUMNS));
        assertEquals(Long.valueOf(350300), GtoResultOcrConsensusPolicy.extractAmountCents("toe-3", "Renda total € 3.503"));
        assertEquals(Long.valueOf(350300), GtoResultOcrConsensusPolicy.extractAmountCents("toe-3", "RENDA TOTAL: EUR 3.503"));
        assertEquals(Long.valueOf(20200), GtoResultOcrConsensusPolicy.extractAmountCents("toe-3", "Renda total € 202"));
        assertEquals(Long.valueOf(415673), GtoResultOcrConsensusPolicy.extractAmountCents("toe-3", "Renda total: € 4.156,73 Distância: 2621 km"));
    }

    @Test
    public void toe3NeverTurnsAPercentageOrAnotherGridValueIntoThePayout() {
        // Rótulo lido, valor não lido: antes o "20%" do botão de bônus virava 20,00.
        assertEquals(null, GtoResultOcrConsensusPolicy.extractAmountCents("toe-3",
            "Pena de dano Penalidade de tempo Renda total Continuar Remover Penalidades Bônus De 20%"));
        assertEquals(null, GtoResultOcrConsensusPolicy.extractAmountCents("toe-3", "Renda total 168 l 205 Km 2 h 50 m"));
        assertEquals(null, GtoResultOcrConsensusPolicy.extractAmountCents("toe-3", "Pena de dano - € 202"));
        // Com o € perdido pelo OCR, o último número da área vale (a Pena de dano vem antes).
        assertEquals(Long.valueOf(350300), GtoResultOcrConsensusPolicy.extractAmountCents("toe-3",
            "Pena de dano Penalidade de tempo Renda total - 202 - 3.503 Continuar"));
    }

    // Tela real do GTO com "Bônus Video ADS: 0": o OCR devolveu os rótulos num bloco e os valores em outro.
    private static final String GTO_COLUMNS_NO_BONUS =
        "Resultados\nTotal: EXP:\nGanhos da Viagem:\nDanos a Carga:\nEstacionamento Correto:\nBônus Video ADS:\n"
        + "$ 46802,29 4680\n0% -0\n50\n0 0\n$ 46802,29 4730";

    @Test
    public void bonusZeroInColumnLayoutIsNotMistakenForTheTripEarnings() {
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(GTO_COLUMNS_NO_BONUS));
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(GTO_COLUMNS_NO_BONUS.replace("46802,29", "46.802,29")));
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(
            "Resultados\nGanhos da Viagem: $ 46802,29 4680\nDanos a Carga: 0% -0\nEstacionamento Correto: 50\nBônus Video ADS: 0 0\n$ 46802,29 4730"));
        // O corte do recorte termina no rótulo e outra leitura traz só o valor.
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Ganhos da Viagem:\nDanos a Carga:\nBônus Video ADS:\n$ 46802,29"));
        assertEquals(Long.valueOf(4680229), GtoResultOcrConsensusPolicy.extractAmountCents("gto", GTO_COLUMNS_NO_BONUS));
    }

    @Test
    public void realBonusAndDoubledValueAreStillRefusedInBothLayouts() {
        // Colunas: o total passa do ganho.
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(
            "Ganhos da Viagem:\nDanos a Carga:\nEstacionamento Correto:\nBônus Video ADS:\n$ 46802,29 4680\n0% -0\n50\n$ 4680,23 468\n$ 51482,52 5198"));
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(
            "Ganhos da Viagem:\nBônus Video ADS:\n$ 46802,29 4680\n$ 46802,29 4680\n$ 93604,58 9360"));
        // Linha: o bônus impresso na própria linha nunca é descontado, nem quando o total não foi lido.
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Ganhos da Viagem: $ 46802,29\nBônus Video ADS: $ 4680,23 468\n$ 51482,52"));
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Ganhos da Viagem: $ 46802,29\nBônus Video ADS: $ 46802,29"));
        // Sem poder comparar com o ganho, mantém o bloqueio.
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Bônus Video ADS:\n$ 46802,29"));
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Resultados Ganhos da Viagem: $ 100,00 Anúncio assistido"));
    }

    // Tela real do GTO (print do motorista): Ganhos $ 8806,33 / EXP 880, Danos 0% -0, Estacionamento 50, Bônus Video ADS 0 0, total $ 8806,33 / 930.
    private static final String GTO_LABELS = "Resultados\nTotal: EXP:\nGanhos da Viagem:\nDanos a Carga:\nEstacionamento Correto:\nBônus Video ADS:\n";

    @Test
    public void expColumnReadAfterTheBonusLabelIsNotABonus() {
        // O OCR leu a coluna de EXP (880, -0, 50, 0, 930) antes da coluna de valores: 880 é XP, não dinheiro.
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(GTO_LABELS + "880\n-0\n50\n0\n930\n$ 8806,33\n0%\n0\n$ 8806,33"));
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(GTO_LABELS + "930"));
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(GTO_LABELS + "$ 8806,33 880\n0% -0\n50\n0 0\n$ 8806,33 930"));
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(
            "Resultados\nGanhos da Viagem: $ 8806,33 880\nDanos a Carga: 0% -0\nEstacionamento Correto: 50\nBônus Video ADS: 0 0\n$ 8806,33 930"));
        // O "0" do bônus lido como "8" continua sendo um inteiro sem sinal nem centavos.
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Ganhos da Viagem: $ 8806,33 880\nBônus Video ADS: 8 0\n$ 8806,33 930"));
    }

    @Test
    public void cashShownByTheSimulatorHudBeforeTheResultIsNotATotal() {
        // Leitura da tela inteira: o HUD (dinheiro do jogador) vem antes do modal e é bem maior que o ganho.
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(
            "$ 129870,00\nResultados\nGanhos da Viagem:\nDanos a Carga:\nBônus Video ADS:\n$ 8806,33 880\n0% -0\n50\n0 0\n$ 8806,33 930"));
        // O total maior que o ganho, abaixo do rótulo, continua provando o bônus.
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(
            "$ 129870,00\nGanhos da Viagem:\nBônus Video ADS:\n$ 8806,33 880\n$ 880,63 88\n$ 9686,96 968"));
    }

    @Test
    public void aBonusPaidInMoneyIsStillRefusedWithTheSameScreenLayout() {
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Ganhos da Viagem: $ 8806,33 880\nBônus Video ADS: $ 880,63 88\n$ 9686,96 968"));
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(GTO_LABELS + "$ 880,63 88\n$ 9686,96 968"));
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Ganhos da Viagem: $ 8806,33\nBônus Video ADS: 880,63"));
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Ganhos da Viagem: 8806,33\nBônus Video ADS: US$ 880"));
    }

    @Test
    public void eachOcrReadIsJudgedOnItsOwnNeverAcrossMergedReads() {
        // Uma leitura termina no rótulo e a próxima começa por um número que não tem relação com ele.
        java.util.List<String> reads = java.util.Arrays.asList(
            "Ganhos da Viagem: $ 8806,33\nBônus Video ADS:",
            "$ 4,50\n$ 8806,33 880");
        assertEquals(null, GtoResultOcrConsensusPolicy.rewardedBonusEvidence(reads));
        // Já o mesmo bônus pago, dentro de UMA leitura, bloqueia e diz o que leu.
        java.util.List<String> paid = java.util.Arrays.asList(
            "Ganhos da Viagem: $ 8806,33 880\nBônus Video ADS: 0 0",
            "Ganhos da Viagem: $ 8806,33 880\nBônus Video ADS: $ 880,63 88\n$ 9686,96 968");
        assertEquals("valor de bônus lido: 880,63", GtoResultOcrConsensusPolicy.rewardedBonusEvidence(paid));
        assertEquals(null, GtoResultOcrConsensusPolicy.rewardedBonusEvidence((java.util.List<String>) null));
        assertEquals(null, GtoResultOcrConsensusPolicy.rewardedBonusEvidence(java.util.Collections.<String>emptyList()));
    }

    // Tela real do WTDS (print do motorista): Ganhos $ 4074,46 / EXP 407, Danos 0% -0, Estacionamento 50, Bônus Video ADS 0 0, total $ 4074,46 / 457.
    private static final String WTDS_LABELS = "Resultados\nTotal: EXP:\nGanhos da Viagem:\nDanos a Carga:\nEstacionamento Correto:\nBônus VIdeo ADS:\n";

    @Test
    public void wtdsResultWithBonusZeroIsAcceptedInEveryReadingOrder() {
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(WTDS_LABELS + "$ 4074,46 407\n0% -0\n50\n0 0\n$ 4074,46 457"));
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(WTDS_LABELS + "407\n-0\n50\n0\n457\n$ 4074,46\n0%\n0\n$ 4074,46"));
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(
            "Resultados\nGanhos da Viagem: $ 4074,46 407\nDanos a Carga: 0% -0\nEstacionamento Correto: 50\nBônus VIdeo ADS: 0 0\n$ 4074,46 457"));
        assertEquals(null, GtoResultOcrConsensusPolicy.rewardedBonusEvidence(java.util.Arrays.asList(
            WTDS_LABELS + "$ 4074,46 407\n0% -0\n50\n0 0\n$ 4074,46 457", "$ 4074,46 457", "Ganhos da Viagem: $ 4074,46 407\nBônus VIdeo ADS: 0 0")));
    }

    @Test
    public void aDigitMisreadInOneCropDoesNotRefuseATripThatAnotherReadShowsWithoutBonus() {
        // O total saiu "4874,46" só em uma leitura (7 lido como 8): na ordem de colunas o primeiro valor depois do rótulo parece um bônus.
        String misread = WTDS_LABELS + "$ 4074,46 407\n0% -0\n50\n0 0\n$ 4874,46 457";
        String good = "Ganhos da Viagem: $ 4074,46 407\nBônus VIdeo ADS: 0 0\n$ 4074,46 457";
        assertEquals(null, GtoResultOcrConsensusPolicy.rewardedBonusEvidence(java.util.Arrays.asList(misread, good)));
        assertEquals(null, GtoResultOcrConsensusPolicy.rewardedBonusEvidence(java.util.Arrays.asList(good, misread, good)));
        // O ganho lido errado ("1074,46") em uma leitura e certo na outra.
        String misreadEarnings = WTDS_LABELS + "$ 1074,46 407\n0% -0\n50\n0 0\n$ 4074,46 457";
        assertEquals(null, GtoResultOcrConsensusPolicy.rewardedBonusEvidence(java.util.Arrays.asList(misreadEarnings, good)));
    }

    @Test
    public void aColumnGuessIsStillRefusedWhenNoOtherReadContradictsItOrAllReadsAgree() {
        String withBonus = "Ganhos da Viagem:\nDanos a Carga:\nEstacionamento Correto:\nBônus Video ADS:\n$ 46802,29 4680\n0% -0\n50\n$ 4680,23 468\n$ 51482,52 5198";
        // Uma leitura só, ou várias leituras iguais: ninguém contradiz, bloqueia.
        assertTrue(GtoResultOcrConsensusPolicy.rewardedBonusEvidence(java.util.Arrays.asList(withBonus)) != null);
        assertTrue(GtoResultOcrConsensusPolicy.rewardedBonusEvidence(java.util.Arrays.asList(withBonus, withBonus)) != null);
        // Uma leitura sem rótulo de bônus legível não conta como contradição.
        assertTrue(GtoResultOcrConsensusPolicy.rewardedBonusEvidence(java.util.Arrays.asList(withBonus, "$ 51482,52 5198", "Ganhos da Viagem:\nBônus Video ADS:")) != null);
    }

    @Test
    public void moneyOnTheBonusRowOrAdWordingIsRefusedEvenIfOtherReadsLookClean() {
        String clean = "Ganhos da Viagem: $ 8806,33 880\nBônus Video ADS: 0 0\n$ 8806,33 930";
        assertEquals("valor de bônus lido: 880,63", GtoResultOcrConsensusPolicy.rewardedBonusEvidence(java.util.Arrays.asList(
            clean, clean, "Ganhos da Viagem: $ 8806,33 880\nBônus Video ADS: $ 880,63 88\n$ 9686,96 968")));
        assertEquals("texto de anúncio concluído", GtoResultOcrConsensusPolicy.rewardedBonusEvidence(java.util.Arrays.asList(clean, clean, "Anúncio assistido")));
    }

    @Test
    public void adWordingIsJudgedPerLineNotAcrossTheWholeScreen() {
        // "Bônus" é rótulo fixo da tela: não pode se juntar a um "recebido" solto em outro canto.
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Ganhos da Viagem: $ 8806,33\nBônus Video ADS: 0 0\nEntrega recebida pela empresa"));
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Ganhos da Viagem: $ 8806,33\nBônus recebido"));
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Ganhos da Viagem: $ 8806,33\nAnúncio\nassistido"));
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus("Ganhos da Viagem: $ 8806,33 Valor dobrado"));
    }

    @Test
    public void toe3RewardedBonusLayoutKeepsTheBaseAmountAndStillBlocksTheTrip() {
        String withBonus = "Resultados Renda total: € 2.621 Bônus Video ADS: € 524,20 Total: € 3.145,20";
        assertEquals(Long.valueOf(262100), GtoResultOcrConsensusPolicy.extractAmountCents("toe-3", withBonus));
        assertTrue(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(withBonus));
        // O botão "Bônus De 20%" sem valor pago não é evidência de bônus consumido.
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(TOE3_ROWS));
        assertFalse(GtoResultOcrConsensusPolicy.hasConfirmedRewardedBonus(TOE3_COLUMNS));
    }

    @Test
    public void toe3ConsensusAgreesAcrossDifferentlyGroupedReads() {
        // Modal agrupado por coluna + recorte do valor por linha: os dois votam no mesmo ganho.
        assertEquals(Long.valueOf(350300), GtoResultOcrConsensusPolicy.findConsensusAmount("toe-3", TOE3_COLUMNS, "Penalidade de tempo - Renda total € 3.503"));
        assertEquals(Long.valueOf(350300), GtoResultOcrConsensusPolicy.findFastPathAmountPair("toe-3",
            "Renda total € 3.503", "Renda total € 3.503", TOE3_COLUMNS, TOE3_ROWS));
        assertEquals("EUR", GtoResultOcrConsensusPolicy.extractCurrency("toe-3", TOE3_ROWS));
        assertTrue(GtoResultOcrConsensusPolicy.isSemanticallyComplete("toe-3", TOE3_COLUMNS));
    }

    @Test
    public void toe3RegionsCoverTheRendaTotalRowAndTheValueCellOfTheReportedScreen() {
        // Captura reportada: 2712x1220. Linha "Renda total" x 0.520-0.680 / y 0.618-0.660; célula branca x 0.600-0.678.
        float[] row = GtoResultOcrConsensusPolicy.amountRegion("toe-3", 2712, 1220);
        float[] cell = GtoResultOcrConsensusPolicy.amountAltRegion("toe-3", 2712, 1220);
        assertTrue(row[0] <= 0.52f && row[0] + row[2] >= 0.68f);
        assertTrue(row[1] <= 0.618f && row[1] + row[3] >= 0.660f);
        assertTrue(cell[0] <= 0.600f && cell[0] + cell[2] >= 0.678f);
        assertTrue(cell[1] <= 0.618f && cell[1] + cell[3] >= 0.660f);
        // O recorte da célula não alcança o rótulo (só o valor).
        assertTrue(cell[0] > 0.56f);
        // Telas mais estreitas (16:9) e mais largas (21:9) mantêm a célula dentro do recorte.
        for (int[] size : new int[][]{{1920, 1080}, {2520, 1080}, {2400, 1080}}) {
            float aspect = size[0] / (float) size[1];
            float vw = aspect > 20f / 9f ? (20f / 9f) / aspect : 1f, vx = (1f - vw) / 2f;
            float vh = aspect < 20f / 9f ? aspect / (20f / 9f) : 1f, vy = (1f - vh) / 2f;
            float[] c = GtoResultOcrConsensusPolicy.amountAltRegion("toe-3", size[0], size[1]);
            float cellLeft = vx + vw * 0.600f, cellRight = vx + vw * 0.678f, cellTop = vy + vh * 0.618f, cellBottom = vy + vh * 0.660f;
            assertTrue(size[0] + "x" + size[1], c[0] <= cellLeft && c[0] + c[2] >= cellRight && c[1] <= cellTop && c[1] + c[3] >= cellBottom);
        }
        // Os demais simuladores ficam exatamente como estavam (termina em 61% da altura).
        for (String key : new String[]{"global-truck", "wtds", "wbds", ""}) {
            float[] other = GtoResultOcrConsensusPolicy.amountRegion(key, 2712, 1220);
            assertEquals(0.28f, other[0], 0.0001f);
            assertEquals(0.27f, other[1], 0.0001f);
            assertEquals(0.44f, other[2], 0.0001f);
            assertEquals(0.34f, other[3], 0.0001f);
            float[] alt = GtoResultOcrConsensusPolicy.amountAltRegion(key, 2712, 1220);
            assertEquals(other[0], alt[0], 0.0001f);
            assertEquals(other[3], alt[3], 0.0001f);
        }
    }

    @Test
    public void toe3ValueCellReadAcceptsOnlyASingleAmount() {
        assertEquals(Long.valueOf(393400), GtoResultOcrConsensusPolicy.extractToe3CellAmountCents("€ 3.934"));
        assertEquals(Long.valueOf(393400), GtoResultOcrConsensusPolicy.extractToe3CellAmountCents("€3.934"));
        assertEquals(Long.valueOf(393400), GtoResultOcrConsensusPolicy.extractToe3CellAmountCents("3.934"));
        assertEquals(Long.valueOf(415673), GtoResultOcrConsensusPolicy.extractToe3CellAmountCents("€ 4.156,73"));
        assertEquals(null, GtoResultOcrConsensusPolicy.extractToe3CellAmountCents("- € 214 € 3.934"));
        assertEquals(null, GtoResultOcrConsensusPolicy.extractToe3CellAmountCents(""));
        assertEquals(null, GtoResultOcrConsensusPolicy.extractToe3CellAmountCents("tal"));
        assertEquals(null, GtoResultOcrConsensusPolicy.extractToe3CellAmountCents("0"));
    }

    @Test
    public void toe3ResultScreenIsRecognisedEvenWhenTheRendaTotalLabelIsMisread() {
        assertTrue(GtoResultOcrConsensusPolicy.isToe3ResultScreen("Renda total € 3.934"));
        assertTrue(GtoResultOcrConsensusPolicy.isToe3ResultScreen("Rendatotal"));
        assertTrue(GtoResultOcrConsensusPolicy.isToe3ResultScreen("Distância acionada 224 Km Pena de dano - € 214 Continuar Remover Penalidades"));
        assertTrue(GtoResultOcrConsensusPolicy.isToe3ResultScreen("Combustível 339 l Continuar"));
        // Uma palavra solta (ou uma tela qualquer com valor em €) não basta.
        assertFalse(GtoResultOcrConsensusPolicy.isToe3ResultScreen("Continuar"));
        assertFalse(GtoResultOcrConsensusPolicy.isToe3ResultScreen("€ 3.934"));
        assertFalse(GtoResultOcrConsensusPolicy.isToe3ResultScreen(""));
    }

    @Test
    public void toe3PayoutNeedsTwoIndependentSources() {
        // Linha + célula são os mesmos pixels: sozinhas NÃO bastam (um 6 lido como 8 se repetiria nas duas).
        assertEquals(null, GtoResultOcrConsensusPolicy.findToe3Amount("Renda total € 3.934", "€ 3.934", "", "", null));
        // Célula + modal (regiões independentes).
        assertEquals(Long.valueOf(393400), GtoResultOcrConsensusPolicy.findToe3Amount("", "€ 3.934", "Renda total € 3.934 Continuar", "", null));
        // Linha + tela inteira.
        assertEquals(Long.valueOf(393400), GtoResultOcrConsensusPolicy.findToe3Amount("Renda total € 3.934", "", "", "Renda total € 3.934", null));
        // Modal + tela inteira, sem os recortes dedicados.
        assertEquals(Long.valueOf(393400), GtoResultOcrConsensusPolicy.findToe3Amount("", "", "Renda total € 3.934", "Renda total € 3.934", null));
        // Mesmo valor lido no quadro anterior (tela estática, nova tentativa): vale.
        assertEquals(Long.valueOf(393400), GtoResultOcrConsensusPolicy.findToe3Amount("", "€ 3.934", "", "", Long.valueOf(393400)));
        assertEquals(Long.valueOf(393400), GtoResultOcrConsensusPolicy.findToe3Amount("Renda total € 3.934", "€ 3.934", "", "", Long.valueOf(393400)));
        // Leitura única no primeiro quadro não basta.
        assertEquals(null, GtoResultOcrConsensusPolicy.findToe3Amount("", "€ 3.934", "", "", null));
        // Quadro anterior com outro valor (animação de contagem): não confirma.
        assertEquals(null, GtoResultOcrConsensusPolicy.findToe3Amount("", "€ 3.934", "", "", Long.valueOf(210000)));
        // Duas fontes independentes discordam (3.934 x 8.934): sem consenso.
        assertEquals(null, GtoResultOcrConsensusPolicy.findToe3Amount("Renda total € 3.934", "€ 3.934", "Renda total € 8.934", "", null));
        // 6 -> 8 repetido em linha+célula e lido certo no modal: o modal e o erro empatam em fontes? Não: o erro só tem 1 fonte.
        assertEquals(null, GtoResultOcrConsensusPolicy.findToe3Amount("Renda total € 3.984", "€ 3.984", "Renda total € 3.934", "", null));
        // A Pena de dano nunca vira ganho, nem no recorte da célula.
        assertEquals(null, GtoResultOcrConsensusPolicy.findToe3Amount("", "- € 214", "", "", null));
        assertEquals(Long.valueOf(21400), GtoResultOcrConsensusPolicy.toe3BestCandidate("", "€ 214", "", ""));
        assertEquals(null, GtoResultOcrConsensusPolicy.toe3BestCandidate("", "", "", ""));
    }

    @Test
    public void toe3CurrencyComesFromTheValueCellWhenThereIsNoLabelToBindTo() {
        assertEquals("EUR", GtoResultOcrConsensusPolicy.toe3Currency("€ 3.934"));
        assertEquals("EUR", GtoResultOcrConsensusPolicy.toe3Currency("Renda total", "€ 3.934", "- € 214"));
        assertEquals("", GtoResultOcrConsensusPolicy.toe3Currency("3.934"));
        assertEquals("", GtoResultOcrConsensusPolicy.toe3Currency("€ 3.934", "US$ 3.934"));
    }

    // Driver report (GTO, Sala CK763): the bubble was tapped on the payment dialog that GTO shows after
    // "Receber". Every read was refused with "A tela de conclusão não foi confirmada" and no PRO option
    // could finish the trip, because only "Concluído / Valor a receber" counted as the result screen.
    private static final String GTO_PAYMENT_MODAL = "Voce recebeu R$ 29.419,00\nOK";
    private static final String GTO_PAYMENT_FULL_FRAME = "Sala: CK763\n0 km/h\n10:00\nFPS\n34\n118\nkm/h\nDesligado\n"
        + "A tela de conclusão não foi confirmada.\nMantenha o resultado aberto e tente novamente.\n"
        + "Voce recebeu RS 29.419,00\nOK\nD\nN\nD2\nR";

    @Test
    public void gtoPaymentDialogOfTheDriverIsResultEvidenceWithItsAmount() {
        assertTrue(GtoResultOcrConsensusPolicy.isGtoPaymentDialog(GTO_PAYMENT_MODAL));
        assertTrue(GtoResultOcrConsensusPolicy.isGtoPaymentDialog(GTO_PAYMENT_FULL_FRAME));
        assertTrue(GtoResultOcrConsensusPolicy.isGtoPaymentDialog("Você recebeu R$ 29.419,00"));
        assertTrue(GtoResultOcrConsensusPolicy.isGtoPaymentDialog("Vocerecebeu R$29.419,00\nOK"));
        assertTrue(GtoResultOcrConsensusPolicy.isGtoPaymentDialog("Voce recebeu\nR$ 29.419,00\nOK"));
        assertEquals(Long.valueOf(2941900L), GtoResultOcrConsensusPolicy.extractAmountCents("global-truck", GTO_PAYMENT_MODAL));
        assertEquals(Long.valueOf(2941900L), GtoResultOcrConsensusPolicy.extractAmountCents("global-truck", GTO_PAYMENT_FULL_FRAME));
        assertEquals(Long.valueOf(2941900L), GtoResultOcrConsensusPolicy.extractAmountCents("global-truck", "Vocerecebeu R$29.419,00"));
        // The same two-region agreement as the result dialog: one read is never enough.
        assertEquals(Long.valueOf(2941900L), GtoResultOcrConsensusPolicy.findConsensusAmount("global-truck", GTO_PAYMENT_MODAL, "Voce recebeu R$ 29.419,00"));
        assertNull(GtoResultOcrConsensusPolicy.findConsensusAmount("global-truck", GTO_PAYMENT_MODAL, ""));
        assertNull(GtoResultOcrConsensusPolicy.findConsensusAmount("global-truck", GTO_PAYMENT_MODAL, "Voce recebeu R$ 29.479,00"));
        assertEquals(Long.valueOf(2941900L), GtoResultOcrConsensusPolicy.findFastPathAmountPair("global-truck",
            "Voce recebeu R$ 29.419,00", "Voce recebeu RS 29.419,00", GTO_PAYMENT_MODAL, GTO_PAYMENT_FULL_FRAME));
        assertEquals("BRL", GtoResultOcrConsensusPolicy.extractCurrency("global-truck", GTO_PAYMENT_MODAL));
        assertNull(GtoResultOcrConsensusPolicy.rewardedBonusEvidence(java.util.Arrays.asList(GTO_PAYMENT_MODAL, GTO_PAYMENT_FULL_FRAME)));
        assertNull(GtoResultOcrConsensusPolicy.gtoPaymentMismatch(GTO_PAYMENT_FULL_FRAME));
    }

    @Test
    public void gtoPaymentDialogNeverAcceptsBonusAdOrOtherSentences() {
        assertFalse(GtoResultOcrConsensusPolicy.isGtoPaymentDialog("Voce recebeu R$ 500,00 de bonus diario\nOK"));
        assertFalse(GtoResultOcrConsensusPolicy.isGtoPaymentDialog("Voce recebeu R$ 4.992,00\nValor dobrado\nOK"));
        assertFalse(GtoResultOcrConsensusPolicy.isGtoPaymentDialog("Voce recebeu R$ 4.992,00\nRecompensa do anuncio\nOK"));
        assertFalse(GtoResultOcrConsensusPolicy.isGtoPaymentDialog("Voce recebeu R$ 1.000,00 de Fulano\nOK"));
        assertFalse(GtoResultOcrConsensusPolicy.isGtoPaymentDialog("Parabens! Voce recebeu R$ 1.000,00"));
        assertFalse(GtoResultOcrConsensusPolicy.isGtoPaymentDialog("Voce recebeu\nOK"));
        assertFalse(GtoResultOcrConsensusPolicy.isGtoPaymentDialog("Voce recebeu R$ 0,00\nOK"));
        assertFalse(GtoResultOcrConsensusPolicy.isGtoPaymentDialog(""));
        assertFalse(GtoResultOcrConsensusPolicy.isGtoPaymentDialog(null));
    }

    @Test
    public void gtoPaymentDifferentFromTheResultDialogIsADoubledPayout() {
        String bothDialogs = "Concluido\nValor a receber: R$ 2.496,00\nReceber\nDobrar valor (ADS)\nVoce recebeu R$ 4.992,00\nOK";
        assertNotNull(GtoResultOcrConsensusPolicy.gtoPaymentMismatch(bothDialogs));
        assertNull(GtoResultOcrConsensusPolicy.gtoPaymentMismatch(
            "Concluido\nValor a receber: R$ 2.496,00\nReceber\nVoce recebeu R$ 2.496,00\nOK"));
        assertNull(GtoResultOcrConsensusPolicy.gtoPaymentMismatch("Concluido\nValor a receber: R$ 2.496,00\nReceber"));
        // With both dialogs read, the result dialog's value is the one extracted.
        assertEquals(Long.valueOf(249600L), GtoResultOcrConsensusPolicy.extractAmountCents("global-truck", bothDialogs));
    }

    @Test
    public void submissionGateStillRequiresTheCanonicalGtoReceipt() {
        assertFalse(GtoResultOcrConsensusPolicy.isSemanticallyComplete("global-truck", GTO_PAYMENT_MODAL));
        assertTrue(GtoResultOcrConsensusPolicy.isSemanticallyComplete("global-truck", "CONCLUÍDO\nVALOR A RECEBER: BRL 29.419,00"));
        assertTrue(GtoResultOcrConsensusPolicy.isSemanticallyComplete("global-truck", "CONCLUÍDO\nVALOR A RECEBER:  29.419,00"));
    }
}
