// Carregado no navegador só pelo harness de verificação: entra no Auth do emulador com e-mail e senha.
import { auth } from "../../src/lib/firebase";
import { signInWithEmailAndPassword } from "firebase/auth";

(window as any).__e2eLogin = async (email: string, password: string) => (await signInWithEmailAndPassword(auth, email, password)).user.uid;
(window as any).__e2eReady = true;
