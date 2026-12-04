// Carregado no navegador só pelo harness de verificação: entra no Auth do emulador com e-mail e senha.
import { auth, functions, db } from "../../src/lib/firebase";
import { signInWithEmailAndPassword } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { doc, getDoc } from "firebase/firestore";

(window as any).__e2eLogin = async (email: string, password: string) => (await signInWithEmailAndPassword(auth, email, password)).user.uid;
(window as any).__e2eReady = true;

// Somente homologação (emulador): chama um callable real do backend com a sessão do usuário atual (o mesmo caminho do app).
(window as any).__e2eCall = async (name: string, data: unknown) => (await httpsCallable(functions, name)(data)).data;

// Somente homologação: leitura de documento pelo cliente real (regras reais) — devolve {ok,data} ou {denied:code}.
(window as any).__e2eGetDoc = async (path: string) => {
  try { const snap = await getDoc(doc(db, path)); return { ok: true, exists: snap.exists(), data: snap.exists() ? JSON.parse(JSON.stringify(snap.data())) : null }; }
  catch (error: any) { return { ok: false, denied: String(error?.code || error?.message || error) }; }
};
