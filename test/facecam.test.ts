import assert from "node:assert/strict";
import { test } from "node:test";
import { executerAgent } from "../src/agents/boucle.js";
import { directeur } from "../src/agents/directeur.js";
import { facecam, problemesScript, resultats } from "../src/agents/facecam.js";
import { Bot } from "../src/canaux/bot.js";
import { MemoireStore } from "../src/db/store.js";
import { creerScriptsJour, preparerEntreeScripts } from "../src/scriptsJour.js";
import { appelOutil, FauxClaude, FauxTelegram, msg, reponse, texte } from "./aides.js";

const limites = { budgetJourUsd: 1, maxTours: 8 };
const SCRIPT =
  "Tous les couples qui disent qu'ils se connaissent par cœur, j'ai une mauvaise nouvelle pour vous. " +
  "Ce soir, tu poses trois questions à ta moitié sur tes goûts, et elle est tellement sûre d'elle qu'elle répond sans réfléchir. " +
  "Et c'est raté. Elle pensait que ton plat préféré, c'était les pâtes, alors que tu n'en manges jamais. " +
  "Le jeu s'appelle Qui me connaît le mieux, il est dans Ça Joue, et chaque mauvaise réponse se paie en gage. " +
  "Le lien est dans ma bio. Identifie en commentaire la personne qui croit tout savoir sur toi.";

const script = (extra: Record<string, unknown> = {}) => ({
  jeu: "Qui me connaît le mieux",
  public: "les couples sûrs de bien se connaître",
  accroche: "Tous les couples qui disent qu'ils se connaissent par cœur, j'ai une mauvaise nouvelle pour vous.",
  script: SCRIPT,
  plans: "Face caméra, puis l'écran du jeu, puis une grimace.",
  description: "Tu crois connaître ta moitié ? Teste-la ce soir. Le lien est dans ma bio.",
  hashtags: ["cajoue", "#jeuentreamis", "#couple", "#soiree", "#defi"],
  ...extra,
});

test("vérification d'un script : longueur, « : », « … », phrases d'un mot", () => {
  assert.deepEqual(problemesScript(SCRIPT), []);
  assert.match(problemesScript("Trop court.").join(), /2 mots/);
  assert.match(problemesScript(`${SCRIPT} Voilà : la suite.`).join(), /« : »/);
  assert.match(problemesScript(`${SCRIPT} Et puis…`).join(), /« … »/);
  assert.match(problemesScript(`${SCRIPT} Raté.`).join(), /un seul mot \(Raté\.\)/);
});

test("scripts du jour : chaque script devient une tâche, un script hors règles est refusé", async () => {
  const store = new MemoireStore();
  const ia = new FauxClaude([
    reponse([
      { type: "tool_use", name: "proposer_script", input: script() },
      { type: "tool_use", name: "proposer_script", input: script({ jeu: "Undercover", description: "C'est gratuit ! Le lien est dans ma bio." }) },
    ]),
    appelOutil("proposer_script", script({ jeu: "Undercover", accroche: "Une autre phrase." })),
    texte("Tourne d'abord **le premier** : les couples commentent beaucoup."),
  ]);
  const scripts = creerScriptsJour({ ia, store, agent: facecam("claude-sonnet-5-5", "medium"), limites, nombre: 3 });
  const messages = await scripts(new Date("2026-12-19T08:00:00Z"));

  assert.match(JSON.stringify(ia.requetes[1].messages.at(-1)), /Script refusé : jamais « gratuit »|Script refusé.*gratuit/);
  assert.match(JSON.stringify(ia.requetes[2].messages.at(-1)), /commencer par l'accroche/);
  const taches = (await store.listerTaches()).filter((t) => t.source === "facecam");
  assert.equal(taches.length, 1);
  assert.equal(taches[0].agent, "marketing");
  assert.match(taches[0].titre, /^\[Facecam · Qui me connaît le mieux\] Tous les couples/);
  assert.match(taches[0].description, /Plans : Face caméra.*Public visé : les couples.*Description :\n.*#cajoue #jeuentreamis #couple/s);

  assert.equal(messages.length, 3);
  assert.equal(messages[0], "🎬 Ton script facecam du jour\n\nTourne d'abord le premier : les couples commentent beaucoup.");
  assert.match(messages[1], /^1\/1 · #\d+ Qui me connaît le mieux · Tous les couples.*\n\nTous les couples/s);
  assert.match(messages[2], /publiée #12, 3 400 vues/);
  assert.match((await store.derniersEchanges(1))[0].texte, /^\[Scripts\] 1 script\(s\) facecam/);
  assert.equal(ia.requetes[0].modele, "claude-sonnet-5-5");
  assert.match(JSON.stringify(ia.requetes[0].messages[0]), /Écris 3 scripts facecam/);
});

test("noter_video : le Directeur note tournée, publiée avec vues, ou bof, et l'agent le revoit le lendemain", async () => {
  const store = new MemoireStore();
  const a = await store.creerTache({ titre: "[Facecam · Undercover] Le menteur", description: "Texte", agent: "marketing", source: "facecam" });
  const b = await store.creerTache({ titre: "[Facecam · Bunker] La survie", description: "Texte", agent: "marketing", source: "facecam" });
  const ia = new FauxClaude([
    reponse([
      { type: "tool_use", name: "noter_video", input: { id: a.id, etat: "publiee", vues: 3400, commentaire: "beaucoup de commentaires" } },
      { type: "tool_use", name: "noter_video", input: { id: b.id, etat: "bof" } },
      { type: "tool_use", name: "noter_video", input: { id: 999, etat: "tournee" } },
    ]),
    texte("C'est noté."),
  ]);
  await executerAgent({
    ia, store, agent: directeur("claude-opus-5-5", "medium"), entree: "publiée #1, 3400 vues, bof #2", limites,
    notifierApprobation: async () => {},
  });
  const ta = (await store.getTache(a.id))!;
  const tb = (await store.getTache(b.id))!;
  assert.equal(ta.statut, "terminee");
  assert.match(resultats(ta.description)[0], /^Résultat \(.*\) : publiée, 3\s400 vues, beaucoup de commentaires$/);
  assert.equal(tb.statut, "annulee");
  assert.match(JSON.stringify(ia.requetes[1].messages.at(-1)), /Tâche 999 introuvable/);

  const entree = await preparerEntreeScripts(store, 3, new Date("2026-12-19T08:00:00Z"));
  assert.match(entree, /\[Undercover\] Le menteur \(publié ; publiée, 3\s400 vues/);
  assert.match(entree, /\[Bunker\] La survie \(bof ; écartée \(bof\)\)/);
  assert.match(entree, /samedi 19 décembre 2026/);
});

test("scripts : en cas d'erreur de l'IA, Adiel est prévenu", async () => {
  const store = new MemoireStore();
  const messages = await creerScriptsJour({ ia: new FauxClaude([]), store, agent: facecam("claude-sonnet-5-5", "medium"), limites, nombre: 3 })();
  assert.equal(messages.length, 1);
  assert.match(messages[0], /L'agent des scripts a rencontré une erreur/);
  assert.equal((await store.listerJournal()).filter((j) => j.type === "erreur").length, 1);
});

test("commande /scripts : un message par script", async () => {
  const api = new FauxTelegram();
  const bot = new Bot({
    api, store: new MemoireStore(), actions: {}, gererDemande: async () => "x",
    scripts: async () => ["🎬 Scripts", "1/1 · un script"], proprietaireFixe: 42, budgetJourUsd: 1,
  });
  await bot.traiter(msg(42, "/scripts"));
  assert.deepEqual(api.envois.map((e) => e.texte), ["🎬 Scripts", "1/1 · un script"]);
});
