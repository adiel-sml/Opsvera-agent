import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { Bot } from "../src/canaux/bot.js";
import { creerServeurHttp } from "../src/canaux/http.js";
import { lireConfig, urlPublique } from "../src/config.js";
import { MemoireStore } from "../src/db/store.js";
import { creerLien, DUREE_LIEN_MS, fermerSession, lireCookie, sessionValide, utiliserLien } from "../src/web/acces.js";
import { histogramme, html, pageAgent, pageEquipe, pageJournal } from "../src/web/pages.js";
import { FauxTelegram, msg } from "./aides.js";

test("accès : un lien ne sert qu'une fois, expire, et crée une session", async () => {
  const store = new MemoireStore();
  const t0 = Date.parse("2026-12-18T10:00:00Z");
  const lien = await creerLien(store, t0);
  assert.ok(lien.length >= 40);
  assert.ok(![...store.parametres.keys()].some((k) => k.includes(lien)), "seule l'empreinte est enregistrée");
  const session = await utiliserLien(store, lien, t0 + 60_000);
  assert.ok(session);
  assert.equal(await utiliserLien(store, lien, t0 + 60_000), null, "deuxième utilisation refusée");
  assert.equal(await sessionValide(store, session!, t0 + 120_000), true);
  assert.equal(await sessionValide(store, "inventé", t0), false);
  assert.equal(await sessionValide(store, undefined, t0), false);

  const vieux = await creerLien(store, t0);
  assert.equal(await utiliserLien(store, vieux, t0 + DUREE_LIEN_MS + 1), null, "lien expiré");
  assert.equal(await sessionValide(store, session!, t0 + 31 * 24 * 3600_000), false, "session expirée au bout de 30 jours");

  const s2 = (await utiliserLien(store, await creerLien(store, t0), t0))!;
  await fermerSession(store, s2);
  assert.equal(await sessionValide(store, s2, t0), false);

  await creerLien(store, t0);
  assert.equal(await store.supprimerParametresExpires("acces:", t0 + DUREE_LIEN_MS + 1), 1);
});

test("cookies et échappement HTML", () => {
  assert.equal(lireCookie("a=1; hub_session=abc=; b=2", "hub_session"), "abc=");
  assert.equal(lireCookie(undefined, "x"), undefined);
  assert.equal(String(html`<p>${'<script>alert("x")</script>'}</p>`), "<p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>");
  assert.equal(String(html`<ul>${["<a>", html`<li>ok</li>`]}</ul>`), "<ul>&lt;a&gt;<li>ok</li></ul>");
});

test("histogramme : 14 jours, jours sans dépense à zéro, table des chiffres", () => {
  const h = String(histogramme([{ jour: "2026-12-18", agent: "directeur", cout: 0.2 }, { jour: "2026-12-18", agent: "finance", cout: 0.05 }, { jour: "2026-12-10", agent: "x", cout: 0.1 }], "2026-12-18"));
  assert.equal(h.match(/class="col[" ]/g)?.length, 14);
  assert.match(h, /height:100\.0%/);
  assert.match(h, /height:40\.0%/);
  assert.match(h, /Total 0,35 \$/);
  assert.match(h, /<table>/);
});

async function avecTableau(f: (url: string, store: MemoireStore) => Promise<void>) {
  const store = new MemoireStore();
  const serveur = creerServeurHttp({ recevoirContact: async () => {}, tableau: { store, budgetJourUsd: 1 }, journal: { error() {} } });
  await new Promise<void>((ok) => serveur.listen(0, "127.0.0.1", ok));
  try {
    await f(`http://127.0.0.1:${(serveur.address() as AddressInfo).port}`, store);
  } finally {
    serveur.closeAllConnections();
    await new Promise((ok) => serveur.close(ok));
  }
}

test("tableau : sans session, rien n'est visible ; le lien du bot ouvre une session", async () => {
  await avecTableau(async (url, store) => {
    await store.creerTache({ titre: "<script>alert(1)</script> Devis", agent: "commercial", source: "formulaire", description: "<img src=x onerror=alert(1)>" });
    await store.journaliser({ agent: "directeur", type: "appel_ia", cout_usd: 0.12, contenu: { modele: "claude-opus-5-5", usage: { input_tokens: 10, output_tokens: 5 } } });

    for (const p of ["/tableau", "/tableau/equipe", "/tableau/equipe/scripts", "/tableau/taches", "/tableau/journal", "/tableau/connaissances", "/tableau/propositions"]) {
      const r = await fetch(url + p);
      assert.equal(r.status, 401, p);
      const t = await r.text();
      assert.match(t, /envoie \/tableau au bot/);
      assert.doesNotMatch(t, /Devis/);
    }

    const lien = await creerLien(store);
    const accueil = await fetch(`${url}/connexion?jeton=${lien}`);
    assert.equal(accueil.status, 200);
    assert.match(await accueil.text(), new RegExp(`name="jeton" value="${lien}"`));
    assert.equal(await sessionValide(store, "x"), false);

    const entrer = () => fetch(`${url}/connexion`, {
      method: "POST", redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded" }, body: `jeton=${lien}`,
    });
    const r = await entrer();
    assert.equal(r.status, 200);
    assert.match(await r.text(), /url=\/tableau/);
    const cookie = r.headers.get("set-cookie")!;
    assert.match(cookie, /^hub_session=[^;]+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000$/);
    assert.equal((await entrer()).status, 403, "le lien ne sert qu'une fois");

    const avec = (p: string) => fetch(url + p, { headers: { cookie: cookie.split(";")[0] } });
    const apercu = await avec("/tableau");
    assert.equal(apercu.status, 200);
    assert.match(apercu.headers.get("content-security-policy")!, /default-src 'none'/);
    assert.equal(apercu.headers.get("cache-control"), "no-store");
    const ta = await apercu.text();
    assert.match(ta, /<h1>Aperçu<\/h1>/);
    assert.match(ta, /0,12 \$/);
    assert.doesNotMatch(ta, /<script/i, "aucun script dans les pages");

    const taches = await (await avec("/tableau/taches")).text();
    assert.match(taches, /&lt;script&gt;alert\(1\)&lt;\/script&gt; Devis/);
    assert.match(taches, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.doesNotMatch(taches, /<script>alert/);

    for (const p of ["/tableau/propositions", "/tableau/journal", "/tableau/journal?agent=directeur&details=1", "/tableau/equipe", "/tableau/equipe/directeur", "/tableau/connaissances", "/tableau/taches?filtre=toutes&agent=commercial"]) {
      assert.equal((await avec(p)).status, 200, p);
    }
    assert.equal((await avec("/tableau/inconnu")).status, 404);
    assert.equal((await avec("/tableau/equipe/inconnu")).status, 404);
    assert.equal((await avec("/tableau/equipe/pub")).status, 404, "un poste à venir n'a pas de fiche");
    const police = await fetch(url + "/tableau/police/inter.woff2");
    assert.equal(police.status, 200, "la police est servie sans session");
    assert.equal(police.headers.get("content-type"), "font/woff2");
    assert.ok((await police.arrayBuffer()).byteLength > 10_000);
    assert.match(apercu.headers.get("content-security-policy")!, /font-src 'self'/);

    const sortie = await fetch(`${url}/deconnexion`, { method: "POST", redirect: "manual", headers: { cookie: cookie.split(";")[0] } });
    assert.equal(sortie.status, 303);
    assert.match(sortie.headers.get("set-cookie")!, /Max-Age=0/);
    assert.equal((await avec("/tableau")).status, 401, "session fermée");
  });
});

test("commande /tableau et adresse publique", async () => {
  const api = new FauxTelegram();
  const bot = new Bot({
    api, store: new MemoireStore(), actions: {}, gererDemande: async () => "x",
    lienTableau: async () => "https://hub.exemple/connexion?jeton=abc", proprietaireFixe: 42, budgetJourUsd: 1,
  });
  await bot.traiter(msg(42, "/tableau"));
  assert.match(api.envois[0].texte, /valable 10 minutes, une seule fois\) :\nhttps:\/\/hub\.exemple\/connexion\?jeton=abc/);

  const env = { DATABASE_URL: "x", ANTHROPIC_API_KEY: "k", TELEGRAM_BOT_TOKEN: "t" };
  assert.equal(urlPublique(lireConfig(env)), undefined);
  assert.equal(urlPublique(lireConfig({ ...env, RAILWAY_PUBLIC_DOMAIN: "hub.up.railway.app" })), "https://hub.up.railway.app");
  assert.equal(urlPublique(lireConfig({ ...env, RAILWAY_PUBLIC_DOMAIN: "a", URL_PUBLIQUE: "https://hub.opsvera.fr/" })), "https://hub.opsvera.fr");
});

test("équipe : organigramme, fiche d'agent avec coût et résultats, activité allégée", async () => {
  const store = new MemoireStore();
  const maintenant = new Date();
  await store.journaliser({ agent: "scripts", type: "appel_ia", cout_usd: 0.4, contenu: { modele: "claude-sonnet-5-5", usage: { input_tokens: 10, output_tokens: 5 } } });
  await store.journaliser({ agent: "prospection", type: "appel_ia", cout_usd: 0.25, contenu: { modele: "claude-sonnet-5-5", usage: { input_tokens: 10, output_tokens: 5 } } });
  await store.journaliser({ agent: "scripts", type: "outil", contenu: { outil: "proposer_script", entree: {} } });
  await store.creerTache({ titre: "Script : le bluff du siècle", agent: "marketing", source: "facecam", description: "Hook…" });

  const equipe = await pageEquipe(store);
  assert.match(equipe, /Organigramme/);
  for (const nom of ["Directeur", "Scripts facecam", "Prospection", "Brief du matin", "Veille"]) assert.match(equipe, new RegExp(nom));
  assert.match(equipe, /href="\/tableau\/equipe\/scripts"/);
  assert.match(equipe, /Bientôt/);

  const fiche = await pageAgent(store, "scripts", { scripts: "Chaque jour à 7 h" }, maintenant);
  assert.ok(fiche);
  assert.match(fiche, /Chaque jour à 7 h/);
  assert.match(fiche, /Ce qu'il coûte/);
  assert.match(fiche, /0,40 \$/);
  assert.doesNotMatch(fiche, /0,25 \$/, "le coût d'un autre poste n'est pas compté");
  assert.match(fiche, /Ce qu'il rapporte/);
  assert.match(fiche, /le bluff du siècle/);
  assert.equal(await pageAgent(store, "pub"), null, "un poste à venir n'a pas de fiche");
  assert.equal(await pageAgent(store, "personne"), null);

  const activite = await pageJournal(store, new URLSearchParams());
  assert.doesNotMatch(activite, /Appel IA/, "les appels IA sont cachés par défaut");
  assert.match(activite, /Script facecam écrit/);
  const details = await pageJournal(store, new URLSearchParams("details=1"));
  assert.match(details, /0,40 \$/);
});
