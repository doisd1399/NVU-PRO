package com.nvu.operacional;

import java.text.Normalizer;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Semantic latch for result-screen OCR. OCR is allowed to be incomplete on an
 * individual frame; multiple frames/crops are fused before the capture is handed
 * to the Web receipt policy. This class has no Android dependencies so it can be
 * regression-tested with plain JVM tests.
 */
final class GtoResultOcrConsensusPolicy {
    private GtoResultOcrConsensusPolicy() {}

    static boolean isSemanticallyComplete(String simulatorKey, String rawText) {
        String normalized = normalize(rawText);
        if (normalized.isEmpty()) return false;

        String compact = normalized.replace(" ", "");
        if ("global-truck".equals(simulatorKey)) {
            return compact.contains("CONCLUIDO")
                && compact.contains("VALORARECEBER")
                && amountsAfter(normalized, "VALOR A RECEBER").size() == 1;
        }
        if ("toe-3".equals(simulatorKey)) {
            return (compact.contains("RENDATOTAL") || compact.contains("GANHOS"))
                && hasAmountAfterAny(normalized, "RENDA TOTAL", "GANHOS");
        }
        if ("wtds".equals(simulatorKey) || "wbds".equals(simulatorKey)) {
            return compact.contains("GANHOS")
                && hasAmountAfterAny(normalized, "GANHOS DA VIAGEM", "TOTAL");
        }
        return false;
    }


    /**
     * GTO pays a delivery in two dialogs: first "Concluído / Valor a receber: R$ X" with the buttons
     * "Receber" and "Dobrar valor (ADS)", then, after "Receber", "Você recebeu R$ X" with "OK". The
     * temporary bubble only starts reading when the driver taps it, so a driver who had already tapped
     * "Receber" left only the second dialog on screen: every read was refused ("A tela de conclusão não
     * foi confirmada. Mantenha o resultado aberto") while the first dialog could no longer be reopened,
     * and no PRO option could finish the trip. The payment dialog is the game's own confirmation of the
     * payout, so it is result-screen evidence too; the amount still needs the same agreement of two
     * independent reads. Wording of a doubled value, an ad or a bonus never counts as this dialog.
     */
    static final String GTO_PAYMENT_LABEL = "VOCE RECEBEU";

    // GTO shows cents on both dialogs. Never scan past a button, HUD label or
    // a broken thousands group to pick the next number. ML Kit may insert spaces
    // around separators, or replace a thousands separator with a space.
    private static final String GTO_NUMBER =
        "(?:[0-9]{1,3}(?:(?: *[.,] *| +)[0-9]{3})+|[0-9]+) *[.,] *[0-9]{2}";

    /** The whole line is the payment sentence: nothing before "Você recebeu", nothing after the amount. */
    private static final java.util.regex.Pattern GTO_PAYMENT_LINE = java.util.regex.Pattern.compile(
        "(?m)^[ ]*VOCE[ ]*RECEBEU[ ]*:?\\s*(?:R[ ]*\\$|RS|BRL|EUR|€|US[ ]*\\$|\\$)?[ ]*"
            + "(" + GTO_NUMBER + ")[ ]*$");

    static boolean isGtoPaymentDialog(String rawText) {
        String lines = Normalizer.normalize(rawText == null ? "" : rawText, Normalizer.Form.NFD)
            .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
            .toUpperCase(Locale.ROOT)
            .replaceAll("[\\t\\x0B\\f\\r ]+", " ");
        java.util.regex.Matcher line = GTO_PAYMENT_LINE.matcher(lines);
        boolean paid = false;
        while (line.find()) {
            Long cents = parseAmountCents(line.group(1).replace(" ", ""));
            if (cents != null && cents > 0L) { paid = true; break; }
        }
        if (!paid) return false;
        String compact = lines.replaceAll("\\s+", "");
        return !(compact.contains("DOBRA") || compact.contains("ANUNCIO") || compact.contains("BONUS")
            || compact.contains("BONIFICA") || compact.contains("RECOMPENSA"));
    }

    /**
     * When one capture saw BOTH dialogs, the paid value must be the value of the result dialog. A
     * different payment (typically twice the value after "Dobrar valor (ADS)") is a doubled payout and
     * is refused like any other bonus. Returns a short description, or null when nothing conflicts.
     */
    static String gtoPaymentMismatch(String rawText) {
        String normalized = gtoText(normalize(rawText));
        Set<Long> due = amountsAfter(normalized, "VALOR A RECEBER");
        Set<Long> paid = amountsAfter(normalized, GTO_PAYMENT_LABEL);
        if (due.isEmpty() || paid.isEmpty()) return null;
        for (Long cents : paid) if (due.contains(cents)) return null;
        return "valor recebido " + formatAmountCents(paid.iterator().next())
            + " diferente do valor a receber " + formatAmountCents(due.iterator().next());
    }

    private static final String GTO_CURRENCY = "(?:R *\\$|RS|BRL|EUR|USD|€|US *\\$|\\$)";
    private static final String GTO_VALUE = "(" + GTO_NUMBER + ")(?![0-9.,]| *(?:%|KM\\b|FPS\\b|XP\\b|/|:))";
    private static final java.util.regex.Pattern GTO_PAYOUT = java.util.regex.Pattern.compile(
        "^ *[:=]? *" + GTO_CURRENCY + "? *" + GTO_VALUE);
    // ML Kit can emit the two result buttons before the price column. Only
    // accept that exact offer followed by currency, never arbitrary UI text.
    private static final java.util.regex.Pattern GTO_BUTTONS_PAYOUT = java.util.regex.Pattern.compile(
        "^ *[:=]? *RECEBER +DOBRAR +VALOR *\\( *ADS *\\) *" + GTO_CURRENCY + " *" + GTO_VALUE);

    private static Set<Long> amountsAfter(String normalized, String label) {
        Set<Long> found = new LinkedHashSet<>();
        for (int from = normalized.indexOf(label); from >= 0; from = normalized.indexOf(label, from + label.length())) {
            int start = from + label.length();
            String tail = normalized.substring(start, Math.min(normalized.length(), start + 100));
            java.util.regex.Matcher amount = GTO_PAYOUT.matcher(tail);
            if (!amount.find()) {
                if (!"VALOR A RECEBER".equals(label)) continue;
                amount = GTO_BUTTONS_PAYOUT.matcher(tail);
                if (!amount.find()) continue;
            }
            Long cents = parseAmountCents(amount.group(1).replace(" ", ""));
            if (cents != null && cents > 0L) found.add(cents);
        }
        return found;
    }

    static String gtoResultValue(String text) {
        Set<Long> due = amountsAfter(normalize(text), "VALOR A RECEBER");
        return due.size() == 1 ? "R$ " + formatAmountCents(due.iterator().next()) : "";
    }

    /** OCR can glue the words of "Você recebeu"; give the label back the space it is matched with. */
    private static String gtoText(String normalized) {
        return normalized.replace("VOCERECEBEU", GTO_PAYMENT_LABEL);
    }

    /**
     * Returns a canonical BRL/EUR amount candidate bound to the simulator's
     * earnings label. The candidate is returned as integer cents so different
     * OCR spellings cannot be mistaken for different values.
     */
    static Long extractAmountCents(String simulatorKey, String rawText) {
        String normalized = normalize(rawText);
        if (normalized.isEmpty()) return null;
        if ("toe-3".equals(simulatorKey)) return extractToe3AmountCents(normalized);
        String[] labels;
        if ("global-truck".equals(simulatorKey)) {
            // "Valor a receber" first: when both dialogs were read, the result dialog's value wins.
            normalized = gtoText(normalized);
            Set<Long> due = amountsAfter(normalized, "VALOR A RECEBER");
            if (due.isEmpty()) due = amountsAfter(normalized, GTO_PAYMENT_LABEL);
            return due.size() == 1 ? due.iterator().next() : null;
        } else {
            labels = new String[]{"GANHOS DA VIAGEM", "TOTAL"};
        }
        for (String label : labels) {
            int from = normalized.indexOf(label);
            while (from >= 0) {
                int end = Math.min(normalized.length(), from + label.length() + 100);
                String tail = normalized.substring(from + label.length(), end);
                java.util.regex.Matcher matcher = java.util.regex.Pattern
                    .compile("(?:R\\$|EUR|BRL|€|\\$)?\\s*([0-9]+(?:[.,][0-9]{3})*(?:[.,][0-9]{1,2})?)")
                    .matcher(tail);
                if (matcher.find()) {
                    Long cents = parseAmountCents(matcher.group(1));
                    // The result OCR layer must preserve a valid low-value payout;
                    // minimum-value policy belongs to the server/business validator.
                    // Rejecting it here made two independent agreeing regions fail
                    // before the canonical receipt/ACK flow could decide.
                    if (cents != null && cents > 0L) return cents;
                }
                from = normalized.indexOf(label, from + 1);
            }
        }
        return null;
    }


    private static final java.util.regex.Pattern TOE3_AMOUNT = java.util.regex.Pattern
        .compile("(R\\$|EUR|BRL|€|\\$)?\\s*([0-9]+(?:[.,][0-9]{3})*(?:[.,][0-9]{1,2})?)");
    private static final java.util.regex.Pattern TOE3_UNIT_AFTER = java.util.regex.Pattern
        .compile("^\\s*(?:%|KM\\b|L\\b|H\\b|M\\b|MIN\\b)");
    // Text that ends the "Renda total" value area: the other grid labels and the buttons.
    private static final String[] TOE3_WINDOW_END = {
        "PENA DE DANO", "PENALIDADE", "DISTANCIA", "TEMPO GASTO", "COMBUSTIVEL",
        "CONTINUAR", "REMOVER", "BONUS", "DOBRAR"
    };

    /**
     * TOE 3 result screen: a two-column grid whose right column is "Pena de dano",
     * "Penalidade de tempo" and "Renda total" (bottom row). OCR may return it row
     * by row ("Renda total € 3.503") or grouped by column (all labels, then all
     * values: "Renda total - € 202 - € 3.503"). Taking the first number after the
     * label read the damage penalty (€ 202) as the payout in the grouped layout, and
     * the "20%" of the bonus button when the value cell was not read.
     *
     * The payout is the LAST amount between the "Renda total" label and the next
     * grid label/button: it is the bottom row, so in a grouped read it comes after
     * the penalty values. Percentages and distance/time/fuel figures are ignored and
     * amounts with a currency sign win over bare numbers.
     */
    private static Long extractToe3AmountCents(String normalized) {
        for (boolean requireCurrency : new boolean[]{true, false}) {
            for (String label : new String[]{"RENDA TOTAL", "GANHOS"}) {
                int from = normalized.indexOf(label);
                while (from >= 0) {
                    int start = from + label.length();
                    int end = Math.min(normalized.length(), start + 100);
                    for (String stop : TOE3_WINDOW_END) {
                        int at = normalized.indexOf(stop, start);
                        if (at >= 0 && at < end) end = at;
                    }
                    String window = normalized.substring(start, end);
                    Long last = null;
                    java.util.regex.Matcher m = TOE3_AMOUNT.matcher(window);
                    while (m.find()) {
                        if (requireCurrency && m.group(1) == null) continue;
                        if (TOE3_UNIT_AFTER.matcher(window.substring(m.end())).find()) continue;
                        Long cents = parseAmountCents(m.group(2));
                        if (cents != null && cents > 0L) last = cents;
                    }
                    if (last != null) return last;
                    from = normalized.indexOf(label, from + 1);
                }
            }
        }
        return null;
    }

    /**
     * TOE 3 lays its result grid out on a 20:9 reference viewport (centered; the UI
     * scales with the screen height on wider screens and with the width on narrower
     * ones). Region fractions below are relative to that viewport and calibrated on
     * real result screens: the "Renda total" row (label + value cell) sits at about
     * x 0.50-0.70 / y 0.60-0.68, the white value cell at x 0.60-0.68.
     */
    private static final float TOE3_REFERENCE_ASPECT = 20f / 9f;
    private static final float[] TOE3_ROW = {0.50f, 0.598f, 0.20f, 0.084f};
    private static final float[] TOE3_VALUE_CELL = {0.585f, 0.598f, 0.115f, 0.084f};

    private static float[] toe3ToFrame(float[] region, int width, int height) {
        float aspect = width / (float) Math.max(1, height);
        float vx = 0f, vy = 0f, vw = 1f, vh = 1f;
        if (aspect > TOE3_REFERENCE_ASPECT) {
            vw = TOE3_REFERENCE_ASPECT / aspect;
            vx = (1f - vw) / 2f;
        } else if (aspect < TOE3_REFERENCE_ASPECT) {
            vh = aspect / TOE3_REFERENCE_ASPECT;
            vy = (1f - vh) / 2f;
        }
        return new float[]{vx + vw * region[0], vy + vh * region[1], vw * region[2], vh * region[3]};
    }

    /**
     * Normalized {left, top, width, height} of the dedicated monetary crop. The
     * default region (GTO/Global Truck "Valor a receber") ends at 61% of the
     * height, above the TOE 3 "Renda total" row (about 62-66%), so TOE 3 gets the
     * label + value row of its own grid.
     */
    static float[] amountRegion(String simulatorKey, int width, int height) {
        if ("toe-3".equals(simulatorKey)) return toe3ToFrame(TOE3_ROW, width, height);
        return new float[]{0.28f, 0.27f, 0.44f, 0.34f};
    }

    /**
     * Second dedicated crop. For TOE 3 it is only the white value cell (no label, no
     * neighbouring rows), the cleanest possible input for a single "€ 3.934" read;
     * the other simulators keep the same region at a different scale.
     */
    static float[] amountAltRegion(String simulatorKey, int width, int height) {
        if ("toe-3".equals(simulatorKey)) return toe3ToFrame(TOE3_VALUE_CELL, width, height);
        return amountRegion(simulatorKey, width, height);
    }

    private static final String[] TOE3_SCREEN_WORDS = {
        "RENDATOTAL", "GANHOS", "DISTANCIAACIONADA", "DISTANCIAALCANCADA", "TEMPOGASTO", "COMBUSTIVEL",
        "PENADEDANO", "PENALIDADEDETEMPO", "REMOVERPENALIDADES", "CONTINUAR"
    };

    /**
     * Result-screen evidence for TOE 3. The "Renda total" label alone used to be
     * required, but the stylized label can be misread while the rest of the grid and
     * the buttons are fine: two different grid/button words identify the screen.
     */
    static boolean isToe3ResultScreen(String rawText) {
        String compact = normalize(rawText).replace(" ", "");
        if (compact.contains("RENDATOTAL") || compact.contains("GANHOS")) return true;
        int hits = 0;
        for (String word : TOE3_SCREEN_WORDS) if (compact.contains(word)) hits++;
        return hits >= 2;
    }

    /**
     * Reads the white value cell crop: no label is available there, so the text must
     * hold exactly one amount ("€ 3.934", "3.934"); anything else is rejected.
     */
    static Long extractToe3CellAmountCents(String rawText) {
        String normalized = normalize(rawText);
        if (normalized.isEmpty()) return null;
        java.util.regex.Matcher m = TOE3_AMOUNT.matcher(normalized);
        Long found = null;
        int count = 0;
        while (m.find()) {
            Long cents = parseAmountCents(m.group(2));
            if (cents == null || cents <= 0L) continue;
            found = cents;
            count++;
        }
        return count == 1 ? found : null;
    }

    /** First available single reading, used to confirm the same value on the next frame. */
    static Long toe3BestCandidate(String rowText, String cellText, String modalText, String fullText) {
        Long[] reads = toe3Reads(rowText, cellText, modalText, fullText);
        for (int index : new int[]{1, 0, 2, 3}) if (reads[index] != null) return reads[index];
        return null;
    }

    private static Long[] toe3Reads(String rowText, String cellText, String modalText, String fullText) {
        return new Long[]{
            extractAmountCents("toe-3", rowText), extractToe3CellAmountCents(cellText),
            extractAmountCents("toe-3", modalText), extractAmountCents("toe-3", fullText)
        };
    }

    /**
     * TOE 3 payout: the same value must be confirmed by two INDEPENDENT sources. The
     * row crop and the value-cell crop share the very same pixels, so together they
     * count as one source (a glyph misread as 6 -> 8 would repeat in both); the other
     * sources are the modal crop, the full frame and the previous frame's reading.
     * Never a single source: a misread glyph must not become the payout.
     */
    static Long findToe3Amount(String rowText, String cellText, String modalText, String fullText, Long previousFrameAmount) {
        Long[] reads = toe3Reads(rowText, cellText, modalText, fullText);
        int[] groupOf = {0, 0, 1, 2};   // row/cell = 0, modal = 1, full = 2, previous frame = 3
        java.util.Map<Long, java.util.Set<Integer>> groups = new java.util.LinkedHashMap<>();
        for (int i = 0; i < reads.length; i++) {
            if (reads[i] == null) continue;
            groups.computeIfAbsent(reads[i], key -> new java.util.HashSet<>()).add(groupOf[i]);
        }
        if (previousFrameAmount != null && groups.containsKey(previousFrameAmount)) groups.get(previousFrameAmount).add(3);
        Long winner = null;
        for (java.util.Map.Entry<Long, java.util.Set<Integer>> entry : groups.entrySet()) {
            if (entry.getValue().size() < 2) continue;
            if (winner != null) return null;   // two different values both confirmed: no consensus
            winner = entry.getKey();
        }
        return winner;
    }

    /** Currency sign read next to the value (cell/row crops carry no label to bind it to). */
    static String toe3Currency(String... texts) {
        java.util.Set<String> currencies = new LinkedHashSet<>();
        if (texts != null) for (String text : texts) {
            String n = normalize(text);
            if (n.contains("€") || n.contains("EUR")) currencies.add("EUR");
            if (n.contains("R$") || n.contains("BRL")) currencies.add("BRL");
            if (n.contains("US$") || n.contains("USD")) currencies.add("USD");
        }
        return currencies.size() == 1 ? currencies.iterator().next() : "";
    }

    /**
     * A PRO result is accepted only when two independent OCR regions agree on
     * the same simulator earnings value. A single OCR hit is not sufficient:
     * HUD digits, buttons and anti-aliased game text can produce plausible but
     * wrong monetary candidates.
     */
    static Long findConsensusAmount(String simulatorKey, String... sources) {
        java.util.Map<Long, Integer> votes = new java.util.HashMap<>();
        if (sources == null) return null;
        for (String source : sources) {
            Long cents = extractAmountCents(simulatorKey, source);
            if (cents == null) continue;
            votes.put(cents, votes.getOrDefault(cents, 0) + 1);
        }
        Long winner = null;
        int winnerVotes = 0;
        int secondVotes = 0;
        for (java.util.Map.Entry<Long, Integer> entry : votes.entrySet()) {
            int count = entry.getValue();
            if (count > winnerVotes) {
                secondVotes = winnerVotes;
                winnerVotes = count;
                winner = entry.getKey();
            } else if (count > secondVotes) {
                secondVotes = count;
            }
        }
        return winnerVotes >= 2 && winnerVotes > secondVotes ? winner : null;
    }

    /**
     * Dedicated OCR is a candidate, not an authority. A single interpolated crop
     * can turn a 6 into an 8 while still producing a perfectly plausible amount.
     * Require the dedicated read to agree with at least one independent fallback
     * region before promoting it. If the dedicated crop is unavailable, fall back
     * to the normal multi-region consensus.
     */
    static Long findFastPathAmount(String simulatorKey, String dedicatedSource, String... fallbackSources) {
        Long dedicated = extractAmountCents(simulatorKey, dedicatedSource);
        if (dedicated == null) return findConsensusAmount(simulatorKey, fallbackSources);
        if (fallbackSources != null) {
            for (String fallback : fallbackSources) {
                Long candidate = extractAmountCents(simulatorKey, fallback);
                if (dedicated.equals(candidate)) return dedicated;
            }
        }
        return null;
    }

    /**
     * The Pro capture path runs two differently scaled nearest-neighbour amount
     * crops. Those scales share pixels, so a payout needs agreement with the
     * separate modal or full-frame reading before it becomes a saved receipt.
     */
    static Long findFastPathAmountPair(
        String simulatorKey,
        String firstDedicatedSource,
        String secondDedicatedSource,
        String... fallbackSources
    ) {
        Long first = extractAmountCents(simulatorKey, firstDedicatedSource);
        Long second = extractAmountCents(simulatorKey, secondDedicatedSource);
        if ("global-truck".equals(simulatorKey)) {
            // Each fallback is an independent region. Two different matches
            // (one per scale) must not be decided by their order in the array.
            Long match = null;
            if (fallbackSources != null) for (String source : fallbackSources) {
                Long value = extractAmountCents(simulatorKey, source);
                if (value == null || (!value.equals(first) && !value.equals(second))) continue;
                if (match != null && !value.equals(match)) return null;
                match = value;
            }
            return match != null ? match : findConsensusAmount(simulatorKey, fallbackSources);
        }
        // Two scales of the SAME crop can agree on the same mistaken glyph.
        // Require an independent modal/full-frame region to corroborate it.
        if (fallbackSources != null) {
            for (String fallback : fallbackSources) {
                Long candidate = extractAmountCents(simulatorKey, fallback);
                if (candidate == null) continue;
                if (candidate.equals(first) || candidate.equals(second)) return candidate;
            }
        }
        // Both independent regions may agree while the dedicated crop is
        // illegible. Never count two scales of one crop as two votes.
        return findConsensusAmount(simulatorKey, fallbackSources);
    }

    /**
     * OCR evidence is only a bonus block when it proves that the reward/ad was
     * actually consumed. A visible "Dobrar valor (ADS)" button alone is not
     * evidence and must remain compatible with the normal receipt path.
     */
    static boolean hasConfirmedRewardedBonus(String rawText) {
        return rewardedBonusEvidence(rawText) != null;
    }

    /**
     * Every OCR read of the result screen is judged ON ITS OWN. The merged evidence of several
     * crops/frames is a union of lines in order of first appearance, so a label cut at the end of one
     * read could be "completed" by an unrelated number from the next read and refuse a clean trip.
     * Returns a short description of the first read that proves a bonus, or null when none does.
     */
    static String rewardedBonusEvidence(java.util.List<String> reads) {
        if (reads == null) return null;
        String weakEvidence = null;
        int weak = 0, clean = 0;
        for (String read : reads) {
            BonusRead judged = judgeBonusRead(read);
            // Proof in the read itself (money on the label's own row, an "ad watched" phrase): one read is enough.
            if (judged.strong != null) return judged.strong;
            if (judged.weak != null) { weak++; if (weakEvidence == null) weakEvidence = judged.weak; }
            else if (judged.clean) clean++;
        }
        // A value that only FOLLOWS the label in the reading order (columns) is a guess: OCR misreads a digit of the
        // earnings or of the total in one crop and the guess looks like a bonus. Another read of the same screen that
        // shows the bonus cell as zero (or as the earnings column) outvotes it; a real bonus shows up in every read.
        return weak > clean ? weakEvidence : null;
    }

    /** What one OCR read says about the bonus: proof, a column-order guess, or a bonus cell that is clearly not a bonus. */
    private static final class BonusRead {
        String strong, weak;
        boolean clean;
    }

    private static BonusRead judgeBonusRead(String rawText) {
        BonusRead result = new BonusRead();
        if (rawText == null || rawText.trim().isEmpty()) return result;
        // Line breaks are kept: they tell a value printed on the label's own row from one that OCR
        // grouped by column and merely follows the label in the reading order.
        String normalized = Normalizer.normalize(rawText, Normalizer.Form.NFD)
            .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
            .toLowerCase(Locale.ROOT)
            .replaceAll("[ \\t\\x0B\\f]+", " ")
            .replaceAll("\\s*[\\r\\n]+\\s*", "\n")
            .trim();
        String collapsed = normalized.replace('\n', ' ');
        // A positive bonus amount on the result is payment evidence even when
        // OCR does not see a separate "ad watched" label. The untouched
        // "Dobrar valor (ADS)" offer has no bonus amount and stays allowed.
        // Only a MONEY value counts: a bare integer after the label ("0", the "880" of the EXP column,
        // a "8" that was a misread "0") is not an amount of money - the game prints money with its
        // sign and cents - so it never proves a bonus on its own.
        java.util.regex.Matcher bonus = java.util.regex.Pattern
            .compile("bonus[ \\n]+(?:video[ \\n]+)?ads?([ \\n]*[:=]?[ \\n]*(?:r\\$|us\\$|eur|usd|\u20ac|\\$)?[ \\n]*)([0-9]+(?:[.,][0-9]{3})*(?:[.,][0-9]{1,2})?)")
            .matcher(normalized);
        while (bonus.find()) {
            Long cents = parseAmountCents(bonus.group(2));
            if (cents == null || cents <= 0L) { result.clean = true; continue; }
            if (!isMoneyLike(bonus.group(1), bonus.group(2))) { result.clean = true; continue; }
            if (isNeighbouringColumnValue(bonus.group(1), cents, collapsed, bonus.start())) { result.clean = true; continue; }
            String evidence = "valor de b\u00f4nus lido: " + bonus.group(2);
            // Same row as the label: the game printed it there. Another row: the first value of the column, a guess.
            if (bonus.group(1).indexOf('\n') < 0) { result.strong = evidence; return result; }
            if (result.weak == null) result.weak = evidence;
        }
        // Wording evidence is judged line by line: "B\u00f4nus" (always printed as a label) must not be
        // combined with an unrelated "recebido/aplicado" from another part of the screen.
        String[] lines = normalized.split("\n");
        for (int i = 0; i < lines.length; i++) {
            if (GtoResultCompletionPolicy.isWatchedAdEvidence(lines[i].trim())) { result.strong = "texto de an\u00fancio conclu\u00eddo"; return result; }
            // A phrase wrapped by the game over two lines ("An\u00fancio" / "assistido") is still one phrase.
            if (i + 1 < lines.length && GtoResultCompletionPolicy.isWatchedAdPhrase((lines[i] + " " + lines[i + 1]).trim())) { result.strong = "texto de an\u00fancio conclu\u00eddo"; return result; }
        }
        return result;
    }

    private static boolean isMoneyLike(String gapBeforeNumber, String number) {
        boolean sign = gapBeforeNumber != null && java.util.regex.Pattern.compile("r\\$|us\\$|eur|usd|brl|€|\\$").matcher(gapBeforeNumber).find();
        boolean decimals = number != null && number.matches(".*[.,][0-9]{1,2}");
        return sign || decimals;
    }

    /** Short description of what proves the bonus in this one read, or null. */
    static String rewardedBonusEvidence(String rawText) {
        BonusRead judged = judgeBonusRead(rawText);
        return judged.strong != null ? judged.strong : judged.weak;
    }

    /**
     * OCR may return the grid by column: all the labels ("Ganhos da Viagem", "Danos a Carga",
     * "Bônus Video ADS") and then all the values. The first number after the bonus label is then the
     * FIRST value of the values column - the trip earnings - and not the bonus (a result with
     * "Bônus Video ADS: 0" was refused as "bonus or doubled value").
     *
     * It is only treated as that neighbouring value when all of this holds: it sits on another line
     * than the label, it is exactly the trip earnings and no larger amount with a currency sign exists
     * on the screen. A real bonus or a doubled value always makes the total larger than the earnings,
     * and a bonus printed on the label's own row is never discounted, so neither stops being refused.
     */
    private static boolean isNeighbouringColumnValue(String gapAfterLabel, long candidateCents, String collapsed, int labelStart) {
        if (gapAfterLabel == null || gapAfterLabel.indexOf('\n') < 0) return false;
        Long earnings = earningsAmountCents(collapsed);
        if (earnings == null || earnings != candidateCents) return false;
        long largest = 0L;
        // The total row sits BELOW the bonus label: only what follows it can be a larger total. Money printed
        // earlier on a full-screen read (the simulator's own cash HUD) says nothing about this payout.
        java.util.regex.Matcher money = java.util.regex.Pattern
            .compile("(?:r\\$|us\\$|eur|usd|brl|€|\\$)\\s*([0-9]+(?:[.,][0-9]{3})*(?:[.,][0-9]{1,2})?)")
            .matcher(collapsed.substring(Math.max(0, Math.min(labelStart, collapsed.length()))));
        while (money.find()) {
            Long cents = parseAmountCents(money.group(1));
            if (cents != null && cents > largest) largest = cents;
        }
        return largest <= candidateCents;
    }

    /** Trip earnings printed after the label: the first MONEY value (sign or cents), never the EXP integer. */
    private static Long earningsAmountCents(String collapsed) {
        for (String label : new String[]{"ganhos da viagem", "renda total", "valor a receber"}) {
            int from = collapsed.indexOf(label);
            if (from < 0) continue;
            String tail = collapsed.substring(from + label.length(), Math.min(collapsed.length(), from + label.length() + 100));
            java.util.regex.Matcher amount = java.util.regex.Pattern
                .compile("((?:r\\$|us\\$|eur|brl|€|\\$)?\\s*)([0-9]+(?:[.,][0-9]{3})*(?:[.,][0-9]{1,2})?)")
                .matcher(tail);
            while (amount.find()) {
                if (!isMoneyLike(amount.group(1), amount.group(2))) continue;
                Long cents = parseAmountCents(amount.group(2));
                if (cents != null && cents > 0L) return cents;
            }
        }
        return null;
    }

    static String formatAmountCents(long cents) {
        long integerPart = cents / 100L;
        long decimalPart = cents % 100L;
        String grouped = String.format(Locale.ROOT, "%,d", integerPart).replace(',', '.');
        return grouped + String.format(Locale.ROOT, ",%02d", decimalPart);
    }

    static String extractCurrency(String simulatorKey, String rawText) {
        String normalized = "global-truck".equals(simulatorKey) ? gtoText(normalize(rawText)) : normalize(rawText);
        String[] labels = "global-truck".equals(simulatorKey) ? new String[]{"VALOR A RECEBER", GTO_PAYMENT_LABEL}
            : "toe-3".equals(simulatorKey) ? new String[]{"RENDA TOTAL", "GANHOS"}
            : new String[]{"GANHOS DA VIAGEM", "TOTAL"};
        Set<String> currencies = new LinkedHashSet<>();
        Set<String> unsupportedCurrencies = new LinkedHashSet<>();
        boolean ambiguousOrUnsupported = false;
        for (String label : labels) {
            int index = normalized.indexOf(label);
            while (index >= 0) {
                String tail = normalized.substring(index + label.length(), Math.min(normalized.length(), index + label.length() + 160));
                java.util.regex.Matcher money = java.util.regex.Pattern
                    .compile("(?:R\\s*\\$|US\\s*\\$|BRL|EUR|USD|GBP|ARS|CLP|COP|MXN|UYU|PYG|CAD|AUD|NZD|JPY|CNY|CHF|INR|€|\\$)\\s*[0-9][0-9.,]*|[0-9][0-9.,]*\\s*(?:R\\s*\\$|US\\s*\\$|BRL|EUR|USD|GBP|ARS|CLP|COP|MXN|UYU|PYG|CAD|AUD|NZD|JPY|CNY|CHF|INR|€|\\$)").matcher(tail);
                while (money.find()) {
                    java.util.regex.Matcher tokenMatcher = java.util.regex.Pattern
                        .compile("R\\s*\\$|US\\s*\\$|BRL|EUR|USD|GBP|ARS|CLP|COP|MXN|UYU|PYG|CAD|AUD|NZD|JPY|CNY|CHF|INR|€|\\$").matcher(money.group());
                    if (!tokenMatcher.find()) continue;
                    String token = tokenMatcher.group().replaceAll("\\s+", "");
                    if ("R$".equals(token) || "BRL".equals(token)) currencies.add("BRL");
                    else if ("€".equals(token) || "EUR".equals(token)) currencies.add("EUR");
                    else if ("US$".equals(token) || "USD".equals(token)) currencies.add("USD");
                    else if ("$".equals(token)) ambiguousOrUnsupported = true;
                    else unsupportedCurrencies.add(token);
                }
                index = normalized.indexOf(label, index + 1);
            }
        }
        if (currencies.size() != 1 || ambiguousOrUnsupported || !unsupportedCurrencies.isEmpty()) return "";
        return currencies.iterator().next();
    }

    static Long parseAmountCents(String raw) {
        if (raw == null) return null;
        String cleaned = raw.trim();
        if (!cleaned.matches("[0-9][0-9.,]*")) return null;
        int separator = Math.max(cleaned.lastIndexOf(','), cleaned.lastIndexOf('.'));
        String fraction = separator < 0 ? "" : cleaned.substring(separator + 1);
        boolean decimal = fraction.length() == 1 || fraction.length() == 2;
        String integerPart = decimal ? cleaned.substring(0, separator) : cleaned;
        if (!integerPart.matches("[0-9]+|[0-9]{1,3}(?:\\.[0-9]{3})+|[0-9]{1,3}(?:,[0-9]{3})+")) return null;
        String decimals = decimal ? (fraction.length() == 1 ? fraction + "0" : fraction) : "00";
        integerPart = integerPart.replace(",", "").replace(".", "");
        try {
            long cents = Math.addExact(Math.multiplyExact(Long.parseLong(integerPart), 100L), Long.parseLong(decimals));
            return cents >= 0L && cents <= 1_000_000_000L ? cents : null;
        } catch (RuntimeException error) {
            return null;
        }
    }

    static String mergeEvidence(String current, String next) {
        Set<String> parts = new LinkedHashSet<>();
        addParts(parts, current);
        addParts(parts, next);
        StringBuilder merged = new StringBuilder();
        for (String part : parts) {
            if (merged.length() > 0) merged.append('\n');
            merged.append(part);
        }
        return merged.toString();
    }

    private static void addParts(Set<String> parts, String value) {
        if (value == null) return;
        for (String line : value.split("\\R")) {
            String trimmed = line.trim();
            if (!trimmed.isEmpty()) parts.add(trimmed);
        }
    }

    private static boolean hasAmountAfterAny(String normalized, String... labels) {
        for (String label : labels) {
            int from = normalized.indexOf(label);
            while (from >= 0) {
                int end = Math.min(normalized.length(), from + label.length() + 100);
                String tail = normalized.substring(from + label.length(), end);
                if (tail.matches(".*(?:R\\$|BRL|EUR|€|\\$)?\\s*[0-9]+(?:[.,][0-9]{3})*(?:[.,][0-9]{1,2})?.*")) {
                    return true;
                }
                from = normalized.indexOf(label, from + 1);
            }
        }
        return false;
    }

    static String normalize(String rawText) {
        return Normalizer.normalize(rawText == null ? "" : rawText, Normalizer.Form.NFD)
            .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
            .toUpperCase(Locale.ROOT)
            .replaceAll("\\s+", " ")
            .trim();
    }
}
