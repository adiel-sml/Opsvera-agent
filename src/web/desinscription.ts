// Liens de désinscription des e-mails de prospection : signés avec HUB_SECRET, ils ne servent qu'à l'adresse
// à laquelle ils ont été envoyés (personne ne peut désinscrire l'adresse d'un autre en devinant le lien).
import { createHmac, timingSafeEqual } from "node:crypto";

export const CHEMIN_DESINSCRIPTION = "/desinscription";

export function signatureDesinscription(email: string, secret: string): string {
  return createHmac("sha256", secret).update(`desinscription:${email.trim().toLowerCase()}`).digest("base64url").slice(0, 32);
}

export function signatureValide(email: string, signature: string, secret: string): boolean {
  const attendue = Buffer.from(signatureDesinscription(email, secret));
  const recue = Buffer.from(signature);
  return recue.length === attendue.length && timingSafeEqual(recue, attendue);
}

export function lienDesinscription(adresse: string, email: string, secret: string): string {
  const e = email.trim().toLowerCase();
  return `${adresse}${CHEMIN_DESINSCRIPTION}?${new URLSearchParams({ e, s: signatureDesinscription(e, secret) })}`;
}
