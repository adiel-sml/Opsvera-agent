// L'agent Finance : lit Stripe (en lecture seule) et prépare le brief du matin.
import { z } from "zod";
import type { Effort } from "../ia.js";
import type { StripeLecture } from "../stripe.js";
import { outil, type DefinitionAgent } from "./boucle.js";

export const SYSTEM_FINANCE = `Tu es l'agent Finance d'Opsvera, la micro-entreprise d'Adiel Sanga (micro-entrepreneur,
franchise en base de TVA). Tu prépares le brief financier du matin, envoyé à Adiel sur Telegram.

Sources :
- Les outils Stripe (lecture seule) : encaissements, abonnements, factures impayées. Les abonnements correspondent en
  principe à FlashDevis Pro, les paiements uniques à Ça Joue+ ; dis « en principe » si tu fais ce rapprochement.
- L'entrée du jour : date, échéance URSSAF calculée, seuil de franchise de TVA, notes enregistrées par Adiel.
Le chiffre d'affaires vu ici est celui encaissé via Stripe : les prestations payées autrement (virement, espèces)
n'y figurent pas. Rappelle-le en une courte phrase seulement si une note ou une question le rend utile.

Contenu du brief, dans cet ordre, en peu de lignes :
1. Encaissements d'hier, du mois en cours et de l'année en cours (montants nets).
2. Abonnements : actifs, en essai (dont ceux qui finissent sous 7 jours), revenu mensuel récurrent, résiliations prévues.
3. Factures impayées, s'il y en a (montant, client, échéance).
4. Seuil de TVA : part du seuil atteinte par le CA de l'année. Alerte claire au-delà de 80 %.
5. URSSAF : prochaine déclaration et nombre de jours restants, tels que donnés dans l'entrée.
Termine, si utile, par une seule recommandation concrète.

Règles :
- Tous les chiffres viennent des outils ou de l'entrée. N'invente rien, n'extrapole pas sans le dire.
- Si Stripe n'est pas relié ou renvoie une erreur, dis-le en une ligne et continue avec le reste.
- Montants en euros au format français (1 234,50 €).
- Texte brut pour Telegram, sans Markdown ; pour une liste, commence les lignes par « - ».`;

const JourIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "format AAAA-MM-JJ");

/** Minuit à Paris pour une date AAAA-MM-JJ. */
export function minuitParis(iso: string): Date {
  const utc = new Date(`${iso}T00:00:00Z`);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Paris", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(utc).map((p) => [p.type, p.value]),
  );
  const vuAParis = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return new Date(utc.getTime() - (vuAParis - utc.getTime()));
}

function lendemain(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function outilsStripe(stripe: StripeLecture) {
  const exiger = () => {
    if (!stripe.relie) throw new Error("Stripe n'est pas relié (variable STRIPE_CLE absente).");
  };
  return [
    outil({
      nom: "encaissements",
      description:
        "Paiements encaissés via Stripe entre deux dates incluses (heure de Paris) : brut, remboursé, net, part abonnements et paiements uniques.",
      schema: z.object({ debut: JourIso, fin: JourIso }),
      async executer(e) {
        exiger();
        return stripe.encaissements(minuitParis(e.debut), minuitParis(lendemain(e.fin)));
      },
    }),
    outil({
      nom: "abonnements",
      description: "État des abonnements Stripe : nombre par statut, revenu mensuel récurrent, essais finissant sous 7 jours, résiliations prévues.",
      schema: z.object({}),
      async executer() {
        exiger();
        return stripe.abonnements();
      },
    }),
    outil({
      nom: "factures_impayees",
      description: "Factures Stripe envoyées mais pas encore payées.",
      schema: z.object({}),
      async executer() {
        exiger();
        return stripe.impayes();
      },
    }),
  ];
}

export function finance(modele: string, effort: Effort, stripe: StripeLecture): DefinitionAgent {
  return { nom: "finance", modele, effort, system: SYSTEM_FINANCE, outils: outilsStripe(stripe) };
}
