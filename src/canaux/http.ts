// Petite adresse web du hub : reçoit les messages du formulaire de contact du site opsvera.fr.
// Seul le site, qui connaît HUB_SECRET, peut y déposer un message.
import { createHash, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { z } from "zod";
import type { Store } from "../db/store.js";
import type { Contact } from "../hub.js";
import { CHEMIN_DESINSCRIPTION, signatureValide } from "../web/desinscription.js";
import { COOKIE_EFFACE, cookieSession, fermerSession, lireCookie, NOM_COOKIE, sessionValide, utiliserLien } from "../web/acces.js";
import {
  CHEMIN_POLICE, pageApercu, pageConnaissances, pageConnecte, pageConnexion, pageAgent, pageDesinscription, pageDesinscrit, pageEquipe, pageJournal,
  pageNonConnecte, pagePropositions, pageTaches,
} from "../web/pages.js";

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

// Aucun script autorisé : même un texte mal échappé ne pourrait rien exécuter.
const ENTETES_PAGE = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
};

function envoyerPage(res: ServerResponse, statut: number, corps: string, entetes: Record<string, string> = {}): void {
  res.writeHead(statut, { ...ENTETES_PAGE, ...entetes });
  res.end(corps);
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
  /** Tableau de bord (lecture seule), ouvert par un lien envoyé par le bot. */
  tableau?: { store: Store; budgetJourUsd: number; horaires?: Record<string, string> };
  /** Désinscription des e-mails de prospection (liens signés avec HUB_SECRET). */
  desinscription?: { store: Store; secret: string };
  journal?: Pick<Console, "error">;
}): Server {
  const journal = p.journal ?? console;
  return createServer(async (req, res) => {
    try {
      const chemin = new URL(req.url ?? "/", "http://hub").pathname;
      if (req.method === "GET" && chemin === "/sante") return repondre(res, 200, { ok: true });
      if (p.tableau && (chemin === "/connexion" || chemin === "/deconnexion" || chemin === "/tableau" || chemin.startsWith("/tableau/"))) {
        return await servirTableau(req, res, p.tableau, chemin);
      }
      if (p.desinscription && chemin === CHEMIN_DESINSCRIPTION) return await servirDesinscription(req, res, p.desinscription);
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

/**
 * GET : la page avec le bouton « Me désinscrire ». POST : le bouton, ou le désabonnement en un clic des messageries
 * (RFC 8058, adresse et signature dans l'URL).
 */
async function servirDesinscription(req: IncomingMessage, res: ServerResponse, d: { store: Store; secret: string }) {
  const url = new URL(req.url ?? "/", "http://hub");
  let e = url.searchParams.get("e") ?? "";
  let s = url.searchParams.get("s") ?? "";
  if (req.method === "POST") {
    const corps = new URLSearchParams((await lireCorps(req)) ?? "");
    e = corps.get("e") ?? e;
    s = corps.get("s") ?? s;
  } else if (req.method !== "GET") {
    return envoyerPage(res, 405, pageDesinscrit(false));
  }
  e = e.trim().toLowerCase();
  if (!e || e.length > 254 || !signatureValide(e, s, d.secret)) return envoyerPage(res, 400, pageDesinscrit(false));
  if (req.method === "GET") return envoyerPage(res, 200, pageDesinscription(e, s));
  await d.store.ajouterOpposition(e);
  await d.store.journaliser({ agent: "hub", type: "info", contenu: { desinscription: e } });
  return envoyerPage(res, 200, pageDesinscrit(true));
}

let police: Promise<Buffer | null> | undefined;
function lirePolice(): Promise<Buffer | null> {
  police ??= readFile(createRequire(import.meta.url).resolve("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2")).catch(() => null);
  return police;
}

async function servirTableau(
  req: IncomingMessage,
  res: ServerResponse,
  t: { store: Store; budgetJourUsd: number; horaires?: Record<string, string> },
  chemin: string,
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://hub");
  const cookie = lireCookie(req.headers.cookie, NOM_COOKIE);

  // Le lien du bot mène à une page avec un bouton : un aperçu de lien qui ferait un GET ne « consomme » pas le lien.
  if (chemin === "/connexion" && req.method === "GET") {
    return envoyerPage(res, 200, pageConnexion(url.searchParams.get("jeton") ?? ""));
  }
  if (chemin === "/connexion" && req.method === "POST") {
    const corps = await lireCorps(req);
    const jeton = new URLSearchParams(corps ?? "").get("jeton") ?? "";
    const session = await utiliserLien(t.store, jeton);
    if (!session) {
      return envoyerPage(res, 403, pageNonConnecte(
        "Ce lien a déjà servi ou a expiré. Si tu as déjà touché « Entrer » dans Telegram, c'est là que tu es connecté. "
        + "Pour Safari : envoie /tableau au bot et ouvre le nouveau lien directement dans Safari.",
      ));
    }
    return envoyerPage(res, 200, pageConnecte(), { "set-cookie": cookieSession(session) });
  }
  if (chemin === "/deconnexion" && req.method === "POST") {
    await fermerSession(t.store, cookie);
    res.writeHead(303, { location: "/tableau", "set-cookie": COOKIE_EFFACE, "cache-control": "no-store" });
    return void res.end();
  }
  // La police Inter (celle du site opsvera.fr) : publique, servie sans session pour la page de connexion aussi.
  if (chemin === CHEMIN_POLICE && req.method === "GET") {
    const police = await lirePolice();
    if (!police) return envoyerPage(res, 404, pageNonConnecte("Introuvable."));
    res.writeHead(200, { "content-type": "font/woff2", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" });
    return void res.end(police);
  }
  if (req.method !== "GET") return envoyerPage(res, 405, pageNonConnecte("Méthode non permise."));
  if (!(await sessionValide(t.store, cookie))) return envoyerPage(res, 401, pageNonConnecte());

  const q = url.searchParams;
  switch (chemin) {
    case "/tableau":
      return envoyerPage(res, 200, await pageApercu(t.store, t.budgetJourUsd));
    case "/tableau/taches":
      return envoyerPage(res, 200, await pageTaches(t.store, q));
    case "/tableau/propositions":
      return envoyerPage(res, 200, await pagePropositions(t.store));
    case "/tableau/journal":
      return envoyerPage(res, 200, await pageJournal(t.store, q));
    case "/tableau/connaissances":
      return envoyerPage(res, 200, await pageConnaissances(t.store));
    case "/tableau/equipe":
      return envoyerPage(res, 200, await pageEquipe(t.store));
    default: {
      const agent = /^\/tableau\/equipe\/([a-z]+)$/.exec(chemin);
      const corps = agent ? await pageAgent(t.store, agent[1], t.horaires) : null;
      return corps ? envoyerPage(res, 200, corps) : envoyerPage(res, 404, pageNonConnecte("Page introuvable."));
    }
  }
}
