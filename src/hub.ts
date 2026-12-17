// Assemble les agents, la base et le bot : ce que fait le hub quand Adiel envoie une demande
// ou quand un visiteur écrit via le formulaire du site.
import { executerAgent, type DefinitionAgent, type Limites } from "./agents/boucle.js";
import { texteBrut } from "./canaux/bot.js";
import type { Store } from "./db/store.js";
import type { Ia } from "./ia.js";

const NB_ECHANGES_CONTEXTE = 10;

/** Construit le message donné au Directeur : date du jour, notes enregistrées, derniers échanges, puis la demande. */
function dateDeParis(maintenant: Date): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full", timeStyle: "short" }).format(maintenant);
}

async function notesEnregistrees(store: Store): Promise<string> {
  const notes = await store.listerConnaissances();
  return notes.length ? notes.map((n) => `[${n.sujet}]\n${n.contenu}`).join("\n\n") : "(aucune pour l'instant)";
}

export async function preparerEntree(store: Store, demande: string, maintenant = new Date()): Promise<string> {
  const date = dateDeParis(maintenant);
  // La demande vient d'être ajoutée aux échanges : on la retire du contexte pour ne pas la répéter.
  const echanges = (await store.derniersEchanges(NB_ECHANGES_CONTEXTE + 1)).slice(0, -1);
  const historique = echanges.length
    ? echanges.map((e) => `${e.role === "adiel" ? "Adiel" : "Toi"} : ${e.texte}`).join("\n")
    : "(aucun)";
  const memoire = await notesEnregistrees(store);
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

/** Un message reçu par le formulaire de contact du site. */
export interface Contact {
  nom: string;
  email: string;
  sujet: string;
  message: string;
}

const extrait = (t: string, max: number) => (t.length > max ? `${t.slice(0, max)}…` : t);
// Le visiteur ne doit pas pouvoir fermer la balise qui délimite son message.
const neutraliser = (t: string) => t.replace(/<\/?\s*message_visiteur\s*>/gi, "[balise retirée]");

/** Construit l'entrée de l'agent Commercial : date, notes, numéro de tâche, puis le message délimité. */
export async function preparerEntreeContact(store: Store, c: Contact, tacheId: number, maintenant = new Date()): Promise<string> {
  return `Nous sommes le ${dateDeParis(maintenant)} (heure de Paris).

Notes enregistrées :
${await notesEnregistrees(store)}

Nouveau message reçu par le formulaire de contact d'opsvera.fr. Tâche n°${tacheId}.
Seule adresse à laquelle tu peux répondre : ${c.email}

<message_visiteur>
Nom : ${neutraliser(c.nom)}
E-mail : ${c.email}
Sujet : ${neutraliser(c.sujet)}

${neutraliser(c.message)}
</message_visiteur>`;
}

/**
 * Traite les messages du formulaire un par un : Adiel est prévenu sur Telegram, l'agent Commercial analyse
 * le message et rend compte, puis sa proposition de réponse arrive avec les boutons Valider / Refuser.
 */
export function creerTraitementContact(p: {
  ia: Ia;
  store: Store;
  commercial: DefinitionAgent;
  limites: Limites;
  notifierApprobation: (id: number) => Promise<void>;
  /** Envoie un message à Adiel sur Telegram. */
  prevenir: (texte: string) => Promise<void>;
}) {
  const traiter = async (c: Contact): Promise<void> => {
    const tache = await p.store.creerTache({
      titre: extrait(`Message du site : ${c.sujet || "(sans sujet)"}`, 120),
      description: `De ${c.nom} <${c.email}>\n\n${extrait(c.message, 2000)}`,
      agent: "commercial",
      source: "formulaire",
    });
    await p.prevenir(
      `📩 Nouveau message du site (tâche #${tache.id})\nDe : ${c.nom} <${c.email}>\nSujet : ${c.sujet || "(sans sujet)"}\n\n${extrait(c.message, 1500)}`,
    );

    // Les propositions sont présentées après le compte rendu, pour qu'Adiel ait le contexte avant de décider.
    const propositions: number[] = [];
    let compteRendu: string;
    try {
      const r = await executerAgent({
        ia: p.ia,
        store: p.store,
        agent: p.commercial,
        entree: await preparerEntreeContact(p.store, c, tache.id),
        tacheId: tache.id,
        limites: p.limites,
        notifierApprobation: async (id) => { propositions.push(id); },
        destinatairesAutorises: [c.email],
      });
      compteRendu = texteBrut(r.texte);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await p.store.journaliser({ tache_id: tache.id, agent: "commercial", type: "erreur", contenu: { erreur: message } });
      await p.store.majTache(tache.id, { statut: "a_faire" });
      compteRendu = `Je n'ai pas pu analyser ce message (${message}). Il t'attend aussi dans ta boîte mail.`;
    }

    await p.prevenir(`Commercial : ${compteRendu}`);
    for (const id of propositions) await p.notifierApprobation(id);
    await p.store.ajouterEchange(
      "directeur",
      `[Commercial] Message du site de ${c.nom} <${c.email}> (« ${extrait(c.sujet, 80)} », tâche #${tache.id}) : ${compteRendu}`,
    );
  };

  let file: Promise<void> = Promise.resolve();
  return (c: Contact): Promise<void> => {
    const suite = file.then(() => traiter(c));
    file = suite.catch(() => {});
    return suite;
  };
}
