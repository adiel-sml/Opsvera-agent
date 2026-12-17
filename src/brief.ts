// Le brief du matin : la partie finances (agent Finance) et ce qui attend Adiel (calculé sans IA).
import { executerAgent, type DefinitionAgent, type Limites } from "./agents/boucle.js";
import { texteBrut } from "./canaux/bot.js";
import { jourParis, type Store } from "./db/store.js";
import type { Ia } from "./ia.js";

export type Periodicite = "mensuelle" | "trimestrielle";

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const iso = (a: number, m: number, j: number) => `${a}-${String(m).padStart(2, "0")}-${String(j).padStart(2, "0")}`;
const dernierJour = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate(); // m de 1 à 12
const ecartJours = (de: string, a: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);

/**
 * Prochaine déclaration de chiffre d'affaires d'un micro-entrepreneur à l'URSSAF.
 * Mensuelle : le CA du mois M se déclare au plus tard le dernier jour du mois M+1.
 * Trimestrielle : 30 avril (T1), 31 juillet (T2), 31 octobre (T3), 31 janvier (T4 de l'année précédente).
 */
export function prochaineEcheanceUrssaf(aujourdhui: string, p: Periodicite): { limite: string; periode: string; jours: number } {
  const [a, m] = aujourdhui.split("-").map(Number);
  if (p === "mensuelle") {
    const limite = iso(a, m, dernierJour(a, m));
    const [ap, mp] = m === 1 ? [a - 1, 12] : [a, m - 1];
    return { limite, periode: `${MOIS[mp - 1]} ${ap}`, jours: ecartJours(aujourdhui, limite) };
  }
  const candidats = [
    { limite: iso(a, 1, 31), periode: `4e trimestre ${a - 1}` },
    { limite: iso(a, 4, 30), periode: `1er trimestre ${a}` },
    { limite: iso(a, 7, 31), periode: `2e trimestre ${a}` },
    { limite: iso(a, 10, 31), periode: `3e trimestre ${a}` },
    { limite: iso(a + 1, 1, 31), periode: `4e trimestre ${a}` },
  ];
  const c = candidats.find((x) => x.limite >= aujourdhui)!;
  return { ...c, jours: ecartJours(aujourdhui, c.limite) };
}

export interface ReglagesBrief {
  periodiciteUrssaf?: Periodicite;
  seuilTvaEur: number;
}

export async function preparerEntreeBrief(store: Store, r: ReglagesBrief, maintenant = new Date()): Promise<string> {
  const aujourdhui = jourParis(maintenant);
  const hier = jourParis(new Date(maintenant.getTime() - 86_400_000));
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full" }).format(maintenant);
  const urssaf = r.periodiciteUrssaf
    ? (() => {
        const e = prochaineEcheanceUrssaf(aujourdhui, r.periodiciteUrssaf);
        return `déclaration ${r.periodiciteUrssaf} du CA de ${e.periode}, au plus tard le ${e.limite} (dans ${e.jours} jour${e.jours > 1 ? "s" : ""})`;
      })()
    : "périodicité inconnue (mensuelle ou trimestrielle) : invite Adiel à la préciser";
  const notes = await store.listerConnaissances();
  const memoire = notes.length ? notes.map((n) => `[${n.sujet}]\n${n.contenu}`).join("\n\n") : "(aucune)";
  return `Prépare le brief financier de ce matin.

Nous sommes le ${date} (${aujourdhui}, heure de Paris). Hier : ${hier}. Mois en cours : depuis le ${aujourdhui.slice(0, 8)}01. Année en cours : depuis le ${aujourdhui.slice(0, 4)}-01-01.
Échéance URSSAF : ${urssaf}.
Seuil de franchise en base de TVA retenu : ${r.seuilTvaEur.toLocaleString("fr-FR")} € de CA annuel (à vérifier chaque année).

Notes enregistrées :
${memoire}`;
}

/** Ce qui attend Adiel : calculé directement depuis la base, sans IA. */
export async function resumeATraiter(store: Store): Promise<string> {
  const propositions = await store.listerApprobations("en_attente");
  const taches = (await store.listerTaches({ limite: 100 })).filter((t) => t.statut === "a_faire" || t.statut === "en_cours");
  const lignes: string[] = [];
  if (propositions.length) lignes.push(`- ${propositions.length} proposition${propositions.length > 1 ? "s" : ""} à valider (/attente)`);
  const messages = taches.filter((t) => t.source === "formulaire");
  if (messages.length) lignes.push(`- ${messages.length} message${messages.length > 1 ? "s" : ""} du site à traiter toi-même`);
  for (const t of taches.filter((x) => x.source !== "formulaire").slice(0, 5)) lignes.push(`- #${t.id} ${t.titre}`);
  return lignes.length ? `À traiter :\n${lignes.join("\n")}` : "À traiter : rien, tout est à jour.";
}

export function creerBrief(p: { ia: Ia; store: Store; finance: DefinitionAgent; limites: Limites; reglages: ReglagesBrief }) {
  return async (maintenant = new Date()): Promise<string> => {
    let finances: string;
    try {
      const r = await executerAgent({
        ia: p.ia,
        store: p.store,
        agent: p.finance,
        entree: await preparerEntreeBrief(p.store, p.reglages, maintenant),
        limites: p.limites,
        notifierApprobation: async () => {},
      });
      finances = texteBrut(r.texte);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await p.store.journaliser({ agent: "finance", type: "erreur", contenu: { erreur: message } });
      finances = `La partie finances n'a pas pu être préparée (${message}).`;
    }
    const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" }).format(maintenant);
    const brief = `☀️ Brief du ${date}\n\n${finances}\n\n${await resumeATraiter(p.store)}`;
    await p.store.ajouterEchange("directeur", `[Finance] ${brief}`);
    return brief;
  };
}
