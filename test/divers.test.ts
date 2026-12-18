import assert from "node:assert/strict";
import { test } from "node:test";
import { texteBrut } from "../src/canaux/bot.js";
import { decouper } from "../src/canaux/telegram.js";
import { lireConfig } from "../src/config.js";
import { MemoireStore } from "../src/db/store.js";
import { actionEnvoyerEmail } from "../src/executeur.js";
import { preparerEntree } from "../src/hub.js";

const env = { DATABASE_URL: "postgres://x", ANTHROPIC_API_KEY: "k", TELEGRAM_BOT_TOKEN: "t" };

test("config : valeurs par défaut, variables vides ignorées, erreurs lisibles", () => {
  const c = lireConfig({ ...env, BREVO_API_KEY: "", BUDGET_JOUR_USD: "2.5" });
  assert.equal(c.MODELE_DIRECTEUR, "claude-sonnet-5-5");
  assert.equal(c.EFFORT_DIRECTEUR, "medium");
  assert.equal(c.BUDGET_JOUR_USD, 2.5);
  assert.equal(c.BREVO_API_KEY, undefined);
  assert.throws(() => lireConfig({ DATABASE_URL: "x" }), /ANTHROPIC_API_KEY/);
});

test("e-mail Brevo : requête correcte", async () => {
  const appels: { url: string; init: RequestInit }[] = [];
  const faux = (async (url: string, init: RequestInit) => {
    appels.push({ url, init });
    return new Response(JSON.stringify({ messageId: "abc" }), { status: 201 });
  }) as unknown as typeof fetch;
  const envoyer = actionEnvoyerEmail({ brevoApiKey: "cle", expediteur: "contact@opsvera.fr", expediteurNom: "Opsvera", fetch: faux });
  const r = await envoyer({ destinataire: "c@exemple.fr", sujet: "Devis", texte: "Bonjour" });
  assert.deepEqual(r, { envoye: true, destinataire: "c@exemple.fr", reponse: { messageId: "abc" } });
  assert.equal(appels[0].url, "https://api.brevo.com/v3/smtp/email");
  assert.equal((appels[0].init.headers as Record<string, string>)["api-key"], "cle");
  const corps = JSON.parse(String(appels[0].init.body));
  assert.deepEqual(corps.to, [{ email: "c@exemple.fr" }]);
  assert.equal(corps.sender.email, "contact@opsvera.fr");
});

test("e-mail Brevo : clé absente ou refus → erreur explicite", async () => {
  await assert.rejects(
    actionEnvoyerEmail({ expediteur: "a@b.fr", expediteurNom: "x" })({ destinataire: "c@d.fr", sujet: "s", texte: "t" }),
    /BREVO_API_KEY/,
  );
  const refus = (async () => new Response("non", { status: 401 })) as unknown as typeof fetch;
  await assert.rejects(
    actionEnvoyerEmail({ brevoApiKey: "k", expediteur: "a@b.fr", expediteurNom: "x", fetch: refus })({ destinataire: "c@d.fr", sujet: "s", texte: "t" }),
    /HTTP 401/,
  );
});

test("contexte du Directeur : date, échanges récents, demande en dernier (sans doublon)", async () => {
  const store = new MemoireStore();
  await store.ajouterEchange("adiel", "Première demande");
  await store.ajouterEchange("directeur", "Première réponse");
  await store.ajouterEchange("adiel", "Deuxième demande");
  const e = await preparerEntree(store, "Deuxième demande", new Date("2026-12-17T08:00:00Z"));
  assert.match(e, /jeudi 17 décembre 2026/);
  assert.match(e, /Adiel : Première demande\nToi : Première réponse\n\nNouvelle demande/);
  assert.equal(e.match(/Deuxième demande/g)!.length, 1);
});

test("découpage des longs messages Telegram", () => {
  const long = Array.from({ length: 300 }, (_, i) => `ligne ${i} ${"x".repeat(20)}`).join("\n");
  const morceaux = decouper(long, 1000);
  assert.ok(morceaux.every((m) => m.length <= 1000));
  assert.equal(morceaux.join("\n"), long);
});

test("contexte du Directeur : les notes enregistrées sont redonnées à chaque demande", async () => {
  const store = new MemoireStore();
  await store.enregistrerConnaissance("Clients", "3 artisans abonnés à FlashDevis");
  await store.ajouterEchange("adiel", "Point clients ?");
  const e = await preparerEntree(store, "Point clients ?");
  assert.match(e, /Notes enregistrées :\n\[Clients\]\n3 artisans abonnés à FlashDevis/);
  const vide = await preparerEntree(new MemoireStore(), "x");
  assert.match(vide, /Notes enregistrées :\n\(aucune pour l'instant\)/);
});

test("texte brut pour Telegram : le Markdown est retiré", () => {
  const md = "**Ce que j'ai fait :**\n* tâche **n°2** créée\n## Suite\n*Ça Joue+ :* à voir\nprix 2*3 = 6";
  assert.equal(texteBrut(md), "Ce que j'ai fait :\n- tâche n°2 créée\nSuite\nÇa Joue+ : à voir\nprix 2*3 = 6");
});
