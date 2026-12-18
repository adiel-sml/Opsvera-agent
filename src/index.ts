// Point d'entrée : lit la configuration, prépare la base et démarre le bot Telegram.
import { commercial } from "./agents/commercial.js";
import { directeur } from "./agents/directeur.js";
import { finance } from "./agents/finance.js";
import { marketing } from "./agents/marketing.js";
import { bilanDirecteur, creerBilan } from "./bilan.js";
import { creerBrief } from "./brief.js";
import { Bot, COMMANDES, ecouter } from "./canaux/bot.js";
import { creerServeurHttp } from "./canaux/http.js";
import { TelegramHttp } from "./canaux/telegram.js";
import { lireConfig, urlPublique } from "./config.js";
import { PgStore } from "./db/store.js";
import { actionEnvoyerEmail, actionEnvoyerProspection } from "./executeur.js";
import { creerGestionnaire, creerTraitementContact } from "./hub.js";
import { IaClaude } from "./ia.js";
import { demarrerPlanificateur, tacheNettoyage } from "./planificateur.js";
import { GitHubLecture } from "./github.js";
import { creerIdeesSemaine } from "./semaine.js";
import { creerReponseCommentaire, creerScriptsJour } from "./scriptsJour.js";
import { commentaires } from "./agents/commentaires.js";
import { facecam } from "./agents/facecam.js";
import { creerVeille, resumeVeille } from "./veille.js";
import { creerLien } from "./web/acces.js";
import { StripeLecture } from "./stripe.js";
import { creerProspection } from "./prospection.js";
import { creerSeo } from "./seo.js";
import { creerRapport } from "./rapporteur.js";
import { creerPub } from "./pub.js";
import { SireneLecture } from "./sirene.js";
import { lienDesinscription } from "./web/desinscription.js";

async function main() {
  const cfg = lireConfig();
  const store = new PgStore(cfg.DATABASE_URL);
  await store.initialiser();

  const api = new TelegramHttp(cfg.TELEGRAM_BOT_TOKEN);
  const adresse = urlPublique(cfg);
  const secret = cfg.HUB_SECRET;
  // Liens de désinscription des e-mails de prospection (signés avec HUB_SECRET).
  const lienDesinscrire = adresse && secret ? (email: string) => lienDesinscription(adresse, email, secret) : undefined;
  const configEmail = { brevoApiKey: cfg.BREVO_API_KEY, expediteur: cfg.EMAIL_EXPEDITEUR, expediteurNom: cfg.EMAIL_EXPEDITEUR_NOM };
  const actions = {
    envoyer_email: actionEnvoyerEmail(configEmail),
    envoyer_prospection: actionEnvoyerProspection({ ...configEmail, store, lienDesinscription: lienDesinscrire }),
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
  const stripe = new StripeLecture(
    [
      ...(cfg.STRIPE_CLE ? [{ nom: cfg.STRIPE_NOM, cle: cfg.STRIPE_CLE }] : []),
      ...(cfg.STRIPE_CLE_2 ? [{ nom: cfg.STRIPE_NOM_2, cle: cfg.STRIPE_CLE_2 }] : []),
    ],
  );
  const brief = creerBrief({
    ia,
    store,
    finance: finance(cfg.MODELE_FINANCE, cfg.EFFORT_FINANCE, stripe),
    limites,
    reglages: { periodiciteUrssaf: cfg.URSSAF_PERIODICITE, seuilTvaEur: cfg.SEUIL_TVA_EUR },
  });
  const bilan = creerBilan({
    ia, store, stripe: stripe.relie ? stripe : undefined, directeur: bilanDirecteur(cfg.MODELE_DIRECTEUR, cfg.EFFORT_BILAN), limites,
  });
  const scripts = creerScriptsJour({
    ia, store, agent: facecam(cfg.MODELE_SCRIPTS, cfg.EFFORT_SCRIPTS), limites, nombre: cfg.NB_SCRIPTS,
  });
  const commentaire = creerReponseCommentaire({ ia, store, agent: commentaires(cfg.MODELE_SCRIPTS, cfg.EFFORT_SCRIPTS), limites });
  const idees = creerIdeesSemaine({ ia, store, marketing: marketing(cfg.MODELE_MARKETING, cfg.EFFORT_MARKETING), limites });
  const veille = creerVeille({
    ia, store, github: cfg.GITHUB_TOKEN ? new GitHubLecture(cfg.GITHUB_TOKEN) : undefined,
    modele: cfg.MODELE_VEILLE, effort: cfg.EFFORT_VEILLE, limites,
  });
  const actualiser = async () => {
    try {
      return resumeVeille(await veille(true), true) ?? "Rien à relire.";
    } catch (e) {
      return `Mise à jour impossible : ${e instanceof Error ? e.message : String(e)}`;
    }
  };
  const prospection = creerProspection({
    ia,
    store,
    sirene: cfg.INSEE_SIRENE_CLE ? new SireneLecture(cfg.INSEE_SIRENE_CLE) : undefined,
    limites,
    reglages: {
      nombre: cfg.NB_PROSPECTS, ageMinJours: cfg.PROSPECTION_AGE_MIN_JOURS, ageMaxJours: cfg.PROSPECTION_AGE_MAX_JOURS,
      departements: cfg.PROSPECTION_DEPARTEMENTS, modele: cfg.MODELE_PROSPECTION, effort: cfg.EFFORT_PROSPECTION,
      signature: cfg.SIGNATURE_PROSPECTION,
    },
    lienDesinscription: lienDesinscrire,
    notifierApprobation: (id) => bot.notifierApprobation(id),
  });
  const seo = creerSeo({
    ia, store, limites,
    reglages: { sites: cfg.SITES_SEO, modele: cfg.MODELE_SEO, effort: cfg.EFFORT_SEO, recherches: cfg.SEO_RECHERCHES },
  });
  const affaires = creerRapport({
    ia, store, limites,
    reglages: { modele: cfg.MODELE_RAPPORT, effort: cfg.EFFORT_RAPPORT, recherches: cfg.RAPPORT_RECHERCHES },
  });
  const pubs = creerPub({
    ia, store, limites,
    reglages: { modele: cfg.MODELE_PUB, effort: cfg.EFFORT_PUB, budgetMaxEur: cfg.PUB_BUDGET_MAX_EUR, recherches: cfg.PUB_RECHERCHES },
  });
  const lienTableau = adresse ? async () => `${adresse}/connexion?jeton=${await creerLien(store)}` : undefined;
  bot = new Bot({
    api, store, actions, gererDemande, brief, idees, scripts, commentaire, prospection, seo, affaires, pub: pubs, bilan, actualiser, lienTableau,
    proprietaireFixe: cfg.TELEGRAM_PROPRIETAIRE_ID, budgetJourUsd: cfg.BUDGET_JOUR_USD,
  });

  const recevoirContact = creerTraitementContact({
    ia,
    store,
    commercial: commercial(cfg.MODELE_COMMERCIAL, cfg.EFFORT_COMMERCIAL),
    limites,
    notifierApprobation: (id) => bot.notifierApprobation(id),
    prevenir: (texte) => bot.prevenir(texte),
  });
  const serveur = creerServeurHttp({
    secret: cfg.HUB_SECRET,
    recevoirContact,
    tableau: {
      store,
      budgetJourUsd: cfg.BUDGET_JOUR_USD,
      horaires: {
        directeur: `À chaque message sur Telegram, et le ${nomJour(cfg.JOUR_BILAN)} à ${cfg.HEURE_BILAN} h pour le bilan`,
        prospection: `Le ${cfg.JOURS_PROSPECTION.map(nomJour).join(" et le ")} à ${cfg.HEURE_PROSPECTION} h, ou avec /prospection`,
        scripts: `Chaque jour à ${cfg.HEURE_SCRIPTS} h, ou avec /scripts`,
        marketing: `Le ${nomJour(cfg.JOUR_IDEES)} à ${cfg.HEURE_IDEES} h, ou avec /idees`,
        rapporteur: `Le ${nomJour(cfg.JOUR_RAPPORT)} à ${cfg.HEURE_RAPPORT} h, ou avec /affaires`,
        pub: `Le ${nomJour(cfg.JOUR_PUB)} à ${cfg.HEURE_PUB} h, ou avec /pub`,
        seo: `Le ${nomJour(cfg.JOUR_SEO)} à ${cfg.HEURE_SEO} h, ou avec /seo`,
        finance: `Chaque jour à ${cfg.HEURE_BRIEF} h, ou avec /brief`,
      },
    },
    ...(secret ? { desinscription: { store, secret } } : {}),
  });
  await new Promise<void>((ok) => serveur.listen(cfg.PORT, ok));

  const arret = new AbortController();
  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.once(sig, () => {
      console.log("Arrêt demandé…");
      arret.abort();
    });
  }

  const proprio = await bot.proprietaire();
  bot.publierCommandes().then(
    () => console.log(`Menu Telegram publié (${COMMANDES.length} raccourcis).`),
    (e) => console.error("Menu Telegram non publié :", e instanceof Error ? e.message : e),
  );
  console.log(
    `Hub Opsvera démarré (Directeur : ${cfg.MODELE_DIRECTEUR}, budget ${cfg.BUDGET_JOUR_USD} $/jour). ` +
      (proprio ? "Bot déjà lié à un compte Telegram." : "Envoie /start au bot pour le lier à ton compte Telegram."),
  );
  console.log(
    cfg.HUB_SECRET
      ? `Entrée du formulaire ouverte sur le port ${cfg.PORT} (agent Commercial : ${cfg.MODELE_COMMERCIAL}).`
      : "HUB_SECRET absente : l'entrée du formulaire du site reste fermée.",
  );
  console.log(
    `Brief du matin à ${cfg.HEURE_BRIEF} h (agent Finance : ${cfg.MODELE_FINANCE}, ` +
      `${stripe.relie ? "Stripe relié" : "Stripe non relié : ajoute STRIPE_CLE"}).`,
  );
  console.log(cfg.GITHUB_TOKEN
    ? `Veille du code des applis chaque nuit à 4 h (${cfg.MODELE_VEILLE}).`
    : "GITHUB_TOKEN absente : les connaissances des applis ne se mettent pas à jour toutes seules.");
  const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
  console.log(`Idées de publications le ${JOURS[cfg.JOUR_IDEES - 1]} à ${cfg.HEURE_IDEES} h (agent Marketing : ${cfg.MODELE_MARKETING}).`);
  console.log(`${cfg.NB_SCRIPTS} scripts facecam Ça Joue chaque jour à ${cfg.HEURE_SCRIPTS} h (${cfg.MODELE_SCRIPTS}).`);
  console.log(cfg.INSEE_SIRENE_CLE
    ? `Prospection FlashDevis : ${cfg.NB_PROSPECTS} e-mail(s) à valider à ${cfg.HEURE_PROSPECTION} h, `
      + `jours ${cfg.JOURS_PROSPECTION.join(",")} (${cfg.MODELE_PROSPECTION}, ${cfg.PROSPECTION_DEPARTEMENTS.length ? `départements ${cfg.PROSPECTION_DEPARTEMENTS.join(",")}` : "toute la France"}).`
    : "INSEE_SIRENE_CLE absente : la prospection FlashDevis reste en pause.");
  console.log(`Référencement le ${JOURS[cfg.JOUR_SEO - 1]} à ${cfg.HEURE_SEO} h : ${cfg.SITES_SEO.length} site(s) contrôlé(s) (${cfg.MODELE_SEO}).`);
  console.log(`Rapport d'affaires le ${JOURS[cfg.JOUR_RAPPORT - 1]} à ${cfg.HEURE_RAPPORT} h (${cfg.MODELE_RAPPORT}).`);
  console.log(`Publicité le ${JOURS[cfg.JOUR_PUB - 1]} à ${cfg.HEURE_PUB} h : ${cfg.PUB_BUDGET_MAX_EUR} € proposés au plus par semaine (${cfg.MODELE_PUB}).`);
  console.log(`Bilan de la semaine le ${JOURS[cfg.JOUR_BILAN - 1]} à ${cfg.HEURE_BILAN} h (Directeur : ${cfg.MODELE_DIRECTEUR}).`);
  if (!cfg.BREVO_API_KEY) console.log("BREVO_API_KEY absente : les e-mails validés ne pourront pas partir.");

  const planificateur = demarrerPlanificateur(
    store,
    [
      tacheNettoyage(store),
      {
        nom: "veille",
        heure: 4,
        executer: async () => {
          if (!cfg.GITHUB_TOKEN) return;
          const message = resumeVeille(await veille());
          if (message) await bot.prevenir(message);
        },
      },
      { nom: "brief", heure: cfg.HEURE_BRIEF, executer: async (m) => bot.prevenir(await brief(m)) },
      { nom: "scripts", heure: cfg.HEURE_SCRIPTS, executer: async (m) => bot.prevenirTous(await scripts(m)) },
      {
        nom: "prospection", heure: cfg.HEURE_PROSPECTION, jours: cfg.JOURS_PROSPECTION,
        executer: async (m) => { if (cfg.INSEE_SIRENE_CLE) await bot.prevenir(await prospection(m)); },
      },
      { nom: "seo", heure: cfg.HEURE_SEO, jours: [cfg.JOUR_SEO], executer: async (m) => bot.prevenirTous(await seo(m)) },
      { nom: "affaires", heure: cfg.HEURE_RAPPORT, jours: [cfg.JOUR_RAPPORT], executer: async (m) => bot.prevenirTous(await affaires(m)) },
      { nom: "pub", heure: cfg.HEURE_PUB, jours: [cfg.JOUR_PUB], executer: async (m) => bot.prevenirTous(await pubs(m)) },
      { nom: "bilan", heure: cfg.HEURE_BILAN, jours: [cfg.JOUR_BILAN], executer: async (m) => bot.prevenir(await bilan(m)) },
      { nom: "idees", heure: cfg.HEURE_IDEES, jours: [cfg.JOUR_IDEES], executer: async (m) => bot.prevenirTous(await idees(m)) },
    ],
    arret.signal,
  );

  await ecouter(api, bot, arret.signal);
  await planificateur;
  serveur.closeAllConnections();
  await new Promise((ok) => serveur.close(ok));
  await store.fermer();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

function nomJour(j: number): string {
  return ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"][j - 1] ?? `jour ${j}`;
}
