import assert from "node:assert/strict";
import { test } from "node:test";
import { executerAgent } from "../src/agents/boucle.js";
import { directeur } from "../src/agents/directeur.js";
import { MemoireStore } from "../src/db/store.js";
import { coutUsd } from "../src/ia.js";
import { appelOutil, FauxClaude, reponse, texte } from "./aides.js";

const limites = { budgetJourUsd: 1, maxTours: 5 };

function lancer(ia: FauxClaude, store = new MemoireStore(), notifs: number[] = []) {
  return {
    store,
    notifs,
    resultat: executerAgent({
      ia, store, agent: directeur("claude-opus-5-5", "medium"), entree: "Bonjour", limites,
      notifierApprobation: async (id) => { notifs.push(id); },
    }),
  };
}

test("réponse directe : texte renvoyé, appel journalisé avec son coût", async () => {
  const ia = new FauxClaude([texte("Salut Adiel")]);
  const { store, resultat } = lancer(ia);
  const r = await resultat;
  assert.equal(r.texte, "Salut Adiel");
  assert.equal(r.statut, "termine");
  // 1000 tokens d'entrée à 4 $/M + 500 de sortie à 20 $/M = 0,014 $
  assert.ok(Math.abs(r.coutUsd - 0.014) < 1e-9);
  assert.ok(Math.abs((await store.coutDuJour()) - 0.014) < 1e-9);
  assert.equal(ia.requetes[0].modele, "claude-opus-5-5");
  assert.equal(ia.requetes[0].effort, "medium");
});

test("les outils sont décrits à Claude par un schéma JSON propre", async () => {
  const ia = new FauxClaude([texte("ok")]);
  await lancer(ia).resultat;
  const outils = ia.requetes[0].outils;
  assert.deepEqual(outils.map((o) => o.name), ["creer_tache", "lister_taches", "mettre_a_jour_tache", "noter_video", "noter_pub", "proposer_email", "enregistrer_connaissance"]);
  const email = outils.find((o) => o.name === "proposer_email")!.input_schema as Record<string, unknown>;
  assert.equal(email.type, "object");
  assert.equal("$schema" in email, false);
  assert.deepEqual(email.required, ["destinataire", "sujet", "texte", "motif"]);
});

test("créer une tâche, puis répondre", async () => {
  const ia = new FauxClaude([
    appelOutil("creer_tache", { titre: "Relancer le devis Dupont", agent: "commercial" }),
    texte("Tâche créée."),
  ]);
  const { store, resultat } = lancer(ia);
  const r = await resultat;
  assert.equal(r.texte, "Tâche créée.");
  assert.equal(r.tours, 2);
  assert.equal(store.taches.length, 1);
  assert.equal(store.taches[0].agent, "commercial");
  // Le résultat de l'outil est renvoyé à Claude au tour suivant, après sa réponse (gardée telle quelle).
  const msgs = ia.requetes[1].messages;
  assert.equal(msgs[1].role, "assistant");
  const res = (msgs[2].content as { type: string; content: string; is_error: boolean }[])[0];
  assert.equal(res.type, "tool_result");
  assert.equal(res.is_error, false);
  assert.match(res.content, /"id":1/);
});

test("proposer un e-mail crée une validation en attente, prévient Adiel, et n'envoie rien", async () => {
  const ia = new FauxClaude([
    appelOutil("proposer_email", {
      destinataire: "client@exemple.fr", sujet: "Votre devis", texte: "Bonjour…", motif: "Relance à J+7",
    }),
    texte("Brouillon prêt, il attend ta validation."),
  ]);
  const { store, notifs, resultat } = lancer(ia);
  await resultat;
  assert.equal(store.approbations.length, 1);
  assert.equal(store.approbations[0].statut, "en_attente");
  assert.equal(store.approbations[0].type_action, "envoyer_email");
  assert.deepEqual(notifs, [1]);
});

test("paramètres invalides ou outil inconnu : erreur renvoyée à Claude, rien n'est créé", async () => {
  const ia = new FauxClaude([
    reponse([
      { type: "tool_use", name: "proposer_email", input: { destinataire: "pas-un-email", sujet: "x", texte: "y", motif: "z" } },
      { type: "tool_use", name: "payer_facture", input: {} },
    ]),
    texte("Je corrige."),
  ]);
  const { store, resultat } = lancer(ia);
  await resultat;
  assert.equal(store.approbations.length, 0);
  const res = ia.requetes[1].messages[2].content as { is_error: boolean; content: string }[];
  assert.equal(res.length, 2, "un résultat par appel, dans un seul message");
  assert.ok(res.every((x) => x.is_error));
  assert.match(res[1].content, /Outil inconnu/);
});

test("budget du jour atteint : Claude n'est pas appelé", async () => {
  const store = new MemoireStore();
  await store.journaliser({ agent: "directeur", type: "appel_ia", cout_usd: 1.5 });
  const ia = new FauxClaude([]);
  const r = await lancer(ia, store).resultat;
  assert.equal(r.statut, "budget_depasse");
  assert.equal(ia.requetes.length, 0);
});

test("limite de tours : la boucle s'arrête au lieu de tourner sans fin", async () => {
  const ia = new FauxClaude(Array.from({ length: 10 }, () => appelOutil("lister_taches", {})));
  const r = await lancer(ia).resultat;
  assert.equal(r.statut, "tours_depasses");
  assert.equal(ia.requetes.length, limites.maxTours);
});

test("refus du modèle : message clair", async () => {
  const ia = new FauxClaude([reponse([], "refusal")]);
  const r = await lancer(ia).resultat;
  assert.equal(r.statut, "refus");
});

test("coût : cache et modèle inconnu", () => {
  const u = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 0 };
  assert.ok(Math.abs(coutUsd({ model: "claude-opus-5-5", usage: u } as never) - 0.4) < 1e-9);
  const v = { input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  assert.equal(coutUsd({ model: "modele-inconnu", usage: v } as never), 10);
});

test("le Directeur connaît Opsvera et ses applis dès le départ", async () => {
  const ia = new FauxClaude([texte("ok")]);
  await lancer(ia).resultat;
  const sys = ia.requetes[0].system;
  for (const attendu of ["FlashDevis", "12 €/mois", "Ça Joue+", "2,99 €", "La House", "L'Héritage", "Secret Santa", "SplitEase", "GoWithMe", "SIRET", "texte brut"]) {
    assert.ok(sys.includes(attendu), `connaissance manquante : ${attendu}`);
  }
});

test("enregistrer_connaissance mémorise, remplace et supprime", async () => {
  const ia = new FauxClaude([
    appelOutil("enregistrer_connaissance", { sujet: "FlashDevis : cibles", contenu: "Plombiers à Marseille" }),
    appelOutil("enregistrer_connaissance", { sujet: "FlashDevis : cibles", contenu: "Plombiers et électriciens, région PACA" }),
    appelOutil("enregistrer_connaissance", { sujet: "Brouillon", contenu: "x" }),
    appelOutil("enregistrer_connaissance", { sujet: "Brouillon", contenu: "  " }),
    texte("Noté."),
  ]);
  const { store, resultat } = lancer(ia);
  await resultat;
  assert.deepEqual(await store.listerConnaissances().then((l) => l.map((c) => [c.sujet, c.contenu])), [
    ["FlashDevis : cibles", "Plombiers et électriciens, région PACA"],
  ]);
});
