import React, { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, LoaderCircle, ShieldAlert, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { useOrganization } from "../../pages/competitions/useOrganization";
import {
  arenaBetaAccessService,
  type ArenaBetaPassRecord,
  type ArenaBetaTargetType,
} from "../../services/arenaBetaAccessService";

type Props = { children: ReactNode };

export default function ArenaBetaAccessGate({ children }: Props) {
  const navigate = useNavigate();
  const { currentUser, activeRole } = useSessionStore();
  const { activeCompanyId } = useCompanyStore();
  const isOrganization = useOrganization();
  const targetType: ArenaBetaTargetType = activeRole === "admin" ? "company" : "driver";
  const targetId =
    targetType === "company"
      ? String(activeCompanyId || "")
      : String(currentUser?.id || "");
  const [pass, setPass] = useState<ArenaBetaPassRecord | null | undefined>(undefined);
  const [loadError, setLoadError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (isOrganization) {
      setPass(null);
      setLoadError(false);
      return;
    }
    if (!targetId) {
      setPass(null);
      setLoadError(false);
      return;
    }

    setPass(undefined);
    setLoadError(false);
    return arenaBetaAccessService.subscribeAccess(targetType, targetId, {
      onData: (nextPass) => {
        setPass(nextPass);
        setLoadError(false);
      },
      onError: () => {
        setPass(null);
        setLoadError(true);
      },
    });
  }, [isOrganization, targetId, targetType, retryKey]);

  if (isOrganization) return <>{children}</>;

  const goBack = () => navigate(activeRole === "admin" ? "/admin" : "/driver");
  const heading = "Acesso à Arena Beta";
  const message = loadError
    ? "Não foi possível validar o passe deste perfil. Verifique a conexão e tente novamente."
    : targetType === "company" && !targetId
      ? "Selecione uma empresa para verificar o passe de acesso."
      : pass?.status === "revoked"
        ? "O passe deste perfil foi revogado. Solicite uma nova liberação ao Painel Sênior."
        : "Este perfil ainda não possui um passe Beta ativo. Solicite a liberação ao Painel Sênior.";

  if (!targetId || pass === null || pass?.status !== "active") {
    if (pass === undefined && targetId) {
      return (
        <main className="min-h-[65vh] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 text-center shadow-xl dark:border-slate-800 dark:bg-[#111827]">
            <LoaderCircle className="mx-auto mb-3 animate-spin text-indigo-500" size={30} />
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">{heading}</h1>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Verificando a liberação deste perfil…</p>
          </div>
        </main>
      );
    }

    return (
      <main className="min-h-[65vh] flex items-center justify-center p-4">
        <section className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#111827] sm:p-8">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
            <ShieldAlert size={28} />
          </div>
          <p className="text-center text-[11px] font-bold uppercase tracking-[0.18em] text-indigo-600 dark:text-indigo-300">NVU · Arena</p>
          <h1 className="mt-2 text-center text-xl font-bold text-slate-900 dark:text-white">{heading}</h1>
          <p className="mt-3 text-center text-sm leading-6 text-slate-600 dark:text-slate-300">{message}</p>
          <p className="mt-3 rounded-xl bg-slate-50 p-3 text-center text-xs leading-5 text-slate-500 dark:bg-slate-900 dark:text-slate-400">
            Os passes são independentes: o passe da empresa não libera automaticamente seus motoristas, e o passe do motorista não libera a empresa. A validade é livre, sem vencimento automático.
          </p>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            {loadError && (
              <button
                type="button"
                onClick={() => setRetryKey((value) => value + 1)}
                className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white hover:bg-indigo-700"
              >
                <ShieldCheck size={16} /> Tentar novamente
              </button>
            )}
            <button
              type="button"
              onClick={goBack}
              className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ArrowLeft size={16} /> Voltar ao painel
            </button>
          </div>
        </section>
      </main>
    );
  }

  return <>{children}</>;
}
