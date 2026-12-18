// Pages du tableau de bord, rendues côté serveur, sans JavaScript.
// Tout ce qui vient de la base (messages de visiteurs compris) passe par `html`, qui échappe le texte.
import { APPLIS_SUIVIES, cleFiche, FICHES_INITIALES, type FicheEnregistree } from "../agents/connaissances.js";
import type { Approbation, CoutJour, LigneJournal, Store, Tache } from "../db/store.js";
import { jourParis } from "../db/store.js";

// ---------------------------------------------------------------- Échappement

class Html {
  constructor(readonly s: string) {}
  toString() {
    return this.s;
  }
}

const echapper = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function rendre(v: unknown): string {
  if (v instanceof Html) return v.s;
  if (Array.isArray(v)) return v.map(rendre).join("");
  if (v === null || v === undefined || v === false) return "";
  return echapper(String(v));
}

/** Gabarit HTML : chaque valeur insérée est échappée, sauf si elle vient elle-même de `html`. */
export function html(morceaux: TemplateStringsArray, ...valeurs: unknown[]): Html {
  return new Html(morceaux.reduce((acc, m, i) => acc + m + (i < valeurs.length ? rendre(valeurs[i]) : ""), ""));
}

// ---------------------------------------------------------------- Mise en forme

const dateHeure = (d: Date | string) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }).format(new Date(d));
const dollars = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} $`;
const jourCourt = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "short", day: "numeric" }).format(new Date(`${iso}T12:00:00Z`));

const STATUTS_TACHE: Record<string, string> = {
  a_faire: "À faire", en_cours: "En cours", en_attente_validation: "À valider",
  terminee: "Terminée", en_echec: "En échec", annulee: "Annulée",
};
const STATUTS_APPRO: Record<string, string> = {
  en_attente: "En attente", validee: "Validée", refusee: "Refusée", executee: "Exécutée", echec: "Échec",
};
const TYPES_JOURNAL: Record<string, string> = {
  demande: "Demande", appel_ia: "Appel IA", outil: "Outil", approbation: "Validation",
  execution: "Exécution", erreur: "Erreur", info: "Info",
};
const TON: Record<string, string> = {
  a_faire: "neutre", en_cours: "info", en_attente_validation: "attente", terminee: "ok", en_echec: "ko", annulee: "neutre",
  en_attente: "attente", validee: "info", refusee: "neutre", executee: "ok", echec: "ko", erreur: "ko",
};

const badge = (texte: string, ton = "neutre") => html`<span class="badge ${ton}">${texte}</span>`;

const CSS = `
:root{--bg:#f7f6f3;--surface:#fff;--ink:#16161a;--muted:#5b5b66;--faint:#6b6b75;--line:#e6e3dd;--brand:#cc3d1c;--brand-soft:#ffe6df;
--ok:#1f7a4d;--ok-bg:#e3f4ea;--ko:#b42318;--ko-bg:#fde8e6;--att:#8a5a00;--att-bg:#fdf1d6;--info:#1d4ed8;--info-bg:#e5edff;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#0c0c0e;--surface:#17171b;--ink:#eeeef0;--muted:#a6a6b0;--faint:#8a8a94;--line:#26262c;--brand:#ff5a36;--brand-soft:#3a1d16;
--ok:#6fd39b;--ok-bg:#163223;--ko:#ff8a80;--ko-bg:#3b1715;--att:#f5c255;--att-bg:#3a2c0c;--info:#93b4ff;--info-bg:#182544;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:inherit}header{position:sticky;top:0;z-index:1;background:var(--bg);border-bottom:1px solid var(--line)}
.barre{max-width:960px;margin:0 auto;padding:12px 16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.marque{font-weight:700;letter-spacing:-.01em}.marque span{color:var(--brand)}
nav{display:flex;gap:4px;flex-wrap:wrap;flex:1}@media (max-width:700px){.marque{flex:1}nav{order:3;flex:0 0 100%;flex-wrap:nowrap;overflow-x:auto;margin:0 -16px;padding:0 16px}nav a{white-space:nowrap}}nav a{text-decoration:none;color:var(--muted);padding:6px 10px;border-radius:8px;font-size:14px}
nav a.actif{background:var(--surface);color:var(--ink);box-shadow:0 0 0 1px var(--line)}
form.sortie button{background:none;border:0;color:var(--faint);font:inherit;font-size:13px;cursor:pointer;text-decoration:underline}
main{max-width:960px;margin:0 auto;padding:20px 16px 48px}h1{font-size:22px;margin:0 0 16px}h2{font-size:16px;margin:28px 0 10px}
.tuiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
.tuile{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:14px 16px;text-decoration:none;display:block}
.tuile .val{font-size:26px;font-weight:700;letter-spacing:-.02em}.tuile .lib{color:var(--muted);font-size:13px}
.carte{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:14px 16px;margin-bottom:10px}
.carte .tete{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}.carte .titre{font-weight:600;flex:1;min-width:200px}
.meta{color:var(--faint);font-size:13px}.badge{font-size:12px;padding:2px 8px;border-radius:999px;white-space:nowrap;font-weight:600}
.neutre{background:var(--line);color:var(--muted)}.ok{background:var(--ok-bg);color:var(--ok)}.ko{background:var(--ko-bg);color:var(--ko)}
.attente{background:var(--att-bg);color:var(--att)}.info{background:var(--info-bg);color:var(--info)}
details{margin-top:8px}summary{cursor:pointer;color:var(--muted);font-size:14px}
pre{white-space:pre-wrap;word-break:break-word;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:10px 12px;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;margin:8px 0 0;max-height:480px;overflow:auto}
.texte{white-space:pre-wrap;word-break:break-word}
.filtres{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px}.filtres a{text-decoration:none;font-size:13px;padding:4px 10px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}
.filtres a.actif{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.histo{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:16px 16px 10px}
.barres{display:flex;align-items:flex-end;gap:2px;height:140px;border-bottom:1px solid var(--line)}
.col{flex:1;height:100%;display:flex;align-items:flex-end;position:relative}
.col i{display:block;width:100%;max-width:28px;margin:0 auto;background:var(--brand);border-radius:4px 4px 0 0;min-height:1px}
.col:hover i{opacity:.75}.col .bulle{display:none;position:absolute;bottom:calc(100% + 4px);left:50%;transform:translateX(-50%);background:var(--ink);color:var(--bg);font-size:12px;padding:4px 8px;border-radius:6px;white-space:nowrap}
.col:hover .bulle{display:block}.axe{display:flex;gap:2px;margin-top:6px}.axe span{flex:1;text-align:center;font-size:11px;color:var(--faint);overflow:hidden;white-space:nowrap}
.echelle{display:flex;justify-content:space-between;color:var(--faint);font-size:12px;margin-bottom:6px}
table{width:100%;border-collapse:collapse;font-size:14px}td,th{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)}th{color:var(--muted);font-weight:600}td.n{text-align:right;font-variant-numeric:tabular-nums}
.vide{color:var(--muted);padding:12px 0}.centre{max-width:420px;margin:12vh auto;text-align:center}
.bouton{display:inline-block;background:var(--brand);color:#fff;border:0;border-radius:12px;padding:12px 20px;font:inherit;font-weight:600;cursor:pointer}
@media (max-width:600px){.axe span:nth-child(even){visibility:hidden}}
`;

export type Onglet = "apercu" | "taches" | "propositions" | "journal" | "connaissances";
const ONGLETS: [Onglet, string, string][] = [
  ["apercu", "Aperçu", "/tableau"],
  ["taches", "Tâches", "/tableau/taches"],
  ["propositions", "Propositions", "/tableau/propositions"],
  ["journal", "Journal", "/tableau/journal"],
  ["connaissances", "Connaissances", "/tableau/connaissances"],
];

function page(titre: string, corps: Html, onglet?: Onglet): string {
  const entete = onglet
    ? html`<header><div class="barre"><div class="marque">Ops<span>vera</span> · hub</div>
<nav>${ONGLETS.map(([id, lib, url]) => html`<a href="${url}" class="${id === onglet ? "actif" : ""}">${lib}</a>`)}</nav>
<form class="sortie" method="post" action="/deconnexion"><button>Se déconnecter</button></form></div></header>`
    : html``;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${echapper(titre)} · Hub Opsvera</title><style>${CSS}</style></head>
<body>${entete}<main>${corps}</main></body></html>`;
}

// ---------------------------------------------------------------- Pages sans session

export function pageConnexion(jeton: string): string {
  return page("Connexion", html`<div class="centre"><h1>Tableau de bord</h1>
<p class="meta">Ce lien ne sert qu'une fois et expire 10 minutes après son envoi.</p>
<form method="post" action="/connexion"><input type="hidden" name="jeton" value="${jeton}">
<button class="bouton">Ouvrir le tableau de bord</button></form></div>`);
}

export function pageNonConnecte(message = "Pour ouvrir le tableau de bord, envoie /tableau au bot Telegram : il te répond avec un lien."): string {
  return page("Connexion", html`<div class="centre"><h1>Tableau de bord</h1><p>${message}</p></div>`);
}

// ---------------------------------------------------------------- Aperçu

export function histogramme(couts: CoutJour[], aujourdhui: string, nbJours = 14): Html {
  const jours: string[] = [];
  const d = new Date(`${aujourdhui}T12:00:00Z`);
  for (let i = nbJours - 1; i >= 0; i--) jours.push(new Date(d.getTime() - i * 86_400_000).toISOString().slice(0, 10));
  const parJour = new Map<string, number>();
  for (const c of couts) parJour.set(c.jour, (parJour.get(c.jour) ?? 0) + c.cout);
  const max = Math.max(...jours.map((j) => parJour.get(j) ?? 0), 0.01);
  return html`<div class="histo" role="img" aria-label="Dépense IA par jour sur ${nbJours} jours">
<div class="echelle"><span>Max ${dollars(max)}</span><span>Total ${dollars(jours.reduce((s, j) => s + (parJour.get(j) ?? 0), 0))}</span></div>
<div class="barres">${jours.map((j) => {
    const v = parJour.get(j) ?? 0;
    return html`<div class="col"><i style="height:${((v / max) * 100).toFixed(1)}%"></i><span class="bulle">${jourCourt(j)} : ${dollars(v)}</span></div>`;
  })}</div>
<div class="axe">${jours.map((j) => html`<span>${jourCourt(j)}</span>`)}</div>
<details><summary>Voir les chiffres</summary><table><tr><th>Jour</th><th>Dépense</th></tr>
${[...jours].reverse().map((j) => html`<tr><td>${jourCourt(j)}</td><td class="n">${dollars(parJour.get(j) ?? 0)}</td></tr>`)}</table></details></div>`;
}

export async function pageApercu(store: Store, budgetJourUsd: number, maintenant = new Date()): Promise<string> {
  const aujourdhui = jourParis(maintenant);
  const couts = await store.coutsParJour(new Date(maintenant.getTime() - 31 * 86_400_000));
  const duJour = couts.filter((c) => c.jour === aujourdhui).reduce((s, c) => s + c.cout, 0);
  const sur30 = couts.reduce((s, c) => s + c.cout, 0);
  const parAgent = new Map<string, number>();
  for (const c of couts) parAgent.set(c.agent, (parAgent.get(c.agent) ?? 0) + c.cout);
  const enAttente = await store.listerApprobations("en_attente");
  const taches = await store.listerTaches({ limite: 500 });
  const ouvertes = taches.filter((t) => ["a_faire", "en_cours", "en_attente_validation"].includes(t.statut));
  const messages = taches.filter((t) => t.source === "formulaire");
  const erreurs = (await store.listerJournal({ type: "erreur", limite: 5 }));

  return page("Aperçu", html`<h1>Aperçu</h1>
<div class="tuiles">
<div class="tuile"><div class="val">${dollars(duJour)}</div><div class="lib">dépense IA aujourd'hui (plafond ${dollars(budgetJourUsd)})</div></div>
<div class="tuile"><div class="val">${dollars(sur30)}</div><div class="lib">dépense IA sur 30 jours</div></div>
<a class="tuile" href="/tableau/propositions"><div class="val">${enAttente.length}</div><div class="lib">proposition${enAttente.length > 1 ? "s" : ""} à valider</div></a>
<a class="tuile" href="/tableau/taches"><div class="val">${ouvertes.length}</div><div class="lib">tâche${ouvertes.length > 1 ? "s" : ""} ouverte${ouvertes.length > 1 ? "s" : ""}</div></a>
<a class="tuile" href="/tableau/taches?source=formulaire"><div class="val">${messages.length}</div><div class="lib">message${messages.length > 1 ? "s" : ""} reçu${messages.length > 1 ? "s" : ""} par le site</div></a>
</div>
<h2>Dépense IA par jour</h2>
${histogramme(couts, aujourdhui)}
<h2>Dépense par agent, 30 jours</h2>
${parAgent.size
    ? html`<div class="carte"><table>${[...parAgent].sort((a, b) => b[1] - a[1]).map(([a, v]) => html`<tr><td>${a}</td><td class="n">${dollars(v)}</td></tr>`)}</table></div>`
    : html`<p class="vide">Aucune dépense sur cette période.</p>`}
<h2>Dernières erreurs</h2>
${erreurs.length ? erreurs.map(ligneJournal) : html`<p class="vide">Aucune erreur récente.</p>`}`, "apercu");
}

// ---------------------------------------------------------------- Tâches

function carteTache(t: Tache): Html {
  return html`<div class="carte"><div class="tete"><span class="titre">#${t.id} ${t.titre}</span>
${badge(STATUTS_TACHE[t.statut] ?? t.statut, TON[t.statut])} ${badge(t.agent)}</div>
<div class="meta">Créée le ${dateHeure(t.cree_le)} · mise à jour le ${dateHeure(t.maj_le)}${t.source === "formulaire" ? " · formulaire du site" : ""}</div>
${t.description ? html`<details><summary>Détails</summary><div class="texte">${t.description}</div></details>` : ""}</div>`;
}

export async function pageTaches(store: Store, q: URLSearchParams): Promise<string> {
  const filtre = q.get("filtre") ?? "ouvertes";
  const agent = q.get("agent");
  const source = q.get("source");
  let taches = await store.listerTaches({ limite: 300 });
  if (filtre === "ouvertes") taches = taches.filter((t) => ["a_faire", "en_cours", "en_attente_validation"].includes(t.statut));
  if (filtre === "finies") taches = taches.filter((t) => ["terminee", "annulee", "en_echec"].includes(t.statut));
  if (agent) taches = taches.filter((t) => t.agent === agent);
  if (source) taches = taches.filter((t) => t.source === source);
  const lien = (f: string, a?: string | null) => `/tableau/taches?filtre=${f}${a ? `&agent=${a}` : ""}`;
  return page("Tâches", html`<h1>Tâches</h1>
<div class="filtres">${[["ouvertes", "Ouvertes"], ["finies", "Finies"], ["toutes", "Toutes"]].map(([f, l]) =>
    html`<a href="${lien(f, agent)}" class="${f === filtre && !source ? "actif" : ""}">${l}</a>`)}
${["directeur", "commercial", "finance", "marketing"].map((a) =>
    html`<a href="${lien(filtre, a === agent ? null : a)}" class="${a === agent ? "actif" : ""}">${a}</a>`)}</div>
${taches.length ? taches.map(carteTache) : html`<p class="vide">Aucune tâche ici.</p>`}`, "taches");
}

// ---------------------------------------------------------------- Propositions

function carteProposition(a: Approbation): Html {
  const c = a.contenu as Record<string, string>;
  const res = a.resultat as { erreur?: string } | null;
  return html`<div class="carte"><div class="tete"><span class="titre">#${a.id} ${a.type_action === "envoyer_email" ? `E-mail à ${c.destinataire}` : a.type_action}</span>
${badge(STATUTS_APPRO[a.statut] ?? a.statut, TON[a.statut])} ${badge(a.agent)}</div>
<div class="meta">Proposée le ${dateHeure(a.cree_le)}${a.decide_le ? ` · décidée le ${dateHeure(a.decide_le)}` : ""}${a.tache_id ? ` · tâche #${a.tache_id}` : ""}</div>
${a.motif ? html`<p>${a.motif}</p>` : ""}
${res?.erreur ? html`<p>${badge("Erreur", "ko")} ${res.erreur}</p>` : ""}
<details><summary>${a.type_action === "envoyer_email" ? `Sujet : ${c.sujet}` : "Contenu"}</summary>
${a.type_action === "envoyer_email" ? html`<pre>${c.texte}</pre>` : html`<pre>${JSON.stringify(a.contenu, null, 2)}</pre>`}</details></div>`;
}

export async function pagePropositions(store: Store): Promise<string> {
  const toutes = await store.dernieresApprobations(200);
  const enAttente = toutes.filter((a) => a.statut === "en_attente");
  const autres = toutes.filter((a) => a.statut !== "en_attente");
  return page("Propositions", html`<h1>Propositions</h1>
<p class="meta">Pour valider ou refuser, utilise les boutons dans Telegram (/attente les renvoie).</p>
<h2>En attente (${enAttente.length})</h2>${enAttente.length ? enAttente.map(carteProposition) : html`<p class="vide">Rien n'attend ta décision.</p>`}
<h2>Historique</h2>${autres.length ? autres.map(carteProposition) : html`<p class="vide">Aucune proposition décidée pour l'instant.</p>`}`, "propositions");
}

// ---------------------------------------------------------------- Journal

function resume(l: LigneJournal): string {
  const c = (l.contenu ?? {}) as Record<string, any>;
  switch (l.type) {
    case "appel_ia":
      return `${c.modele ?? "modèle"} · ${c.usage?.input_tokens ?? "?"} → ${c.usage?.output_tokens ?? "?"} tokens · ${dollars(l.cout_usd)}`;
    case "demande":
      return String(c.entree ?? "").split("\n").find((x) => x.trim() && !x.startsWith("Nous sommes"))?.slice(0, 160) ?? "";
    case "erreur":
      return String(c.erreur ?? c.raison ?? JSON.stringify(c)).slice(0, 200);
    case "outil":
      return `${c.outil ?? c.nom ?? ""}${c.erreur ? " (erreur)" : ""}`;
    default:
      return JSON.stringify(c).slice(0, 160);
  }
}

function ligneJournal(l: LigneJournal): Html {
  return html`<div class="carte"><div class="tete"><span class="titre">${resume(l)}</span>
${badge(TYPES_JOURNAL[l.type] ?? l.type, TON[l.type])} ${badge(l.agent)}</div>
<div class="meta">${dateHeure(l.cree_le)}${l.tache_id ? ` · tâche #${l.tache_id}` : ""}</div>
<details><summary>Détails</summary><pre>${JSON.stringify(l.contenu, null, 2).slice(0, 8000)}</pre></details></div>`;
}

export async function pageJournal(store: Store, q: URLSearchParams): Promise<string> {
  const agent = q.get("agent") ?? undefined;
  const type = (q.get("type") ?? undefined) as LigneJournal["type"] | undefined;
  const lignes = await store.listerJournal({ agent, type, limite: 150 });
  const lien = (a?: string, t?: string) => `/tableau/journal?${new URLSearchParams({ ...(a ? { agent: a } : {}), ...(t ? { type: t } : {}) })}`;
  return page("Journal", html`<h1>Journal</h1>
<div class="filtres">${["directeur", "commercial", "finance", "marketing", "veille", "hub", "bot", "adiel"].map((a) =>
    html`<a href="${lien(a === agent ? undefined : a, type)}" class="${a === agent ? "actif" : ""}">${a}</a>`)}</div>
<div class="filtres">${Object.entries(TYPES_JOURNAL).map(([t, lib]) =>
    html`<a href="${lien(agent, t === type ? undefined : t)}" class="${t === type ? "actif" : ""}">${lib}</a>`)}</div>
${lignes.length ? lignes.map(ligneJournal) : html`<p class="vide">Rien dans le journal pour ce filtre.</p>`}
<p class="meta">Les 150 dernières lignes. Le journal est effacé au bout de 3 ans.</p>`, "journal");
}

// ---------------------------------------------------------------- Connaissances

export async function pageConnaissances(store: Store): Promise<string> {
  const fiches: Html[] = [];
  for (const a of APPLIS_SUIVIES) {
    const f = await store.getParametre<FicheEnregistree>(cleFiche(a));
    fiches.push(html`<div class="carte"><div class="tete"><span class="titre">${a}</span>
${f ? badge(`relue dans le code le ${dateHeure(f.maj_le)}`, "ok") : badge("fiche de départ")}</div>
<details><summary>Lire la fiche</summary><div class="texte">${f?.texte ?? FICHES_INITIALES[a]}</div></details></div>`);
  }
  const notes = await store.listerConnaissances();
  return page("Connaissances", html`<h1>Connaissances</h1>
<p class="meta">Ce que savent les agents. Les fiches des applis sont relues dans le code chaque nuit (/actualiser pour le faire tout de suite) ;
tes notes passent toujours avant.</p>
<h2>Fiches des applis</h2>${fiches}
<h2>Tes notes (${notes.length})</h2>
${notes.length ? notes.map((n) => html`<div class="carte"><div class="tete"><span class="titre">${n.sujet}</span></div>
<div class="meta">Mise à jour le ${dateHeure(n.maj_le)}</div><div class="texte">${n.contenu}</div></div>`)
    : html`<p class="vide">Aucune note pour l'instant. Dis au Directeur ce qu'il doit retenir.</p>`}`, "connaissances");
}
