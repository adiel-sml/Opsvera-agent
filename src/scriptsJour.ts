// Les scripts facecam du jour (Ça Joue), envoyés un par message pour être faciles à lire face caméra.
import { executerAgent, type DefinitionAgent, type ImageEntree, type Limites } from "./agents/boucle.js";
import { SOURCE_COMMENTAIRE } from "./agents/commentaires.js";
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
      const format = /^Format : ([^·\n]+)/.exec(t.description)?.[1].trim();
      return `- ${jour(new Date(t.cree_le))} · ${format ? `${format} · ` : ""}${t.titre.replace(/^\[Facecam · /, "[")} (${ETAT[t.statut] ?? t.statut}${r ? ` ; ${r.replace(/^Résultat \([^)]*\) : /, "")}` : ""})`;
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
/** `agent` peut être une fabrique : l'agent des scripts garde en mémoire les formats déjà pris, il en faut un neuf par jour. */
export function creerScriptsJour(p: { ia: Ia; store: Store; agent: DefinitionAgent | (() => DefinitionAgent); limites: Limites; nombre: number }) {
  return async (maintenant = new Date()): Promise<string[]> => {
    const avant = new Set((await p.store.listerTaches({ limite: 1000 })).map((t) => t.id));
    let mot: string;
    try {
      const r = await executerAgent({
        ia: p.ia,
        store: p.store,
        agent: typeof p.agent === "function" ? p.agent() : p.agent,
        entree: await preparerEntreeScripts(p.store, p.nombre, maintenant),
        limites: p.limites,
        notifierApprobation: async () => {},
      });
      mot = texteBrut(r.texte);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await p.store.journaliser({ agent: "scripts", type: "erreur", contenu: { scripts: true, erreur: message } });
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

/** Ce qu'Adiel envoie pour répondre à un commentaire : le texte (avec, peut-être, « #12 » pour la vidéo) et des captures. */
export interface DemandeCommentaire {
  texte: string;
  images: ImageEntree[];
}

export async function preparerEntreeCommentaire(store: Store, d: DemandeCommentaire, maintenant = new Date()): Promise<string> {
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full" }).format(maintenant);
  const ref = /#(\d+)/.exec(d.texte);
  const video = ref ? await store.getTache(Number(ref[1])) : null;
  const recents = (await store.listerTaches({ limite: 1000 }))
    .filter((t) => t.source === SOURCE_FACECAM)
    .slice(0, 10)
    .map((t) => `- #${t.id} ${t.titre.replace(/^\[Facecam · /, "[")}`);
  const notes = await store.listerConnaissances();
  const message = d.texte.trim()
    ? `Ce qu'Adiel a envoyé :\n${d.texte.trim()}`
    : "Adiel n'a envoyé que la capture d'écran.";
  return `Propose la réponse à ce commentaire${d.images.length ? ` (capture${d.images.length > 1 ? "s" : ""} d'écran ci-jointe${d.images.length > 1 ? "s" : ""})` : ""}.

Nous sommes le ${date}.

${message}

${video ? `Script de la vidéo concernée (#${video.id}) :\n${video.titre}\n${video.description}` : "Vidéo concernée : non précisée."}

Derniers scripts proposés :
${recents.length ? recents.join("\n") : "(aucun)"}

Notes enregistrées :
${notes.length ? notes.map((n) => `[${n.sujet}]\n${n.contenu}`).join("\n\n") : "(aucune)"}`;
}

/** Lance l'agent des commentaires et renvoie les messages à envoyer à Adiel, dans l'ordre. */
export function creerReponseCommentaire(p: { ia: Ia; store: Store; agent: DefinitionAgent; limites: Limites }) {
  return async (d: DemandeCommentaire, maintenant = new Date()): Promise<string[]> => {
    const avant = new Set((await p.store.listerTaches({ limite: 1000 })).map((t) => t.id));
    let mot: string;
    try {
      const r = await executerAgent({
        ia: p.ia,
        store: p.store,
        agent: p.agent,
        entree: await preparerEntreeCommentaire(p.store, d, maintenant),
        images: d.images,
        limites: p.limites,
        notifierApprobation: async () => {},
      });
      mot = texteBrut(r.texte);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await p.store.journaliser({ agent: "commentaires", type: "erreur", contenu: { commentaire: true, erreur: message } });
      mot = `L'agent des commentaires a rencontré une erreur (${message}).`;
    }
    const reponses = (await p.store.listerTaches({ limite: 1000 }))
      .filter((t) => t.source === SOURCE_COMMENTAIRE && !avant.has(t.id))
      .sort((a, b) => a.id - b.id);
    const messages = [
      `💬 ${mot}`,
      ...reponses.map((t) => `🎥 Réponse vidéo #${t.id}\n\n${t.description}`),
    ];
    if (reponses.length) {
      messages.push(`Après le tournage, dis-moi « publiée #${reponses[0].id} » (avec les vues si tu les as) : j'apprends ce qui marche.`);
    }
    await p.store.ajouterEchange(
      "directeur",
      `[Commentaire] ${reponses.length} réponse(s) vidéo proposée(s)${reponses.length ? ` : ${reponses.map((t) => `#${t.id} ${t.titre}`).join(" ; ")}` : ""}. ${mot}`.slice(0, 2000),
    );
    return messages;
  };
}
