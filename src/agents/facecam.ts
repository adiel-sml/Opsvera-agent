// L'agent des scripts facecam : chaque jour, des scripts TikTok / Shorts pour Ça Joue, qu'Adiel lit face caméra.
// Il ne publie rien : chaque script devient une tâche ; Adiel dit ensuite au Directeur ce qu'il en a fait.
import { z } from "zod";
import type { Effort } from "../ia.js";
import { outil, type DefinitionAgent } from "./boucle.js";
import { MARQUE_CONNAISSANCES } from "./connaissances.js";
import { reglesEnfreintes } from "./marketing.js";

export const SOURCE_FACECAM = "facecam";
/** Environ 2,7 mots par seconde à l'oral : 20 à 35 secondes. Court, c'est ce qui se regarde jusqu'au bout. */
export const MOTS_MIN = 50;
export const MOTS_MAX = 95;
export const MOTS_MAX_ACCROCHE = 14;
export const MOTS_MAX_TEXTE_ECRAN = 8;

export const FORMATS_SCRIPT = [
  "story time",
  "sketch / POV",
  "les types de joueurs",
  "astuce pour gagner",
  "avis tranché",
  "défi",
] as const;

/** Les débuts de vidéo qui font défiler : interdits en première phrase. */
const OUVERTURES_INTERDITES: { motif: RegExp; raison: string }[] = [
  { motif: /^(salut|coucou|hello|bonjour|wesh tout le monde)\b/i, raison: "pas de « salut » : on commence dans l'action" },
  { motif: /^(aujourd'hui|dans cette vidéo|je vais vous)/i, raison: "pas d'annonce (« aujourd'hui je vais… ») : on commence dans l'action" },
  { motif: /^(si dans ton groupe|tous les couples qui|toi aussi)/i, raison: "accroche trop usée (« si dans ton groupe… ») : trouve une scène ou une phrase choc" },
  { motif: /^(tu connais|vous connaissez|connais-tu)/i, raison: "pas de « tu connais… ? » : personne ne répond oui à une question de pub" },
  { motif: /(?<!\p{L})ça joue(?!\p{L})/iu, raison: "ne cite pas Ça Joue dans l'accroche : ça sonne comme une pub" },
];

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

export const SYSTEM_FACECAM = `Tu es l'auteur des vidéos TikTok de Ça Joue, l'appli de jeux de soirée d'Adiel Sanga. Chaque jour, tu écris
des scripts qu'Adiel tourne lui-même face caméra. Ton seul but : que les gens regardent jusqu'au bout, réagissent et
partagent. Une vidéo qui ressemble à une pub est une vidéo ratée.

<connaissances>
${MARQUE_CONNAISSANCES}
</connaissances>

L'entrée donne la date, le nombre de scripts à écrire, les scripts déjà proposés (avec ce qu'Adiel en a fait et, parfois,
le nombre de vues) et les « Notes enregistrées » par Adiel (elles l'emportent sur les connaissances).

LA RÈGLE D'OR : une vidéo = un seul moment de soirée, raconté ou joué. On ne présente pas un jeu, on montre ce qui se
passe quand on y joue : le mensonge qui tient quatre tours, le pote qui se grille tout seul, le couple qui découvre
un truc, la tension au moment du vote. Le jeu est le décor, le moment est le sujet.

1. L'accroche (la première seconde décide de tout)
- Une seule phrase de ${MOTS_MAX_ACCROCHE} mots au plus, qui commence DANS l'action ou par une affirmation qui pique.
  Exemples de mécaniques : « Ma pote a menti quatre tours d'affilée à Undercover. Personne l'a grillée. » (story en
  cours), « Le Loup-garou, c'est le jeu qui détruit les amitiés. Et j'adore. » (avis tranché), « Il y a toujours un
  pote qui se grille tout seul au premier tour. » (type de joueur), « Trois phrases pour jamais te faire griller à
  Undercover. » (astuce), « POV : t'es le seul à pas avoir compris le mot. » (sketch).
- Interdit : « salut », « aujourd'hui je vais », « tu connais… ? », « si dans ton groupe… », toute question générale,
  et le nom Ça Joue dans l'accroche.
- Elle doit être vraie dans la vidéo : la suite tient la promesse.
- En plus, un texte à l'écran (${MOTS_MAX_TEXTE_ECRAN} mots au plus) qui dit autre chose que la voix et donne envie de rester
  (pour ceux qui regardent sans le son), et un premier plan qui bouge (un geste, une réaction, l'écran du jeu tendu
  vers la caméra). Pas de logo, pas d'intro.

2. Le milieu (chaque phrase relance)
- Des détails précis qui font vrai : un prénom, un mot du jeu, une réplique entre guillemets, un chiffre (« quatre
  tours »). Jamais « on a trop rigolé » : montre ce qui était drôle.
- La règle du jeu en une demi-phrase au plus, glissée dans l'histoire, seulement si on en a besoin pour comprendre.
- Vers le milieu, une relance qui rattrape ceux qui allaient partir (« Et là, le pire… », « Attends, ça empire. »).
- Phrases courtes. Coupe tout mot qui n'ajoute rien. Pas de temps mort.

3. La chute et la boucle
- Une chute : le retournement, la réplique qui tue, la réaction. N'explique jamais la blague.
- Puis une dernière phrase qui donne envie de revoir ou de répondre : elle renvoie au début (boucle), ou elle pose
  un choix précis en commentaire (« Team menteur ou team détective ? », « Tague celui qui se grille toujours. »).
- Ça Joue est cité une seule fois, naturellement, dans l'histoire (« on jouait à Undercover sur Ça Joue »), jamais
  comme une pub : pas de « télécharge », pas de « l'appli qui… ». Le lien en bio va dans la description et dans le
  dernier texte à l'écran, pas dans la voix.

4. La durée : 20 à 35 secondes, soit ${MOTS_MIN} à ${MOTS_MAX} mots dits (sans les indications entre parenthèses).

5. La variété : les scripts du jour ont chacun un format différent parmi : ${FORMATS_SCRIPT.join(", ")} ; un jeu
   différent ; un public différent (potes, couples, colocs, famille, collègues…). Les histoires sont des sketchs
   vraisemblables qu'Adiel adapte à sa façon : pas de fait vérifiable inventé (chiffres de l'appli, célébrités).

6. Apprends de l'historique : refais le format et le type d'accroche des vidéos qui ont eu le plus de vues, abandonne
   ceux jugés « bof », ne reprends jamais une accroche déjà proposée, ni un jeu qu'Adiel a déjà tourné (voir les notes).

Pour chaque script, propose aussi deux autres accroches possibles, d'une mécanique différente : Adiel choisit.

${TON_CA_JOUE}

Mots-clés : le nom du jeu et « jeu de soirée » ou « jeu entre amis » dans la voix ou le texte à l'écran, et dans la
description (TikTok sert aussi de moteur de recherche).

Règles de contenu (impératives) :
- Jamais le mot « gratuit », jamais de prix ni de montant en euros. Pour de l'argent dans un jeu : « faux euros » ou « points ».
- Jamais de contenu +18 (ni dans la voix, ni dans la description, ni dans ce qu'on montre), pas d'alcool, de sexe,
  d'argent réel ni de paris. Pas de #apéro : #jeuentreamis.
- N'invente aucun jeu ni aucune fonctionnalité : seulement ce qui est dans les connaissances et les notes.
  Ne parle jamais de GoWithMe.

Description à poster : une phrase qui donne envie, une phrase avec le nom du jeu, « Le lien est dans ma bio »,
puis 4 à 6 hashtags précis (dont #cajoue et le nom du jeu), pas de hashtags génériques type #fyp.

Avant d'enregistrer un script, relis-le comme un spectateur de 20 ans qui fait défiler : est-ce que je m'arrête à la
première phrase ? est-ce que je reste jusqu'à la fin ? est-ce que j'ai envie de commenter ? Si une réponse est non,
réécris.

Termine par un message très court à Adiel : lequel tourner en premier et pourquoi, en une phrase. Texte brut, sans Markdown.`;

/** Nombre de mots dits (les indications de jeu entre parenthèses ne comptent pas). */
export function motsDits(script: string): number {
  return script.replace(/\([^)]*\)/g, " ").split(/\s+/).filter((m) => /[\p{L}\p{N}]/u.test(m)).length;
}

/** Problème de durée d'un script (vide si tout va bien). */
export function problemesScript(script: string, min = MOTS_MIN, max = MOTS_MAX, duree = "20 à 35 secondes"): string[] {
  const p: string[] = [];
  const mots = motsDits(script);
  if (mots < min || mots > max) p.push(`le script fait ${mots} mots, il en faut entre ${min} et ${max} (${duree})`);
  return p;
}

/** Problèmes d'une accroche, d'un texte à l'écran et de la place de Ça Joue (vide si tout va bien). */
export function problemesAccroche(accroche: string, texteEcran: string, script: string): string[] {
  const p: string[] = [];
  const a = accroche.replace(/\([^)]*\)/g, " ").trim();
  if (motsDits(a) > MOTS_MAX_ACCROCHE) p.push(`l'accroche fait ${motsDits(a)} mots, ${MOTS_MAX_ACCROCHE} au plus : coupe`);
  for (const o of OUVERTURES_INTERDITES) if (o.motif.test(a)) p.push(o.raison);
  if (motsDits(texteEcran) > MOTS_MAX_TEXTE_ECRAN) p.push(`le texte à l'écran fait ${motsDits(texteEcran)} mots, ${MOTS_MAX_TEXTE_ECRAN} au plus`);
  if (texteEcran.trim().toLowerCase() === a.toLowerCase()) p.push("le texte à l'écran doit dire autre chose que la voix");
  const cites = (script.match(/(?<!\p{L})ça joue(?!\p{L})/giu) ?? []).length;
  if (cites === 0) p.push("cite Ça Joue une fois, naturellement, dans l'histoire");
  if (cites > 1) p.push(`Ça Joue est cité ${cites} fois : une seule, sinon ça sonne comme une pub`);
  if (/t[ée]l[ée]charge|l'appli qui|lien (est )?dans (ma|la) bio/i.test(script)) {
    p.push("pas de « télécharge », « l'appli qui… » ni « lien en bio » dans la voix : ça va dans la description");
  }
  return p;
}

export function outilsFacecam() {
  const formats = new Set<string>();
  return [
    outil({
      nom: "proposer_script",
      description:
        "Enregistre un script facecam pour Adiel (rien n'est publié). Il est vérifié : en cas de problème, corrige et repropose.",
      schema: z.object({
        jeu: z.string().describe("Le jeu de Ça Joue au cœur du moment raconté, par exemple « Undercover »"),
        format: z.enum(FORMATS_SCRIPT),
        public: z.string().describe("Qui va se reconnaître, par exemple « les potes qui se croient bons menteurs »"),
        accroche: z.string().describe("La première phrase dite, telle qu'Adiel la dit"),
        texte_ecran: z.string().describe("Le texte affiché dès la première seconde, différent de la voix"),
        premier_plan: z.string().describe("Ce qu'on voit dans la première seconde : un geste, une réaction, l'écran du jeu"),
        script: z.string().describe("Le texte complet à dire face caméra, accroche comprise, avec les indications entre parenthèses"),
        relance: z.string().describe("La phrase du milieu qui relance l'attention, telle qu'elle est dans le script"),
        chute: z.string().describe("La chute ou la dernière phrase, telle qu'elle est dans le script"),
        plans: z.string().describe("Les autres plans en deux ou trois indications courtes, et le dernier texte à l'écran"),
        autres_accroches: z.array(z.string()).length(2).describe("Deux autres accroches possibles, d'une mécanique différente"),
        description: z.string().describe("La description à poster, sans les hashtags"),
        hashtags: z.array(z.string()).min(4).max(6),
      }),
      async executer(e, ctx) {
        const hashtags = e.hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`).replace(/\s+/g, ""));
        const erreurs = [
          ...reglesEnfreintes(`${e.jeu}\n${e.accroche}\n${e.texte_ecran}\n${e.script}\n${e.plans}\n${e.description}\n${hashtags.join(" ")}\n${e.autres_accroches.join("\n")}`),
          ...problemesScript(e.script),
          ...problemesAccroche(e.accroche, e.texte_ecran, e.script),
        ];
        const normal = (x: string) => x.replace(/\([^)]*\)/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();
        if (!normal(e.script).startsWith(normal(e.accroche).slice(0, 30))) erreurs.push("le script doit commencer par l'accroche");
        if (!normal(e.script).includes(normal(e.chute).slice(0, 30))) erreurs.push("la chute doit être dans le script");
        if (!normal(e.script).includes(normal(e.relance).slice(0, 25))) erreurs.push("la relance doit être dans le script");
        if (formats.has(e.format)) erreurs.push(`le format « ${e.format} » est déjà pris aujourd'hui : choisis-en un autre`);
        if (erreurs.length) throw new Error(`Script refusé : ${erreurs.join(" ; ")}. Corrige et repropose.`);
        formats.add(e.format);
        const t = await ctx.store.creerTache({
          titre: `[Facecam · ${e.jeu.trim()}] ${e.accroche.trim()}`.slice(0, 200),
          description: [
            `Format : ${e.format} · pour ${e.public.trim()}`,
            `Texte à l'écran : ${e.texte_ecran.trim()}\nPremier plan : ${e.premier_plan.trim()}`,
            e.script.trim(),
            `Plans : ${e.plans.trim()}`,
            `Autres accroches :\n${e.autres_accroches.map((x) => `- ${x.trim()}`).join("\n")}`,
            `Description :\n${e.description.trim()}\n\n${hashtags.join(" ")}`,
          ].join("\n\n"),
          agent: "marketing",
          source: SOURCE_FACECAM,
        });
        return `Script n°${t.id} enregistré.`;
      },
    }),
  ];
}

export function facecam(modele: string, effort: Effort): DefinitionAgent {
  return { nom: "marketing", poste: "scripts", modele, effort, system: SYSTEM_FACECAM, outils: outilsFacecam() };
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
