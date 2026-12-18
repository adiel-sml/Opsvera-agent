// Les publicités de la semaine : l'agent Publicité part des vues notées par Adiel. Sans aucun chiffre noté,
// on ne l'appelle même pas (rien à amplifier, et pas d'argent à dépenser pour deviner).
import { executerAgent, type Limites } from "./agents/boucle.js";
import { SOURCE_COMMENTAIRE } from "./agents/commentaires.js";
import { resultats, SOURCE_FACECAM } from "./agents/facecam.js";
import { SOURCE_MARKETING } from "./agents/marketing.js";
import { pub, SOURCE_PUB } from "./agents/pub.js";
import { texteBrut } from "./canaux/bot.js";
import type { Store, Tache } from "./db/store.js";
import type { Effort, Ia } from "./ia.js";

const JOUR_MS = 86_400_000;
const FENETRE_JOURS = 42;

/** Les vues de la dernière ligne « Résultat » qui en donne, ou undefined. */
export function vuesNotees(t: Tache): number | undefined {
  for (const l of resultats(t.description)) {
    const m = /([\d\s\u202f\u00a0.]+)\s*vues/.exec(l);
    if (m) return Number(m[1].replace(/[\s\u202f\u00a0.]/g, ""));
  }
  return undefined;
}

export async function preparerEntreePub(store: Store, maintenant = new Date()): Promise<{ entree: string; chiffres: number }> {
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full" }).format(maintenant);
  const depuis = maintenant.getTime() - FENETRE_JOURS * JOUR_MS;
  const taches = await store.listerTaches({ limite: 1000 });
  const contenus = taches
    .filter((t) => [SOURCE_FACECAM, SOURCE_COMMENTAIRE, SOURCE_MARKETING].includes(t.source) && new Date(t.maj_le).getTime() >= depuis)
    .filter((t) => t.statut === "terminee" || resultats(t.description).length > 0);
  const avecVues = contenus.map((t) => ({ t, vues: vuesNotees(t) })).filter((x): x is { t: Tache; vues: number } => x.vues !== undefined);
  const moyenne = avecVues.length ? Math.round(avecVues.reduce((s, x) => s + x.vues, 0) / avecVues.length) : undefined;
  const pubs = taches.filter((t) => t.source === SOURCE_PUB).slice(0, 15);
  const notes = await store.listerConnaissances();
  const ligne = (t: Tache) => {
    const r = resultats(t.description);
    return `- #${t.id} ${t.titre}${r.length ? ` · ${r.join(" · ")}` : " · publiée, vues non notées"}`;
  };
  const entree = `Prépare les publicités de la semaine.

Nous sommes le ${date}.

Vidéos et publications des ${FENETRE_JOURS} derniers jours (publiées ou notées) :
${contenus.length ? contenus.map(ligne).join("\n") : "(aucune)"}
${moyenne !== undefined ? `Moyenne des vues notées : ${moyenne.toLocaleString("fr-FR")} (sur ${avecVues.length} vidéo${avecVues.length > 1 ? "s" : ""}).` : "Aucune vue notée."}

Publicités déjà proposées (les plus récentes d'abord) :
${pubs.length ? pubs.map((t) => `- #${t.id} ${t.titre} (${t.statut === "terminee" ? "lancée" : t.statut === "annulee" ? "pas lancée" : "pas encore décidée"})${resultats(t.description).length ? ` · ${resultats(t.description).join(" · ")}` : ""}`).join("\n") : "(aucune)"}

Notes enregistrées :
${notes.length ? notes.map((n) => `[${n.sujet}]\n${n.contenu}`).join("\n\n") : "(aucune)"}`;
  return { entree, chiffres: avecVues.length + pubs.filter((t) => resultats(t.description).length).length };
}

export interface ReglagesPub {
  modele: string;
  effort: Effort;
  budgetMaxEur: number;
  recherches: number;
}

export function creerPub(p: { ia: Ia; store: Store; limites: Limites; reglages: ReglagesPub }) {
  return async (maintenant = new Date()): Promise<string[]> => {
    const { entree, chiffres } = await preparerEntreePub(p.store, maintenant);
    if (!chiffres) {
      return [
        "📢 Pub de la semaine : je ne propose rien, aucune vue n'est notée. Une pub sert à amplifier une vidéo qui marche déjà ; "
        + "sans chiffres, ce serait dépenser au hasard.\n\nQuand tu publies une vidéo, envoie au bot « publiée #12, 3 400 vues » "
        + "(le numéro du script) : la semaine suivante, je te dirai laquelle booster et avec quel petit budget.",
      ];
    }
    const deja = new Set((await p.store.listerTaches({ limite: 1000 })).map((t) => t.id));
    let mot: string;
    let cout = 0;
    try {
      const r = await executerAgent({
        ia: p.ia,
        store: p.store,
        agent: pub(p.reglages.modele, p.reglages.effort, p.reglages.budgetMaxEur, p.reglages.recherches),
        entree,
        limites: p.limites,
        notifierApprobation: async () => {},
      });
      mot = texteBrut(r.texte);
      cout = r.coutUsd;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await p.store.journaliser({ agent: "pub", type: "erreur", contenu: { erreur: message } });
      mot = `L'agent Publicité a rencontré une erreur (${message}).`;
    }
    const pubs = (await p.store.listerTaches({ limite: 1000 }))
      .filter((t) => t.source === SOURCE_PUB && !deja.has(t.id))
      .sort((a, b) => a.id - b.id);
    const messages = [
      `📢 Pub de la semaine : ${pubs.length ? `${pubs.length} proposition${pubs.length > 1 ? "s" : ""}` : "rien à booster cette semaine"} · coût ${cout.toFixed(2)} $\n\n${mot}`,
      ...pubs.map((t) => `#${t.id} ${t.titre}\n\n${t.description}`),
    ];
    if (pubs.length) {
      messages.push("Rien n'est dépensé : c'est toi qui lances la pub, si tu veux. Ensuite, dis au Directeur ce qu'elle a donné "
        + "(« pub #12 : 8 €, 6 000 vues, 3 achats ») ou « pas lancée #12 ».");
    }
    await p.store.ajouterEchange(
      "directeur",
      `[Pub] ${pubs.length} pub(s) proposée(s) : ${pubs.map((t) => `#${t.id} ${t.titre}`).join(" ; ") || "aucune"}. ${mot}`.slice(0, 2000),
    );
    return messages;
  };
}
