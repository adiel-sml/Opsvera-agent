import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { pageContientEmail, problemesProspection } from "../src/agents/prospection.js";
import { Bot, formaterApprobation } from "../src/canaux/bot.js";
import { creerServeurHttp } from "../src/canaux/http.js";
import { lireConfig } from "../src/config.js";
import { MemoireStore } from "../src/db/store.js";
import { actionEnvoyerProspection } from "../src/executeur.js";
import { coutUsd } from "../src/ia.js";
import { creerProspection } from "../src/prospection.js";
import { lireEtablissements, requeteSirene, SireneLecture, type EntrepriseSirene } from "../src/sirene.js";
import { lienDesinscription, signatureDesinscription } from "../src/web/desinscription.js";
import { appelOutil, FauxClaude, FauxTelegram, msg, reponse, texte } from "./aides.js";

const SECRET = "s".repeat(40);
const lien = (email: string) => lienDesinscription("https://hub.exemple", email, SECRET);

const etab = (siren: string, extra: Record<string, unknown> = {}, ul: Record<string, unknown> = {}) => ({
  siren,
  statutDiffusionEtablissement: "O",
  uniteLegale: {
    statutDiffusionUniteLegale: "O", nomUniteLegale: "DUPONT", prenom1UniteLegale: "JEAN-MARC", categorieJuridiqueUniteLegale: "1000",
    activitePrincipaleUniteLegale: "43.22A", dateCreationUniteLegale: "2026-10-02", ...ul,
  },
  adresseEtablissement: { codePostalEtablissement: "69003", libelleCommuneEtablissement: "LYON 3E ARRONDISSEMENT" },
  periodesEtablissement: [{ dateFin: null, enseigne1Etablissement: "DUPONT PLOMBERIE" }],
  ...extra,
});

test("Sirene : seules les entreprises diffusibles du bâtiment sont gardées, noms lisibles", () => {
  const e = lireEtablissements({
    etablissements: [
      etab("111111111"),
      etab("222222222", { statutDiffusionEtablissement: "P" }),
      etab("333333333", {}, { statutDiffusionUniteLegale: "P" }),
      etab("444444444", {}, { activitePrincipaleUniteLegale: "43.13Z" }),
      etab("555555555", { periodesEtablissement: [] }, { denominationUniteLegale: "TOITS DU SUD", categorieJuridiqueUniteLegale: "5499", activitePrincipaleUniteLegale: "43.91B" }),
    ],
  });
  assert.deepEqual(e.map((x) => x.siren), ["111111111", "555555555"]);
  assert.equal(e[0].nom, "Jean-Marc Dupont");
  assert.equal(e[0].enseigne, "DUPONT PLOMBERIE");
  assert.equal(e[0].commune, "Lyon 3e Arrondissement");
  assert.equal(e[0].libelleActivite, "plomberie (eau et gaz)");
  assert.equal(e[0].individuelle, true);
  assert.equal(e[1].nom, "TOITS DU SUD");
  assert.equal(e[1].individuelle, false);
  assert.equal(
    requeteSirene(new Date("2026-09-01T00:00:00Z"), new Date("2026-09-08T00:00:00Z"), ["75", "2A", "x"]),
    "dateCreationUniteLegale:[2026-09-01 TO 2026-09-08] AND activitePrincipaleUniteLegale:43* AND etablissementSiege:true"
      + " AND statutDiffusionEtablissement:O AND periode(etatAdministratifEtablissement:A)"
      + " AND (codePostalEtablissement:75* OR codePostalEtablissement:20*)",
  );
});

test("Sirene : la clé part dans l'en-tête, une page tirée au hasard, 404 = aucune entreprise", async () => {
  const appels: { url: URL; cle: string }[] = [];
  const faux = (async (u: string, init: RequestInit) => {
    const url = new URL(u);
    appels.push({ url, cle: (init.headers as Record<string, string>)["X-INSEE-Api-Key-Integration"] });
    if (url.searchParams.get("nombre") === "1") return new Response(JSON.stringify({ header: { total: 500 } }), { status: 200 });
    return new Response(JSON.stringify({ header: { total: 500 }, etablissements: [etab("111111111")] }), { status: 200 });
  }) as unknown as typeof fetch;
  const s = new SireneLecture("cle-insee", faux, () => 0.5);
  const r = await s.nouvellesEntreprises({ maintenant: new Date("2026-12-18T09:00:00Z"), ageMinJours: 21, ageMaxJours: 120 });
  assert.deepEqual(r.map((e) => e.siren), ["111111111"]);
  assert.equal(appels.length, 2);
  assert.equal(appels[0].cle, "cle-insee");
  assert.equal(appels[0].url.origin + appels[0].url.pathname, "https://api.insee.fr/api-sirene/3.11/siret");
  assert.equal(appels[1].url.searchParams.get("nombre"), "100");
  assert.equal(appels[1].url.searchParams.get("debut"), "200");
  // Semaine tirée : il y a entre 67 et 74 jours (21 + moitié de 92).
  assert.match(appels[1].url.searchParams.get("q")!, /dateCreationUniteLegale:\[2026-10-05 TO 2026-10-12\]/);

  const vide = new SireneLecture("cle", (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch);
  assert.deepEqual(await vide.nouvellesEntreprises({ ageMinJours: 21, ageMaxJours: 120 }), []);
  const panne = new SireneLecture("cle", (async () => new Response("quota", { status: 429 })) as unknown as typeof fetch);
  await assert.rejects(panne.nouvellesEntreprises({ ageMinJours: 21, ageMaxJours: 120 }), /API Sirene : HTTP 429 quota/);
});

const TEXTE =
  "Bonjour, félicitations pour la création de votre entreprise de plomberie à Lyon. Je développe FlashDevis, une application "
  + "qui vous aide à faire vos devis depuis votre téléphone, directement chez le client, au lieu de les taper le soir. "
  + "Vos factures suivent au même endroit, et l'outil vous prépare à la facture électronique qui arrive pour les petites "
  + "entreprises en septembre 2027. Seriez-vous d'accord pour que je vous montre comment ça marche en dix minutes ? "
  + "Une simple réponse à cet e-mail suffit.";

test("e-mail de prospection : longueur, mots de publicité, liens", () => {
  assert.deepEqual(problemesProspection("Vos devis de plomberie, plus vite", TEXTE), []);
  assert.deepEqual(problemesProspection("Vos devis", `${TEXTE} Le site : https://flashdevis.fr/essai et www.opsvera.fr.`), []);
  assert.match(problemesProspection("Vos devis", "Bonjour, court.").join(), /entre 60 et 170/);
  assert.match(problemesProspection("OFFRE spéciale !", TEXTE).join(), /point d'exclamation/);
  assert.match(problemesProspection("Vos devis", `${TEXTE} Essai gratuit.`).join(), /publicité de masse/);
  assert.match(problemesProspection("Vos devis", `${TEXTE} Voir https://bit.ly/abc`).join(), /lien non permis \(https:\/\/bit\.ly\/abc\)/);
  assert.match(problemesProspection("Vos devis", `${TEXTE}\n\nAdiel Sanga — Opsvera`).join(), /signature/);
  assert.equal(pageContientEmail('<a href="mailto:contact&#64;dupont-plomberie&#46;fr">', "contact@dupont-plomberie.fr"), true);
  assert.equal(pageContientEmail("<p>Contact : 06 00 00 00 00</p>", "contact@dupont-plomberie.fr"), false);
});

const entreprise = (siren: string, nom: string): EntrepriseSirene => ({
  siren, nom, enseigne: null, activite: "43.22A", libelleActivite: "plomberie (eau et gaz)",
  codePostal: "69003", commune: "Lyon", creeeLe: "2026-10-02", individuelle: true,
});

const proposer = (siren: string, extra: Record<string, unknown> = {}) => ({
  siren, email: "Contact@Dupont-Plomberie.fr", source: "https://dupont-plomberie.fr/contact",
  sujet: "Vos devis de plomberie, plus vite", texte: TEXTE, motif: "Plombier créé en octobre, site avec contact.", ...extra,
});

test("prospection : liste du jour, e-mail vérifié sur la page source, désinscription, validations Telegram", async () => {
  const store = new MemoireStore();
  await store.enregistrerProspect({ siren: "999999999", nom: "Déjà vue", statut: "sans_email" });
  await store.ajouterOpposition("stop@toits.fr");
  const sirene = {
    async nouvellesEntreprises() {
      return [entreprise("999999999", "Déjà vue"), entreprise("111111111", "Jean Dupont"), entreprise("222222222", "Toits du Sud"), entreprise("333333333", "Sans Site")];
    },
  } as unknown as SireneLecture;
  const pages = (async (u: string) => new Response(
    u.startsWith("https://dupont-plomberie.fr/") ? "<footer>contact@dupont-plomberie.fr</footer>" : "<p>Rien ici</p>", { status: 200 },
  )) as unknown as typeof fetch;
  const notifies: number[] = [];
  const ia = new FauxClaude([
    reponse([
      { type: "tool_use", name: "proposer_prospect", input: proposer("999999999") },
      { type: "tool_use", name: "proposer_prospect", input: proposer("222222222", { email: "stop@toits.fr" }) },
      { type: "tool_use", name: "proposer_prospect", input: proposer("111111111", { source: "https://annuaire.exemple/dupont-x" }) },
    ]),
    reponse([
      { type: "tool_use", name: "proposer_prospect", input: proposer("111111111") },
      { type: "tool_use", name: "ecarter_prospect", input: { siren: "333333333", raison: "aucune adresse publique" } },
    ]),
    texte("**1 e-mail** prêt, 2 entreprises écartées : pas d'adresse publique."),
  ]);
  const lancer = creerProspection({
    ia, store, sirene, limites: { budgetJourUsd: 5, maxTours: 6 },
    reglages: {
      nombre: 2, ageMinJours: 21, ageMaxJours: 120, departements: [], modele: "claude-sonnet-5-5", effort: "medium",
      signature: "Adiel Sanga — Opsvera\ncontact@opsvera.fr",
    },
    lienDesinscription: lien, notifierApprobation: async (id) => { notifies.push(id); }, fetch: pages,
  });
  const resume = await lancer(new Date("2026-12-18T09:00:00Z"));

  const entree = JSON.stringify(ia.requetes[0].messages[0]);
  assert.doesNotMatch(entree, /999999999/);
  assert.match(entree, /SIREN 111111111 · Jean Dupont · plomberie \(eau et gaz\) · Lyon \(69003\) · créée le 2026-10-02 · entreprise individuelle/);
  assert.deepEqual(ia.requetes[0].outilsServeur?.map((o) => (o as { type: string }).type), ["web_search_20260318", "web_fetch_20260318"]);
  const retours = JSON.stringify(ia.requetes[1].messages.at(-1));
  assert.match(retours, /SIREN 999999999 absent de la liste du jour/);
  assert.match(retours, /s'est désinscrite/);
  assert.match(retours, /l'adresse n'apparaît pas sur la page source/);
  assert.match(JSON.stringify(ia.requetes[2].messages.at(-1)), /Proposition n°\d+ envoyée à Adiel \(1\/2\)/);

  const [a] = await store.listerApprobations("en_attente");
  assert.deepEqual(notifies, [a.id]);
  assert.equal(a.type_action, "envoyer_prospection");
  const c = a.contenu as Record<string, string>;
  assert.equal(c.destinataire, "contact@dupont-plomberie.fr");
  assert.equal(c.siren, "111111111");
  assert.match(c.texte, /^Bonjour, félicitations.*\n\nAdiel Sanga — Opsvera\ncontact@opsvera\.fr\n\n—\nVous recevez ce message car Jean Dupont a été créée récemment dans le bâtiment \(base publique Sirene de l'INSEE\) et que cette adresse est publiée sur dupont-plomberie\.fr\./s);
  assert.ok(c.texte.endsWith(`Ne plus recevoir nos messages : ${lien("contact@dupont-plomberie.fr")}`));
  assert.match(formaterApprobation(a), /^Validation n°\d+ · prospection FlashDevis\nJean Dupont · plomberie \(eau et gaz\) · Lyon · créée le 2026-10-02\nAdresse trouvée sur : https:\/\/dupont-plomberie\.fr\/contact/);

  const prospects = new Map((await store.listerProspects()).map((p) => [p.siren, p]));
  assert.equal(prospects.get("111111111")?.statut, "propose");
  assert.equal(prospects.get("111111111")?.approbation_id, a.id);
  assert.equal(prospects.get("222222222")?.statut, "sans_email");
  assert.equal(prospects.get("333333333")?.details.raison, "aucune adresse publique");
  assert.match(resume, /^🔎 Prospection FlashDevis : 1 e-mail à valider \(ci-dessus\), 1 entreprise écartée · coût \d+\.\d\d \$\n\n1 e-mail prêt/);
  assert.match((await store.derniersEchanges(1))[0].texte, /^\[Prospection\]/);
});

test("prospection : en pause sans clé Sirene ou sans lien de désinscription", async () => {
  const base = {
    ia: new FauxClaude([]), store: new MemoireStore(), limites: { budgetJourUsd: 1, maxTours: 3 }, notifierApprobation: async () => {},
    reglages: { nombre: 3, ageMinJours: 21, ageMaxJours: 120, departements: [], modele: "m", effort: "medium" as const, signature: "x" },
  };
  assert.match(await creerProspection(base)(), /INSEE_SIRENE_CLE/);
  const sirene = { async nouvellesEntreprises() { throw new Error("HTTP 401"); } } as unknown as SireneLecture;
  assert.match(await creerProspection({ ...base, sirene })(), /HUB_SECRET/);
  assert.match(await creerProspection({ ...base, sirene, lienDesinscription: lien })(), /la base Sirene n'a pas répondu \(HTTP 401\)/);
});

test("envoi de prospection : en-tête de désabonnement, adresse désinscrite refusée, prospect « envoyé »", async () => {
  const store = new MemoireStore();
  const corps: Record<string, unknown>[] = [];
  const faux = (async (_u: string, init: RequestInit) => {
    corps.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: 201 });
  }) as unknown as typeof fetch;
  const envoyer = actionEnvoyerProspection({
    brevoApiKey: "cle", expediteur: "contact@opsvera.fr", expediteurNom: "Opsvera", fetch: faux, store, lienDesinscription: lien,
  });
  await envoyer({ destinataire: "a@b.fr", sujet: "Devis", texte: "Bonjour", siren: "111111111", entreprise: "Dupont" });
  assert.deepEqual(corps[0].headers, {
    "List-Unsubscribe": `<${lien("a@b.fr")}>, <mailto:contact@opsvera.fr?subject=STOP>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  });
  assert.equal((await store.listerProspects())[0].statut, "envoye");
  await store.ajouterOpposition("A@B.fr");
  await assert.rejects(envoyer({ destinataire: "a@b.fr", sujet: "Devis", texte: "Bonjour" }), /désinscrite/);
  assert.equal(corps.length, 1);
  const sansLien = actionEnvoyerProspection({ brevoApiKey: "cle", expediteur: "x@y.fr", expediteurNom: "x", fetch: faux, store });
  await assert.rejects(sansLien({ destinataire: "c@d.fr", sujet: "s", texte: "t" }), /Désinscription non configurée/);
});

test("page de désinscription : lien signé, bouton, désabonnement en un clic", async () => {
  const store = new MemoireStore();
  const serveur = creerServeurHttp({ recevoirContact: async () => {}, desinscription: { store, secret: SECRET }, journal: { error() {} } });
  await new Promise<void>((ok) => serveur.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(serveur.address() as AddressInfo).port}`;
  try {
    const chemin = lien("a@b.fr").replace("https://hub.exemple", base);
    const page = await fetch(chemin);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Me désinscrire/);
    assert.equal(await store.estOppose("a@b.fr"), false);

    const faux = await fetch(`${base}/desinscription?e=autre%40b.fr&s=${signatureDesinscription("a@b.fr", SECRET)}`);
    assert.equal(faux.status, 400);
    assert.match(await faux.text(), /Lien invalide/);

    const bouton = await fetch(`${base}/desinscription`, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ e: "a@b.fr", s: signatureDesinscription("a@b.fr", SECRET) }).toString(),
    });
    assert.equal(bouton.status, 200);
    assert.match(await bouton.text(), /C(&#39;|')est fait/);
    assert.equal(await store.estOppose("a@b.fr"), true);

    const unClic = await fetch(lien("c@d.fr").replace("https://hub.exemple", base), {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click",
    });
    assert.equal(unClic.status, 200);
    assert.equal(await store.estOppose("c@d.fr"), true);
  } finally {
    serveur.closeAllConnections();
    await new Promise((ok) => serveur.close(ok));
  }
});

test("commande /prospection, réglages et coût des recherches web", async () => {
  const api = new FauxTelegram();
  const bot = new Bot({
    api, store: new MemoireStore(), actions: {}, gererDemande: async () => "x",
    prospection: async () => "🔎 Prospection FlashDevis : 2 e-mails à valider", proprietaireFixe: 42, budgetJourUsd: 1,
  });
  await bot.traiter(msg(42, "/prospection"));
  assert.deepEqual(api.envois.map((e) => e.texte), ["🔎 Je cherche des artisans à contacter, ça prend quelques minutes…", "🔎 Prospection FlashDevis : 2 e-mails à valider"]);

  const c = lireConfig({
    DATABASE_URL: "x", ANTHROPIC_API_KEY: "k", TELEGRAM_BOT_TOKEN: "t",
    JOURS_PROSPECTION: "1, 3,9,3", PROSPECTION_DEPARTEMENTS: "69, 01", SIGNATURE_PROSPECTION: "Adiel\\nOpsvera",
  });
  assert.deepEqual(c.JOURS_PROSPECTION, [1, 3]);
  assert.deepEqual(c.PROSPECTION_DEPARTEMENTS, ["69", "01"]);
  assert.equal(c.SIGNATURE_PROSPECTION, "Adiel\nOpsvera");
  const d = lireConfig({ DATABASE_URL: "x", ANTHROPIC_API_KEY: "k", TELEGRAM_BOT_TOKEN: "t" });
  assert.deepEqual([d.JOURS_PROSPECTION, d.NB_PROSPECTS, d.HEURE_PROSPECTION, d.PROSPECTION_DEPARTEMENTS], [[1, 2, 3, 4, 5], 3, 10, []]);

  const cout = coutUsd({
    model: "claude-sonnet-5-5",
    usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, server_tool_use: { web_search_requests: 3 } },
  } as never);
  assert.equal(cout.toFixed(2), "0.03");
});
