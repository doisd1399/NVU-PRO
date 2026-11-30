package com.nvu.operacional;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class GtoDeferredResultPolicyTest {
    private static final long START = 1_000_000L;
    private static final long SECOND = 1_000L;

    private static GtoDeferredResultPolicy.Decision decide(boolean result, boolean bonus, boolean ads, String current, String stamped, long stampedAt, long started) {
        return GtoDeferredResultPolicy.decide(result, bonus, ads, current, stamped, stampedAt, started);
    }

    @Test
    public void semMarcaNadaAcontece() {
        GtoDeferredResultPolicy.Decision d = decide(false, false, false, "s2", "s1", 0L, START);
        assertEquals(GtoDeferredResultPolicy.Verdict.NONE, d.verdict);
        assertFalse(d.shouldDiscard());
    }

    @Test
    public void resultadoDaMesmaSessaoComTempoRealDeViagemEPromovido() {
        GtoDeferredResultPolicy.Decision d = decide(true, false, false, "s1", "s1", START + 3 * 60 * SECOND, START);
        assertEquals(GtoDeferredResultPolicy.Verdict.PROMOTE, d.verdict);
        assertFalse(d.shouldDiscard());
    }

    @Test
    public void marcaDeViagemAnteriorNaoEncerraAViagemNova() {
        // O bug: a marca ficou de s1 e o frete de s2 foi confirmado → viagem começava e terminava junto.
        GtoDeferredResultPolicy.Decision d = decide(true, false, false, "s2", "s1", START + 5 * 60 * SECOND, START);
        assertTrue(d.shouldDiscard());
        assertEquals("OUTRA_SESSAO", d.reason);
    }

    @Test
    public void marcaSemCarimboDeSessaoEAntigaEDescartada() {
        // Marcas gravadas por versões anteriores do app não têm carimbo: nunca valem.
        GtoDeferredResultPolicy.Decision d = decide(true, false, false, "s2", "", 0L, START);
        assertTrue(d.shouldDiscard());
        assertEquals("SEM_CARIMBO_DE_SESSAO", d.reason);
        assertTrue(decide(true, false, false, "s2", null, 0L, START).shouldDiscard());
    }

    @Test
    public void semSessaoAtualNaoHaComoValidar() {
        assertEquals("SEM_SESSAO_ATUAL", decide(true, false, false, "", "s1", START + 60 * SECOND, START).reason);
        assertEquals("SEM_SESSAO_ATUAL", decide(true, false, false, null, "s1", START + 60 * SECOND, START).reason);
    }

    @Test
    public void marcaGravadaAntesDoInicioDaSessaoEDescartada() {
        GtoDeferredResultPolicy.Decision d = decide(true, false, false, "s1", "s1", START - SECOND, START);
        assertTrue(d.shouldDiscard());
        assertEquals("ANTERIOR_A_SESSAO", d.reason);
    }

    @Test
    public void resultadoPoucosSegundosDepoisDeAbrirASessaoNaoEUmaEntregaReal() {
        assertEquals("CEDO_DEMAIS", decide(true, false, false, "s1", "s1", START + 5 * SECOND, START).reason);
        assertEquals("CEDO_DEMAIS", decide(true, false, false, "s1", "s1", START + GtoDeferredResultPolicy.MIN_TRIP_DWELL_MS - 1, START).reason);
        assertEquals(GtoDeferredResultPolicy.Verdict.PROMOTE, decide(true, false, false, "s1", "s1", START + GtoDeferredResultPolicy.MIN_TRIP_DWELL_MS, START).verdict);
    }

    @Test
    public void bonusEAdsSeguemAMesmaRegra() {
        assertTrue(decide(false, true, false, "s2", "s1", START + 90 * SECOND, START).shouldDiscard());
        assertTrue(decide(false, false, true, "s2", "s1", START + 90 * SECOND, START).shouldDiscard());
        assertEquals(GtoDeferredResultPolicy.Verdict.PROMOTE, decide(false, true, false, "s1", "s1", START + 90 * SECOND, START).verdict);
        assertEquals(GtoDeferredResultPolicy.Verdict.PROMOTE, decide(false, false, true, "s1", "s1", START + 90 * SECOND, START).verdict);
    }

    @Test
    public void carimboSemHorarioOuSessaoSemInicioSaoTratadosComCautela() {
        assertEquals("SEM_HORARIO", decide(true, false, false, "s1", "s1", 0L, START).reason);
        // Sem horário de início da sessão não dá para medir o tempo de viagem; a sessão igual basta.
        assertEquals(GtoDeferredResultPolicy.Verdict.PROMOTE, decide(true, false, false, "s1", "s1", 5 * SECOND, 0L).verdict);
    }

    @Test
    public void espacosNosIdentificadoresNaoMudamAResposta() {
        assertEquals(GtoDeferredResultPolicy.Verdict.PROMOTE, decide(true, false, false, " s1 ", "s1\n", START + 60 * SECOND, START).verdict);
    }
}
