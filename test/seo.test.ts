import assert from "node:assert/strict";
import { test } from "node:test";
import { SOURCE_SEO } from "../src/agents/seo.js";
import { Bot, COMMANDES } from "../src/canaux/bot.js";
import { lireConfig } from "../src/config.js";
import { MemoireStore } from "../src/db/store.js";
import { auditerSite, creerSeo, formaterAudit, lirePage, problemesPage } from "../src/seo.js";
import { pageAgent } from "../src/web/pages.js";
import { FauxClaude, FauxTelegram, msg, reponse, texte } from "./aides.js";

const LONG = "Des jeux de soirée sur un seul téléphone, sans compte et hors ligne. ".repeat(30);
const BON = `<!doctype html><html lang="fr"><head><title>Ça Joue : jeux de soirée entre amis sur téléphone</title>
<meta name="description" content="Undercover, Action ou Vérité, Time's Up et plus de vingt jeux de soirée sur un seul téléphone, sans compte et hors ligne.">
<meta property="og:image" content="https://cajoue.opsvera.fr/og.png"><link rel="canonical" href="https://cajoue.opsvera.fr/">
<script>var x = "<h1>pas compté</h1>";</script></head><body><h1>Ça Joue</h1><p>${LONG}</p></body></html>`;

/** Un faux site : chemin → [statut, corps]. */
function site(pages: Record<string, [number, string]>): typeof fetch {
  return (async (url: string | URL) => {
    const u = new URL(String(url));
    const p = pages[u.pathname];
    if (!p) return new Response("introuvable", { status: 404 });
    return new Response(p[1], { status: p[0], headers: { "content-type": "text/html" } });
  }) as typeof fetch;
}

test("lecture d'une page : titre, description, h1 hors scripts, langue, image de partage, mots", () => {
  const p = lirePage("https://cajoue.opsvera.fr/", 200, 300, BON);
  assert.equal(p.titre, "Ça Joue : jeux de soirée entre amis sur téléphone");
  assert.match(p.description!, /^Undercover, Action ou Vérité, Time's Up/);
  assert.equal(p.h1, 1, "le <h1> écrit dans un script ne compte pas");
  assert.equal(p.lang, "fr");
  assert.equal(p.ogImage, true);
  assert.equal(p.canonical, "https://cajoue.opsvera.fr/");
  assert.equal(p.noindex, false);
  assert.ok(p.mots > 150);
  assert.deepEqual(problemesPage(p, true), []);

  const mauvaise = lirePage("https://x.fr/a", 200, 4200, `<html><head><title>Accueil</title><meta name="robots" content="noindex"></head><body><h1>a</h1><h1>b</h1></body></html>`);
  const pb = problemesPage(mauvaise).join("\n");
  for (const m of [/noindex/, /titre trop court/, /pas de description/, /2 grands titres/, /lente \(4\.2 s\)/]) assert.match(pb, m);
  assert.deepEqual(problemesPage(lirePage("https://x.fr/b", 500, 10, "")), ["/b : la page répond en erreur 500"]);
});

test("contrôle d'un site : robots.txt, plan du site, pages, titres en double, site injoignable", async () => {
  const f = site({
    "/": [200, BON],
    "/robots.txt": [200, "User-agent: *\nAllow: /\n\nSitemap: https://cajoue.opsvera.fr/plan.xml"],
    "/plan.xml": [200, `<urlset><url><loc>https://cajoue.opsvera.fr/</loc></url><url><loc>https://cajoue.opsvera.fr/jeux/undercover</loc></url>
<url><loc>https://cajoue.opsvera.fr/jeux/bombe</loc></url><url><loc>https://ailleurs.fr/x</loc></url></urlset>`],
    "/jeux/undercover": [200, BON],
  });
  const a = await auditerSite("https://cajoue.opsvera.fr/", f);
  assert.equal(a.joignable, true);
  assert.equal(a.robots.sitemap, "https://cajoue.opsvera.fr/plan.xml");
  assert.equal(a.sitemap.urls, 4);
  assert.deepEqual(a.pages.map((p) => p.url), ["https://cajoue.opsvera.fr/jeux/undercover", "https://cajoue.opsvera.fr/jeux/bombe"]);
  assert.ok(a.problemes.includes("/jeux/bombe : la page répond en erreur 404"));
  assert.ok(a.problemes.some((p) => /2 pages ont le même titre/.test(p)));

  const texteAudit = formaterAudit(a, ["Pas de fichier robots.txt", "/jeux/bombe : la page répond en erreur 404"]);
  assert.match(texteAudit, /## cajoue\.opsvera\.fr/);
  assert.match(texteAudit, /même titre.*\(nouveau\)/);
  assert.doesNotMatch(texteAudit, /erreur 404 \(nouveau\)/);
  assert.match(texteAudit, /Réglés depuis la semaine dernière :\n- Pas de fichier robots\.txt/);

  const bloque = await auditerSite("https://x.fr", site({ "/": [200, BON], "/robots.txt": [200, "User-agent: *\nDisallow: /"] }));
  assert.ok(bloque.problemes.includes("robots.txt interdit tout le site à Google (Disallow: /)"));
  assert.ok(bloque.problemes.some((p) => /Pas de plan du site/.test(p)));

  const panne = await auditerSite("https://x.fr", (async () => { throw new Error("délai dépassé"); }) as typeof fetch);
  assert.equal(panne.joignable, false);
  assert.match(formaterAudit(panne), /Ne répond pas : délai dépassé/);
});

test("agent SEO : actions en tâches, règles Ça Joue, 4 actions au plus, messages et fiche d'agent", async () => {
  const store = new MemoireStore();
  const action = (titre: string, extra: Record<string, unknown> = {}) => ({
    site: "Ça Joue", type: "Page à créer", titre, pourquoi: "Les gens cherchent les règles d'Undercover.",
    quoi_faire: "Créer /jeux/undercover : règles, nombre de joueurs, variantes.", recherches: ["règles undercover"], priorite: "haute", ...extra,
  });
  const ia = new FauxClaude([
    reponse([
      { type: "tool_use", name: "proposer_action_seo", input: action("Page Undercover gratuite") },
      { type: "tool_use", name: "proposer_action_seo", input: action("Une page par jeu : Undercover") },
      { type: "tool_use", name: "proposer_action_seo", input: action("Titre de l'accueil", { site: "FlashDevis", type: "Texte à améliorer", priorite: "moyenne" }) },
      { type: "tool_use", name: "proposer_action_seo", input: action("Plan du site", { site: "SplitEase", type: "Correction technique", priorite: "basse" }) },
      { type: "tool_use", name: "proposer_action_seo", input: action("Page Time's Up") },
      { type: "tool_use", name: "proposer_action_seo", input: action("Page Bombe") },
    ]),
    texte("Les sites tiennent la route. **Commence par la page Undercover.**"),
  ]);
  const lancer = creerSeo({
    ia, store, limites: { budgetJourUsd: 1, maxTours: 4 },
    reglages: { sites: ["https://cajoue.opsvera.fr", "https://x.fr"], modele: "m", effort: "low", recherches: 5 },
    fetch: site({ "/": [200, BON] }),
  });
  const messages = await lancer();

  const requete = ia.requetes[0];
  assert.ok(requete.outilsServeur?.some((o) => o.type === "web_search_20260318" && "max_uses" in o && o.max_uses === 5));
  const entree = JSON.stringify(requete.messages[0]);
  assert.match(entree, /Contrôle technique des sites/);
  assert.match(entree, /Pas de plan du site/);
  const resultats = JSON.stringify(ia.requetes[1].messages.at(-1));
  assert.match(resultats, /le mot « gratuit » est interdit/);
  assert.match(resultats, /Déjà 4 actions/);

  const taches = (await store.listerTaches({ limite: 50 })).filter((t) => t.source === SOURCE_SEO);
  assert.equal(taches.length, 4);
  assert.ok(taches.some((t) => t.titre === "[SEO · Ça Joue · Page à créer · urgent] Une page par jeu : Undercover"));
  assert.match(taches[0].description, /Recherches visées : règles undercover/);

  assert.match(messages[0], /^🔍 Référencement de la semaine/);
  assert.match(messages[0], /cajoue\.opsvera\.fr : \d+ point\(s\) à revoir/);
  assert.match(messages[0], /Commence par la page Undercover\./);
  assert.doesNotMatch(messages[0], /\*\*/);
  assert.equal(messages.length, 1 + 4 + 1);
  assert.match(messages.at(-1)!, /Rien n'est modifié sur tes sites/);
  assert.ok(await store.getParametre("seo:problemes"));

  const fiche = await pageAgent(store, "seo");
  assert.ok(fiche);
  assert.match(fiche, /Actions proposées/);
});

test("/seo, menu et réglages", async () => {
  const api = new FauxTelegram();
  const bot = new Bot({
    api, store: new MemoireStore(), actions: {}, budgetJourUsd: 1, proprietaireFixe: 1,
    gererDemande: async () => "", seo: async () => ["🔍 Référencement de la semaine", "#3 Page Undercover"],
  });
  await bot.traiter(msg(1, "/seo"));
  assert.deepEqual(api.envois.map((e) => e.texte.slice(0, 20)), ["🔍 Je contrôle tes s", "🔍 Référencement de ", "#3 Page Undercover"]);
  assert.ok(COMMANDES.some((c) => c.commande === "seo"));

  const d = lireConfig({ TELEGRAM_BOT_TOKEN: "t", ANTHROPIC_API_KEY: "k", DATABASE_URL: "postgres://x" });
  assert.equal(d.SITES_SEO.length, 4);
  assert.deepEqual([d.JOUR_SEO, d.HEURE_SEO, d.EFFORT_SEO, d.SEO_RECHERCHES], [3, 11, "low", 0]);
  const c = lireConfig({ TELEGRAM_BOT_TOKEN: "t", ANTHROPIC_API_KEY: "k", DATABASE_URL: "postgres://x", SITES_SEO: "https://a.fr, pas-un-site ,http://b.fr" });
  assert.deepEqual(c.SITES_SEO, ["https://a.fr", "http://b.fr"]);
});

test("SEO : rien de nouveau et des actions en attente, l'IA n'est pas appelée ; « encore » la relance ; trouvailles du rapporteur", async () => {
  const store = new MemoireStore();
  const reglages = { sites: ["https://cajoue.opsvera.fr"], modele: "m", effort: "low" as const, recherches: 0 };
  const f = site({ "/": [200, BON] });
  await store.creerTache({ titre: "[Affaire · Ça Joue : jeu à ajouter] Jeu de dessin", description: "Les jeux de dessin montent.", agent: "directeur", source: "rapporteur" });

  // Première fois : l'IA est appelée, sans recherche web, avec les trouvailles du rapporteur.
  const ia1 = new FauxClaude([
    reponse([{ type: "tool_use", name: "proposer_action_seo", input: { site: "Ça Joue", type: "Page à créer", titre: "Page Undercover", pourquoi: "p", quoi_faire: "q", priorite: "moyenne" } }]),
    texte("ok"),
  ]);
  await creerSeo({ ia: ia1, store, limites: { budgetJourUsd: 1, maxTours: 4 }, reglages, fetch: f })();
  assert.equal(ia1.requetes[0].outilsServeur?.length ?? 0, 0);
  assert.match(JSON.stringify(ia1.requetes[0].messages[0]), /Dernières trouvailles du rapporteur.*Jeu de dessin : Les jeux de dessin montent/);

  // Semaine suivante : rien de nouveau, une action en attente → message gratuit.
  const ia2 = new FauxClaude([]);
  const m = await creerSeo({ ia: ia2, store, limites: { budgetJourUsd: 1, maxTours: 4 }, reglages, fetch: f })();
  assert.equal(ia2.requetes.length, 0);
  assert.match(m[0], /coût 0,00 \$/);
  assert.match(m[0], /1 action de référencement attend encore :\n#\d+ \[SEO · Ça Joue · Page à créer\] Page Undercover/);
  assert.match(m[0], /\/seo encore/);

  // « encore » : l'IA est appelée quand même.
  const ia3 = new FauxClaude([texte("Rien à ajouter.")]);
  await creerSeo({ ia: ia3, store, limites: { budgetJourUsd: 1, maxTours: 4 }, reglages, fetch: f })(new Date(), true);
  assert.equal(ia3.requetes.length, 1);
});
