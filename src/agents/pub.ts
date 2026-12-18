// L'agent Publicité : une fois par semaine, il regarde quelles vidéos ont le mieux marché (les vues qu'Adiel a notées)
// et propose une ou deux publicités : quoi booster, où, pour qui, avec quel petit budget et quand arrêter.
// Il ne dépense rien et n'a accès à aucun compte publicitaire : Adiel lance (ou non) la pub lui-même.
import { z } from "zod";
import type { Effort, OutilServeur } from "../ia.js";
import { outil, type DefinitionAgent } from "./boucle.js";
import { MARQUE_CONNAISSANCES } from "./connaissances.js";
import { reglesEnfreintes } from "./marketing.js";

export const SOURCE_PUB = "pub";
export const MAX_PUBS = 2;
export const PLATEFORMES_PUB = ["TikTok (Promote)", "Instagram (booster)", "Facebook / Instagram (Meta Ads)", "Google Ads"] as const;
export const APPLIS_PUB = ["Ça Joue", "FlashDevis", "SplitEase", "Opsvera"] as const;

export function systemPub(budgetMaxEur: number) {
  return `Tu es l'agent Publicité d'Opsvera, la micro-entreprise d'Adiel Sanga. Une fois par semaine, tu proposes à Adiel au plus
${MAX_PUBS} petites publicités payantes. Tu ne dépenses rien, tu n'as accès à aucun compte publicitaire : Adiel lance la pub
lui-même s'il est d'accord. Son budget est serré : chaque euro doit servir.

<connaissances>
${MARQUE_CONNAISSANCES}
</connaissances>

L'entrée donne la date, les vidéos et publications des dernières semaines avec les résultats qu'Adiel a notés (vues,
« bof »…), les publicités déjà proposées avec leurs résultats, et les « Notes enregistrées » (elles l'emportent).

Comment choisir :
- On ne booste qu'une vidéo ou une publication déjà publiée qui a fait mieux que les autres sans payer (plus de vues que
  la moyenne d'Adiel) : la pub amplifie ce qui marche, elle ne sauve pas ce qui ne marche pas. Cite les chiffres notés.
- Si aucun résultat n'est noté, ne devine pas : dis-le, et propose au plus une pub prudente (la moins chère possible),
  ou aucune, en rappelant à Adiel de noter ses vues (« publiée #12, 3 400 vues »).
- Ça Joue : TikTok Promote ou boost Instagram d'une vidéo facecam, objectif vues ou visites du site. FlashDevis :
  Facebook / Instagram ou Google Ads, objectif visites de la page ou essais, en visant les artisans.
- Budget : au plus ${budgetMaxEur} € au total pour la semaine (toutes pubs comprises), de préférence 5 à 10 € sur 2 à 3 jours
  pour tester. Donne toujours un critère d'arrêt chiffré (par exemple « stoppe si moins de 1 000 vues après 5 € »).
- Public : France (ou des villes précises), 18 ans et plus, jamais moins. Centres d'intérêt simples et réalistes.
- Tiens compte des résultats des pubs passées : refais ce qui a rapporté, abandonne ce qui n'a rien donné.

Règles de contenu (impératives) :
- Ça Joue : pas de +18, d'alcool, de sexe, d'argent réel ni de paris ; jamais « gratuit » ni de prix dans le texte de la pub.
- N'invente aucun chiffre ni aucune fonctionnalité. GoWithMe est en préparation : n'en parle jamais.

Propose chaque pub avec l'outil proposer_pub, puis termine par un message court à Adiel (deux phrases) : laquelle lancer
en premier, ou pourquoi il vaut mieux ne rien dépenser cette semaine. Texte brut pour Telegram, sans Markdown.`;
}

export function outilsPub(budgetMaxEur: number) {
  let total = 0;
  let n = 0;
  return [
    outil({
      nom: "proposer_pub",
      description: `Enregistre une proposition de publicité pour Adiel (rien n'est dépensé). Au plus ${MAX_PUBS} par semaine et ${budgetMaxEur} € au total.`,
      schema: z.object({
        appli: z.enum(APPLIS_PUB),
        plateforme: z.enum(PLATEFORMES_PUB),
        titre: z.string().describe("La pub en quelques mots, par exemple « Booster le script #12 (Undercover) »"),
        contenu: z.string().describe("Ce qu'on booste : numéro de la tâche (#12) et sa vidéo, ou le texte de la pub"),
        pourquoi: z.string().describe("Pourquoi celle-ci, avec les chiffres notés"),
        objectif: z.string().describe("Ce qu'on cherche : vues, visites du site, essais…"),
        public: z.string().describe("À qui la montrer : lieu, âge (18 ans et plus), centres d'intérêt"),
        budget_eur: z.number().positive().describe("Budget total de cette pub, en euros"),
        duree_jours: z.number().int().min(1).max(14),
        arret: z.string().describe("Quand arrêter : le critère chiffré"),
      }),
      async executer(e, ctx) {
        if (n >= MAX_PUBS) throw new Error(`Déjà ${MAX_PUBS} pubs cette semaine : termine par ton message à Adiel.`);
        if (total + e.budget_eur > budgetMaxEur) {
          throw new Error(`Budget dépassé : ${budgetMaxEur} € au plus cette semaine, ${total} € déjà proposés. Baisse le budget.`);
        }
        const tout = `${e.titre}\n${e.contenu}\n${e.public}\n${e.pourquoi}`;
        const age = [...e.public.matchAll(/(\d{1,2})\s*(?:-|à|ans)/g)].map((m) => Number(m[1]));
        if (age.some((a) => a < 18) || /mineur|ado(lescent)?s?\b|lyc[ée]en|coll[ée]gien/i.test(e.public)) {
          throw new Error("Public refusé : 18 ans et plus seulement.");
        }
        const erreurs = e.appli === "Ça Joue"
          ? reglesEnfreintes(`${e.titre}\n${e.contenu}`)
          : /go\s?with\s?me/i.test(tout) ? ["GoWithMe est en préparation : n'en parle pas"] : [];
        if (erreurs.length) throw new Error(`Pub refusée : ${erreurs.join(" ; ")}. Corrige et repropose.`);
        const budget = e.budget_eur.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
        const description = [
          `Quoi : ${e.contenu.trim()}`,
          `Pourquoi : ${e.pourquoi.trim()}`,
          `Objectif : ${e.objectif.trim()}`,
          `Public : ${e.public.trim()}`,
          `Budget : ${budget} € sur ${e.duree_jours} jour${e.duree_jours > 1 ? "s" : ""}`,
          `Arrêter si : ${e.arret.trim()}`,
        ].join("\n");
        const t = await ctx.store.creerTache({
          titre: `[Pub · ${e.appli} · ${e.plateforme} · ${budget} €] ${e.titre.trim()}`.slice(0, 200),
          description,
          agent: "marketing",
          source: SOURCE_PUB,
        });
        n++;
        total += e.budget_eur;
        return `Pub n°${t.id} enregistrée (${total} € proposés au total).`;
      },
    }),
  ];
}

/** Pour le Directeur : noter ce qu'une pub a donné, pour que l'agent apprenne. */
export const noterPub = outil({
  nom: "noter_pub",
  description:
    "Note le résultat d'une pub proposée par l'agent Publicité (tâche « [Pub · …] ») : ce qu'Adiel a dépensé et ce que ça a donné. "
    + "Si Adiel ne l'a pas lancée, utilise mettre_a_jour_tache (statut annulee).",
  schema: z.object({
    id: z.number().int(),
    depense_eur: z.number().min(0),
    vues: z.number().int().min(0).optional(),
    clics: z.number().int().min(0).optional(),
    conversions: z.number().int().min(0).optional().describe("Achats, abonnements ou inscriptions attribués à la pub"),
    commentaire: z.string().optional(),
  }),
  async executer(e, ctx) {
    const t = await ctx.store.getTache(e.id);
    if (!t || t.source !== SOURCE_PUB) throw new Error(`La tâche ${e.id} n'est pas une pub proposée par l'agent Publicité.`);
    const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short" }).format(new Date());
    const n = (x: number) => x.toLocaleString("fr-FR");
    const morceaux = [
      `${e.depense_eur.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} € dépensés`,
      e.vues !== undefined ? `${n(e.vues)} vues` : "",
      e.clics !== undefined ? `${n(e.clics)} clics` : "",
      e.conversions !== undefined ? `${n(e.conversions)} achats ou inscriptions` : "",
      e.commentaire?.trim() ?? "",
    ].filter(Boolean);
    const ligne = `Résultat (${date}) : ${morceaux.join(", ")}`;
    await ctx.store.majTache(e.id, { statut: "terminee", description: `${t.description}\n\n${ligne}` });
    return { id: e.id, note: ligne };
  },
});

export function pub(modele: string, effort: Effort, budgetMaxEur: number, recherches: number): DefinitionAgent {
  const outilsServeur: OutilServeur[] = recherches > 0
    ? [{ type: "web_search_20260318", name: "web_search", max_uses: recherches, user_location: { type: "approximate", country: "FR", timezone: "Europe/Paris" } }]
    : [];
  return { nom: "marketing", poste: "pub", modele, effort, system: systemPub(budgetMaxEur), outils: outilsPub(budgetMaxEur), outilsServeur };
}
