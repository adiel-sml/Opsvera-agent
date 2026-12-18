// Le référencement de la semaine : un contrôle technique des sites, fait par le code (gratuit), puis l'agent SEO
// qui en tire quelques actions concrètes (corrections, pages ou articles à écrire). Il ne modifie aucun site :
// chaque action devient une tâche qu'Adiel reprend (ou non).
import { executerAgent, type Limites } from "./agents/boucle.js";
import { SOURCE_RAPPORTEUR } from "./agents/rapporteur.js";
import { seo, SOURCE_SEO } from "./agents/seo.js";
import { texteBrut } from "./canaux/bot.js";
import type { Store } from "./db/store.js";
import type { Effort, Ia } from "./ia.js";

const DELAI_MS = 15_000;
const LENT_MS = 3_000;
const PAGES_PAR_SITE = 8;
const CLE_PROBLEMES = "seo:problemes";

export interface Page {
  url: string;
  statut: number;
  dureeMs: number;
  titre?: string;
  description?: string;
  h1: number;
  canonical?: string;
  noindex: boolean;
  lang?: string;
  ogImage: boolean;
  mots: number;
}

export interface AuditSite {
  site: string;
  joignable: boolean;
  erreur?: string;
  accueil?: Page;
  robots: { present: boolean; bloqueTout: boolean; sitemap?: string };
  sitemap: { present: boolean; urls: number };
  pages: Page[];
  problemes: string[];
}

const decoder = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/\s+/g, " ").trim();

function meta(html: string, nom: string, attribut = "name"): string | undefined {
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const balise = m[0];
    const a = new RegExp(`\\b${attribut}\\s*=\\s*["']${nom}["']`, "i");
    if (!a.test(balise)) continue;
    const c = /\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i.exec(balise);
    if (c) return decoder(c[1] ?? c[2] ?? "");
  }
  return undefined;
}

/** Lit ce qui compte pour Google dans une page HTML. */
export function lirePage(url: string, statut: number, dureeMs: number, html: string): Page {
  const titre = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const canonical = /<link\b[^>]*rel\s*=\s*["']canonical["'][^>]*>/i.exec(html)?.[0];
  const sansScripts = html.replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
  const corps = (/<body[^>]*>([\s\S]*)<\/body>/i.exec(sansScripts)?.[1] ?? sansScripts).replace(/<[^>]+>/g, " ");
  const robots = `${meta(html, "robots") ?? ""} ${meta(html, "googlebot") ?? ""}`;
  return {
    url,
    statut,
    dureeMs,
    titre: titre !== undefined ? decoder(titre) : undefined,
    description: meta(html, "description"),
    h1: (sansScripts.match(/<h1\b/gi) ?? []).length,
    canonical: canonical ? /href\s*=\s*["']([^"']+)["']/i.exec(canonical)?.[1] : undefined,
    noindex: /noindex/i.test(robots),
    lang: /<html\b[^>]*\blang\s*=\s*["']([^"']+)["']/i.exec(html)?.[1],
    ogImage: !!meta(html, "og:image", "property") || !!meta(html, "og:image"),
    mots: decoder(corps).split(" ").filter((m) => /\p{L}/u.test(m)).length,
  };
}

/** Les problèmes d'une page, en français simple. */
export function problemesPage(p: Page, accueil = false): string[] {
  const ou = accueil ? "Accueil" : new URL(p.url).pathname;
  const r: string[] = [];
  if (p.statut >= 400) return [`${ou} : la page répond en erreur ${p.statut}`];
  if (p.noindex) r.push(`${ou} : la page demande à Google de ne pas l'indexer (noindex)`);
  if (!p.titre) r.push(`${ou} : pas de titre`);
  else if (p.titre.length < 15) r.push(`${ou} : titre trop court (« ${p.titre} »)`);
  else if (p.titre.length > 65) r.push(`${ou} : titre trop long (${p.titre.length} caractères, Google coupe vers 60)`);
  if (!p.description) r.push(`${ou} : pas de description (le texte sous le titre dans Google)`);
  else if (p.description.length < 70) r.push(`${ou} : description trop courte (${p.description.length} caractères)`);
  else if (p.description.length > 165) r.push(`${ou} : description trop longue (${p.description.length} caractères)`);
  if (p.h1 === 0) r.push(`${ou} : pas de grand titre (h1)`);
  else if (p.h1 > 1) r.push(`${ou} : ${p.h1} grands titres (h1) au lieu d'un`);
  if (p.dureeMs > LENT_MS) r.push(`${ou} : lente (${(p.dureeMs / 1000).toFixed(1)} s)`);
  if (accueil) {
    if (!p.lang) r.push("Accueil : la langue de la page n'est pas indiquée (lang)");
    if (!p.ogImage) r.push("Accueil : pas d'image d'aperçu pour les partages (og:image)");
    if (p.mots < 150) r.push(`Accueil : peu de texte lisible par Google (${p.mots} mots)`);
  }
  return r;
}

async function lire(f: typeof fetch, url: string): Promise<{ statut: number; texte: string; dureeMs: number; type: string }> {
  const debut = Date.now();
  const r = await f(url, { redirect: "follow", signal: AbortSignal.timeout(DELAI_MS), headers: { "user-agent": "Mozilla/5.0 (compatible; OpsveraSEO/1.0)" } });
  const texte = await r.text();
  return { statut: r.status, texte, dureeMs: Date.now() - debut, type: r.headers.get("content-type") ?? "" };
}

export async function auditerSite(site: string, f: typeof fetch = fetch): Promise<AuditSite> {
  const base = site.replace(/\/+$/, "");
  const a: AuditSite = { site: base, joignable: false, robots: { present: false, bloqueTout: false }, sitemap: { present: false, urls: 0 }, pages: [], problemes: [] };
  try {
    const r = await lire(f, base + "/");
    a.joignable = true;
    a.accueil = lirePage(base + "/", r.statut, r.dureeMs, r.texte);
    a.problemes.push(...problemesPage(a.accueil, true));
  } catch (e) {
    a.erreur = e instanceof Error ? e.message : String(e);
    a.problemes.push(`Le site ne répond pas (${a.erreur})`);
    return a;
  }

  try {
    const r = await lire(f, base + "/robots.txt");
    if (r.statut === 200 && !/<html/i.test(r.texte)) {
      a.robots.present = true;
      // « Disallow: / » dans le bloc qui vise tous les robots : le site entier est caché à Google.
      const blocs = r.texte.split(/\n\s*\n/);
      a.robots.bloqueTout = blocs.some((b) => /user-agent:\s*\*/i.test(b) && /^\s*disallow:\s*\/\s*$/im.test(b));
      a.robots.sitemap = /^\s*sitemap:\s*(\S+)/im.exec(r.texte)?.[1];
    }
  } catch {}
  if (!a.robots.present) a.problemes.push("Pas de fichier robots.txt");
  if (a.robots.bloqueTout) a.problemes.push("robots.txt interdit tout le site à Google (Disallow: /)");

  let urls: string[] = [];
  try {
    const r = await lire(f, a.robots.sitemap ?? base + "/sitemap.xml");
    if (r.statut === 200 && /<(urlset|sitemapindex)\b/i.test(r.texte)) {
      a.sitemap.present = true;
      urls = [...r.texte.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => decoder(m[1]));
      a.sitemap.urls = urls.length;
    }
  } catch {}
  if (!a.sitemap.present) a.problemes.push("Pas de plan du site (sitemap.xml) : Google trouve moins bien les pages");
  else if (!a.robots.sitemap && a.robots.present) a.problemes.push("robots.txt n'indique pas où est le sitemap");

  const hote = new URL(base).hostname;
  const autres = urls.filter((u) => {
    try {
      const x = new URL(u);
      return x.hostname === hote && x.pathname !== "/" && !/\.xml$/i.test(x.pathname);
    } catch {
      return false;
    }
  }).slice(0, PAGES_PAR_SITE);
  for (const u of autres) {
    try {
      const r = await lire(f, u);
      const p = lirePage(u, r.statut, r.dureeMs, r.texte);
      a.pages.push(p);
      a.problemes.push(...problemesPage(p));
    } catch (e) {
      a.problemes.push(`${new URL(u).pathname} : ne répond pas (${e instanceof Error ? e.message : e})`);
    }
  }
  const titres = new Map<string, number>();
  for (const p of [a.accueil!, ...a.pages]) if (p.titre && p.statut < 400) titres.set(p.titre, (titres.get(p.titre) ?? 0) + 1);
  for (const [t, n] of titres) if (n > 1) a.problemes.push(`${n} pages ont le même titre (« ${t} ») : Google les confond`);
  return a;
}

/** Le contrôle technique en texte, pour l'agent et pour Adiel. */
export function formaterAudit(a: AuditSite, avant?: string[]): string {
  const hote = new URL(a.site).hostname;
  if (!a.joignable) return `## ${hote}\nNe répond pas : ${a.erreur}`;
  const h = a.accueil!;
  const nouveaux = avant ? a.problemes.filter((p) => !avant.includes(p)) : [];
  const regles = avant ? avant.filter((p) => !a.problemes.includes(p)) : [];
  return [
    `## ${hote}`,
    `Accueil : titre « ${h.titre ?? "(aucun)"} » · description « ${h.description ?? "(aucune)"} » · ${h.mots} mots · ${(h.dureeMs / 1000).toFixed(1)} s`,
    `Plan du site : ${a.sitemap.present ? `${a.sitemap.urls} page(s)` : "absent"} · pages vérifiées en plus de l'accueil : ${a.pages.length}`,
    ...a.pages.map((p) => `- ${new URL(p.url).pathname} : « ${p.titre ?? "(sans titre)"} » · ${p.mots} mots${p.statut >= 400 ? ` · erreur ${p.statut}` : ""}`),
    a.problemes.length ? `Problèmes :\n${a.problemes.map((p) => `- ${p}${nouveaux.includes(p) ? " (nouveau)" : ""}`).join("\n")}` : "Problèmes : aucun",
    regles.length ? `Réglés depuis la semaine dernière :\n${regles.map((p) => `- ${p}`).join("\n")}` : "",
  ].filter(Boolean).join("\n");
}

export async function preparerEntreeSeo(store: Store, audits: string, maintenant = new Date()): Promise<string> {
  const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full" }).format(maintenant);
  const taches = await store.listerTaches({ limite: 500 });
  const trouvailles = taches.filter((t) => t.source === SOURCE_RAPPORTEUR).slice(0, 10)
    .map((t) => `- ${t.titre} : ${t.description.split("\n")[0].slice(0, 300)}`);
  const passees = taches
    .filter((t) => t.source === SOURCE_SEO)
    .slice(0, 30)
    .map((t) => `- ${t.titre} (${t.statut === "terminee" ? "faite" : t.statut === "annulee" ? "écartée" : "pas encore faite"})`);
  const notes = await store.listerConnaissances();
  return `Prépare les actions de référencement de la semaine.

Nous sommes le ${date}.

Contrôle technique des sites, fait ce matin :
${audits}

Dernières trouvailles du rapporteur d'affaires :
${trouvailles.length ? trouvailles.join("\n") : "(aucune pour l'instant)"}

Actions déjà proposées (les plus récentes d'abord) :
${passees.length ? passees.join("\n") : "(aucune pour l'instant)"}

Notes enregistrées :
${notes.length ? notes.map((n) => `[${n.sujet}]\n${n.contenu}`).join("\n\n") : "(aucune)"}`;
}

export interface ReglagesSeo {
  sites: string[];
  modele: string;
  effort: Effort;
  recherches: number;
}

/** Lance le contrôle des sites puis l'agent SEO ; renvoie les messages pour Adiel, dans l'ordre. */
export function creerSeo(p: { ia: Ia; store: Store; limites: Limites; reglages: ReglagesSeo; fetch?: typeof fetch }) {
  return async (maintenant = new Date(), force = false): Promise<string[]> => {
    const f = p.fetch ?? fetch;
    const avant = (await p.store.getParametre<Record<string, string[]>>(CLE_PROBLEMES)) ?? {};
    const audits = await Promise.all(p.reglages.sites.map((s) => auditerSite(s, f)));
    await p.store.setParametre(CLE_PROBLEMES, Object.fromEntries(audits.map((a) => [a.site, a.problemes])));
    const texteAudits = audits.map((a) => formaterAudit(a, avant[a.site])).join("\n\n");
    const bilanSites = audits.map((a) => {
      const hote = new URL(a.site).hostname;
      const nouveaux = avant[a.site] ? a.problemes.filter((x) => !avant[a.site].includes(x)).length : 0;
      return `- ${hote} : ${!a.joignable ? "ne répond pas ⚠️" : a.problemes.length ? `${a.problemes.length} point(s) à revoir${nouveaux ? `, dont ${nouveaux} nouveau(x)` : ""}` : "rien à signaler ✅"}`;
    }).join("\n");

    // Rien de nouveau et des actions encore à faire : on ne paie pas l'IA pour en écrire d'autres.
    const nouveauxTotal = audits.reduce((s, a) => s + (avant[a.site] ? a.problemes.filter((x) => !avant[a.site].includes(x)).length : 0), 0);
    const ouvertes = (await p.store.listerTaches({ limite: 500 }))
      .filter((t) => t.source === SOURCE_SEO && (t.statut === "a_faire" || t.statut === "en_cours"));
    if (!force && nouveauxTotal === 0 && ouvertes.length > 0 && audits.every((a) => a.joignable)) {
      return [
        `🔍 Référencement de la semaine · coût 0,00 $\n\nContrôle des sites :\n${bilanSites}\n\n`
        + `Rien de nouveau, et ${ouvertes.length} action${ouvertes.length > 1 ? "s" : ""} de référencement ${ouvertes.length > 1 ? "attendent" : "attend"} encore :\n`
        + ouvertes.slice(0, 8).map((t) => `#${t.id} ${t.titre}`).join("\n")
        + "\n\nJe n'en propose pas d'autres pour ne pas dépenser pour rien. Dis « faite #12 » ou « écarte #12 » au Directeur, "
        + "ou envoie « /seo encore » pour de nouvelles idées quand même.",
      ];
    }

    const deja = new Set((await p.store.listerTaches({ limite: 500 })).map((t) => t.id));
    let mot: string;
    let cout = 0;
    try {
      const r = await executerAgent({
        ia: p.ia,
        store: p.store,
        agent: seo(p.reglages.modele, p.reglages.effort, p.reglages.recherches),
        entree: await preparerEntreeSeo(p.store, texteAudits, maintenant),
        limites: p.limites,
        notifierApprobation: async () => {},
      });
      mot = texteBrut(r.texte);
      cout = r.coutUsd;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      await p.store.journaliser({ agent: "seo", type: "erreur", contenu: { erreur: message } });
      mot = `L'agent SEO a rencontré une erreur (${message}).`;
    }
    const actions = (await p.store.listerTaches({ limite: 500 }))
      .filter((t) => t.source === SOURCE_SEO && !deja.has(t.id))
      .sort((a, b) => a.id - b.id);
    const messages = [
      `🔍 Référencement de la semaine · coût ${cout.toFixed(2)} $\n\nContrôle des sites :\n${bilanSites}\n\n${mot}`,
      ...actions.map((t) => `#${t.id} ${t.titre}\n\n${t.description}`),
    ];
    if (actions.length) messages.push("Rien n'est modifié sur tes sites : à toi de choisir. Dis au Directeur « faite #12 » ou « écarte #13 ».");
    await p.store.ajouterEchange(
      "directeur",
      `[SEO] ${actions.length} action(s) proposée(s) : ${actions.map((t) => `#${t.id} ${t.titre}`).join(" ; ") || "aucune"}. ${mot}`.slice(0, 2000),
    );
    return messages;
  };
}
