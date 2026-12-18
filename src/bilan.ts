// Le bilan du vendredi : les chiffres de la semaine (calculés sans IA, depuis la base et Stripe)
// et 2 ou 3 priorités pour la semaine suivante, écrites par le Directeur.
import { executerAgent, type DefinitionAgent, type Limites } from "./agents/boucle.js";
import { MARQUE_CONNAISSANCES } from "./agents/connaissances.js";
import { minuitParis } from "./agents/finance.js";
import { SOURCE_FACECAM } from "./agents/facecam.js";
import { SOURCE_MARKETING } from "./agents/marketing.js";
import { texteBrut } from "./canaux/bot.js";
import { jourParis, type Store } from "./db/store.js";
import type { Effort, Ia } from "./ia.js";
import type { StripeLecture } from "./stripe.js";

const JOUR_MS = 86_400_000;
const euros = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const dollars = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " $";
const s = (n: number) => (n > 1 ? "s" : "");
const NOMS: Record<string, string> = {
  directeur: "Directeur", commercial: "Commercial", finance: "Finance", marketing: "Marketing", veille: "Veille",
};

/** Les 7 derniers jours (de minuit, heure de Paris, il y a 6 jours, jusqu'à maintenant) et les 7 jours d'avant. */
export function periodeSemaine(maintenant: Date) {
  const jour = (decalage: number) => jourParis(new Date(maintenant.getTime() - decalage * JOUR_MS));
  const debut = minuitParis(jour(6));
  const debutAvant = minuitParis(jour(13));
  const f = (d: Date) => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" }).format(d);
  return { debut, fin: maintenant, debutAvant, libelle: `du ${f(debut)} au ${f(maintenant)}` };
}

const dans = (d: Date | string, debut: Date, fin: Date) => {
  const t = new Date(d).getTime();
  return t >= debut.getTime() && t < fin.getTime();
};

/** La partie argent, lue directement dans Stripe (sans IA). */
export async function argentSemaine(stripe: StripeLecture | undefined, p: ReturnType<typeof periodeSemaine>): Promise<string> {
  if (!stripe?.relie) return "- Stripe n'est pas relié.";
  try {
    const net = (l: { devise: string; net: number; nb_paiements: number }[]) => {
      const eur = l.filter((e) => e.devise === "EUR");
      return { net: eur.reduce((t, e) => t + e.net, 0), nb: eur.reduce((t, e) => t + e.nb_paiements, 0), autres: l.some((e) => e.devise !== "EUR" && e.nb_paiements) };
    };
    const cette = net(await stripe.encaissements(p.debut, p.fin));
    const avant = net(await stripe.encaissements(p.debutAvant, p.debut));
    const mouv = await stripe.mouvements(p.debut, p.fin);
    const etat = await stripe.abonnements(p.fin);
    const nouveaux = mouv.reduce((t, m) => t + m.nouveaux, 0);
    const termines = mouv.reduce((t, m) => t + m.termines, 0);
    const actifs = etat.reduce((t, e) => t + (e.par_statut.active ?? 0) + (e.par_statut.past_due ?? 0), 0);
    const essais = etat.reduce((t, e) => t + (e.par_statut.trialing ?? 0), 0);
    const mrr = etat.reduce((t, e) => t + (e.revenu_mensuel.EUR ?? 0), 0);
    const lignes = [
      `- Encaissé : ${euros(cette.net)} net (${cette.nb} paiement${s(cette.nb)}) · semaine d'avant : ${euros(avant.net)}`,
      `- Abonnements : ${nouveaux} nouveau${nouveaux > 1 ? "x" : ""}, ${termines} terminé${s(termines)} · ${actifs} actif${s(actifs)}`
        + `${essais ? `, ${essais} en essai` : ""} · revenu mensuel ${euros(mrr)}`,
    ];
    if (cette.autres) lignes.push("- Des paiements dans une autre devise que l'euro ne sont pas comptés ici.");
    return lignes.join("\n");
  } catch (e) {
    return `- Stripe n'a pas répondu (${e instanceof Error ? e.message : String(e)}).`;
  }
}

/** Le reste de la semaine, calculé depuis la base du hub. */
export async function activiteSemaine(store: Store, p: ReturnType<typeof periodeSemaine>) {
  const taches = await store.listerTaches({ limite: 2000 });
  const approbations = await store.dernieresApprobations(500);
  const messages = taches.filter((t) => t.source === "formulaire");
  const recus = messages.filter((t) => dans(t.cree_le, p.debut, p.fin)).length;
  const enCours = messages.filter((t) => ["a_faire", "en_cours", "en_attente_validation"].includes(t.statut)).length;
  const reponses = approbations.filter((a) => a.type_action === "envoyer_email" && a.statut === "executee" && a.decide_le && dans(a.decide_le, p.debut, p.fin)).length;
  const aValider = approbations.filter((a) => a.statut === "en_attente").length;
  const prospection = approbations.filter((a) => a.type_action === "envoyer_prospection");
  const prospectionEnvoyes = prospection.filter((a) => a.statut === "executee" && a.decide_le && dans(a.decide_le, p.debut, p.fin)).length;
  const prospectionPrepares = prospection.filter((a) => dans(a.cree_le, p.debut, p.fin)).length;

  const autres = taches.filter((t) => t.source !== "formulaire" && t.source !== SOURCE_MARKETING && t.source !== SOURCE_FACECAM);
  const terminees = autres.filter((t) => t.statut === "terminee" && dans(t.maj_le, p.debut, p.fin));
  const creees = autres.filter((t) => dans(t.cree_le, p.debut, p.fin)).length;
  const ouvertes = autres.filter((t) => ["a_faire", "en_cours", "en_attente_validation"].includes(t.statut));

  const idees = taches.filter((t) => t.source === SOURCE_MARKETING);
  const proposees = idees.filter((t) => dans(t.cree_le, p.debut, p.fin)).length;
  const publiees = idees.filter((t) => t.statut === "terminee" && dans(t.maj_le, p.debut, p.fin)).length;
  const ecartees = idees.filter((t) => t.statut === "annulee" && dans(t.maj_le, p.debut, p.fin)).length;
  const enAttenteIdees = idees.filter((t) => t.statut === "a_faire" || t.statut === "en_cours").length;

  const facecam = taches.filter((t) => t.source === SOURCE_FACECAM);
  const scriptsProposes = facecam.filter((t) => dans(t.cree_le, p.debut, p.fin)).length;
  const scriptsPublies = facecam.filter((t) => t.statut === "terminee" && dans(t.maj_le, p.debut, p.fin)).length;
  const scriptsTournes = facecam.filter((t) => t.statut === "en_cours").length;

  const couts = await store.coutsParJour(p.debutAvant);
  const jourDebut = jourParis(p.debut);
  const cetteSemaine = couts.filter((c) => c.jour >= jourDebut);
  const ia = cetteSemaine.reduce((t, c) => t + c.cout, 0);
  const iaAvant = couts.filter((c) => c.jour < jourDebut).reduce((t, c) => t + c.cout, 0);
  const parAgent = new Map<string, number>();
  for (const c of cetteSemaine) parAgent.set(c.agent, (parAgent.get(c.agent) ?? 0) + c.cout);
  const erreurs = (await store.listerJournal({ type: "erreur", limite: 500 })).filter((l) => dans(l.cree_le, p.debut, p.fin)).length;

  const sections = {
    site: `- ${recus} message${s(recus)} reçu${s(recus)} · ${reponses} réponse${s(reponses)} envoyée${s(reponses)}`
      + (enCours ? ` · ${enCours} encore à traiter` : "")
      + (prospectionPrepares || prospectionEnvoyes
        ? `\n- Prospection FlashDevis : ${prospectionPrepares} e-mail${s(prospectionPrepares)} préparé${s(prospectionPrepares)} · ${prospectionEnvoyes} envoyé${s(prospectionEnvoyes)}`
        : "")
      + (aValider ? `\n- ${aValider} proposition${s(aValider)} attend${aValider > 1 ? "ent" : ""} ta validation (/attente)` : ""),
    taches: `- ${terminees.length} terminée${s(terminees.length)} · ${creees} nouvelle${s(creees)} · ${ouvertes.length} encore ouverte${s(ouvertes.length)}`,
    publications: `- ${proposees} idée${s(proposees)} proposée${s(proposees)} · ${publiees} publiée${s(publiees)} · ${ecartees} écartée${s(ecartees)}`
      + (enAttenteIdees ? ` · ${enAttenteIdees} en attente de ton choix` : "")
      + (scriptsProposes || scriptsPublies || scriptsTournes
        ? `\n- Scripts facecam : ${scriptsProposes} proposé${s(scriptsProposes)} · ${scriptsPublies} publié${s(scriptsPublies)}`
          + (scriptsTournes ? ` · ${scriptsTournes} tourné${s(scriptsTournes)}, pas encore publié${s(scriptsTournes)}` : "")
        : ""),
    ia: `- ${dollars(ia)} dépensés · semaine d'avant : ${dollars(iaAvant)}`
      + (parAgent.size ? `\n- ${[...parAgent].sort((a, b) => b[1] - a[1]).map(([a, v]) => `${NOMS[a] ?? a} ${dollars(v)}`).join(", ")}` : "")
      + (erreurs ? `\n- ${erreurs} erreur${s(erreurs)} cette semaine (voir le journal du tableau de bord)` : ""),
  };
  return { sections, ouvertes, terminees };
}

export const SYSTEM_BILAN = `Tu es le Directeur IA d'Opsvera, la micro-entreprise d'Adiel Sanga.

<connaissances>
${MARQUE_CONNAISSANCES}
</connaissances>

Chaque vendredi, Adiel reçoit sur Telegram le bilan de la semaine. Les chiffres sont déjà calculés et lui sont envoyés
tels quels : tu les reçois dans l'entrée. Ton seul travail : proposer 2 ou 3 priorités pour la semaine prochaine.

Règles :
- Chaque priorité tient en une ligne, commence par « - », et dit une action concrète qu'Adiel peut faire ou te
  demander (relancer un message resté sans réponse, publier une idée en attente, finir une tâche ouverte…).
- Appuie-toi sur les chiffres et les tâches de l'entrée ; n'invente aucun chiffre et ne répète pas le bilan.
- Si la semaine a été calme, une ou deux priorités suffisent.
- Respecte les règles des applis données dans les connaissances (rien sur GoWithMe).
- Tutoie Adiel. Texte brut pour Telegram, sans Markdown, sans titre ni introduction.`;

export function bilanDirecteur(modele: string, effort: Effort): DefinitionAgent {
  return { nom: "directeur", modele, effort, system: SYSTEM_BILAN, outils: [] };
}

export function creerBilan(p: { ia: Ia; store: Store; stripe?: StripeLecture; directeur: DefinitionAgent; limites: Limites }) {
  return async (maintenant = new Date()): Promise<string> => {
    const periode = periodeSemaine(maintenant);
    const argent = await argentSemaine(p.stripe, periode);
    const { sections, ouvertes, terminees } = await activiteSemaine(p.store, periode);
    const chiffres = `💶 Argent\n${argent}\n\n✉️ Site\n${sections.site}\n\n✅ Tâches\n${sections.taches}\n\n📣 Publications\n${sections.publications}\n\n🤖 IA\n${sections.ia}`;

    let priorites: string;
    try {
      const notes = await p.store.listerConnaissances();
      const r = await executerAgent({
        ia: p.ia,
        store: p.store,
        agent: p.directeur,
        entree: `Bilan de la semaine (${periode.libelle}) :

${chiffres}

Tâches encore ouvertes :
${ouvertes.slice(0, 20).map((t) => `- #${t.id} ${t.titre} (${t.agent}, ${t.statut})`).join("\n") || "(aucune)"}

Tâches terminées cette semaine :
${terminees.slice(0, 20).map((t) => `- #${t.id} ${t.titre}`).join("\n") || "(aucune)"}

Notes enregistrées :
${notes.length ? notes.map((n) => `[${n.sujet}]\n${n.contenu}`).join("\n\n") : "(aucune)"}

Propose 2 ou 3 priorités pour la semaine prochaine.`,
        limites: p.limites,
        notifierApprobation: async () => {},
      });
      priorites = texteBrut(r.texte);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await p.store.journaliser({ agent: "directeur", type: "erreur", contenu: { bilan: true, erreur: message } });
      priorites = `Le Directeur n'a pas pu proposer de priorités (${message}).`;
    }

    const bilan = `📊 Bilan de la semaine\n${periode.libelle}\n\n${chiffres}\n\n🎯 Priorités pour la semaine prochaine\n${priorites}`;
    await p.store.ajouterEchange("directeur", `[Bilan] ${bilan}`);
    return bilan;
  };
}
