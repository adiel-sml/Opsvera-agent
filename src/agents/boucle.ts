// La boucle d'un agent : appelle Claude, exécute les outils demandés, recommence jusqu'à la réponse finale.
// Chaque appel est journalisé avec son coût ; budget du jour et nombre de tours sont plafonnés.
import { z } from "zod";
import { connaissancesActuelles, MARQUE_CONNAISSANCES } from "./connaissances.js";
import type { NomAgent, Store } from "../db/store.js";
import { coutUsd, type Effort, type Ia, type MessageParam, type OutilIa, type OutilServeur, type ResultatOutil } from "../ia.js";

export interface ContexteOutil {
  store: Store;
  agent: NomAgent;
  tacheId: number | null;
  /** Prévient Adiel qu'une action attend sa décision (bot Telegram). */
  notifierApprobation: (approbationId: number) => Promise<void>;
  /** Si présent, proposer_email n'accepte que ces adresses (par exemple : le visiteur qui a écrit). */
  destinatairesAutorises?: string[];
}

export interface Outil<S extends z.ZodObject = z.ZodObject> {
  nom: string;
  description: string;
  schema: S;
  executer: (entree: z.infer<S>, ctx: ContexteOutil) => Promise<unknown>;
}

export function outil<S extends z.ZodObject>(o: Outil<S>): Outil {
  return o as unknown as Outil;
}

export interface DefinitionAgent {
  nom: NomAgent;
  modele: string;
  effort: Effort;
  system: string;
  outils: Outil[];
  /** Poste dans l'organigramme (scripts, prospection…), sous lequel l'agent est journalisé ; par défaut, son nom. */
  poste?: string;
  /** Outils exécutés chez Anthropic (recherche web…) : leurs résultats arrivent directement dans la réponse. */
  outilsServeur?: OutilServeur[];
}

/** Une image jointe à la demande (par exemple une capture d'écran envoyée sur Telegram), en base64. */
export interface ImageEntree {
  media_type: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  data: string;
}

export interface Limites {
  budgetJourUsd: number;
  maxTours: number;
}

export interface Resultat {
  texte: string;
  statut: "termine" | "budget_depasse" | "tours_depasses" | "refus" | "tronque";
  coutUsd: number;
  tours: number;
}

function versOutilIa(o: Outil): OutilIa {
  const { $schema: _, ...schema } = z.toJSONSchema(o.schema) as Record<string, unknown>;
  return { name: o.nom, description: o.description, input_schema: schema as OutilIa["input_schema"] };
}

function texteDe(contenu: { type: string }[]): string {
  return contenu
    .filter((b): b is { type: "text"; text: string } => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
}

export async function executerAgent(p: {
  ia: Ia;
  store: Store;
  agent: DefinitionAgent;
  entree: string;
  tacheId?: number | null;
  limites: Limites;
  notifierApprobation: (id: number) => Promise<void>;
  destinatairesAutorises?: string[];
  images?: ImageEntree[];
}): Promise<Resultat> {
  const { ia, store, agent, limites } = p;
  const tacheId = p.tacheId ?? null;
  const poste = agent.poste ?? agent.nom;
  const outilsIa = agent.outils.map(versOutilIa);
  const parNom = new Map(agent.outils.map((o) => [o.nom, o]));
  const ctx: ContexteOutil = {
    store, agent: agent.nom, tacheId, notifierApprobation: p.notifierApprobation, destinatairesAutorises: p.destinatairesAutorises,
  };
  const messages: MessageParam[] = [{
    role: "user",
    content: p.images?.length
      ? [...p.images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, ...i } })), { type: "text" as const, text: p.entree }]
      : p.entree,
  }];
  // Les connaissances sur Opsvera et ses applis sont relues dans la base (fiches mises à jour par la veille).
  const system = agent.system.includes(MARQUE_CONNAISSANCES)
    ? agent.system.replace(MARQUE_CONNAISSANCES, await connaissancesActuelles(store))
    : agent.system;
  let cout = 0;
  let conteneur: string | undefined;

  await store.journaliser({ tache_id: tacheId, agent: poste, type: "demande", contenu: { entree: p.entree, ...(p.images?.length ? { images: p.images.length } : {}) } });

  for (let tour = 1; tour <= limites.maxTours; tour++) {
    const depense = await store.coutDuJour();
    if (depense >= limites.budgetJourUsd) {
      await store.journaliser({
        tache_id: tacheId, agent: poste, type: "erreur",
        contenu: { raison: "budget_depasse", depense, budget: limites.budgetJourUsd },
      });
      return {
        texte: `Budget IA du jour atteint (${depense.toFixed(2)} $ sur ${limites.budgetJourUsd} $). Je reprends demain, ou augmente BUDGET_JOUR_USD.`,
        statut: "budget_depasse", coutUsd: cout, tours: tour - 1,
      };
    }

    const reponse = await ia.appeler({
      modele: agent.modele, effort: agent.effort, system, outils: outilsIa, messages,
      ...(agent.outilsServeur?.length ? { outilsServeur: agent.outilsServeur } : {}),
      ...(conteneur ? { conteneur } : {}),
    });
    conteneur = reponse.container?.id ?? conteneur;
    const c = coutUsd(reponse);
    cout += c;
    await store.journaliser({
      tache_id: tacheId, agent: poste, type: "appel_ia", cout_usd: c,
      contenu: { modele: reponse.model, stop_reason: reponse.stop_reason, usage: reponse.usage, tour },
    });

    // La réponse complète (blocs de réflexion compris) est renvoyée telle quelle au tour suivant.
    messages.push({ role: "assistant", content: reponse.content });

    switch (reponse.stop_reason) {
      case "end_turn":
      case "stop_sequence":
        return { texte: texteDe(reponse.content) || "(pas de réponse)", statut: "termine", coutUsd: cout, tours: tour };
      case "refusal":
        return { texte: "La demande a été refusée par le modèle. Reformule-la ou fais-la toi-même.", statut: "refus", coutUsd: cout, tours: tour };
      case "max_tokens":
        return { texte: (texteDe(reponse.content) + "\n\n(réponse coupée : trop longue)").trim(), statut: "tronque", coutUsd: cout, tours: tour };
      case "pause_turn":
        // Recherche web longue : on renvoie la réponse telle quelle, le serveur reprend (compte comme un tour).
        continue;
      case "tool_use":
        break;
      default:
        return { texte: texteDe(reponse.content) || "(arrêt inattendu)", statut: "termine", coutUsd: cout, tours: tour };
    }

    const resultats: ResultatOutil[] = [];
    for (const bloc of reponse.content) {
      if (bloc.type !== "tool_use") continue;
      const o = parNom.get(bloc.name);
      let contenu: string;
      let erreur = false;
      if (!o) {
        contenu = `Outil inconnu : ${bloc.name}`;
        erreur = true;
      } else {
        const v = o.schema.safeParse(bloc.input);
        if (!v.success) {
          contenu = `Paramètres invalides : ${v.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join(" ; ")}`;
          erreur = true;
        } else {
          try {
            const r = await o.executer(v.data, ctx);
            contenu = typeof r === "string" ? r : JSON.stringify(r);
          } catch (e) {
            contenu = `Erreur : ${e instanceof Error ? e.message : String(e)}`;
            erreur = true;
          }
        }
      }
      await store.journaliser({
        tache_id: tacheId, agent: poste, type: "outil",
        contenu: { outil: bloc.name, entree: bloc.input, resultat: contenu.slice(0, 4000), erreur },
      });
      resultats.push({ type: "tool_result", tool_use_id: bloc.id, content: contenu, is_error: erreur });
    }
    messages.push({ role: "user", content: resultats });
  }

  await store.journaliser({ tache_id: tacheId, agent: poste, type: "erreur", contenu: { raison: "tours_depasses", max: limites.maxTours } });
  return {
    texte: `J'ai atteint la limite de ${limites.maxTours} étapes sans terminer. Je m'arrête là : précise ou découpe la demande.`,
    statut: "tours_depasses", coutUsd: cout, tours: limites.maxTours,
  };
}
