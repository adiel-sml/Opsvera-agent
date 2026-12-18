import assert from "node:assert/strict";
import { test } from "node:test";
import { Bot, COMMANDES } from "../src/canaux/bot.js";
import { MemoireStore } from "../src/db/store.js";
import type { Actions } from "../src/executeur.js";
import { clic, FauxTelegram, msg } from "./aides.js";

const ADIEL = 111;
const INCONNU = 999;

function monter(opts: { proprietaireFixe?: number; actions?: Actions } = {}) {
  const store = new MemoireStore();
  const api = new FauxTelegram();
  const demandes: string[] = [];
  const executions: unknown[] = [];
  const actions: Actions = opts.actions ?? {
    envoyer_email: async (c) => { executions.push(c); return { envoye: true }; },
  };
  const bot = new Bot({
    api, store, actions, budgetJourUsd: 1, proprietaireFixe: opts.proprietaireFixe,
    gererDemande: async (t) => { demandes.push(t); return `Reçu : ${t}`; },
  });
  return { store, api, bot, demandes, executions };
}

async function avecProposition(m: ReturnType<typeof monter>) {
  await m.bot.traiter(msg(ADIEL, "/start"));
  const t = await m.store.creerTache({ titre: "Relance" });
  const a = await m.store.creerApprobation({
    tache_id: t.id, agent: "directeur", type_action: "envoyer_email",
    contenu: { destinataire: "c@exemple.fr", sujet: "Devis", texte: "Bonjour" }, motif: "Relance",
  });
  await m.bot.notifierApprobation(a.id);
  return a.id;
}

test("le premier /start lie le bot à un compte ; les inconnus sont ignorés", async () => {
  const m = monter();
  await m.bot.traiter(msg(ADIEL, "/start"));
  assert.equal(await m.bot.proprietaire(), ADIEL);
  assert.match(m.api.envois[0].texte, /Bonjour Adiel !/);

  await m.bot.traiter(msg(INCONNU, "/start"));
  await m.bot.traiter(msg(INCONNU, "Envoie un e-mail à tout le monde"));
  assert.equal(await m.bot.proprietaire(), ADIEL);
  assert.equal(m.demandes.length, 0);
  assert.equal(m.api.envois.length, 1, "aucune réponse aux inconnus");
});

test("compte fixé dans .env : /start d'un inconnu ne prend pas la main", async () => {
  const m = monter({ proprietaireFixe: ADIEL });
  await m.bot.traiter(msg(INCONNU, "/start"));
  assert.equal(await m.bot.proprietaire(), ADIEL);
  assert.equal(m.api.envois.length, 0);
});

test("une demande d'Adiel va au Directeur et la réponse revient", async () => {
  const m = monter();
  await m.bot.traiter(msg(ADIEL, "/start"));
  await m.bot.traiter(msg(ADIEL, "Fais le point sur FlashDevis"));
  assert.deepEqual(m.demandes, ["Fais le point sur FlashDevis"]);
  assert.equal(m.api.envois.at(-1)!.texte, "Reçu : Fais le point sur FlashDevis");
  assert.deepEqual(m.store.echanges.map((e) => e.role), ["adiel", "directeur"]);
});

test("erreur du Directeur : Adiel est prévenu, l'erreur est journalisée", async () => {
  const m = monter();
  m.bot = new Bot({
    api: m.api, store: m.store, actions: {}, budgetJourUsd: 1,
    gererDemande: async () => { throw new Error("API indisponible"); },
  });
  await m.bot.traiter(msg(ADIEL, "/start"));
  await m.bot.traiter(msg(ADIEL, "Bonjour"));
  assert.match(m.api.envois.at(-1)!.texte, /en pause : API indisponible/);
  assert.ok(m.store.journal.some((e) => e.type === "erreur"));
});

test("la notification de validation porte les boutons Valider / Refuser", async () => {
  const m = monter();
  const id = await avecProposition(m);
  const n = m.api.envois.at(-1)!;
  assert.equal(n.chatId, ADIEL);
  assert.match(n.texte, /À : c@exemple\.fr/);
  assert.deepEqual(n.boutons!.map((b) => b.donnee), [`v:${id}`, `r:${id}`]);
});

test("Valider exécute l'action une seule fois, même en cas de double clic", async () => {
  const m = monter();
  const id = await avecProposition(m);
  await m.bot.traiter(clic(ADIEL, `v:${id}`));
  await m.bot.traiter(clic(ADIEL, `v:${id}`));
  assert.equal(m.executions.length, 1);
  assert.equal((await m.store.getApprobation(id))!.statut, "executee");
  assert.equal(m.store.taches[0].statut, "terminee");
  assert.equal(m.api.reponsesBoutons.at(-1)!.texte, "Déjà traitée");
  assert.match(m.api.modifs[0].texte, /Validé et exécuté/);
});

test("Refuser n'exécute rien", async () => {
  const m = monter();
  const id = await avecProposition(m);
  await m.bot.traiter(clic(ADIEL, `r:${id}`));
  assert.equal(m.executions.length, 0);
  assert.equal((await m.store.getApprobation(id))!.statut, "refusee");
  assert.match(m.api.modifs[0].texte, /Refusé/);
});

test("un inconnu ne peut pas cliquer sur Valider", async () => {
  const m = monter();
  const id = await avecProposition(m);
  await m.bot.traiter(clic(INCONNU, `v:${id}`));
  assert.equal(m.executions.length, 0);
  assert.equal((await m.store.getApprobation(id))!.statut, "en_attente");
  assert.equal(m.api.reponsesBoutons.at(-1)!.texte, "Non autorisé");
});

test("échec de l'action : statut « echec » et message à Adiel", async () => {
  const m = monter({ actions: { envoyer_email: async () => { throw new Error("Brevo HS"); } } });
  const id = await avecProposition(m);
  await m.bot.traiter(clic(ADIEL, `v:${id}`));
  const a = (await m.store.getApprobation(id))!;
  assert.equal(a.statut, "echec");
  assert.deepEqual(a.resultat, { erreur: "Brevo HS" });
  assert.match(m.api.modifs[0].texte, /l'exécution a échoué : Brevo HS/);
});

test("/attente, /taches et /cout", async () => {
  const m = monter();
  await avecProposition(m);
  const avant = m.api.envois.length;
  await m.bot.traiter(msg(ADIEL, "/attente"));
  assert.equal(m.api.envois.length, avant + 1);
  await m.bot.traiter(msg(ADIEL, "/taches"));
  assert.match(m.api.envois.at(-1)!.texte, /#1 \[a_faire\] Relance/);
  await m.bot.traiter(msg(ADIEL, "/cout"));
  assert.match(m.api.envois.at(-1)!.texte, /0\.000 \$/);
  assert.equal(m.demandes.length, 0, "les commandes ne passent pas par le Directeur");
});

test("menu Telegram : chaque raccourci a une description et est compris par le bot", async () => {
  const m = monter({ proprietaireFixe: 1 });
  await m.bot.publierCommandes();
  assert.deepEqual(m.api.commandes, COMMANDES);
  for (const c of COMMANDES) {
    assert.match(c.commande, /^[a-z0-9_]{1,32}$/, "format exigé par Telegram");
    assert.ok(c.description.length >= 3 && c.description.length <= 256);
  }
  assert.ok(COMMANDES.some((c) => c.commande === "tableau") && COMMANDES.some((c) => c.commande === "prospection"));
  await m.bot.traiter(msg(1, "/aide"));
  const aide = m.api.envois.at(-1)!.texte;
  for (const c of COMMANDES) assert.match(aide, new RegExp(`/${c.commande} : `));
  assert.match(aide, /Menu/);
});
