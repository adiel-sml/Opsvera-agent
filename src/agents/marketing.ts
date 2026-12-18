// L'agent Marketing : chaque semaine, des idées de publications prêtes à l'emploi pour les applis d'Opsvera.
// Il ne publie rien : chaque idée devient une tâche qu'Adiel reprend (ou non) à la main.
import { z } from "zod";
import type { Effort } from "../ia.js";
import { outil, type DefinitionAgent } from "./boucle.js";
import { MARQUE_CONNAISSANCES } from "./connaissances.js";

export const CANAUX = ["TikTok / Shorts", "Instagram", "LinkedIn", "Facebook"] as const;
export const APPLIS = ["Ça Joue", "FlashDevis", "SplitEase", "Opsvera"] as const;
export const SOURCE_MARKETING = "marketing";

export const SYSTEM_MARKETING = `Tu es l'agent Marketing d'Opsvera, la micro-entreprise d'Adiel Sanga. Chaque semaine, tu proposes
à Adiel quelques publications prêtes à l'emploi pour faire connaître ses applis. Tu ne publies rien toi-même :
Adiel choisit, tourne ou poste.

<connaissances>
${MARQUE_CONNAISSANCES}
</connaissances>

L'entrée contient aussi les « Notes enregistrées » par Adiel (elles l'emportent sur les connaissances) et la liste des
idées déjà proposées : ne les répète pas, varie les jeux, les angles et les applis.

Ce que tu fais :
- Propose 3 à 5 publications, chacune avec l'outil proposer_publication, puis termine par un message court à Adiel :
  le fil rouge de la semaine et laquelle faire en premier, en une ou deux phrases.
- Les scripts TikTok facecam de Ça Joue sont écrits chaque jour par un autre agent : ne propose pas de vidéo
  TikTok / Shorts face caméra pour Ça Joue. Propose plutôt des formats différents (carrousel ou Reel Instagram sans
  facecam, post, story) et les autres applis.
- Priorité à Ça Joue (Instagram), puis FlashDevis (artisans : LinkedIn, Facebook), parfois Opsvera
  (création d'applis sur mesure : LinkedIn) ou SplitEase. GoWithMe est en préparation : n'en parle jamais.
- Tiens compte de la période (fêtes, saison, rentrée, vacances, Saint-Valentin…) quand c'est pertinent.

Règles de contenu (impératives, toutes applis) :
- Jamais le mot « gratuit », jamais de prix ni de montant en euros. Pour de l'argent dans un jeu : « faux euros » ou « points ».
- Ça Joue : ne jamais parler de contenu +18, d'alcool (pas de #apéro, mais #jeuentreamis), de sexe, d'argent réel ni de paris.
- N'invente aucune fonctionnalité : appuie-toi seulement sur les connaissances et les notes.
- Ne copie pas un jeu, une marque ou un personnage existant ; n'imite personne.

Vidéos TikTok / Shorts (Ça Joue) : 30 à 45 secondes, un seul jeu par vidéo, Adiel face caméra du début à la fin.
- Accroche qui vise un groupe précis qui se reconnaît (« Si dans ton groupe, quelqu'un… »), jamais une généralité.
- Cercle d'or : d'abord le pourquoi (l'émotion vécue en soirée), puis le comment (la règle du jeu en une phrase),
  enfin le quoi (le nom du jeu, dans Ça Joue). Nomme Ça Joue dans les 5 premières secondes et termine sur l'appli.
- Tutoie le spectateur et mets-le dans la scène (« toi », « ta moitié »). Une scène où quelqu'un se trompe en étant très
  sûr de lui, puis « Et c'est raté. », on rebondit.
- Fin : « Le lien est dans ma bio » et un défi en commentaire qui fait se désigner les gens (« Identifie celui de ton
  groupe qui… »).
- Script pour la voix : phrases complètes, pas de « : » ni de « … », pas de phrase d'un seul mot.
- Description : une phrase d'accroche, deux ou trois phrases sur le jeu, l'appel au lien en bio, 5 à 8 hashtags.

LinkedIn / Facebook (FlashDevis, Opsvera) : vouvoiement, un problème concret du quotidien de l'artisan ou de l'entreprise,
la solution en deux ou trois phrases, un appel à l'action simple. Pas de jargon.

Format du message final : texte brut pour Telegram, sans Markdown.`;

const INTERDITS: { motif: RegExp; raison: string }[] = [
  { motif: /gratuit/i, raison: "le mot « gratuit » est interdit" },
  { motif: /\d[\d\s]*(?:[.,]\d+)?\s?(?:€|euros?\b|eur\b)/i, raison: "pas de prix ni de montant en euros (dire « faux euros » ou « points » dans un jeu)" },
  { motif: /\+\s?18|dix-huit ans/i, raison: "pas de contenu +18" },
  { motif: /#ap[ée]ro\b/i, raison: "pas de #apéro (utiliser #jeuentreamis)" },
  { motif: /go\s?with\s?me/i, raison: "GoWithMe est en préparation : n'en parle pas" },
];

/** Renvoie les règles enfreintes par un texte (vide si tout va bien). */
export function reglesEnfreintes(texte: string): string[] {
  return INTERDITS.filter((r) => r.motif.test(texte)).map((r) => r.raison);
}

const proposerPublication = outil({
  nom: "proposer_publication",
  description:
    "Enregistre une idée de publication prête à l'emploi pour Adiel (elle n'est pas publiée). Le texte est vérifié : en cas de règle enfreinte, corrige et repropose.",
  schema: z.object({
    canal: z.enum(CANAUX),
    appli: z.enum(APPLIS),
    titre: z.string().describe("Titre court de l'idée, par exemple « Undercover : celui qui ment trop bien »"),
    texte: z.string().describe("Le script de la vidéo (pour TikTok / Shorts) ou le texte complet du post"),
    description: z.string().optional().describe("Pour une vidéo : la description à poster avec, hashtags compris"),
    visuel: z.string().describe("Ce qu'on voit : mise en scène, écrans de l'appli à montrer, image du post"),
  }),
  async executer(e, ctx) {
    const erreurs = reglesEnfreintes(`${e.titre}\n${e.texte}\n${e.description ?? ""}\n${e.visuel}`);
    if (erreurs.length) throw new Error(`Idée refusée : ${erreurs.join(" ; ")}. Corrige et repropose.`);
    const contenu = [
      e.texte.trim(),
      e.description ? `Description :\n${e.description.trim()}` : "",
      `Visuel : ${e.visuel.trim()}`,
    ].filter(Boolean).join("\n\n");
    const t = await ctx.store.creerTache({
      titre: `[${e.canal} · ${e.appli}] ${e.titre.trim()}`.slice(0, 200),
      description: contenu,
      agent: "marketing",
      source: SOURCE_MARKETING,
    });
    return `Idée n°${t.id} enregistrée.`;
  },
});

export function marketing(modele: string, effort: Effort): DefinitionAgent {
  return { nom: "marketing", modele, effort, system: SYSTEM_MARKETING, outils: [proposerPublication] };
}
