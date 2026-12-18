// Accès au tableau de bord, sans mot de passe : le bot (qui n'obéit qu'à Adiel) envoie un lien à usage unique,
// valable 10 minutes ; l'ouvrir crée une session de 30 jours, gardée dans un cookie protégé.
// Seule l'empreinte (SHA-256) des jetons est enregistrée dans la base, jamais le jeton lui-même.
import { createHash, randomBytes } from "node:crypto";
import type { Store } from "../db/store.js";

export const DUREE_LIEN_MS = 10 * 60_000;
export const DUREE_SESSION_MS = 30 * 24 * 3600_000;
export const NOM_COOKIE = "hub_session";

const empreinte = (jeton: string) => createHash("sha256").update(jeton).digest("hex");
const cleLien = (jeton: string) => `acces:lien:${empreinte(jeton)}`;
const cleSession = (jeton: string) => `acces:session:${empreinte(jeton)}`;
const nouveauJeton = () => randomBytes(32).toString("base64url");

interface Expiration {
  expire: number;
}

/** Crée un lien de connexion et renvoie son jeton. */
export async function creerLien(store: Store, maintenant = Date.now()): Promise<string> {
  const jeton = nouveauJeton();
  await store.setParametre(cleLien(jeton), { expire: maintenant + DUREE_LIEN_MS } satisfies Expiration);
  return jeton;
}

/** Utilise un lien (une seule fois). Renvoie le jeton de la session créée, ou null si le lien est invalide ou expiré. */
export async function utiliserLien(store: Store, jeton: string, maintenant = Date.now()): Promise<string | null> {
  if (!jeton || jeton.length > 100) return null;
  const lien = await store.getParametre<Expiration>(cleLien(jeton));
  if (!lien) return null;
  await store.supprimerParametre(cleLien(jeton));
  if (lien.expire < maintenant) return null;
  const session = nouveauJeton();
  await store.setParametre(cleSession(session), { expire: maintenant + DUREE_SESSION_MS } satisfies Expiration);
  return session;
}

export async function sessionValide(store: Store, jeton: string | undefined, maintenant = Date.now()): Promise<boolean> {
  if (!jeton || jeton.length > 100) return false;
  const s = await store.getParametre<Expiration>(cleSession(jeton));
  if (!s) return false;
  if (s.expire < maintenant) {
    await store.supprimerParametre(cleSession(jeton));
    return false;
  }
  return true;
}

export async function fermerSession(store: Store, jeton: string | undefined): Promise<void> {
  if (jeton && jeton.length <= 100) await store.supprimerParametre(cleSession(jeton));
}

export function lireCookie(entete: string | undefined, nom: string): string | undefined {
  for (const morceau of (entete ?? "").split(";")) {
    const [k, ...v] = morceau.trim().split("=");
    if (k === nom) return v.join("=");
  }
  return undefined;
}

export function cookieSession(jeton: string): string {
  return `${NOM_COOKIE}=${jeton}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${DUREE_SESSION_MS / 1000}`;
}

export const COOKIE_EFFACE = `${NOM_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
