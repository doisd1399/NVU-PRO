package com.nvu.operacional;

/**
 * Resultado "adiado" durante a revisão do frete.
 *
 * Quando a tela Concluído (ou um toque em Receber/ADS) aparece enquanto o frete AINDA está em revisão, o observador guarda o fato em
 * `pendingResultDuringFreightReview` / `pendingBonusDuringFreightReview` / `pendingAdsActionDuringFreightReview` e só o aplica depois que
 * o frete é confirmado. Essas marcas eram booleanos soltos: ao sobreviverem a uma viagem anterior, o frete da viagem NOVA era confirmado,
 * a marca antiga era "promovida" e a viagem começava e terminava no mesmo instante (RESULT_DETECTED logo após TRIP_IN_PROGRESS), travando o fluxo.
 *
 * Regra: a marca só vale para a SESSÃO que a gravou e se foi gravada depois de a sessão ter tido tempo real de viagem. Qualquer outra
 * coisa (marca sem carimbo de sessão, de outra sessão, anterior ao início da sessão, ou "pronta" segundos depois de a sessão abrir) é
 * resultado antigo: é descartada e NUNCA encerra a viagem atual.
 */
final class GtoDeferredResultPolicy {
    /** Nenhuma entrega real termina em menos que isto depois de a sessão da viagem abrir (escolha do frete + carga + trajeto). */
    static final long MIN_TRIP_DWELL_MS = 20_000L;

    enum Verdict { NONE, PROMOTE, DISCARD_STALE }

    static final class Decision {
        final Verdict verdict;
        final String reason;
        private Decision(Verdict verdict, String reason) { this.verdict = verdict; this.reason = reason; }
        boolean shouldDiscard() { return verdict == Verdict.DISCARD_STALE; }
    }

    private GtoDeferredResultPolicy() {}

    static Decision decide(
        boolean pendingResult, boolean pendingBonus, boolean pendingAds,
        String currentSessionId, String stampedSessionId, long stampedAtMs, long sessionStartedAtMs
    ) {
        if (!pendingResult && !pendingBonus && !pendingAds) return new Decision(Verdict.NONE, "");
        String current = clean(currentSessionId), stamped = clean(stampedSessionId);
        if (current.isEmpty()) return new Decision(Verdict.DISCARD_STALE, "SEM_SESSAO_ATUAL");
        if (stamped.isEmpty()) return new Decision(Verdict.DISCARD_STALE, "SEM_CARIMBO_DE_SESSAO");
        if (!current.equals(stamped)) return new Decision(Verdict.DISCARD_STALE, "OUTRA_SESSAO");
        if (stampedAtMs <= 0L) return new Decision(Verdict.DISCARD_STALE, "SEM_HORARIO");
        if (sessionStartedAtMs > 0L) {
            if (stampedAtMs < sessionStartedAtMs) return new Decision(Verdict.DISCARD_STALE, "ANTERIOR_A_SESSAO");
            if (stampedAtMs - sessionStartedAtMs < MIN_TRIP_DWELL_MS) return new Decision(Verdict.DISCARD_STALE, "CEDO_DEMAIS");
        }
        return new Decision(Verdict.PROMOTE, "");
    }

    private static String clean(String value) { return value == null ? "" : value.trim(); }
}
