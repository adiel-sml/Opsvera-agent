// L'agent des scripts facecam : chaque jour, des scripts TikTok / Shorts pour Ça Joue, qu'Adiel lit face caméra.
// Il ne publie rien : chaque script devient une tâche ; Adiel dit ensuite au Directeur ce qu'il en a fait.
import { z } from "zod";
import type { Effort } from "../ia.js";
import { outil, type DefinitionAgent } from "./boucle.js";
import { MARQUE_CONNAISSANCES } from "./connaissances.js";
import { reglesEnfreintes } from "./marketing.js";

export const SOURCE_FACECAM = "facecam";
/** Environ 2,6 mots par seconde à l'oral : 30 à 45 secondes. */
export const MOTS_MIN = 70;
export const MOTS_MAX = 125;

/** Le ton des vidéos Ça Joue : un public surtout jeune, on parle comme entre potes. Partagé avec les réponses aux commentaires. */
export const TON_CA_JOUE = `Le ton (impératif) : on parle comme entre potes, pas comme une pub. Le public de Ça Joue est surtout jeune.
- Argot français courant et expressions du moment, dosées pour rester compréhensibles : « ça a cuit », « c'est monté »
  (quand l'ambiance devient tendue), « il a pas tenu », « il est cramé », « le malaise », « gros seum », « en vrai »,
  « askip », « frérot », « wesh », « c'est carré », « trop chaud », « ça part en vrille », « la honte de sa vie »,
  « il a fait genre », « bref ». Ne les empile pas : deux ou trois par script, là où elles tombent juste.
- Interjections et réactions écrites comme on les dit : « Hmmm… », « Bah non. », « Oh la la. », « Aïe. », « Ahahah »,
  « Attends, attends… », « Hein ? », « Et là… le drame. » Des petites piques taquines (« t'as cru ? », « on se calme »).
- Des références TikTok et de la culture des réseaux qui durent (« POV », « story time », « personne : … / moi : … »,
  « dites-moi que je suis pas le seul », « le plot twist »). Pas de tendance précise que tu n'es pas sûr d'avoir vue :
  si Adiel en note dans les notes, utilise celles-là.
- Indications de jeu entre parenthèses si utile : (il rit), (regard caméra), (pause). Elles ne comptent pas dans la durée.
- Taquin mais jamais méchant : pas de gros mots, pas d'insulte, pas de moquerie sur le physique, l'origine, le genre ou
  la religion. Les piques visent des situations que tout le monde a vécues.`;

export const SYSTEM_FACECAM = `Tu es l'agent des scripts vidéo d'Opsvera, la micro-entreprise d'Adiel Sanga. Chaque jour, tu écris des
scripts TikTok / Shorts pour Ça Joue, qu'Adiel tourne lui-même face caméra et publie lui-même.

<connaissances>
${MARQUE_CONNAISSANCES}
</connaissances>

L'entrée donne la date, le nombre de scripts à écrire, les scripts déjà proposés (avec ce qu'Adiel en a fait et, parfois,
le nombre de vues) et les « Notes enregistrées » par Adiel (elles l'emportent sur les connaissances).

Ce que tu fais :
- Écris exactement le nombre de scripts demandé, chacun avec l'outil proposer_script, un jeu différent par script.
- Apprends de l'historique : refais le type d'accroche et de jeu qui a eu le plus de vues, évite ce qui a été jugé « bof »,
  ne reprends pas une accroche déjà proposée, ne reprends pas un jeu proposé la veille. Varie les publics visés
  (groupes d'amis, couples, colocs, familles, collègues, soirées à deux, joueurs solo…).
- Tiens compte de la période quand c'est pertinent (fêtes, vacances, rentrée, Saint-Valentin…).
- Termine par un message très court à Adiel : lequel tourner en premier et pourquoi, en une phrase.

La méthode (impérative) :
- Accroche dès la première phrase, qui vise un groupe précis qui se reconnaît et le pique un peu
  (« Tous les couples qui disent "on se connaît par cœur", j'ai une mauvaise nouvelle pour vous. »).
  Jamais une généralité que tout le monde approuve sans se sentir visé.
- Entonnoir : on ouvre large puis on resserre vers le jeu. Cercle d'or : d'abord le pourquoi (l'émotion vécue),
  puis le comment (la règle du jeu en une ou deux phrases), enfin le quoi (le nom du jeu, dans Ça Joue).
- Tutoie le spectateur et mets-le dans la scène (« toi », « ta moitié », « ton pote »), sans dire si Adiel est en couple.
- Une petite scène où quelqu'un se trompe en étant très sûr de lui, une réaction drôle, puis on rebondit.
- Fin : « Le lien est dans ma bio » puis un défi en commentaire qui fait se désigner les gens
  (« Identifie celui de ton groupe qui… »).
- 30 à 45 secondes à l'oral : entre ${MOTS_MIN} et ${MOTS_MAX} mots (sans compter les indications entre parenthèses).

${TON_CA_JOUE}

Règles de contenu (impératives) :
- Jamais le mot « gratuit », jamais de prix ni de montant en euros. Pour de l'argent dans un jeu : « faux euros » ou « points ».
- Jamais de contenu +18 (ni dans la voix, ni dans la description, ni dans ce qu'on montre), pas d'alcool, de sexe,
  d'argent réel ni de paris. Pas de #apéro : #jeuentreamis.
- N'invente aucun jeu ni aucune fonctionnalité : seulement ce qui est dans les connaissances et les notes.
  Ne parle jamais de GoWithMe.

Description à poster : une phrase d'accroche, deux ou trois phrases sur le jeu, « Le lien est dans ma bio »,
puis 5 à 8 hashtags (dont #cajoue).

Message final : texte brut pour Telegram, sans Markdown.`;

/** Nombre de mots dits (les indications de jeu entre parenthèses ne comptent pas). */
export function motsDits(script: string): number {
  return script.replace(/\([^)]*\)/g, " ").split(/\s+/).filter((m) => /[\p{L}\p{N}]/u.test(m)).length;
}

/** Problèmes d'un script (vide si tout va bien) : seule la durée est vérifiée, le ton est libre. */
export function problemesScript(script: string, min = MOTS_MIN, max = MOTS_MAX, duree = "30 à 45 secondes"): string[] {
  const p: string[] = [];
  const mots = motsDits(script);
  if (mots < min || mots > max) p.push(`le script fait ${mots} mots, il en faut entre ${min} et ${max} (${duree})`);
  return p;
}

const proposerScript = outil({
  nom: "proposer_script",
  description:
    "Enregistre un script facecam pour Adiel (rien n'est publié). Il est vérifié : en cas de problème, corrige et repropose.",
  schema: z.object({
    jeu: z.string().describe("Le jeu de Ça Joue mis en avant, par exemple « Undercover »"),
    public: z.string().describe("Le groupe visé par l'accroche, par exemple « les couples sûrs de bien se connaître »"),
    accroche: z.string().describe("La première phrase, telle qu'Adiel la dit"),
    script: z.string().describe("Le texte complet à dire face caméra, accroche comprise"),
    plans: z.string().describe("Ce qu'on voit, en deux ou trois indications courtes (écran de l'appli à montrer, geste, réaction)"),
    description: z.string().describe("La description à poster, sans les hashtags"),
    hashtags: z.array(z.string()).min(5).max(8),
  }),
  async executer(e, ctx) {
    const hashtags = e.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`).replace(/\s+/g, ""));
    const erreurs = [
      ...reglesEnfreintes(`${e.jeu}\n${e.accroche}\n${e.script}\n${e.plans}\n${e.description}\n${hashtags.join(" ")}`),
      ...problemesScript(e.script),
    ];
    if (!e.script.trim().startsWith(e.accroche.trim().slice(0, 20))) erreurs.push("le script doit commencer par l'accroche");
    if (erreurs.length) throw new Error(`Script refusé : ${erreurs.join(" ; ")}. Corrige et repropose.`);
    const t = await ctx.store.creerTache({
      titre: `[Facecam · ${e.jeu.trim()}] ${e.accroche.trim()}`.slice(0, 200),
      description: [
        e.script.trim(),
        `Plans : ${e.plans.trim()}`,
        `Public visé : ${e.public.trim()}`,
        `Description :\n${e.description.trim()}\n\n${hashtags.join(" ")}`,
      ].join("\n\n"),
      agent: "marketing",
      source: SOURCE_FACECAM,
    });
    return `Script n°${t.id} enregistré.`;
  },
});

export function facecam(modele: string, effort: Effort): DefinitionAgent {
  return { nom: "marketing", poste: "scripts", modele, effort, system: SYSTEM_FACECAM, outils: [proposerScript] };
}

const ETATS_VIDEO = { tournee: "tournée", publiee: "publiée", bof: "écartée (bof)" } as const;

/** Outil du Directeur : note ce qu'Adiel a fait d'un script (et ses vues), pour que l'agent apprenne. */
export const noterVideo = outil({
  nom: "noter_video",
  description:
    "Note ce qu'Adiel a fait d'un script facecam ou d'une idée de publication : tournée, publiée (avec les vues si Adiel les donne) ou bof.",
  schema: z.object({
    id: z.number().int().describe("Numéro de la tâche du script"),
    etat: z.enum(["tournee", "publiee", "bof"]),
    vues: z.number().int().min(0).optional().describe("Nombre de vues, si Adiel le donne"),
    commentaire: z.string().optional().describe("Ce qu'Adiel en dit, en quelques mots, s'il en dit quelque chose"),
  }),
  async executer(e, ctx) {
    const t = await ctx.store.getTache(e.id);
    if (!t) throw new Error(`Tâche ${e.id} introuvable`);
    const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "short" }).format(new Date());
    const ligne = `Résultat (${date}) : ${ETATS_VIDEO[e.etat]}${e.vues !== undefined ? `, ${e.vues.toLocaleString("fr-FR")} vues` : ""}${e.commentaire ? `, ${e.commentaire.trim()}` : ""}`;
    const statut = e.etat === "publiee" ? "terminee" : e.etat === "bof" ? "annulee" : "en_cours";
    await ctx.store.majTache(e.id, { statut, description: `${t.description}\n\n${ligne}` });
    return { id: e.id, statut, note: ligne };
  },
});

/** Les lignes « Résultat » d'une tâche, de la plus récente à la plus ancienne. */
export function resultats(description: string): string[] {
  return description.split("\n").filter((l) => l.startsWith("Résultat (")).reverse();
}
