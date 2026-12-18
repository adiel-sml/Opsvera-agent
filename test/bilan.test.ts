import assert from "node:assert/strict";
import { test } from "node:test";
import { bilanDirecteur, creerBilan, periodeSemaine } from "../src/bilan.js";
import { Bot } from "../src/canaux/bot.js";
import { MemoireStore } from "../src/db/store.js";
import { verifierTaches } from "../src/planificateur.js";
import { StripeLecture } from "../src/stripe.js";
import { FauxClaude, FauxTelegram, msg, texte } from "./aides.js";

const VENDREDI = new Date("2026-12-18T16:00:00Z"); // vendredi 18 décembre, 17 h à Paris
const DANS_SEMAINE = new Date("2026-12-16T10:00:00Z");
const AVANT = new Date("2026-12-09T10:00:00Z");
const ts = (d: Date) => Math.floor(d.getTime() / 1000);

function fauxStripe() {
  const f = (async (u: string) => {
    const url = new URL(u);
    const chemin = url.pathname.replace("/v1/", "");
    const gte = Number(url.searchParams.get("created[gte]") ?? 0);
    let data: unknown[] = [];
    if (chemin === "charges") {
      // Semaine en cours : 12 € + 2,99 € ; semaine d'avant : 12 €.
      data = gte >= ts(new Date("2026-12-11T23:00:00Z"))
        ? [
            { id: "c1", status: "succeeded", paid: true, currency: "eur", amount_captured: 1200, amount_refunded: 0, invoice: "in_1" },
            { id: "c2", status: "succeeded", paid: true, currency: "eur", amount_captured: 299, amount_refunded: 0, invoice: null },
          ]
        : [{ id: "c0", status: "succeeded", paid: true, currency: "eur", amount_captured: 1200, amount_refunded: 0, invoice: "in_0" }];
    }
    if (chemin === "subscriptions") {
      const prix = { items: { data: [{ quantity: 1, price: { unit_amount: 1200, currency: "eur", recurring: { interval: "month" } } }] } };
      data = [
        { id: "s1", status: "active", created: ts(DANS_SEMAINE), ...prix },
        { id: "s2", status: "active", created: ts(AVANT), ...prix },
        { id: "s3", status: "canceled", created: ts(AVANT), ended_at: ts(DANS_SEMAINE), ...prix },
        { id: "s4", status: "canceled", created: ts(AVANT), ended_at: ts(AVANT), ...prix },
      ];
    }
    return new Response(JSON.stringify({ data, has_more: false }), { status: 200 });
  }) as unknown as typeof fetch;
  return new StripeLecture([{ nom: "Opsvera", cle: "rk_test" }], f);
}

async function semaineType() {
  const store = new MemoireStore();
  // MemoireStore renvoie des copies : on modifie l'objet stocké.
  const date = (t: { id: number }, cree: Date, maj = cree) => Object.assign(store.taches.find((x) => x.id === t.id)!, { cree_le: cree, maj_le: maj });
  date(await store.creerTache({ titre: "Message du site : devis", agent: "commercial", source: "formulaire" }), DANS_SEMAINE);
  date(await store.creerTache({ titre: "Message du site : question", agent: "commercial", source: "formulaire" }), DANS_SEMAINE);
  const vieux = await store.creerTache({ titre: "Message du site : ancien", agent: "commercial", source: "formulaire" });
  date(vieux, AVANT).statut = "terminee";
  const finie = await store.creerTache({ titre: "Préparer la relance", agent: "directeur" });
  date(finie, AVANT, DANS_SEMAINE).statut = "terminee";
  date(await store.creerTache({ titre: "Mettre à jour les CGV", agent: "directeur" }), DANS_SEMAINE);
  const publiee = await store.creerTache({ titre: "[TikTok] Undercover", agent: "marketing", source: "marketing" });
  date(publiee, DANS_SEMAINE).statut = "terminee";
  date(await store.creerTache({ titre: "[Insta] Ça Joue+", agent: "marketing", source: "marketing" }), DANS_SEMAINE);
  const mail = await store.creerApprobation({ agent: "commercial", type_action: "envoyer_email", contenu: {}, motif: "" });
  Object.assign(store.approbations.find((a) => a.id === mail.id)!, { statut: "executee", decide_le: DANS_SEMAINE });
  await store.creerApprobation({ agent: "commercial", type_action: "envoyer_email", contenu: {}, motif: "" });
  store.journal.push({ agent: "directeur", type: "appel_ia", cout_usd: 0.3, contenu: {}, cree_le: DANS_SEMAINE });
  store.journal.push({ agent: "finance", type: "appel_ia", cout_usd: 0.05, contenu: {}, cree_le: DANS_SEMAINE });
  store.journal.push({ agent: "directeur", type: "appel_ia", cout_usd: 0.2, contenu: {}, cree_le: AVANT });
  store.journal.push({ agent: "veille", type: "erreur", contenu: { erreur: "x" }, cree_le: DANS_SEMAINE });
  return store;
}

test("période : les 7 derniers jours, de minuit à Paris", () => {
  const p = periodeSemaine(VENDREDI);
  assert.equal(p.debut.toISOString(), "2026-12-11T23:00:00.000Z");
  assert.equal(p.debutAvant.toISOString(), "2026-12-04T23:00:00.000Z");
  assert.equal(p.libelle, "du samedi 12 décembre au vendredi 18 décembre");
});

test("bilan : chiffres calculés sans IA, priorités du Directeur sans outil", async () => {
  const store = await semaineType();
  const ia = new FauxClaude([texte("- Réponds au message « question » du site.\n- Publie l'idée Ça Joue+.")]);
  const bilan = creerBilan({ ia, store, stripe: fauxStripe(), directeur: bilanDirecteur("claude-opus-5-5", "medium"), limites: { budgetJourUsd: 5, maxTours: 3 } });
  const t = await bilan(VENDREDI);
  assert.equal(t, `📊 Bilan de la semaine
du samedi 12 décembre au vendredi 18 décembre

💶 Argent
- Encaissé : 14,99 € net (2 paiements) · semaine d'avant : 12,00 €
- Abonnements : 1 nouveau, 1 terminé · 2 actifs · revenu mensuel 24,00 €

✉️ Site
- 2 messages reçus · 1 réponse envoyée · 2 encore à traiter
- 1 proposition attend ta validation (/attente)

✅ Tâches
- 1 terminée · 1 nouvelle · 1 encore ouverte

📣 Publications
- 2 idées proposées · 1 publiée · 0 écartée · 1 en attente de ton choix

🤖 IA
- 0,35 $ dépensés · semaine d'avant : 0,20 $
- Directeur 0,30 $, Finance 0,05 $
- 1 erreur cette semaine (voir le journal du tableau de bord)

🎯 Priorités pour la semaine prochaine
- Réponds au message « question » du site.
- Publie l'idée Ça Joue+.`);
  const req = ia.requetes[0];
  assert.equal(req.modele, "claude-opus-5-5");
  assert.deepEqual(req.outils, [], "aucun outil : le bilan ne peut rien faire d'engageant");
  const entree = JSON.stringify(req.messages[0]);
  assert.match(entree, /Mettre à jour les CGV/);
  assert.match(entree, /14,99 €/);
  assert.match((await store.derniersEchanges(1))[0].texte, /^\[Bilan\] 📊/);
});

test("bilan : sans Stripe et si l'IA échoue, les chiffres partent quand même", async () => {
  const store = new MemoireStore();
  const bilan = creerBilan({ ia: new FauxClaude([]), store, directeur: bilanDirecteur("claude-opus-5-5", "medium"), limites: { budgetJourUsd: 5, maxTours: 3 } });
  const t = await bilan(VENDREDI);
  assert.match(t, /💶 Argent\n- Stripe n'est pas relié\./);
  assert.match(t, /- 0 message reçu · 0 réponse envoyée/);
  assert.match(t, /Le Directeur n'a pas pu proposer de priorités/);
  assert.equal((await store.listerJournal({ type: "erreur" })).length, 1);
});

test("/bilan sur Telegram et envoi automatique le vendredi seulement", async () => {
  const store = new MemoireStore();
  const api = new FauxTelegram();
  let appels = 0;
  const bot = new Bot({
    api, store, actions: {}, gererDemande: async () => "", proprietaireFixe: 7, budgetJourUsd: 1,
    bilan: async () => `bilan ${++appels}`,
  });
  await bot.traiter(msg(7, "/bilan"));
  assert.equal(api.envois.at(-1)!.texte, "bilan 1");
  await bot.traiter(msg(7, "/aide"));
  assert.match(api.envois.at(-1)!.texte, /\/bilan : le bilan de la semaine/);

  const envoyes: Date[] = [];
  const tache = { nom: "bilan", heure: 17, jours: [5], executer: async (m: Date) => void envoyes.push(m) };
  await verifierTaches(store, [tache], new Date("2026-12-17T16:30:00Z")); // jeudi
  await verifierTaches(store, [tache], new Date("2026-12-18T15:30:00Z")); // vendredi 16 h 30
  await verifierTaches(store, [tache], VENDREDI);
  await verifierTaches(store, [tache], new Date("2026-12-18T18:00:00Z"));
  assert.equal(envoyes.length, 1);
});
