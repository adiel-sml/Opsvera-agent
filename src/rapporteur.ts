// Le rapport d'affaires de la semaine : le rapporteur cherche, chaque affaire arrive dans un message à part.
import { executerAgent, type Limites } from "./agents/boucle.js";
import { rapporteur, SOURCE_RAPPORTEUR } from "./agents/rapporteur.js";
import { texteBrut } from "./canaux/bot.js";
import type { Store } from "./db/store.js";
import type { Effort, Ia } from "./ia.js";

export async function preparerEntreeRapport(store: Store, maintenant = new Date()): Promise<string> {
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full" }).format(maintenant);
  const passees = (await store.listerTaches({ limite: 500 }))
    .filter((t) => t.source === SOURCE_RAPPORTEUR)
    .slice(0, 40)
    .map((t) => `- ${t.titre} (${t.statut === "terminee" ? "faite" : t.statut === "en_cours" ? "retenue, en cours" : t.statut === "annulee" ? "écartée" : "pas encore regardée"})`);
  const notes = await store.listerConnaissances();
  return `Prépare le rapport d'affaires de la semaine.

Nous sommes le ${date}.

Affaires déjà rapportées (les plus récentes d'abord) :
${passees.length ? passees.join("\n") : "(aucune pour l'instant)"}

Notes enregistrées :
${notes.length ? notes.map((n) => `[${n.sujet}]\n${n.contenu}`).join("\n\n") : "(aucune)"}`;
}

export interface ReglagesRapport {
  modele: string;
  effort: Effort;
  recherches: number;
}

export function creerRapport(p: { ia: Ia; store: Store; limites: Limites; reglages: ReglagesRapport; fetch?: typeof fetch }) {
  return async (maintenant = new Date()): Promise<string[]> => {
    const deja = new Set((await p.store.listerTaches({ limite: 500 })).map((t) => t.id));
    let mot: string;
    let cout = 0;
    try {
      const r = await executerAgent({
        ia: p.ia,
        store: p.store,
        agent: rapporteur(p.reglages.modele, p.reglages.effort, p.reglages.recherches, p.fetch ?? fetch),
        entree: await preparerEntreeRapport(p.store, maintenant),
        limites: p.limites,
        notifierApprobation: async () => {},
      });
      mot = texteBrut(r.texte);
      cout = r.coutUsd;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await p.store.journaliser({ agent: "rapporteur", type: "erreur", contenu: { erreur: message } });
      mot = `Le rapporteur a rencontré une erreur (${message}).`;
    }
    const affaires = (await p.store.listerTaches({ limite: 500 }))
      .filter((t) => t.source === SOURCE_RAPPORTEUR && !deja.has(t.id))
      .sort((a, b) => a.id - b.id);
    const n = affaires.length;
    const messages = [
      `💼 Rapport d'affaires de la semaine : ${n ? `${n} affaire${n > 1 ? "s" : ""}` : "rien de solide cette semaine"} · coût ${cout.toFixed(2)} $\n\n${mot}`,
      ...affaires.map((t) => `#${t.id} ${t.titre}\n\n${t.description}`),
    ];
    if (n) messages.push("Dis au Directeur « je retiens #12 », « faite #12 » ou « écarte #13 » : le rapporteur en tient compte la semaine suivante.");
    await p.store.ajouterEchange(
      "directeur",
      `[Affaires] ${n} affaire(s) rapportée(s) : ${affaires.map((t) => `#${t.id} ${t.titre}`).join(" ; ") || "aucune"}. ${mot}`.slice(0, 2000),
    );
    return messages;
  };
}
