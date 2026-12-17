// Outils partagés par plusieurs agents.
import { z } from "zod";
import { STATUTS_TACHE } from "../db/store.js";
import { outil } from "./boucle.js";

export const majTache = outil({
  nom: "mettre_a_jour_tache",
  description: "Change le statut d'une tâche et, si besoin, complète sa description.",
  schema: z.object({
    id: z.number().int(),
    statut: z.enum(STATUTS_TACHE),
    description: z.string().optional().describe("Nouvelle description complète (remplace l'ancienne)"),
  }),
  async executer(e, ctx) {
    const t = await ctx.store.majTache(e.id, { statut: e.statut, description: e.description });
    if (!t) throw new Error(`Tâche ${e.id} introuvable`);
    return { id: t.id, statut: t.statut };
  },
});

export const proposerEmail = outil({
  nom: "proposer_email",
  description:
    "Prépare un e-mail à envoyer depuis contact@opsvera.fr. L'e-mail n'est PAS envoyé : il part seulement si Adiel le valide.",
  schema: z.object({
    destinataire: z.email().describe("Adresse du destinataire"),
    sujet: z.string(),
    texte: z.string().describe("Corps de l'e-mail en texte brut, signé « Adiel Sanga — Opsvera »"),
    motif: z.string().describe("Pourquoi cet e-mail, en une phrase, pour qu'Adiel décide vite"),
    tache_id: z.number().int().optional().describe("Tâche concernée, s'il y en a une"),
  }),
  async executer(e, ctx) {
    const autorises = ctx.destinatairesAutorises?.map((d) => d.toLowerCase());
    if (autorises && !autorises.includes(e.destinataire.toLowerCase())) {
      throw new Error(`Destinataire non autorisé pour cette tâche. Adresse(s) permise(s) : ${autorises.join(", ")}`);
    }
    const a = await ctx.store.creerApprobation({
      tache_id: e.tache_id ?? ctx.tacheId,
      agent: ctx.agent,
      type_action: "envoyer_email",
      contenu: { destinataire: e.destinataire, sujet: e.sujet, texte: e.texte },
      motif: e.motif,
    });
    if (a.tache_id) await ctx.store.majTache(a.tache_id, { statut: "en_attente_validation" });
    await ctx.store.journaliser({ tache_id: a.tache_id, agent: ctx.agent, type: "approbation", contenu: { id: a.id, proposee: a.type_action } });
    await ctx.notifierApprobation(a.id);
    return `Proposition n°${a.id} envoyée à Adiel pour validation. L'e-mail n'est pas encore parti.`;
  },
});

