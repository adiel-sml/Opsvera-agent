// Les scripts facecam du jour (Ça Joue), envoyés un par message pour être faciles à lire face caméra.
import { executerAgent, type DefinitionAgent, type Limites } from "./agents/boucle.js";
import { resultats, SOURCE_FACECAM } from "./agents/facecam.js";
import { texteBrut } from "./canaux/bot.js";
import type { Store } from "./db/store.js";
import type { Ia } from "./ia.js";

const HISTORIQUE = 60;
const ETAT: Record<string, string> = {
  a_faire: "pas encore tourné", en_cours: "tourné", terminee: "publié", annulee: "bof", en_echec: "raté", en_attente_validation: "à valider",
};

export async function preparerEntreeScripts(store: Store, nombre: number, maintenant = new Date()): Promise<string> {
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full" }).format(maintenant);
  const jour = (d: Date) => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short" }).format(d);
  const passes = (await store.listerTaches({ limite: 1000 }))
    .filter((t) => t.source === SOURCE_FACECAM)
    .slice(0, HISTORIQUE)
    .map((t) => {
      const r = resultats(t.description)[0];
      return `- ${jour(new Date(t.cree_le))} · ${t.titre.replace(/^\[Facecam · /, "[")} (${ETAT[t.statut] ?? t.statut}${r ? ` ; ${r.replace(/^Résultat \([^)]*\) : /, "")}` : ""})`;
    });
  const notes = await store.listerConnaissances();
  return `Écris ${nombre} scripts facecam pour Ça Joue.

Nous sommes le ${date}.

Scripts déjà proposés (les plus récents d'abord) :
${passes.length ? passes.join("\n") : "(aucun pour l'instant)"}

Notes enregistrées :
${notes.length ? notes.map((n) => `[${n.sujet}]\n${n.contenu}`).join("\n\n") : "(aucune)"}`;
}

/** Lance l'agent et renvoie les messages à envoyer à Adiel, dans l'ordre. */
export function creerScriptsJour(p: { ia: Ia; store: Store; agent: DefinitionAgent; limites: Limites; nombre: number }) {
  return async (maintenant = new Date()): Promise<string[]> => {
    const avant = new Set((await p.store.listerTaches({ limite: 1000 })).map((t) => t.id));
    let mot: string;
    try {
      const r = await executerAgent({
        ia: p.ia,
        store: p.store,
        agent: p.agent,
        entree: await preparerEntreeScripts(p.store, p.nombre, maintenant),
        limites: p.limites,
        notifierApprobation: async () => {},
      });
      mot = texteBrut(r.texte);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await p.store.journaliser({ agent: "marketing", type: "erreur", contenu: { scripts: true, erreur: message } });
      mot = `L'agent des scripts a rencontré une erreur (${message}).`;
    }
    const scripts = (await p.store.listerTaches({ limite: 1000 }))
      .filter((t) => t.source === SOURCE_FACECAM && !avant.has(t.id))
      .sort((a, b) => a.id - b.id);
    const messages = [
      `🎬 ${scripts.length === 1 ? "Ton script facecam" : `Tes ${scripts.length} scripts facecam`} du jour\n\n${mot}`,
      ...scripts.map((t, i) => `${i + 1}/${scripts.length} · #${t.id} ${t.titre.replace(/^\[Facecam · ([^\]]+)\] /, "$1 · ")}\n\n${t.description}`),
    ];
    if (scripts.length) {
      messages.push(
        "Après le tournage, dis-moi par exemple « publiée #12, 3 400 vues », « tournée #13 » ou « bof #14 » : j'apprends ce qui marche.",
      );
    }
    await p.store.ajouterEchange(
      "directeur",
      `[Scripts] ${scripts.length} script(s) facecam proposé(s) : ${scripts.map((t) => `#${t.id} ${t.titre}`).join(" ; ") || "aucun"}.`,
    );
    return messages;
  };
}
