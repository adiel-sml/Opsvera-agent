// Configuration lue dans les variables d'environnement (fichier .env sur le serveur).
import { z } from "zod";

const Effort = z.enum(["low", "medium", "high", "xhigh", "max"]);

const Schema = z.object({
  DATABASE_URL: z.string(),
  ANTHROPIC_API_KEY: z.string(),
  TELEGRAM_BOT_TOKEN: z.string(),
  // Facultatif : sinon, le bot se lie au compte Telegram qui lui envoie /start en premier.
  TELEGRAM_PROPRIETAIRE_ID: z.coerce.number().int().optional(),

  MODELE_DIRECTEUR: z.string().default("claude-opus-5-5"),
  EFFORT_DIRECTEUR: Effort.default("medium"),

  MODELE_COMMERCIAL: z.string().default("claude-sonnet-5-5"),
  EFFORT_COMMERCIAL: Effort.default("medium"),

  MODELE_FINANCE: z.string().default("claude-haiku-5-5"),
  EFFORT_FINANCE: Effort.default("medium"),

  MODELE_MARKETING: z.string().default("claude-sonnet-5-5"),
  EFFORT_MARKETING: Effort.default("medium"),
  // Idées de publications : jour (1 = lundi … 7 = dimanche) et heure, heure de Paris
  JOUR_IDEES: z.coerce.number().int().min(1).max(7).default(1),
  HEURE_IDEES: z.coerce.number().int().min(0).max(23).default(9),
  // Scripts facecam Ça Joue : chaque jour à cette heure (heure de Paris), ce nombre de scripts
  HEURE_SCRIPTS: z.coerce.number().int().min(0).max(23).default(9),
  NB_SCRIPTS: z.coerce.number().int().min(1).max(6).default(3),
  MODELE_SCRIPTS: z.string().default("claude-sonnet-5-5"),
  EFFORT_SCRIPTS: Effort.default("medium"),
  // Prospection FlashDevis : artisans du bâtiment créés récemment (clé gratuite de l'API Sirene de l'INSEE).
  INSEE_SIRENE_CLE: z.string().optional(),
  HEURE_PROSPECTION: z.coerce.number().int().min(0).max(23).default(17),
  /** Jours de prospection (1 = lundi … 7 = dimanche), séparés par des virgules. */
  JOURS_PROSPECTION: z.string().default("5")
    .transform((s) => [...new Set(s.split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))]),
  NB_PROSPECTS: z.coerce.number().int().min(1).max(10).default(3),
  PROSPECTION_AGE_MIN_JOURS: z.coerce.number().int().min(0).max(365).default(21),
  PROSPECTION_AGE_MAX_JOURS: z.coerce.number().int().min(14).max(730).default(120),
  /** Départements visés (« 75,92,93 ») ; vide : toute la France. */
  PROSPECTION_DEPARTEMENTS: z.string().default("").transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean)),
  MODELE_PROSPECTION: z.string().default("claude-sonnet-5-5"),
  EFFORT_PROSPECTION: Effort.default("medium"),
  SIGNATURE_PROSPECTION: z.string().default("Adiel Sanga — Opsvera\ncontact@opsvera.fr").transform((s) => s.replace(/\\n/g, "\n")),

  // Référencement (SEO) : contrôle des sites et actions proposées, une fois par semaine.
  /** Sites contrôlés, séparés par des virgules. */
  SITES_SEO: z.string().default("https://opsvera.fr,https://flashdevis.opsvera.fr,https://cajoue.opsvera.fr,https://splitease.opsvera.fr")
    .transform((s) => s.split(",").map((x) => x.trim()).filter((x) => /^https?:\/\//.test(x))),
  JOUR_SEO: z.coerce.number().int().min(1).max(7).default(3),
  HEURE_SEO: z.coerce.number().int().min(0).max(23).default(11),
  MODELE_SEO: z.string().default("claude-sonnet-5-5"),
  EFFORT_SEO: Effort.default("low"),
  /** Recherches web au plus par passage (0,01 $ chacune). */
  SEO_RECHERCHES: z.coerce.number().int().min(0).max(15).default(5),

  // Rapporteur d'affaires : une fois par semaine (6 = samedi), une à trois occasions prouvées par des sources.
  JOUR_RAPPORT: z.coerce.number().int().min(1).max(7).default(6),
  HEURE_RAPPORT: z.coerce.number().int().min(0).max(23).default(10),
  MODELE_RAPPORT: z.string().default("claude-sonnet-5-5"),
  EFFORT_RAPPORT: Effort.default("medium"),
  /** Recherches web au plus par rapport (0,01 $ chacune). */
  RAPPORT_RECHERCHES: z.coerce.number().int().min(1).max(15).default(8),

  // Publicité : une fois par semaine (7 = dimanche), au plus deux pubs proposées ; rien n'est dépensé sans Adiel.
  JOUR_PUB: z.coerce.number().int().min(1).max(7).default(7),
  HEURE_PUB: z.coerce.number().int().min(0).max(23).default(11),
  MODELE_PUB: z.string().default("claude-sonnet-5-5"),
  EFFORT_PUB: Effort.default("low"),
  /** Budget de pub proposé au plus par semaine, en euros (toutes pubs comprises). */
  PUB_BUDGET_MAX_EUR: z.coerce.number().min(1).max(500).default(20),
  PUB_RECHERCHES: z.coerce.number().int().min(0).max(10).default(0),

  JOUR_BILAN: z.coerce.number().int().min(1).max(7).default(5),
  HEURE_BILAN: z.coerce.number().int().min(0).max(23).default(17),
  EFFORT_BILAN: Effort.default("medium"),

  // Veille : relit chaque nuit le code des applis sur GitHub (jeton en lecture seule) pour tenir les connaissances à jour
  GITHUB_TOKEN: z.string().optional(),
  MODELE_VEILLE: z.string().default("claude-sonnet-5-5"),
  EFFORT_VEILLE: Effort.default("medium"),

  // Stripe en lecture seule (clé restreinte « rk_… »). Une deuxième clé si les applis ont des comptes Stripe séparés.
  STRIPE_CLE: z.string().optional(),
  STRIPE_NOM: z.string().default("Stripe"),
  STRIPE_CLE_2: z.string().optional(),
  STRIPE_NOM_2: z.string().default("Stripe 2"),

  // Brief du matin
  HEURE_BRIEF: z.coerce.number().int().min(0).max(23).default(8),
  URSSAF_PERIODICITE: z.enum(["mensuelle", "trimestrielle"]).optional(),
  SEUIL_TVA_EUR: z.coerce.number().positive().default(37500),

  // Entrée web du hub (formulaire du site). Sans HUB_SECRET, elle reste fermée.
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  HUB_SECRET: z.string().min(32, "doit faire au moins 32 caractères").optional(),

  // Adresse publique du hub, pour les liens du tableau de bord. Sur Railway, RAILWAY_PUBLIC_DOMAIN suffit.
  URL_PUBLIQUE: z.url().optional(),
  RAILWAY_PUBLIC_DOMAIN: z.string().optional(),

  // Garde-fous
  BUDGET_JOUR_USD: z.coerce.number().positive().default(1),
  MAX_TOURS: z.coerce.number().int().min(1).max(50).default(10),

  // Envoi des e-mails validés (étape 2) : facultatif à l'étape 1.
  BREVO_API_KEY: z.string().optional(),
  EMAIL_EXPEDITEUR: z.string().email().default("contact@opsvera.fr"),
  EMAIL_EXPEDITEUR_NOM: z.string().default("Adiel · Opsvera"),
});

export type Config = z.infer<typeof Schema>;

/** Adresse publique du hub (sans « / » final), ou undefined si elle n'est pas connue. */
export function urlPublique(c: Config): string | undefined {
  if (c.URL_PUBLIQUE) return c.URL_PUBLIQUE.replace(/\/+$/, "");
  if (c.RAILWAY_PUBLIC_DOMAIN) return `https://${c.RAILWAY_PUBLIC_DOMAIN}`;
  return undefined;
}

export function lireConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Une variable vide dans .env (« BREVO_API_KEY= ») compte comme absente.
  const nettoye = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ""));
  const r = Schema.safeParse(nettoye);
  if (!r.success) {
    const details = r.error.issues
      .map((i) => `- ${i.path.join(".")} : ${i.code === "invalid_type" && i.input === undefined ? "manquante" : i.message}`)
      .join("\n");
    throw new Error(`Configuration invalide :\n${details}`);
  }
  return r.data;
}
