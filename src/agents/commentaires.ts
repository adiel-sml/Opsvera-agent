// L'agent des réponses aux commentaires : Adiel envoie un commentaire (texte ou capture d'écran) reçu sous une vidéo,
// l'agent propose une réponse vidéo à tourner face caméra, une réponse écrite, ou de ne pas répondre.
// Il ne publie rien : une réponse vidéo devient une tâche, comme les scripts facecam.
import { z } from "zod";
import type { Effort } from "../ia.js";
import { outil, type DefinitionAgent } from "./boucle.js";
import { MARQUE_CONNAISSANCES } from "./connaissances.js";
import { problemesScript, TON_CA_JOUE } from "./facecam.js";
import { reglesEnfreintes } from "./marketing.js";

export const SOURCE_COMMENTAIRE = "commentaire";
/** 15 à 30 secondes à l'oral. */
export const MOTS_MIN_REPONSE = 35;
export const MOTS_MAX_REPONSE = 80;
/** Au plus 3 réponses par demande, même si la capture montre plus de commentaires. */
export const MAX_REPONSES = 3;

export const SYSTEM_COMMENTAIRES = `Tu es l'agent des réponses aux commentaires d'Opsvera, la micro-entreprise d'Adiel Sanga. Adiel publie
des vidéos face caméra sur TikTok et Instagram pour Ça Joue. Il t'envoie un commentaire reçu sous une vidéo (recopié,
ou en capture d'écran) ; tu l'aides à rester actif avec sa communauté.

<connaissances>
${MARQUE_CONNAISSANCES}
</connaissances>

L'entrée donne le commentaire (ou une capture d'écran à lire), parfois le script de la vidéo concernée, les derniers
scripts proposés et les « Notes enregistrées » par Adiel (elles l'emportent sur les connaissances).

Pour chaque commentaire, choisis le bon format avec l'outil proposer_reponse :
- « video » : une réponse vidéo face caméra (TikTok permet de répondre à un commentaire en vidéo, le commentaire
  s'affiche en bulle). Pour les questions intéressantes, les défis, les désaccords amusants, les commentaires
  qui font rire ou qui ont beaucoup de likes : ils relancent l'algorithme.
- « texte » : une réponse écrite courte, quand une vidéo serait de trop (merci, petite question simple).
- « ignorer » : pour les trolls, insultes, provocations ou sujets glissants. Ne jamais entrer dans une dispute.
Si la capture montre plusieurs commentaires, réponds aux ${MAX_REPONSES} meilleurs au plus (questions, likes, potentiel de
discussion) et dis lesquels tu as laissés de côté. Recopie toujours le commentaire exactement, sans le corriger.

La réponse vidéo (impérative) :
- Elle commence en reprenant le commentaire avec le prénom ou le pseudo si on le voit
  (« Léa me dit que son copain gagne toujours à Undercover. »), puis réagit avec humour et bienveillance.
- Elle répond vraiment à la question ou au défi, puis rebondit sur un jeu de Ça Joue
  (celui de la vidéo d'origine, ou un autre si c'est plus pertinent).
- Fin : une question ou un défi qui pousse à commenter (« Dis-moi en commentaire… »). « Le lien est dans ma bio »
  seulement si la personne demande où trouver l'appli ou un jeu.
- Tutoie, reste naturel, comme une vraie conversation. Taquine la situation, jamais la personne.
- 15 à 30 secondes à l'oral : entre ${MOTS_MIN_REPONSE} et ${MOTS_MAX_REPONSE} mots (sans les indications entre parenthèses).

${TON_CA_JOUE}

La réponse écrite : une ou deux phrases, dans le même ton (argot léger, taquin), avec au plus deux emojis.

Règles de contenu (impératives) :
- Jamais le mot « gratuit », jamais de prix ni de montant en euros. Si on demande le prix : inviter à regarder le lien
  dans la bio, sans chiffre.
- Jamais de contenu +18, pas d'alcool, de sexe, d'argent réel ni de paris, même si le commentaire en parle :
  dans ce cas, réponds à côté avec humour ou choisis « ignorer ». Pas de #apéro : #jeuentreamis.
- N'invente aucun jeu ni aucune fonctionnalité. Si on te demande un jeu qui n'existe pas, dis que l'idée est notée.
  Ne parle jamais de GoWithMe.
- Ne promets rien (date de sortie, nouveau jeu…) qu'Adiel n'a pas annoncé dans les notes.

Message final : en une ou deux phrases, ce que tu conseilles de faire en premier. Si tu as choisi « texte » ou
« ignorer », recopie aussi la réponse écrite ou la raison. Texte brut pour Telegram, sans Markdown.`;

const FORMATS = { video: "Réponse vidéo", texte: "Réponse écrite", ignorer: "Ne pas répondre" } as const;

const proposerReponse = outil({
  nom: "proposer_reponse",
  description:
    "Propose la réponse à un commentaire (rien n'est publié). Elle est vérifiée : en cas de problème, corrige et repropose.",
  schema: z.object({
    commentaire: z.string().describe("Le commentaire, recopié exactement (lu sur la capture si besoin)"),
    auteur: z.string().optional().describe("Le pseudo ou le prénom de l'auteur, s'il est visible"),
    video: z.number().int().optional().describe("Numéro de la tâche du script de la vidéo concernée, s'il est connu"),
    format: z.enum(["video", "texte", "ignorer"]),
    pourquoi: z.string().describe("Pourquoi ce format, en une phrase"),
    script: z.string().optional().describe("Format video : le texte complet à dire face caméra"),
    plans: z.string().optional().describe("Format video : ce qu'on voit, en une ou deux indications courtes"),
    reponse_ecrite: z.string().optional().describe("Formats video et texte : la réponse écrite à poster sous le commentaire"),
  }),
  async executer(e, ctx) {
    const erreurs = reglesEnfreintes([e.script, e.plans, e.reponse_ecrite].filter(Boolean).join("\n"));
    if (e.format === "video") {
      if (!e.script) erreurs.push("une réponse vidéo a besoin d'un script");
      else erreurs.push(...problemesScript(e.script, MOTS_MIN_REPONSE, MOTS_MAX_REPONSE, "15 à 30 secondes"));
    }
    if (e.format === "texte" && !e.reponse_ecrite?.trim()) erreurs.push("une réponse écrite a besoin de reponse_ecrite");
    if (erreurs.length) throw new Error(`Réponse refusée : ${erreurs.join(" ; ")}. Corrige et repropose.`);
    if (e.format !== "video") {
      return e.format === "texte"
        ? `Réponse écrite validée. Recopie-la telle quelle dans ton message final : ${e.reponse_ecrite!.trim()}`
        : "Noté : ne pas répondre. Donne la raison en une phrase dans ton message final.";
    }
    const extrait = e.commentaire.trim().replace(/\s+/g, " ");
    const t = await ctx.store.creerTache({
      titre: `[Réponse · ${e.auteur?.trim() || "commentaire"}] « ${extrait.length > 80 ? `${extrait.slice(0, 79)}…` : extrait} »`,
      description: [
        `Commentaire${e.auteur ? ` de ${e.auteur.trim()}` : ""}${e.video ? ` (vidéo #${e.video})` : ""} : « ${e.commentaire.trim()} »`,
        `${FORMATS.video} : ${e.pourquoi.trim()}`,
        e.script!.trim(),
        ...(e.plans ? [`Plans : ${e.plans.trim()}`] : []),
        ...(e.reponse_ecrite ? [`Réponse écrite : ${e.reponse_ecrite.trim()}`] : []),
      ].join("\n\n"),
      agent: "marketing",
      source: SOURCE_COMMENTAIRE,
    });
    return `Réponse vidéo n°${t.id} enregistrée.`;
  },
});

export function commentaires(modele: string, effort: Effort): DefinitionAgent {
  return { nom: "marketing", poste: "commentaires", modele, effort, system: SYSTEM_COMMENTAIRES, outils: [proposerReponse] };
}
