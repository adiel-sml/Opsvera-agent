// La prospection FlashDevis du jour : des artisans du bâtiment créés récemment (Sirene), un e-mail préparé
// pour chacun de ceux qui publient une adresse professionnelle. Chaque e-mail attend le « Valider » d'Adiel.
import { executerAgent, type Limites } from "./agents/boucle.js";
import { prospection, type CampagneProspection } from "./agents/prospection.js";
import { texteBrut } from "./canaux/bot.js";
import type { Store } from "./db/store.js";
import type { Effort, Ia } from "./ia.js";
import type { EntrepriseSirene, SireneLecture } from "./sirene.js";

/** Entreprises étudiées par e-mail à préparer : la plupart n'ont pas d'adresse publique. */
const CANDIDATS_PAR_EMAIL = 4;

export interface ReglagesProspection {
  nombre: number;
  ageMinJours: number;
  ageMaxJours: number;
  departements: string[];
  modele: string;
  effort: Effort;
  signature: string;
}

export function piedProspection(signature: string, lien: (email: string) => string) {
  return (p: { email: string; entreprise: EntrepriseSirene; source: string }) => {
    let site = p.source;
    try {
      site = new URL(p.source).hostname.replace(/^www\./, "");
    } catch {}
    return `${signature}\n\n—\nVous recevez ce message car ${p.entreprise.enseigne ?? p.entreprise.nom} a été créée récemment dans le bâtiment `
      + `(base publique Sirene de l'INSEE) et que cette adresse est publiée sur ${site}. Sans réponse de votre part, `
      + `nous ne vous écrirons plus.\nNe plus recevoir nos messages : ${lien(p.email)}`;
  };
}

export async function preparerEntreeProspection(store: Store, candidats: EntrepriseSirene[], nombre: number, maintenant = new Date()) {
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full" }).format(maintenant);
  const notes = await store.listerConnaissances();
  const ligne = (e: EntrepriseSirene) =>
    `- SIREN ${e.siren} · ${e.nom}${e.enseigne ? ` (enseigne « ${e.enseigne} »)` : ""} · ${e.libelleActivite} · `
    + `${e.commune} (${e.codePostal}) · créée le ${e.creeeLe} · ${e.individuelle ? "entreprise individuelle" : "société"}`;
  return `Prépare ${nombre} e-mail${nombre > 1 ? "s" : ""} de prospection FlashDevis.

Nous sommes le ${date}.

Entreprises du jour (base Sirene), à étudier dans l'ordre :
${candidats.map(ligne).join("\n")}

Notes enregistrées :
${notes.length ? notes.map((n) => `[${n.sujet}]\n${n.contenu}`).join("\n\n") : "(aucune)"}`;
}

export function creerProspection(p: {
  ia: Ia;
  store: Store;
  sirene?: SireneLecture;
  limites: Limites;
  reglages: ReglagesProspection;
  /** Lien de désinscription signé ; absent : la prospection ne démarre pas. */
  lienDesinscription?: (email: string) => string;
  notifierApprobation: (id: number) => Promise<void>;
  /** Pour vérifier que l'adresse figure bien sur la page source. */
  fetch?: typeof fetch;
}) {
  return async (maintenant = new Date()): Promise<string> => {
    if (!p.sirene) {
      return "🔎 Prospection en pause : la clé de l'API Sirene (INSEE_SIRENE_CLE) n'est pas encore dans Railway.";
    }
    if (!p.lienDesinscription) {
      return "🔎 Prospection en pause : il faut HUB_SECRET et l'adresse publique du hub pour les liens de désinscription.";
    }
    const r = p.reglages;
    let candidats: EntrepriseSirene[];
    try {
      const trouves = await p.sirene.nouvellesEntreprises({
        maintenant, ageMinJours: r.ageMinJours, ageMaxJours: r.ageMaxJours, departements: r.departements,
      });
      const connus = await p.store.sirensConnus(trouves.map((e) => e.siren));
      candidats = trouves.filter((e) => !connus.has(e.siren)).slice(0, r.nombre * CANDIDATS_PAR_EMAIL);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await p.store.journaliser({ agent: "prospection", type: "erreur", contenu: { prospection: true, erreur: message } });
      return `🔎 Prospection : la base Sirene n'a pas répondu (${message}). Je réessaie demain.`;
    }
    if (!candidats.length) return "🔎 Prospection : aucune nouvelle entreprise du bâtiment à étudier aujourd'hui.";

    const campagne: CampagneProspection = {
      candidats: new Map(candidats.map((e) => [e.siren, e])),
      nombre: r.nombre,
      pied: piedProspection(r.signature, p.lienDesinscription),
      fetch: p.fetch ?? fetch,
      proposes: [],
      ecartes: [],
    };
    let mot: string;
    let cout = 0;
    try {
      const res = await executerAgent({
        ia: p.ia,
        store: p.store,
        agent: prospection(r.modele, r.effort, campagne),
        entree: await preparerEntreeProspection(p.store, candidats, r.nombre, maintenant),
        limites: p.limites,
        notifierApprobation: p.notifierApprobation,
      });
      mot = texteBrut(res.texte);
      cout = res.coutUsd;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await p.store.journaliser({ agent: "prospection", type: "erreur", contenu: { prospection: true, erreur: message } });
      mot = `L'agent de prospection a rencontré une erreur (${message}).`;
    }
    const n = campagne.proposes.length;
    const resume = `🔎 Prospection FlashDevis : ${n} e-mail${n > 1 ? "s" : ""} à valider${n ? " (ci-dessus)" : ""}, `
      + `${campagne.ecartes.length} entreprise${campagne.ecartes.length > 1 ? "s" : ""} écartée${campagne.ecartes.length > 1 ? "s" : ""}`
      + ` · coût ${cout.toFixed(2)} $\n\n${mot}`;
    await p.store.ajouterEchange("directeur", `[Prospection] ${resume}`.slice(0, 2000));
    return resume;
  };
}
