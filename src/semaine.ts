// Les idées de publications de la semaine (agent Marketing), envoyées une par message pour être faciles à copier.
import { executerAgent, type DefinitionAgent, type Limites } from "./agents/boucle.js";
import { SOURCE_MARKETING } from "./agents/marketing.js";
import { texteBrut } from "./canaux/bot.js";
import type { Store } from "./db/store.js";
import type { Ia } from "./ia.js";

const NB_IDEES_PASSEES = 40;
/** Au-delà de ce nombre d'idées pas encore faites, on les rappelle au lieu de payer pour en écrire d'autres. */
export const IDEES_EN_ATTENTE_MAX = 5;

export async function preparerEntreeIdees(store: Store, maintenant = new Date()): Promise<string> {
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full" }).format(maintenant);
  const passees = (await store.listerTaches({ limite: 500 }))
    .filter((t) => t.source === SOURCE_MARKETING)
    .slice(0, NB_IDEES_PASSEES)
    .map((t) => `- ${t.titre} (${t.statut === "terminee" ? "publiée" : t.statut === "annulee" ? "écartée" : "pas encore faite"})`);
  const notes = await store.listerConnaissances();
  const memoire = notes.length ? notes.map((n) => `[${n.sujet}]\n${n.contenu}`).join("\n\n") : "(aucune)";
  return `Prépare les idées de publications de la semaine.

Nous sommes le ${date}.

Idées déjà proposées (les plus récentes d'abord) :
${passees.length ? passees.join("\n") : "(aucune pour l'instant)"}

Notes enregistrées :
${memoire}`;
}

/** Lance l'agent Marketing et renvoie les messages à envoyer à Adiel, dans l'ordre. */
export function creerIdeesSemaine(p: { ia: Ia; store: Store; marketing: DefinitionAgent; limites: Limites }) {
  return async (maintenant = new Date(), encore = false): Promise<string[]> => {
    const ouvertes = (await p.store.listerTaches({ limite: 500 }))
      .filter((t) => t.source === SOURCE_MARKETING && (t.statut === "a_faire" || t.statut === "en_cours"));
    if (!encore && ouvertes.length >= IDEES_EN_ATTENTE_MAX) {
      return [
        `📣 Tu as déjà ${ouvertes.length} idées pas encore faites, je n'en écris pas d'autres pour ne pas dépenser pour rien :\n\n`
        + ouvertes.slice(0, 10).map((t) => `#${t.id} ${t.titre}`).join("\n")
        + "\n\nDis au Directeur « publiée #12 » ou « écarte #13 » pour faire le tri, ou envoie « /idees encore » pour en avoir quand même.",
      ];
    }
    const avant = new Set((await p.store.listerTaches({ limite: 500 })).map((t) => t.id));
    let mot: string;
    try {
      const r = await executerAgent({
        ia: p.ia,
        store: p.store,
        agent: p.marketing,
        entree: await preparerEntreeIdees(p.store, maintenant),
        limites: p.limites,
        notifierApprobation: async () => {},
      });
      mot = texteBrut(r.texte);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await p.store.journaliser({ agent: "marketing", type: "erreur", contenu: { erreur: message } });
      mot = `L'agent Marketing a rencontré une erreur (${message}).`;
    }
    const idees = (await p.store.listerTaches({ limite: 500 }))
      .filter((t) => t.source === SOURCE_MARKETING && !avant.has(t.id))
      .sort((a, b) => a.id - b.id);
    const messages = [
      `📣 Idées de publications de la semaine (${idees.length})\n\n${mot}`,
      ...idees.map((t) => `#${t.id} ${t.titre}\n\n${t.description}`),
    ];
    if (idees.length) {
      messages.push(
        "Rien n'est publié : à toi de choisir. Dis au Directeur « publiée #12 » ou « écarte #13 » pour tenir la liste à jour.",
      );
    }
    await p.store.ajouterEchange(
      "directeur",
      `[Marketing] ${idees.length} idée(s) proposée(s) : ${idees.map((t) => `#${t.id} ${t.titre}`).join(" ; ") || "aucune"}. ${mot}`,
    );
    return messages;
  };
}
