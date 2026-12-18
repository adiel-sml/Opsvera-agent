import assert from "node:assert/strict";
import { test } from "node:test";
import { executerAgent } from "../src/agents/boucle.js";
import { directeur } from "../src/agents/directeur.js";
import { commentaires } from "../src/agents/commentaires.js";
import { facecam, motsDits, problemesAccroche, problemesScript, resultats } from "../src/agents/facecam.js";
import { Bot } from "../src/canaux/bot.js";
import { MemoireStore } from "../src/db/store.js";
import { creerReponseCommentaire, creerScriptsJour, preparerEntreeScripts } from "../src/scriptsJour.js";
import { appelOutil, FauxClaude, FauxTelegram, msg, reponse, texte } from "./aides.js";

const limites = { budgetJourUsd: 1, maxTours: 8 };
const ACCROCHE = "Ma pote a menti quatre tours d'affilée à Undercover. Personne l'a grillée.";
const RELANCE = "Et là, le pire : c'est elle qui m'accuse, moi.";
const CHUTE = "J'étais même pas l'imposteur.";
const SCRIPT =
  `${ACCROCHE} (regard caméra) On jouait sur Ça Joue chez Inès, et elle avait pas le même mot que nous. ` +
  "Nous, c'était « plage ». Elle, « piscine ». Et elle sort, super calme : « Moi j'y vais surtout pour bronzer. » Ça passe. " +
  `${RELANCE} Tout le monde vote contre moi. Ça a cuit. (il se tient la tête) ${CHUTE} ` +
  "Team menteuse ou team détective ? Dis-le en commentaire.";

const script = (extra: Record<string, unknown> = {}) => ({
  jeu: "Undercover",
  format: "story time",
  public: "les potes qui se croient bons menteurs",
  accroche: ACCROCHE,
  texte_ecran: "Elle a menti 4 tours 😭",
  premier_plan: "Adiel se tient la tête, téléphone tendu vers la caméra",
  script: SCRIPT,
  relance: RELANCE,
  chute: CHUTE,
  plans: "Écran du vote dans le jeu ; dernier texte à l'écran : lien en bio",
  autres_accroches: ["Undercover, c'est le jeu qui révèle les vrais menteurs.", "POV : t'as le mauvais mot et tu bluffes."],
  description: "Elle a menti quatre tours sans trembler. Undercover, le jeu de soirée qui révèle les menteurs. Le lien est dans ma bio.",
  hashtags: ["cajoue", "#undercover", "#jeudesoiree", "#jeuentreamis"],
  ...extra,
});

test("vérification d'un script : durée, accroche, texte à l'écran, Ça Joue cité une fois", () => {
  assert.deepEqual(problemesScript(SCRIPT), []);
  assert.match(problemesScript("Trop court.").join(), /2 mots/);
  assert.equal(motsDits("Bah non. (il rit fort) Ça a cuit."), 5);
  assert.deepEqual(problemesAccroche(ACCROCHE, "Elle a menti 4 tours", SCRIPT), []);
  const pb = (a: string, e = "Texte court", s = SCRIPT) => problemesAccroche(a, e, s).join(" | ");
  assert.match(pb("Salut tout le monde, aujourd'hui un jeu"), /pas de « salut »/);
  assert.match(pb("Si dans ton groupe il y a un menteur"), /trop usée/);
  assert.match(pb("Tu connais Undercover ?"), /tu connais/);
  assert.match(pb("Avec Ça Joue, les soirées changent"), /ne cite pas Ça Joue dans l'accroche/);
  assert.match(pb("Une accroche beaucoup trop longue qui raconte toute l'histoire avant même que la vidéo ait commencé vraiment"), /mots, 14 au plus/);
  assert.match(pb(ACCROCHE, "Un texte à l'écran bien trop long pour être lu vite"), /texte à l'écran fait 11 mots/);
  assert.match(pb(ACCROCHE, "x", SCRIPT.replace("sur Ça Joue", "")), /cite Ça Joue une fois/);
  assert.match(pb(ACCROCHE, "x", `${SCRIPT} Télécharge Ça Joue, le lien est dans ma bio.`), /cité 2 fois.*pas de « télécharge »/);
});

test("scripts du jour : chaque script devient une tâche, un script hors règles est refusé, un format par script", async () => {
  const store = new MemoireStore();
  const ia = new FauxClaude([
    reponse([
      { type: "tool_use", name: "proposer_script", input: script() },
      { type: "tool_use", name: "proposer_script", input: script({ jeu: "La Bombe", format: "défi", description: "C'est gratuit ! Le lien est dans ma bio." }) },
      { type: "tool_use", name: "proposer_script", input: script({ jeu: "La Bombe", format: "story time" }) },
    ]),
    appelOutil("proposer_script", script({ jeu: "La Bombe", format: "défi", accroche: "Une autre phrase." })),
    texte("Tourne d'abord **le premier** : les menteurs vont se dénoncer en commentaire."),
  ]);
  const scripts = creerScriptsJour({ ia, store, agent: () => facecam("claude-sonnet-5-5", "medium"), limites, nombre: 3 });
  const messages = await scripts(new Date("2026-12-19T08:00:00Z"));

  const retours = JSON.stringify(ia.requetes[1].messages.at(-1));
  assert.match(retours, /Script refusé.*gratuit/);
  assert.match(retours, /le format « story time » est déjà pris/);
  assert.match(JSON.stringify(ia.requetes[2].messages.at(-1)), /commencer par l'accroche/);
  const taches = (await store.listerTaches()).filter((t) => t.source === "facecam");
  assert.equal(taches.length, 1);
  assert.equal(taches[0].agent, "marketing");
  assert.match(taches[0].titre, /^\[Facecam · Undercover\] Ma pote a menti/);
  assert.match(taches[0].description, /^Format : story time · pour les potes.*Texte à l'écran : Elle a menti 4 tours.*Premier plan : .*Ma pote a menti.*Autres accroches :\n- Undercover.*Description :\n.*#cajoue #undercover #jeudesoiree/s);

  assert.equal(messages.length, 3);
  assert.equal(messages[0], "🎬 Ton script facecam du jour\n\nTourne d'abord le premier : les menteurs vont se dénoncer en commentaire.");
  assert.match(messages[1], /^1\/1 · #\d+ Undercover · Ma pote a menti.*\n\nFormat : story time/s);
  assert.match(messages[2], /publiée #12, 3 400 vues/);
  assert.match((await store.derniersEchanges(1))[0].texte, /^\[Scripts\] 1 script\(s\) facecam/);
  assert.equal(ia.requetes[0].modele, "claude-sonnet-5-5");
  assert.match(JSON.stringify(ia.requetes[0].messages[0]), /Écris 3 scripts facecam/);

  // Le lendemain, les formats repartent de zéro, et l'historique montre le format de chaque script.
  const ia2 = new FauxClaude([appelOutil("proposer_script", script({ jeu: "Contact" })), texte("ok")]);
  await creerScriptsJour({ ia: ia2, store, agent: () => facecam("m", "medium"), limites, nombre: 1 })();
  assert.match(JSON.stringify(ia2.requetes[0].messages[0]), /story time · \[Undercover\] Ma pote a menti/);
  assert.equal((await store.listerTaches()).filter((t) => t.source === "facecam").length, 2);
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

// ---------- Réponses aux commentaires ----------

const REPONSE =
  "Léa me dit que son copain gagne toujours à Undercover, et franchement je la crois. " +
  "Mais je vais lui donner une astuce, parce que celui qui ment trop bien finit toujours par en faire trop. " +
  "Ce soir, regarde qui parle en dernier et qui sourit trop. Dis-moi en commentaire qui gagne chez vous.";

test("vérification d'une réponse vidéo : 15 à 30 secondes", () => {
  assert.deepEqual(problemesScript(REPONSE, 35, 80, "15 à 30 secondes"), []);
  assert.match(problemesScript(`${SCRIPT} ${SCRIPT}`, 35, 80, "15 à 30 secondes").join(), /entre 35 et 80 \(15 à 30 secondes\)/);
});

test("commentaire : réponse vidéo enregistrée, réponse hors règles refusée, capture transmise à Claude", async () => {
  const store = new MemoireStore();
  const video = await store.creerTache({ titre: "[Facecam · Undercover] Le menteur", description: "Le script d'origine", agent: "marketing", source: "facecam" });
  const ia = new FauxClaude([
    appelOutil("proposer_reponse", {
      commentaire: "mon copain gagne toujours", auteur: "Léa", video: video.id, format: "video",
      pourquoi: "C'est un défi.", script: `${REPONSE} Et c'est gratuit.`,
    }),
    appelOutil("proposer_reponse", {
      commentaire: "mon copain gagne toujours", auteur: "Léa", video: video.id, format: "video",
      pourquoi: "C'est un défi qui fait réagir.", script: REPONSE, plans: "Bulle du commentaire, puis l'écran d'Undercover.",
      reponse_ecrite: "Il a trouvé son maître ce soir 😏",
    }),
    texte("Tourne **la réponse à Léa** aujourd'hui."),
  ]);
  const repondre = creerReponseCommentaire({ ia, store, agent: commentaires("claude-sonnet-5-5", "medium"), limites });
  const messages = await repondre(
    { texte: `#${video.id} Léa : mon copain gagne toujours`, images: [{ media_type: "image/jpeg", data: "abc" }] },
    new Date("2026-12-19T10:00:00Z"),
  );

  const premiere = ia.requetes[0].messages[0].content as { type: string; text?: string }[];
  assert.equal(premiere[0].type, "image");
  assert.match(premiere[1].text!, /capture d'écran ci-jointe/);
  assert.match(premiere[1].text!, /Script de la vidéo concernée \(#\d+\) :\n\[Facecam · Undercover\] Le menteur\nLe script d'origine/);
  assert.match(JSON.stringify(ia.requetes[1].messages.at(-1)), /Réponse refusée.*gratuit/);

  const taches = (await store.listerTaches()).filter((t) => t.source === "commentaire");
  assert.equal(taches.length, 1);
  assert.equal(taches[0].titre, "[Réponse · Léa] « mon copain gagne toujours »");
  assert.match(taches[0].description, /^Commentaire de Léa \(vidéo #\d+\) : « mon copain gagne toujours »\n\nRéponse vidéo : C'est un défi/);
  assert.match(taches[0].description, /Plans : Bulle.*\n\nRéponse écrite : Il a trouvé son maître/s);

  assert.equal(messages.length, 3);
  assert.equal(messages[0], "💬 Tourne la réponse à Léa aujourd'hui.");
  assert.match(messages[1], new RegExp(`^🎥 Réponse vidéo #${taches[0].id}\\n\\nCommentaire de Léa`));
  assert.match(messages[2], new RegExp(`publiée #${taches[0].id}`));
  assert.match((await store.derniersEchanges(1))[0].texte, /^\[Commentaire\] 1 réponse\(s\) vidéo/);
});

test("commentaire : réponse écrite ou « ne pas répondre », sans tâche", async () => {
  const store = new MemoireStore();
  const ia = new FauxClaude([
    reponse([
      { type: "tool_use", name: "proposer_reponse", input: { commentaire: "trop bien", format: "texte", pourquoi: "Simple merci." } },
      { type: "tool_use", name: "proposer_reponse", input: { commentaire: "nul", format: "ignorer", pourquoi: "Troll." } },
    ]),
    appelOutil("proposer_reponse", { commentaire: "trop bien", format: "texte", pourquoi: "Simple merci.", reponse_ecrite: "Merci, ça fait plaisir 🙌" }),
    texte("Réponds « Merci, ça fait plaisir 🙌 » et ignore le second."),
  ]);
  const messages = await creerReponseCommentaire({ ia, store, agent: commentaires("claude-sonnet-5-5", "medium"), limites })({ texte: "trop bien / nul", images: [] });
  assert.match(JSON.stringify(ia.requetes[1].messages.at(-1)), /a besoin de reponse_ecrite/);
  assert.match(JSON.stringify(ia.requetes[1].messages.at(-1)), /ne pas répondre/);
  assert.equal(typeof ia.requetes[0].messages[0].content, "string");
  assert.deepEqual(messages, ["💬 Réponds « Merci, ça fait plaisir 🙌 » et ignore le second."]);
  assert.equal((await store.listerTaches()).length, 0);
});

test("bot : une capture d'écran ou /commentaire part vers l'agent des commentaires", async () => {
  const api = new FauxTelegram();
  const demandes: { texte: string; images: number }[] = [];
  const bot = new Bot({
    api, store: new MemoireStore(), actions: {}, gererDemande: async () => "directeur",
    commentaire: async (d) => { demandes.push({ texte: d.texte, images: d.images.length }); return ["💬 réponse"]; },
    proprietaireFixe: 42, budgetJourUsd: 1,
  });
  const photo = msg(42, "");
  delete photo.message!.text;
  photo.message!.caption = "#12";
  photo.message!.photo = [
    { file_id: "petite", file_size: 1000, width: 90, height: 160 },
    { file_id: "grande", file_size: 200_000, width: 720, height: 1280 },
    { file_id: "enorme", file_size: 9_000_000, width: 4000, height: 7000 },
  ];
  await bot.traiter(photo);
  await bot.traiter(msg(42, "/commentaire Léa : mon copain gagne toujours"));
  await bot.traiter(msg(42, "Commentaire : trop bien"));
  await bot.traiter(msg(42, "/commentaire"));
  await bot.traiter(msg(42, "Bonjour"));

  assert.deepEqual(api.photos, ["grande"]);
  assert.deepEqual(demandes, [
    { texte: "#12", images: 1 },
    { texte: "Léa : mon copain gagne toujours", images: 0 },
    { texte: "trop bien", images: 0 },
  ]);
  assert.deepEqual(api.envois.map((e) => e.texte), ["💬 réponse", "💬 réponse", "💬 réponse", api.envois[3].texte, "directeur"]);
  assert.match(api.envois[3].texte, /Envoie le commentaire après \/commentaire/);
});
