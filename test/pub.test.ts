import assert from "node:assert/strict";
import { test } from "node:test";
import { noterPub, SOURCE_PUB } from "../src/agents/pub.js";
import { Bot, COMMANDES } from "../src/canaux/bot.js";
import { lireConfig } from "../src/config.js";
import { MemoireStore } from "../src/db/store.js";
import { creerPub, vuesNotees } from "../src/pub.js";
import { pageAgent } from "../src/web/pages.js";
import { FauxClaude, FauxTelegram, msg, reponse, texte } from "./aides.js";

const limites = { budgetJourUsd: 1, maxTours: 4 };
const reglages = { modele: "m", effort: "low" as const, budgetMaxEur: 20, recherches: 0 };

test("pub : sans vue notée, rien n'est proposé et l'IA n'est pas appelée", async () => {
  const store = new MemoireStore();
  await store.creerTache({ titre: "Script : Undercover", description: "Hook", agent: "marketing", source: "facecam" });
  const ia = new FauxClaude([]);
  const m = await creerPub({ ia, store, limites, reglages })();
  assert.equal(ia.requetes.length, 0);
  assert.equal(m.length, 1);
  assert.match(m[0], /aucune vue n'est notée/);
  assert.match(m[0], /publiée #12, 3 400 vues/);
});

test("pub : part des vues notées, budget plafonné, 18 ans et plus, règles, résultat noté, fiche", async () => {
  const store = new MemoireStore();
  const a = await store.creerTache({ titre: "Script : La Bombe", description: "Hook\n\nRésultat (12 déc.) : publiée, 12 400 vues", agent: "marketing", source: "facecam" });
  await store.majTache(a.id, { statut: "terminee" });
  const b = await store.creerTache({ titre: "Script : Contact", description: "Hook\n\nRésultat (13 déc.) : publiée, 900 vues", agent: "marketing", source: "facecam" });
  await store.majTache(b.id, { statut: "terminee" });
  assert.equal(vuesNotees((await store.getTache(a.id))!), 12400);

  const proposition = (extra: Record<string, unknown> = {}) => ({
    appli: "Ça Joue", plateforme: "TikTok (Promote)", titre: `Booster #${a.id} (La Bombe)`, contenu: `La vidéo du script #${a.id}`,
    pourquoi: "12 400 vues, contre 6 650 en moyenne.", objectif: "Vues et visites du site", public: "France, 18-30 ans, jeux de société",
    budget_eur: 8, duree_jours: 3, arret: "Stoppe si moins de 1 000 vues après 4 €", ...extra,
  });
  const ia = new FauxClaude([
    reponse([
      { type: "tool_use", name: "proposer_pub", input: proposition({ public: "France, 15-24 ans" }) },
      { type: "tool_use", name: "proposer_pub", input: proposition({ titre: "Booster la soirée apéro", contenu: "#apero" }) },
      { type: "tool_use", name: "proposer_pub", input: proposition() },
      { type: "tool_use", name: "proposer_pub", input: proposition({ budget_eur: 15, appli: "FlashDevis", plateforme: "Facebook / Instagram (Meta Ads)" }) },
      { type: "tool_use", name: "proposer_pub", input: proposition({ budget_eur: 10, appli: "FlashDevis", plateforme: "Google Ads", titre: "Recherche devis artisan" }) },
    ]),
    texte("Lance **d'abord** la Bombe sur TikTok."),
  ]);
  const messages = await creerPub({ ia, store, limites, reglages })();

  const entree = JSON.stringify(ia.requetes[0].messages[0]);
  assert.match(entree, /La Bombe · Résultat \(12 déc\.\) : publiée, 12 400 vues/);
  assert.match(entree, /Moyenne des vues notées : 6\s650 \(sur 2 vidéos\)/);
  assert.equal(ia.requetes[0].outilsServeur?.length ?? 0, 0, "pas de recherche web par défaut");
  const retours = JSON.stringify(ia.requetes[1].messages.at(-1));
  assert.match(retours, /18 ans et plus seulement/);
  assert.match(retours, /#apéro/);
  assert.match(retours, /Budget dépassé : 20 € au plus cette semaine, 8 € déjà proposés/);

  const pubs = (await store.listerTaches({ limite: 50 })).filter((t) => t.source === SOURCE_PUB);
  assert.equal(pubs.length, 2);
  const bombe = pubs.find((t) => t.titre.startsWith("[Pub · Ça Joue · TikTok (Promote) · 8 €]"))!;
  assert.match(bombe.description, /Budget : 8 € sur 3 jours\nArrêter si : Stoppe si moins de 1 000 vues après 4 €/);
  assert.match(messages[0], /^📢 Pub de la semaine : 2 propositions/);
  assert.match(messages[0], /Lance d'abord la Bombe/);
  assert.match(messages.at(-1)!, /Rien n'est dépensé/);

  const ctx = { store, agent: "directeur", tacheId: null, notifierApprobation: async () => {} } as unknown as Parameters<typeof noterPub.executer>[1];
  await noterPub.executer({ id: bombe.id, depense_eur: 7.5, vues: 9000, conversions: 2 }, ctx);
  const notee = (await store.getTache(bombe.id))!;
  assert.equal(notee.statut, "terminee");
  assert.match(notee.description, /Résultat \(.+\) : 7,5 € dépensés, 9\s000 vues, 2 achats ou inscriptions$/);
  await assert.rejects(noterPub.executer({ id: a.id, depense_eur: 1 }, ctx), /n'est pas une pub/);

  const fiche = (await pageAgent(store, "pub"))!;
  assert.match(fiche, /Pubs proposées/);
  assert.match(fiche, /7,5 €/);
});

test("/pub, menu et réglages", async () => {
  const api = new FauxTelegram();
  const bot = new Bot({
    api, store: new MemoireStore(), actions: {}, budgetJourUsd: 1, proprietaireFixe: 1,
    gererDemande: async () => "", pub: async () => ["📢 Pub de la semaine", "#5 Booster"],
  });
  await bot.traiter(msg(1, "/pub"));
  assert.deepEqual(api.envois.map((e) => e.texte), ["📢 Pub de la semaine", "#5 Booster"]);
  assert.ok(COMMANDES.some((c) => c.commande === "pub"));
  const d = lireConfig({ TELEGRAM_BOT_TOKEN: "t", ANTHROPIC_API_KEY: "k", DATABASE_URL: "postgres://x" });
  assert.deepEqual([d.JOUR_PUB, d.HEURE_PUB, d.PUB_BUDGET_MAX_EUR, d.PUB_RECHERCHES], [7, 11, 20, 0]);
});
