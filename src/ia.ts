// Appels à Claude. L'interface `Ia` permet de remplacer Claude par un faux dans les tests.
import Anthropic from "@anthropic-ai/sdk";

export type Message = Anthropic.Beta.BetaMessage;
export type MessageParam = Anthropic.Beta.BetaMessageParam;
export type OutilIa = Anthropic.Beta.BetaTool;
/** Outils exécutés chez Anthropic (recherche web, lecture de pages). */
export type OutilServeur = Anthropic.Beta.BetaToolUnion;
export type ResultatOutil = Anthropic.Beta.BetaToolResultBlockParam;
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface RequeteIa {
  modele: string;
  effort: Effort;
  system: string;
  outils: OutilIa[];
  /** Outils exécutés chez Anthropic, ajoutés après les nôtres. */
  outilsServeur?: OutilServeur[];
  /** Conteneur à reprendre (les outils web filtrent leurs résultats dans un conteneur). */
  conteneur?: string;
  messages: MessageParam[];
}

export interface Ia {
  appeler(r: RequeteIa): Promise<Message>;
}

export class IaClaude implements Ia {
  private client: Anthropic;

  constructor(apiKey: string) {
    // Le SDK réessaie seul (2 fois) en cas d'erreur passagère ou de limite de débit.
    this.client = new Anthropic({ apiKey });
  }

  async appeler(r: RequeteIa): Promise<Message> {
    // Flux + finalMessage : évite les coupures réseau sur les réponses longues.
    const flux = this.client.beta.messages.stream({
      model: r.modele,
      max_tokens: 16000,
      system: r.system,
      ...(r.outils.length || r.outilsServeur?.length ? { tools: [...r.outils, ...(r.outilsServeur ?? [])] } : {}),
      ...(r.conteneur ? { container: r.conteneur } : {}),
      messages: r.messages,
      thinking: { type: "adaptive" },
      output_config: { effort: r.effort },
      // Met en cache le début de la requête (instructions, connaissances, outils) : moins cher d'un tour à l'autre.
      cache_control: { type: "ephemeral" },
      // Si un filtre de sécurité refuse la demande, l'API la rejoue d'elle-même sur un modèle de repli
      // (pas de repli côté serveur pour Haiku : son refus est alors traité par la boucle).
      ...(accepteRepli(r.modele) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    });
    return flux.finalMessage();
  }
}

/** Modèles qui acceptent le repli automatique côté serveur. */
export function accepteRepli(modele: string): boolean {
  return /^claude-(opus-5|sonnet-5-5|fable-5|mythos-5)/.test(modele);
}

// Tarifs en dollars par million de tokens (entrée, sortie), pour le suivi du budget.
const TARIFS: Record<string, { entree: number; sortie: number }> = {
  "claude-opus-5-5": { entree: 4, sortie: 20 },
  "claude-opus-5": { entree: 5, sortie: 25 },
  "claude-opus-4-8": { entree: 5, sortie: 25 },
  "claude-sonnet-5-5": { entree: 2, sortie: 10 },
  "claude-sonnet-5": { entree: 2, sortie: 10 },
  "claude-haiku-5-5": { entree: 0.1, sortie: 0.5 },
};
// Modèle inconnu : on compte large plutôt que de sous-estimer.
const TARIF_PAR_DEFAUT = { entree: 10, sortie: 50 };

/** Recherche web : 10 $ les 1 000 recherches. */
const PRIX_RECHERCHE_WEB = 0.01;

/**
 * Coût d'une réponse, en dollars. Les lectures en cache coûtent 0,1× le prix d'entrée, les écritures 1,25×.
 * Les recherches web sont facturées en plus ; la lecture de pages ne coûte que les tokens lus.
 */
export function coutUsd(m: Pick<Message, "model" | "usage">): number {
  const t = TARIFS[m.model] ?? TARIF_PAR_DEFAUT;
  const u = m.usage;
  const entree =
    (u.input_tokens ?? 0) +
    (u.cache_creation_input_tokens ?? 0) * 1.25 +
    (u.cache_read_input_tokens ?? 0) * 0.1;
  const recherches = u.server_tool_use?.web_search_requests ?? 0;
  return (entree * t.entree + (u.output_tokens ?? 0) * t.sortie) / 1_000_000 + recherches * PRIX_RECHERCHE_WEB;
}
