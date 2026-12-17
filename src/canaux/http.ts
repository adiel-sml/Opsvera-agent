// Petite adresse web du hub : reçoit les messages du formulaire de contact du site opsvera.fr.
// Seul le site, qui connaît HUB_SECRET, peut y déposer un message.
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { z } from "zod";
import type { Contact } from "../hub.js";

const TAILLE_MAX = 20_000;

export const SchemaContact = z.object({
  nom: z.string().trim().min(1).max(200),
  email: z.email().max(254),
  sujet: z.string().trim().max(300).default(""),
  message: z.string().trim().min(1).max(10_000),
});

/** Compare deux secrets en temps constant (via leur empreinte, pour gérer des longueurs différentes). */
export function secretValide(recu: string | undefined, attendu: string): boolean {
  if (!recu) return false;
  const a = createHash("sha256").update(recu).digest();
  const b = createHash("sha256").update(attendu).digest();
  return timingSafeEqual(a, b);
}

function repondre(res: ServerResponse, statut: number, corps: unknown): void {
  res.writeHead(statut, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(corps));
}

function lireCorps(req: IncomingMessage): Promise<string | null> {
  return new Promise((ok, ko) => {
    let taille = 0;
    const morceaux: Buffer[] = [];
    let trop = false;
    req.on("data", (m: Buffer) => {
      taille += m.length;
      if (taille > TAILLE_MAX) trop = true;
      else morceaux.push(m);
    });
    req.on("end", () => ok(trop ? null : Buffer.concat(morceaux).toString("utf8")));
    req.on("error", ko);
  });
}

export function creerServeurHttp(p: {
  /** Absent : l'entrée du formulaire est fermée (503). */
  secret?: string;
  recevoirContact: (c: Contact) => Promise<void>;
  journal?: Pick<Console, "error">;
}): Server {
  const journal = p.journal ?? console;
  return createServer(async (req, res) => {
    try {
      const chemin = new URL(req.url ?? "/", "http://hub").pathname;
      if (req.method === "GET" && chemin === "/sante") return repondre(res, 200, { ok: true });
      if (chemin !== "/entrees/contact") return repondre(res, 404, { erreur: "introuvable" });
      if (req.method !== "POST") return repondre(res, 405, { erreur: "méthode non permise" });
      if (!p.secret) return repondre(res, 503, { erreur: "entrée fermée" });

      const auth = req.headers.authorization;
      const jeton = auth?.startsWith("Bearer ") ? auth.slice(7) : undefined;
      if (!secretValide(jeton, p.secret)) return repondre(res, 401, { erreur: "non autorisé" });

      const corps = await lireCorps(req);
      if (corps === null) return repondre(res, 413, { erreur: "trop long" });
      let donnees: unknown;
      try {
        donnees = JSON.parse(corps);
      } catch {
        return repondre(res, 400, { erreur: "JSON invalide" });
      }
      const v = SchemaContact.safeParse(donnees);
      if (!v.success) return repondre(res, 400, { erreur: "champs invalides" });

      // On répond tout de suite au site ; l'analyse (quelques secondes) continue ensuite.
      repondre(res, 202, { recu: true });
      p.recevoirContact(v.data).catch((e) => journal.error("Message du site :", e instanceof Error ? e.message : e));
    } catch (e) {
      journal.error("Serveur HTTP :", e instanceof Error ? e.message : e);
      if (!res.headersSent) repondre(res, 500, { erreur: "erreur interne" });
    }
  });
}
