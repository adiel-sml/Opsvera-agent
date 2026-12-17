import assert from "node:assert/strict";
import { test } from "node:test";
import { finance, minuitParis } from "../src/agents/finance.js";
import { Bot } from "../src/canaux/bot.js";
import { MemoireStore } from "../src/db/store.js";
import { creerBrief, preparerEntreeBrief, prochaineEcheanceUrssaf, resumeATraiter } from "../src/brief.js";
import { accepteRepli } from "../src/ia.js";
import { tacheNettoyage, verifierTaches } from "../src/planificateur.js";
import { StripeLecture } from "../src/stripe.js";
import { appelOutil, FauxClaude, FauxTelegram, msg, texte } from "./aides.js";

// ---------------------------------------------------------------- Stripe

function fauxStripe(pages: Record<string, unknown[][]>) {
  const appels: { url: URL; init: RequestInit }[] = [];
  const vus = new Map<string, number>();
  const f = (async (u: string, init: RequestInit) => {
    const url = new URL(u);
    appels.push({ url, init });
    const chemin = url.pathname.replace("/v1/", "");
    const i = vus.get(chemin) ?? 0;
    vus.set(chemin, i + 1);
    const liste = pages[chemin] ?? [[]];
    return new Response(JSON.stringify({ data: liste[i] ?? [], has_more: i < liste.length - 1 }), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, appels };
}

test("Stripe : encaissements nets, abonnements et paiements uniques, pagination, lecture seule", async () => {
  const { f, appels } = fauxStripe({
    charges: [
      [
        { id: "ch_1", status: "succeeded", paid: true, currency: "eur", amount: 1200, amount_captured: 1200, amount_refunded: 0, invoice: "in_1" },
        { id: "ch_2", status: "failed", paid: false, currency: "eur", amount: 1200, amount_captured: 0, amount_refunded: 0 },
      ],
      [{ id: "ch_3", status: "succeeded", paid: true, currency: "eur", amount: 299, amount_captured: 299, amount_refunded: 299, invoice: null }],
      [{ id: "ch_4", status: "succeeded", paid: true, currency: "eur", amount: 299, amount_captured: 299, amount_refunded: 0, invoice: null }],
    ],
  });
  const s = new StripeLecture([{ nom: "Opsvera", cle: "rk_test" }], f);
  const [e] = await s.encaissements(new Date("2026-12-01T00:00:00Z"), new Date("2026-12-17T00:00:00Z"));
  assert.deepEqual(e, {
    compte: "Opsvera", devise: "EUR", nb_paiements: 3, brut: 17.98, rembourse: 2.99, net: 14.99,
    dont_abonnements: 12, dont_paiements_uniques: 2.99, tronque: false,
  });
  assert.equal(appels.length, 3);
  assert.equal(appels[1].url.searchParams.get("starting_after"), "ch_2");
  assert.equal(appels[0].url.searchParams.get("created[gte]"), String(Date.parse("2026-12-01T00:00:00Z") / 1000));
  for (const a of appels) {
    assert.equal(a.init.method ?? "GET", "GET");
    assert.equal((a.init.headers as Record<string, string>).authorization, "Bearer rk_test");
  }
});

test("Stripe : abonnements (statuts, revenu mensuel, essais, résiliations) et impayés", async () => {
  const maintenant = new Date("2026-12-17T08:00:00Z");
  const sec = (j: number) => Math.floor(maintenant.getTime() / 1000) + j * 86400;
  const prix = (montant: number, interval: string) => ({ quantity: 1, price: { unit_amount: montant, currency: "eur", recurring: { interval, interval_count: 1 } } });
  const { f } = fauxStripe({
    subscriptions: [[
      { id: "s1", status: "active", items: { data: [prix(1200, "month")] } },
      { id: "s2", status: "active", cancel_at_period_end: true, items: { data: [prix(12000, "year")] } },
      { id: "s3", status: "trialing", trial_end: sec(3), items: { data: [prix(1200, "month")] } },
      { id: "s4", status: "trialing", trial_end: sec(12), items: { data: [prix(1200, "month")] } },
      { id: "s5", status: "canceled", items: { data: [prix(1200, "month")] } },
    ]],
    invoices: [[{ id: "in_9", number: "F-009", amount_remaining: 1200, currency: "eur", customer_email: "client@exemple.fr", due_date: sec(-2) }]],
  });
  const s = new StripeLecture([{ nom: "Opsvera", cle: "rk" }], f);
  const [a] = await s.abonnements(maintenant);
  assert.deepEqual(a, {
    compte: "Opsvera", par_statut: { active: 2, trialing: 2 }, revenu_mensuel: { EUR: 22 },
    essais_finissant_sous_7_jours: 1, resiliations_prevues: 1,
  });
  const [i] = await s.impayes();
  assert.deepEqual(i, { compte: "Opsvera", numero: "F-009", montant: 12, devise: "EUR", client: "client@exemple.fr", echeance: "2026-12-15" });
});

test("Stripe : une erreur de l'API est remontée lisiblement", async () => {
  const f = (async () => new Response(JSON.stringify({ error: { message: "Invalid API Key" } }), { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(new StripeLecture([{ nom: "x", cle: "mauvaise" }], f).impayes(), /Stripe 401 : Invalid API Key/);
});

test("minuit à Paris, en hiver et en été", () => {
  assert.equal(minuitParis("2026-12-17").toISOString(), "2026-12-16T23:00:00.000Z");
  assert.equal(minuitParis("2026-07-01").toISOString(), "2026-06-30T22:00:00.000Z");
});

// ---------------------------------------------------------------- URSSAF et brief

test("échéances URSSAF mensuelles et trimestrielles", () => {
  assert.deepEqual(prochaineEcheanceUrssaf("2026-12-17", "mensuelle"), { limite: "2026-12-31", periode: "novembre 2026", jours: 14 });
  assert.deepEqual(prochaineEcheanceUrssaf("2027-01-05", "mensuelle"), { limite: "2027-01-31", periode: "décembre 2026", jours: 26 });
  assert.deepEqual(prochaineEcheanceUrssaf("2026-12-17", "trimestrielle"), { limite: "2027-01-31", periode: "4e trimestre 2026", jours: 45 });
  assert.deepEqual(prochaineEcheanceUrssaf("2027-01-31", "trimestrielle"), { limite: "2027-01-31", periode: "4e trimestre 2026", jours: 0 });
  assert.equal(prochaineEcheanceUrssaf("2026-05-02", "trimestrielle").periode, "2e trimestre 2026");
  assert.equal(prochaineEcheanceUrssaf("2028-02-10", "mensuelle").limite, "2028-02-29");
});

test("entrée du brief : dates, URSSAF, seuil de TVA", async () => {
  const store = new MemoireStore();
  const maintenant = new Date("2026-12-17T07:00:00Z");
  const e = await preparerEntreeBrief(store, { periodiciteUrssaf: "trimestrielle", seuilTvaEur: 37500 }, maintenant);
  assert.match(e, /Hier : 2026-12-16\. Mois en cours : depuis le 2026-12-01\. Année en cours : depuis le 2026-01-01\./);
  assert.match(e, /4e trimestre 2026, au plus tard le 2027-01-31 \(dans 45 jours\)/);
  assert.match(e, /37\s500 €/);
  const sans = await preparerEntreeBrief(store, { seuilTvaEur: 37500 }, maintenant);
  assert.match(sans, /périodicité inconnue/);
});

test("brief : l'agent Finance lit Stripe, la partie « À traiter » est calculée sans IA", async () => {
  const store = new MemoireStore();
  await store.creerTache({ titre: "Message du site : devis", agent: "commercial", source: "formulaire" });
  await store.creerTache({ titre: "Relancer le comptable" });
  await store.creerApprobation({ agent: "commercial", type_action: "envoyer_email", contenu: {} });

  const { f } = fauxStripe({ subscriptions: [[]] });
  const ia = new FauxClaude([appelOutil("abonnements", {}), texte("**Abonnements** : aucun pour l'instant.")]);
  const brief = creerBrief({
    ia, store, finance: finance("claude-haiku-5-5", "medium", new StripeLecture([{ nom: "Opsvera", cle: "rk" }], f)),
    limites: { budgetJourUsd: 1, maxTours: 5 }, reglages: { seuilTvaEur: 37500 },
  });
  const t = await brief(new Date("2026-12-17T07:00:00Z"));
  assert.equal(t, `☀️ Brief du jeudi 17 décembre

Abonnements : aucun pour l'instant.

À traiter :
- 1 proposition à valider (/attente)
- 1 message du site à traiter toi-même
- #2 Relancer le comptable`);
  assert.equal(ia.requetes[0].modele, "claude-haiku-5-5");
  assert.deepEqual(ia.requetes[0].outils.map((o) => o.name), ["encaissements", "abonnements", "factures_impayees"]);
  assert.match(JSON.stringify(ia.requetes[1].messages.at(-1)), /par_statut/);
  const [echange] = await store.derniersEchanges(1);
  assert.match(echange.texte, /^\[Finance\] ☀️ Brief/);
});

test("brief : sans Stripe, l'outil le dit ; en cas d'erreur de l'IA, le reste du brief part quand même", async () => {
  const store = new MemoireStore();
  const sansStripe = finance("claude-haiku-5-5", "medium", new StripeLecture([]));
  const ia = new FauxClaude([appelOutil("encaissements", { debut: "2026-12-16", fin: "2026-12-16" }), texte("Stripe n'est pas relié.")]);
  await creerBrief({ ia, store, finance: sansStripe, limites: { budgetJourUsd: 1, maxTours: 5 }, reglages: { seuilTvaEur: 37500 } })();
  assert.match(JSON.stringify(ia.requetes[1].messages.at(-1)), /Stripe n'est pas relié \(variable STRIPE_CLE absente\)/);

  const enPanne = creerBrief({ ia: new FauxClaude([]), store, finance: sansStripe, limites: { budgetJourUsd: 1, maxTours: 5 }, reglages: { seuilTvaEur: 37500 } });
  const t = await enPanne();
  assert.match(t, /La partie finances n'a pas pu être préparée/);
  assert.match(t, /À traiter : rien, tout est à jour\./);
});

test("À traiter : rien quand tout est fait", async () => {
  assert.equal(await resumeATraiter(new MemoireStore()), "À traiter : rien, tout est à jour.");
});

test("commande /brief", async () => {
  const store = new MemoireStore();
  const api = new FauxTelegram();
  const bot = new Bot({
    api, store, actions: {}, gererDemande: async () => "x", brief: async () => "☀️ Brief", proprietaireFixe: 42, budgetJourUsd: 1,
  });
  await bot.traiter(msg(42, "/brief"));
  assert.equal(api.envois.at(-1)?.texte, "☀️ Brief");
});

// ---------------------------------------------------------------- Planificateur et nettoyage

test("planificateur : chaque tâche tourne une fois par jour, à partir de son heure (Paris)", async () => {
  const store = new MemoireStore();
  const lancements: string[] = [];
  const taches = [{ nom: "brief", heure: 8, executer: async (m: Date) => { lancements.push(m.toISOString()); } }];
  await verifierTaches(store, taches, new Date("2026-12-17T06:30:00Z")); // 7 h 30 à Paris : trop tôt
  await verifierTaches(store, taches, new Date("2026-12-17T07:00:00Z")); // 8 h : oui
  await verifierTaches(store, taches, new Date("2026-12-17T07:01:00Z")); // déjà fait aujourd'hui
  await verifierTaches(store, taches, new Date("2026-12-18T07:05:00Z")); // lendemain
  assert.deepEqual(lancements, ["2026-12-17T07:00:00.000Z", "2026-12-18T07:05:00.000Z"]);
});

test("planificateur : une erreur est journalisée et la tâche n'est pas relancée le même jour", async () => {
  const store = new MemoireStore();
  let n = 0;
  const taches = [{ nom: "x", heure: 0, executer: async () => { n++; throw new Error("panne"); } }];
  await verifierTaches(store, taches, new Date("2026-12-17T10:00:00Z"), { error() {} });
  await verifierTaches(store, taches, new Date("2026-12-17T11:00:00Z"), { error() {} });
  assert.equal(n, 1);
  assert.match(JSON.stringify(store.journal), /panne/);
});

test("nettoyage : efface ce qui a plus de 3 ans, garde le récent, les notes et les propositions en attente", async () => {
  const store = new MemoireStore();
  const vieux = new Date("2023-06-01T00:00:00Z");
  const t1 = await store.creerTache({ titre: "Vieux message", source: "formulaire" });
  const t2 = await store.creerTache({ titre: "Récent" });
  await store.creerApprobation({ tache_id: t1.id, agent: "commercial", type_action: "envoyer_email", contenu: {} });
  await store.creerApprobation({ agent: "commercial", type_action: "envoyer_email", contenu: {} });
  await store.decider(1, "refusee");
  await store.journaliser({ agent: "x", type: "info" });
  await store.ajouterEchange("adiel", "ancien");
  await store.ajouterEchange("adiel", "récent");
  await store.enregistrerConnaissance("Clients", "Ancienne note");
  store.taches[0].maj_le = vieux;
  store.approbations.forEach((a) => { a.cree_le = vieux; });
  store.journal[0].cree_le = vieux;
  store.echanges[0].cree_le = vieux;
  for (const c of store.connaissances.values()) c.maj_le = vieux;

  const logs: string[] = [];
  await tacheNettoyage(store, { log: (m: string) => logs.push(m) }).executer(new Date("2026-12-17T03:00:00Z"));

  assert.deepEqual(store.taches.map((t) => t.id), [t2.id]);
  assert.deepEqual(store.approbations.map((a) => a.statut), ["en_attente"], "la proposition en attente est gardée");
  assert.deepEqual(store.echanges.map((e) => e.texte), ["récent"]);
  assert.equal(store.connaissances.size, 1, "les notes d'Adiel sont gardées");
  assert.equal(store.journal.length, 1, "seule la trace du nettoyage reste");
  assert.match(logs[0], /4 élément\(s\) de plus de 3 ans effacé\(s\)/);
});

test("repli automatique côté serveur : pas pour Haiku", () => {
  assert.equal(accepteRepli("claude-opus-5-5"), true);
  assert.equal(accepteRepli("claude-sonnet-5-5"), true);
  assert.equal(accepteRepli("claude-haiku-5-5"), false);
});
