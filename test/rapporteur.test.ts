import assert from "node:assert/strict";
import { test } from "node:test";
import { SOURCE_RAPPORTEUR } from "../src/agents/rapporteur.js";
import { Bot, COMMANDES } from "../src/canaux/bot.js";
import { lireConfig } from "../src/config.js";
import { MemoireStore } from "../src/db/store.js";
import { creerRapport } from "../src/rapporteur.js";
import { pageAgent } from "../src/web/pages.js";
import { FauxClaude, FauxTelegram, msg, reponse, texte } from "./aides.js";

const web = (async (url: string | URL) => {
  const u = String(url);
  if (u.includes("inventee")) return new Response("introuvable", { status: 404 });
  if (u.includes("reddit")) return new Response("robots non", { status: 403 });
  return new Response("<html>ok</html>", { status: 200 });
}) as typeof fetch;

const affaire = (titre: string, extra: Record<string, unknown> = {}) => ({
  type: "Ça Joue : jeu à ajouter", titre,
  constat: "Les vidéos de jeux de dessin à deviner sur téléphone cumulent beaucoup de vues ce mois-ci.",
  preuves: [{ url: "https://exemple.fr/jeux-dessin", ce_qu_on_y_voit: "Classement des jeux de soirée de décembre" }],
  potentiel: "Plus de raisons de lancer Ça Joue en soirée, donc plus d'achats de Ça Joue+.",
  effort: "moyen", prochaine_etape: "Écrire les règles d'un jeu de dessin et une maquette d'écran.", confiance: "moyenne",
  ...extra,
});

test("rapporteur : preuves vérifiées, règles, 3 affaires au plus, messages, fiche d'agent", async () => {
  const store = new MemoireStore();
  await store.creerTache({ titre: "[Affaire · FlashDevis : fonctionnalité] Signature sur tablette", description: "x", agent: "directeur", source: SOURCE_RAPPORTEUR });
  const ia = new FauxClaude([
    reponse([
      { type: "tool_use", name: "rapporter_affaire", input: affaire("Jeu inventé", { preuves: [{ url: "https://exemple.fr/inventee", ce_qu_on_y_voit: "?" }] }) },
      { type: "tool_use", name: "rapporter_affaire", input: affaire("Soirée apéro", { constat: "Les jeux d'apéro montent." }) },
      { type: "tool_use", name: "rapporter_affaire", input: affaire("Jeu de dessin à deviner", {
        preuves: [{ url: "https://exemple.fr/jeux-dessin", ce_qu_on_y_voit: "Classement" }, { url: "https://www.reddit.com/r/x", ce_qu_on_y_voit: "Discussion" }],
      }) },
      { type: "tool_use", name: "rapporter_affaire", input: affaire("Relance automatique des devis", { type: "FlashDevis : fonctionnalité", effort: "petit" }) },
      { type: "tool_use", name: "rapporter_affaire", input: affaire("Appli pour salons de coiffure", { type: "Nouvelle appli", confiance: "faible" }) },
      { type: "tool_use", name: "rapporter_affaire", input: affaire("Une de trop", { type: "SplitEase" }) },
    ]),
    texte("Regarde d'abord **le jeu de dessin** : c'est le plus demandé."),
  ]);
  const messages = await creerRapport({
    ia, store, limites: { budgetJourUsd: 1, maxTours: 4 }, fetch: web,
    reglages: { modele: "m", effort: "medium", recherches: 8 },
  })();

  const r = ia.requetes[0];
  assert.ok(r.outilsServeur?.some((o) => o.type === "web_search_20260318" && "max_uses" in o && o.max_uses === 8));
  assert.ok(r.outilsServeur?.some((o) => o.type === "web_fetch_20260318" && "max_uses" in o && o.max_uses === 4));
  assert.match(JSON.stringify(r.messages[0]), /Signature sur tablette \(pas encore regardée\)/);
  const retours = JSON.stringify(ia.requetes[1].messages.at(-1));
  assert.match(retours, /Preuve refusée : https:\/\/exemple\.fr\/inventee répond HTTP 404/);
  assert.match(retours, /rien de \+18, d'alcool/);
  assert.match(retours, /Déjà 3 affaires/);

  const nouvelles = (await store.listerTaches({ limite: 50 })).filter((t) => t.source === SOURCE_RAPPORTEUR && !t.titre.includes("tablette"));
  assert.equal(nouvelles.length, 3);
  const dessin = nouvelles.find((t) => t.titre === "[Affaire · Ça Joue : jeu à ajouter] Jeu de dessin à deviner")!;
  assert.match(dessin.description, /Preuves :\n- Classement : https:\/\/exemple\.fr\/jeux-dessin\n- Discussion : https:\/\/www\.reddit\.com\/r\/x/);
  assert.match(dessin.description, /Effort : moyen · confiance : moyenne/);
  assert.match(dessin.description, /Prochaine étape : Écrire les règles/);

  assert.match(messages[0], /^💼 Rapport d'affaires de la semaine : 3 affaires · coût/);
  assert.match(messages[0], /Regarde d'abord le jeu de dessin/);
  assert.equal(messages.length, 1 + 3 + 1);
  assert.match(messages.at(-1)!, /je retiens #12/);

  const fiche = await pageAgent(store, "rapporteur");
  assert.ok(fiche);
  assert.match(fiche, /Affaires rapportées/);
});

test("rapporteur : une semaine sans affaire solide, et une erreur", async () => {
  const store = new MemoireStore();
  const vide = await creerRapport({
    ia: new FauxClaude([texte("Rien de solide cette semaine, je préfère ne rien inventer.")]), store,
    limites: { budgetJourUsd: 1, maxTours: 3 }, fetch: web, reglages: { modele: "m", effort: "medium", recherches: 8 },
  })();
  assert.equal(vide.length, 1);
  assert.match(vide[0], /rien de solide cette semaine/);
  const panne = await creerRapport({
    ia: new FauxClaude([]), store, limites: { budgetJourUsd: 1, maxTours: 3 }, fetch: web, reglages: { modele: "m", effort: "medium", recherches: 8 },
  })();
  assert.match(panne[0], /Le rapporteur a rencontré une erreur/);
  assert.ok((await store.listerJournal({ agent: "rapporteur", type: "erreur", limite: 5 })).length === 1);
});

test("/affaires, menu et réglages", async () => {
  const api = new FauxTelegram();
  const bot = new Bot({
    api, store: new MemoireStore(), actions: {}, budgetJourUsd: 1, proprietaireFixe: 1,
    gererDemande: async () => "", affaires: async () => ["💼 Rapport", "#4 Jeu de dessin"],
  });
  await bot.traiter(msg(1, "/affaires"));
  assert.deepEqual(api.envois.map((e) => e.texte.slice(0, 12)), ["💼 Je cherch", "💼 Rapport", "#4 Jeu de de"]);
  assert.ok(COMMANDES.some((c) => c.commande === "affaires"));
  const d = lireConfig({ TELEGRAM_BOT_TOKEN: "t", ANTHROPIC_API_KEY: "k", DATABASE_URL: "postgres://x" });
  assert.deepEqual([d.JOUR_RAPPORT, d.HEURE_RAPPORT, d.EFFORT_RAPPORT, d.RAPPORT_RECHERCHES], [6, 10, "medium", 8]);
});
