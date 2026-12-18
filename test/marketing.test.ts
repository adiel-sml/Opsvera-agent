import assert from "node:assert/strict";
import { test } from "node:test";
import { marketing, reglesEnfreintes } from "../src/agents/marketing.js";
import { Bot } from "../src/canaux/bot.js";
import { MemoireStore } from "../src/db/store.js";
import { verifierTaches } from "../src/planificateur.js";
import { creerIdeesSemaine, preparerEntreeIdees } from "../src/semaine.js";
import { appelOutil, FauxClaude, FauxTelegram, msg, reponse, texte } from "./aides.js";

const idee = (titre: string, extra: Record<string, string> = {}) => ({
  canal: "TikTok / Shorts", appli: "Ça Joue", titre,
  texte: "Si dans ton groupe, quelqu'un ment trop bien, cette vidéo est pour toi.",
  description: "Démasque le menteur. Le lien est dans ma bio. #jeuentreamis #soiree",
  visuel: "Face caméra, puis l'écran d'Undercover.",
  ...extra,
});

test("règles de contenu : gratuit, prix, +18, #apéro, GoWithMe", () => {
  assert.deepEqual(reglesEnfreintes("Une soirée réussie avec 100 faux euros en jeu."), []);
  assert.equal(reglesEnfreintes("Télécharge-la, c'est GRATUIT").length, 1);
  assert.equal(reglesEnfreintes("Seulement 2,99 € !").length, 1);
  assert.equal(reglesEnfreintes("Abonnement à 12 euros par mois").length, 1);
  assert.equal(reglesEnfreintes("Mode +18 débloqué").length, 1);
  assert.equal(reglesEnfreintes("#apero #fun").length, 1);
  assert.equal(reglesEnfreintes("Bientôt sur GoWithMe").length, 1);
});

test("idées de la semaine : chaque idée devient une tâche, une idée hors règles est refusée", async () => {
  const store = new MemoireStore();
  await store.creerTache({ titre: "Relancer le comptable" });
  const ia = new FauxClaude([
    reponse([
      { type: "tool_use", name: "proposer_publication", input: idee("Undercover : le menteur") },
      { type: "tool_use", name: "proposer_publication", input: idee("Promo", { texte: "Ça Joue+ à 2,99 € seulement" }) },
    ]),
    appelOutil("proposer_publication", {
      canal: "LinkedIn", appli: "FlashDevis", titre: "Le devis du soir",
      texte: "Vous finissez vos devis à 22 h ? FlashDevis les prépare en quelques minutes.", visuel: "Capture d'un devis",
    }),
    texte("**Fil rouge** : les soirées entre amis. Commence par Undercover."),
  ]);
  const idees = creerIdeesSemaine({ ia, store, marketing: marketing("claude-sonnet-5-5", "medium"), limites: { budgetJourUsd: 1, maxTours: 8 } });
  const messages = await idees(new Date("2026-12-21T08:00:00Z"));

  assert.match(JSON.stringify(ia.requetes[1].messages.at(-1)), /Idée refusée : pas de prix/);
  const taches = (await store.listerTaches()).filter((t) => t.agent === "marketing");
  assert.deepEqual(taches.map((t) => t.titre).sort(), [
    "[LinkedIn · FlashDevis] Le devis du soir",
    "[TikTok / Shorts · Ça Joue] Undercover : le menteur",
  ]);
  assert.equal(messages.length, 4);
  assert.equal(messages[0], "📣 Idées de publications de la semaine (2)\n\nFil rouge : les soirées entre amis. Commence par Undercover.");
  assert.match(messages[1], /^#2 \[TikTok \/ Shorts · Ça Joue\] Undercover : le menteur\n\nSi dans ton groupe.*\n\nDescription :\n.*\n\nVisuel : Face caméra/s);
  assert.match(messages[2], /^#3 \[LinkedIn · FlashDevis\]/);
  assert.match(messages[3], /Rien n'est publié/);
  assert.match((await store.derniersEchanges(1))[0].texte, /^\[Marketing\] 2 idée\(s\) proposée\(s\)/);
  assert.equal(ia.requetes[0].modele, "claude-sonnet-5-5");
});

test("entrée Marketing : les idées passées sont listées pour éviter les répétitions", async () => {
  const store = new MemoireStore();
  const t = await store.creerTache({ titre: "[TikTok / Shorts · Ça Joue] Bunker", agent: "marketing", source: "marketing" });
  await store.majTache(t.id, { statut: "terminee" });
  await store.creerTache({ titre: "Autre chose" });
  const e = await preparerEntreeIdees(store, new Date("2026-12-21T08:00:00Z"));
  assert.match(e, /- \[TikTok \/ Shorts · Ça Joue\] Bunker \(publiée\)/);
  assert.doesNotMatch(e, /Autre chose/);
  assert.match(e, /lundi 21 décembre 2026/);
});

test("idées : en cas d'erreur de l'IA, Adiel est prévenu", async () => {
  const store = new MemoireStore();
  const messages = await creerIdeesSemaine({
    ia: new FauxClaude([]), store, marketing: marketing("claude-sonnet-5-5", "medium"), limites: { budgetJourUsd: 1, maxTours: 3 },
  })();
  assert.equal(messages.length, 1);
  assert.match(messages[0], /L'agent Marketing a rencontré une erreur/);
});

test("commande /idees : un message par idée", async () => {
  const api = new FauxTelegram();
  const bot = new Bot({
    api, store: new MemoireStore(), actions: {}, gererDemande: async () => "x",
    idees: async () => ["📣 Idées", "#1 Une idée"], proprietaireFixe: 42, budgetJourUsd: 1,
  });
  await bot.traiter(msg(42, "/idees"));
  assert.deepEqual(api.envois.map((e) => e.texte), ["📣 Idées", "#1 Une idée"]);
});

test("planificateur : une tâche hebdomadaire ne tourne que le bon jour", async () => {
  const store = new MemoireStore();
  const jours: string[] = [];
  const taches = [{ nom: "idees", heure: 9, jours: [1], executer: async (m: Date) => { jours.push(m.toISOString().slice(0, 10)); } }];
  await verifierTaches(store, taches, new Date("2026-12-20T09:00:00Z")); // dimanche
  await verifierTaches(store, taches, new Date("2026-12-21T07:30:00Z")); // lundi 8 h 30 à Paris : trop tôt
  await verifierTaches(store, taches, new Date("2026-12-21T08:00:00Z")); // lundi 9 h
  await verifierTaches(store, taches, new Date("2026-12-22T08:00:00Z")); // mardi
  await verifierTaches(store, taches, new Date("2026-12-28T08:10:00Z")); // lundi suivant
  assert.deepEqual(jours, ["2026-12-21", "2026-12-28"]);
});

test("idées à la demande : 5 idées en attente, on les rappelle sans appeler l'IA ; « /idees encore » en écrit quand même", async () => {
  const { creerIdeesSemaine } = await import("../src/semaine.js");
  const { marketing } = await import("../src/agents/marketing.js");
  const { MemoireStore } = await import("../src/db/store.js");
  const { FauxClaude, texte } = await import("./aides.js");
  const store = new MemoireStore();
  for (let i = 0; i < 5; i++) await store.creerTache({ titre: `[Instagram · Ça Joue] Idée ${i}`, description: "x", agent: "marketing", source: "marketing" });
  const ia = new FauxClaude([texte("Pas d'idée cette fois.")]);
  const idees = creerIdeesSemaine({ ia, store, marketing: marketing("m", "medium"), limites: { budgetJourUsd: 1, maxTours: 3 } });
  const rappel = await idees();
  assert.equal(ia.requetes.length, 0);
  assert.match(rappel[0], /déjà 5 idées pas encore faites/);
  assert.match(rappel[0], /\/idees encore/);
  await idees(new Date(), true);
  assert.equal(ia.requetes.length, 1);
});
