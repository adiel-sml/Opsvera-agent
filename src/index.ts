// Point d'entrée : lit la configuration, prépare la base et démarre le bot Telegram.
import { commercial } from "./agents/commercial.js";
import { directeur } from "./agents/directeur.js";
import { Bot, ecouter } from "./canaux/bot.js";
import { creerServeurHttp } from "./canaux/http.js";
import { TelegramHttp } from "./canaux/telegram.js";
import { lireConfig } from "./config.js";
import { PgStore } from "./db/store.js";
import { actionEnvoyerEmail } from "./executeur.js";
import { creerGestionnaire, creerTraitementContact } from "./hub.js";
import { IaClaude } from "./ia.js";

async function main() {
  const cfg = lireConfig();
  const store = new PgStore(cfg.DATABASE_URL);
  await store.initialiser();

  const api = new TelegramHttp(cfg.TELEGRAM_BOT_TOKEN);
  const actions = {
    envoyer_email: actionEnvoyerEmail({
      brevoApiKey: cfg.BREVO_API_KEY,
      expediteur: cfg.EMAIL_EXPEDITEUR,
      expediteurNom: cfg.EMAIL_EXPEDITEUR_NOM,
    }),
  };
  const limites = { budgetJourUsd: cfg.BUDGET_JOUR_USD, maxTours: cfg.MAX_TOURS };

  // Le bot et le Directeur dépendent l'un de l'autre : le bot transmet les demandes,
  // le Directeur demande au bot de présenter les validations.
  let bot: Bot;
  const ia = new IaClaude(cfg.ANTHROPIC_API_KEY);
  const gererDemande = creerGestionnaire({
    ia,
    store,
    directeur: directeur(cfg.MODELE_DIRECTEUR, cfg.EFFORT_DIRECTEUR),
    limites,
    notifierApprobation: (id) => bot.notifierApprobation(id),
  });
  bot = new Bot({ api, store, actions, gererDemande, proprietaireFixe: cfg.TELEGRAM_PROPRIETAIRE_ID, budgetJourUsd: cfg.BUDGET_JOUR_USD });

  const recevoirContact = creerTraitementContact({
    ia,
    store,
    commercial: commercial(cfg.MODELE_COMMERCIAL, cfg.EFFORT_COMMERCIAL),
    limites,
    notifierApprobation: (id) => bot.notifierApprobation(id),
    prevenir: (texte) => bot.prevenir(texte),
  });
  const serveur = creerServeurHttp({ secret: cfg.HUB_SECRET, recevoirContact });
  await new Promise<void>((ok) => serveur.listen(cfg.PORT, ok));

  const arret = new AbortController();
  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.once(sig, () => {
      console.log("Arrêt demandé…");
      arret.abort();
    });
  }

  const proprio = await bot.proprietaire();
  console.log(
    `Hub Opsvera démarré (Directeur : ${cfg.MODELE_DIRECTEUR}, budget ${cfg.BUDGET_JOUR_USD} $/jour). ` +
      (proprio ? "Bot déjà lié à un compte Telegram." : "Envoie /start au bot pour le lier à ton compte Telegram."),
  );
  console.log(
    cfg.HUB_SECRET
      ? `Entrée du formulaire ouverte sur le port ${cfg.PORT} (agent Commercial : ${cfg.MODELE_COMMERCIAL}).`
      : "HUB_SECRET absente : l'entrée du formulaire du site reste fermée.",
  );
  if (!cfg.BREVO_API_KEY) console.log("BREVO_API_KEY absente : les e-mails validés ne pourront pas partir.");

  await ecouter(api, bot, arret.signal);
  serveur.closeAllConnections();
  await new Promise((ok) => serveur.close(ok));
  await store.fermer();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
