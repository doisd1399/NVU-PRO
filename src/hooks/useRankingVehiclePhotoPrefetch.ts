import { useEffect, useRef, useState } from "react";
import { resolveVehiclePhotoOperationSimulatorId } from "../lib/vehiclePhotoIdentity";
import { operationAssignmentTimestamp } from "../lib/currentOperation";
import { vehiclePhotoService } from "../services/vehiclePhotoService";
import { getVehiclePhotoRecord, type VehiclePhotoRecord } from "../services/vehiclePhotoStore";
import { clearVehiclePhotoIdentitySnapshot, readVehiclePhotoIdentitySnapshot, writeVehiclePhotoIdentitySnapshot } from "../services/vehiclePhotoIdentitySnapshot";
import { readRankingParticipantVehicle, type ParticipantVehicleContext } from "./useRankingParticipantVehicle";

export type PodiumPhoto = { src: string; name: string; revision: string };

/** Warm the loaded ranking: the top 3 first and at once (the podium slides need them),
 * then the rest one at a time while the device is idle, so the background downloads
 * never compete with the first slides, the scroll or the navigation.
 * Persist bytes and the same scoped identity used by the modal before offline use.
 */
export function useRankingVehiclePhotoPrefetch(
  participants: { id: string; companyId?: string }[],
  context: ParticipantVehicleContext,
  enabled: boolean,
) {
  // Only retain the three visible vehicles. Never reuse a photo across viewers or simulators.
  const scopeKey = JSON.stringify([context.viewerId, context.simulatorId, participants.slice(0, 3).map(p => [p.id, p.companyId])]);
  const [podium, setPodium] = useState<{ scope: string; photos: Map<string, PodiumPhoto> }>();
  const latest = useRef(context); latest.current = context;
  const [onlineEpoch, setOnlineEpoch] = useState(0);
  const warmed = useRef(new Map<string, number>());
  const signature = JSON.stringify(participants.map((item) => [item.id, item.companyId || ""]));
  useEffect(() => {
    const onOnline = () => { warmed.current.clear(); setOnlineEpoch((value) => value + 1); };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);
  useEffect(() => {
    if (!enabled || !context.viewerId) {
      setPodium(undefined);
      return;
    }
    let cancelled = false;
    const scope = latest.current;
    const publish = (id: string, record?: VehiclePhotoRecord | null, name?: string) => {
      if (cancelled) return;
      setPodium(previous => {
        const current = previous?.scope === scopeKey ? previous.photos : undefined;
        const label = name || record?.vehicleName || "Veículo atual";
        if (!record && !current?.has(id)) return previous;
        if (record && current?.get(id)?.revision === record.revision && current.get(id)?.name === label) return previous;
        const photos = new Map(current);
        if (record) photos.set(id, { src: record.imageDataUrl, name: label, revision: record.revision });
        else photos.delete(id);
        return { scope: scopeKey, photos };
      });
    };
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const process = async (participant: { id: string; companyId?: string }, top: boolean) => {
        const key = JSON.stringify([participant.id, participant.companyId, scope.viewerId, scope.simulatorId]);
        try {
          // Pódio: mostra na hora a cópia salva no aparelho (mesma identidade escopada do modo offline)
          // e só depois confere no servidor; se mudou, a foto nova substitui a antiga.
          const cached = top ? readVehiclePhotoIdentitySnapshot(participant.id, participant.companyId || "", scope) : null;
          const local = cached ? await getVehiclePhotoRecord(cached) : null;
          if (cached && local) publish(participant.id, local, cached.vehicleName);
          if (cancelled) return;
          if (navigator.onLine === false || (warmed.current.get(key) || 0) > Date.now()) return;
          const result = await readRankingParticipantVehicle(participant.id, participant.companyId || "", scope);
          if (cancelled) return;
          if (!result.operation) {
            if (top && result.authoritative) publish(participant.id, null);
            if (result.authoritative) clearVehiclePhotoIdentitySnapshot(participant.id, participant.companyId || "", scope);
            return;
          }
          const job = result.operation;
          const companies = scope.companies || [], simulators = scope.simulators || [];
          const company = companies.find((item) => item.id === (job.companyId || job.empresaId || participant.companyId));
          const simulatorId = resolveVehiclePhotoOperationSimulatorId(
            job, company, scope.simulatorId, simulators, companies, [result.vehicle],
          );
          const vehicleId = String(job.vehicleId || job.veiculoId || "").trim();
          if (!simulatorId || !vehicleId) {
            if (top) publish(participant.id, null);
            return;
          }
          const identity = { userId: participant.id, simulatorId, vehicleId, vehicleName: String(result.vehicle?.name || job.vehicleName || "Veículo atual") };
          writeVehiclePhotoIdentitySnapshot({ ...identity, companyId: participant.companyId || "all", operationCompanyId: String(job.companyId || job.empresaId || ""), companyName: String(company?.name || company?.companyName || ""), companyLogo: String(company?.logoUrl || company?.logoURL || company?.companyLogoURL || ""), operationId: job.id, evidenceAt: operationAssignmentTimestamp(job), source: "last-used" }, scope);
          const record = await vehiclePhotoService.load(identity, participant.companyId || "");
          if (cancelled) return;
          if (top) publish(participant.id, record, identity.vehicleName);
          if (record) {
            if (warmed.current.size >= 512) warmed.current.delete(warmed.current.keys().next().value!);
            warmed.current.set(key, Date.now() + 60_000);
          }
        } catch { /* Keep the modal available; failed rows retry on reconnection. */ }
    };
    const rest = async () => {
      for (const participant of participants.slice(3)) {
        if (cancelled || navigator.onLine === false) return;
        // Em segundo plano, fora do caminho da tela: espera o app ficar ocioso e visível.
        while (!cancelled && document.hidden) await pause(1000);
        await new Promise<void>((resolve) => {
          const idle = (window as Window & { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number }).requestIdleCallback;
          if (idle) idle(() => resolve(), { timeout: 2000 }); else setTimeout(resolve, 200);
        });
        if (cancelled) return;
        await process(participant, false);
        await pause(250);
      }
    };
    void Promise.all(participants.slice(0, 3).map((participant) => process(participant, true)));
    const timer = setTimeout(() => { void rest(); }, 6000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [scopeKey, signature, context.viewerId, context.simulatorId, enabled, onlineEpoch, context.companies?.length, context.simulators?.length]);
  return enabled && podium?.scope === scopeKey ? podium.photos : undefined;
}
