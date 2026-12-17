// Assemble le Directeur, la base et le bot : ce que fait le hub quand Adiel envoie une demande.
import { executerAgent, type DefinitionAgent, type Limites } from "./agents/boucle.js";
import type { Store } from "./db/store.js";
import type { Ia } from "./ia.js";

const NB_ECHANGES_CONTEXTE = 10;

/** Construit le message donné au Directeur : date du jour, notes enregistrées, derniers échanges, puis la demande. */
export async function preparerEntree(store: Store, demande: string, maintenant = new Date()): Promise<string> {
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full", timeStyle: "short" }).format(maintenant);
  // La demande vient d'être ajoutée aux échanges : on la retire du contexte pour ne pas la répéter.
  const echanges = (await store.derniersEchanges(NB_ECHANGES_CONTEXTE + 1)).slice(0, -1);
  const historique = echanges.length
    ? echanges.map((e) => `${e.role === "adiel" ? "Adiel" : "Toi"} : ${e.texte}`).join("\n")
    : "(aucun)";
  const notes = await store.listerConnaissances();
  const memoire = notes.length ? notes.map((n) => `[${n.sujet}]\n${n.contenu}`).join("\n\n") : "(aucune pour l'instant)";
  return `Nous sommes le ${date} (heure de Paris).\n\nNotes enregistrées :\n${memoire}\n\nÉchanges récents :\n${historique}\n\nNouvelle demande d'Adiel :\n${demande}`;
}

export function creerGestionnaire(p: {
  ia: Ia;
  store: Store;
  directeur: DefinitionAgent;
  limites: Limites;
  notifierApprobation: (id: number) => Promise<void>;
}) {
  return async (demande: string): Promise<string> => {
    const entree = await preparerEntree(p.store, demande);
    const r = await executerAgent({
      ia: p.ia,
      store: p.store,
      agent: p.directeur,
      entree,
      limites: p.limites,
      notifierApprobation: p.notifierApprobation,
    });
    return r.texte;
  };
}
