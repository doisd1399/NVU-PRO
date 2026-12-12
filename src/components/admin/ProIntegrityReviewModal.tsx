import { useEffect, useState } from "react";
import { functions } from "../../lib/firebase";
import { httpsCallable } from "../../lib/regionalCallable";
import { ManagementDialog } from "./management/ManagementDialog";
import "./management/ManagementDashboard.css";
import "./management/SeniorSheets.css";
import "./SeniorRota.css";

type Review = { id:string; status:string; driverId:string; companyId:string; jobId:string; simulator:string; currency:string; amountCents:number;
  origin:string; destination:string; capturedAt:number; receivedAt:number; adjacentTripId:string; adjacentCapturedAt:number;
  adjacentOrigin:string; adjacentDestination:string; bound:boolean; strongConflict:boolean; distinctImages:boolean; separateCycles:boolean;
  decisionReason:string; registeredTripId:string };
const labels:Record<string,string>={pending_review:"Aguardando revisão",approved:"Aguardando reenvio",rejected:"Duplicidade confirmada",registered:"Registrada"};
const list=httpsCallable<{status:string;cursor:string},{reviews:Review[];nextCursor:string|null}>(functions,"listProIntegrityReviews");
const decide=httpsCallable<{reviewId:string;decision:string;reason:string;confirmation:string},{success:boolean}>(functions,"decideProIntegrityReview");
const date=(n:number)=>n?new Date(n).toLocaleString("pt-BR"):"Não registrada";
const money=(r:Review)=>Number(r.amountCents/100).toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})+(r.currency?" "+r.currency:" (moeda não confirmada)");
export function ProIntegrityReviewModal({onClose}:{onClose:()=>void}) {
  const [status,setStatus]=useState("pending_review"),[rows,setRows]=useState<Review[]>([]),[cursor,setCursor]=useState("");
  const [selected,setSelected]=useState<Review|null>(null),[reason,setReason]=useState(""),[confirmation,setConfirmation]=useState("");
  const [decision,setDecision]=useState<"approved"|"rejected">("approved"),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const phrase=decision==="approved"?"CONFIRMO VIAGEM DISTINTA":"CONFIRMO DUPLICIDADE";
  const load=async (append=false)=>{
    setBusy(true);setError("");
    try { const res=await list({status,cursor:append?cursor:""});setRows(old=>append?[...old,...res.data.reviews]:res.data.reviews);setCursor(res.data.nextCursor||""); }
    catch(e){setError(e instanceof Error?e.message:"Falha ao consultar revisões.");}
    finally{setBusy(false);}
  };
  useEffect(()=>{setRows([]);setCursor("");setSelected(null);setReason("");setConfirmation("");void load();},[status]);
  const submit=async()=>{
    if(!selected||busy||reason.trim().length<10||confirmation!==phrase)return;
    setBusy(true);setError("");
    try{await decide({reviewId:selected.id,decision,reason:reason.trim(),confirmation});setSelected(null);setReason("");setConfirmation("");await load();}
    catch(e){setError(e instanceof Error?e.message:"Falha ao registrar decisão.");}
    finally{setBusy(false);}
  };
  return <ManagementDialog title="Revisão de viagens Pro" skin="rota" variant="sheet" busy={busy} onClose={onClose}>
    <div className="nvu-senior-sheet space-y-3">
      <p className="text-xs">Compare o comprovante original e a viagem relacionada antes de decidir. A aprovação autoriza somente o reenvio original; não cria viagem, não altera saldo e não dispensa as validações do servidor.</p>
      <div className="flex flex-wrap gap-2">{Object.entries(labels).map(([id,label])=><button key={id} className="rounded-lg border px-2 py-2 text-xs" disabled={busy} aria-pressed={status===id} onClick={()=>setStatus(id)}>{label}</button>)}</div>
      <button className="rounded-lg border px-3 py-2 text-xs" disabled={busy} onClick={()=>void load()}>Atualizar lista</button>
      {error&&<p role="alert" className="text-red-500 text-sm">{error}</p>}
      {!busy&&!rows.length&&<p className="text-sm">Nenhuma revisão encontrada neste estado.</p>}
      {rows.map(r=><div className="rounded-xl border p-3 space-y-1 text-xs" key={r.id}>
        <div className="font-bold text-sm">{r.origin} → {r.destination}</div><p>{money(r)} · {r.simulator} · {date(r.capturedAt||r.receivedAt)}</p>
        <p className="break-all">Motorista: {r.driverId} · Empresa: {r.companyId}</p><p className="break-all">Operação: {r.jobId}</p>
        <p className="break-all">Viagem relacionada: {r.adjacentTripId} · {date(r.adjacentCapturedAt)}</p>
        {r.adjacentOrigin&&<p>Rota relacionada: {r.adjacentOrigin} → {r.adjacentDestination}</p>}
        <p>{r.strongConflict?"Evidência de captura repetida; aprovação indisponível.":!r.bound?"Registro antigo: solicite ao motorista verificar o envio original para vincular o comprovante.":"Captura vinculada à tentativa original."}</p>
        {r.bound&&<p>Imagens distintas: {r.distinctImages?"sim":"não comprovado"} · Ciclos distintos: {r.separateCycles?"sim":"não comprovado"}</p>}
        {r.decisionReason&&<p>Motivo: {r.decisionReason}</p>}
        {r.status==="approved"&&<p>Motorista deve verificar o envio original no histórico. Nenhum crédito até a confirmação.</p>}
        {r.registeredTripId&&<p className="break-all">Viagem registrada: {r.registeredTripId}</p>}
        {r.status==="pending_review"&&<button className="rounded-lg border px-3 py-2" disabled={busy} onClick={()=>{setSelected(r);setDecision(r.bound&&!r.strongConflict?"approved":"rejected");setReason("");setConfirmation("");}}>Analisar revisão</button>}
      </div>)}
      {cursor&&<button className="rounded-lg border px-3 py-2" disabled={busy} onClick={()=>void load(true)}>Carregar mais</button>}
      {selected&&<section className="rounded-xl border p-3 space-y-2">
        <h3 className="font-bold">Decisão individual: {money(selected)}</h3>
        <p className="text-xs break-all">{selected.origin} → {selected.destination} · {selected.driverId} · {date(selected.capturedAt||selected.receivedAt)}</p>
        <div className="flex gap-2"><button disabled={busy||!selected.bound||selected.strongConflict} className="border rounded-lg p-2 text-xs disabled:opacity-40" aria-pressed={decision==="approved"} onClick={()=>{setDecision("approved");setConfirmation("");}}>Viagem distinta</button><button disabled={busy} className="border rounded-lg p-2 text-xs" aria-pressed={decision==="rejected"} onClick={()=>{setDecision("rejected");setConfirmation("");}}>Duplicidade</button></div>
        <label className="block text-xs">Motivo e evidência conferida<textarea className="w-full rounded-lg border p-2" value={reason} maxLength={500} disabled={busy} onChange={e=>setReason(e.target.value)} /></label>
        <label className="block text-xs">Digite {phrase}<input className="w-full rounded-lg border p-2" value={confirmation} disabled={busy} onChange={e=>setConfirmation(e.target.value)} /></label>
        <button className="rounded-lg bg-teal-700 px-3 py-2 text-white disabled:opacity-50" disabled={busy||reason.trim().length<10||confirmation!==phrase||(decision==="approved"&&(!selected.bound||selected.strongConflict))} onClick={()=>void submit()}>Registrar decisão</button>
        <button className="ml-2 rounded-lg border px-3 py-2" disabled={busy} onClick={()=>setSelected(null)}>Cancelar</button>
      </section>}
      {busy&&<p role="status">Consultando servidor…</p>}
    </div>
  </ManagementDialog>;
}
