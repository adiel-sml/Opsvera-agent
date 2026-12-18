// Pages du tableau de bord, rendues côté serveur, sans JavaScript, aux couleurs d'Opsvera (charte du site opsvera.fr).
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

/** Morceau de HTML écrit dans ce fichier (icônes) : jamais de donnée venue de l'extérieur. */
const brut = (s: string) => new Html(s);

// ---------------------------------------------------------------- Mise en forme

const PARIS = "Europe/Paris";
const heure = (d: Date | string) => new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS, hour: "2-digit", minute: "2-digit" }).format(new Date(d));
const dateHeure = (d: Date | string) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: PARIS, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(d));
const dollars = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} $`;
const jourLong = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${iso}T12:00:00Z`));
const jourSemaine = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC", weekday: "short" }).format(new Date(`${iso}T12:00:00Z`));
const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

/** « à l'instant », « il y a 5 min », « il y a 3 h », « hier à 14:05 », « 12 déc., 09:30 ». */
export function depuis(d: Date | string, maintenant = new Date()): string {
  const ecart = maintenant.getTime() - new Date(d).getTime();
  if (ecart < 60_000) return "à l'instant";
  if (ecart < 3_600_000) return `il y a ${Math.floor(ecart / 60_000)} min`;
  const jour = jourParis(new Date(d));
  if (jour === jourParis(maintenant)) return `il y a ${Math.floor(ecart / 3_600_000)} h`;
  if (jour === jourParis(new Date(maintenant.getTime() - 86_400_000))) return `hier à ${heure(d)}`;
  return dateHeure(d);
}

const AGENTS: Record<string, string> = {
  directeur: "Directeur", commercial: "Réponses au site", finance: "Brief du matin", marketing: "Idées de la semaine", veille: "Veille",
  prospection: "Prospection", scripts: "Scripts facecam", commentaires: "Commentaires",
  hub: "Hub", bot: "Bot Telegram", adiel: "Toi", executeur: "Exécution",
};

// ---------------------------------------------------------------- L'équipe (organigramme)

export type Pole = "Direction" | "Commercial" | "Marketing" | "Finance" | "Coulisses";

export interface Poste {
  id: string;
  nom: string;
  pole: Pole;
  role: string;
  /** Nom sous lequel le poste écrit dans le journal. */
  journal: string;
  /** Tâches du poste : par source, ou par agent pour le Directeur. */
  sources?: string[];
  /** Propositions du poste (type d'action). */
  actions?: string[];
  bientot?: boolean;
}

export const POSTES: Poste[] = [
  { id: "directeur", nom: "Directeur", pole: "Direction", journal: "directeur",
    role: "Ton bras droit sur Telegram : il répond à tes demandes, crée les tâches, retient tes notes et écrit les priorités du bilan du vendredi." },
  { id: "rapporteur", nom: "Rapporteur d'affaires", pole: "Direction", journal: "rapporteur", sources: ["rapporteur"],
    role: "Chaque fin de semaine : les jeux, les fonctionnalités et les marchés que les gens recherchent, avec les preuves." },
  { id: "commercial", nom: "Réponses au site", pole: "Commercial", journal: "commercial", sources: ["formulaire"], actions: ["envoyer_email"],
    role: "Lit chaque message du formulaire d'opsvera.fr, te le résume et prépare une réponse à valider." },
  { id: "prospection", nom: "Prospection FlashDevis", pole: "Commercial", journal: "prospection", actions: ["envoyer_prospection"],
    role: "Trouve des artisans du bâtiment qui viennent de se lancer et prépare pour chacun un e-mail à valider." },
  { id: "scripts", nom: "Scripts facecam", pole: "Marketing", journal: "scripts", sources: ["facecam"],
    role: "Écrit chaque matin les scripts TikTok de Ça Joue que tu tournes face caméra, et apprend de tes vues." },
  { id: "commentaires", nom: "Réponses aux commentaires", pole: "Marketing", journal: "commentaires", sources: ["commentaire"],
    role: "Transforme un commentaire (ou sa capture) en réponse vidéo ou écrite, dans le ton de Ça Joue." },
  { id: "marketing", nom: "Idées de la semaine", pole: "Marketing", journal: "marketing", sources: ["marketing"],
    role: "À la demande (/idees) : des idées de publications pour Instagram, LinkedIn et les autres réseaux." },
  { id: "seo", nom: "Référencement (SEO)", pole: "Marketing", journal: "seo", sources: ["seo"],
    role: "Chaque semaine, contrôle tes sites et propose quoi corriger ou écrire pour mieux sortir sur Google." },
  { id: "pub", nom: "Publicité", pole: "Marketing", journal: "pub", sources: ["pub"],
    role: "Chaque dimanche, propose quelle vidéo booster, pour qui et avec quel petit budget. Rien n'est dépensé sans toi." },
  { id: "finance", nom: "Brief du matin", pole: "Finance", journal: "finance",
    role: "Chaque matin : l'argent encaissé, les abonnements, les impayés et ce qui t'attend (Stripe, en lecture seule)." },
  { id: "veille", nom: "Veille des applis", pole: "Coulisses", journal: "veille",
    role: "Chaque nuit, relit le code de tes applis pour que tous les agents sachent ce qui a changé." },
];
const POLES: Pole[] = ["Direction", "Commercial", "Marketing", "Finance", "Coulisses"];
const nomAgent = (a: string) => AGENTS[a] ?? majuscule(a);

const STATUTS_TACHE: Record<string, string> = {
  a_faire: "À faire", en_cours: "En cours", en_attente_validation: "À valider",
  terminee: "Terminée", en_echec: "En échec", annulee: "Annulée",
};
const STATUTS_APPRO: Record<string, string> = {
  en_attente: "À valider", validee: "Validée", refusee: "Refusée", executee: "Envoyée", echec: "Échec",
};
const TON: Record<string, string> = {
  a_faire: "neutre", en_cours: "info", en_attente_validation: "attente", terminee: "ok", en_echec: "ko", annulee: "neutre",
  en_attente: "attente", validee: "info", refusee: "neutre", executee: "ok", echec: "ko",
  demande: "marque", appel_ia: "neutre", outil: "info", approbation: "attente", execution: "ok", erreur: "ko", info: "neutre",
};
const OUVERTES = ["a_faire", "en_cours", "en_attente_validation"];
const FINIES = ["terminee", "annulee", "en_echec"];

const statut = (texte: string, ton = "neutre") => html`<span class="statut ${ton}">${texte}</span>`;
const tag = (texte: string) => html`<span class="tag">${texte}</span>`;

// ---------------------------------------------------------------- Icônes (traits, 24 × 24)

const ICONES = {
  apercu: '<rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/>',
  taches: '<path d="M10 6h10M10 12h10M10 18h10"/><path d="m3.5 6 1.5 1.5L8 4.5M3.5 12l1.5 1.5L8 10.5M3.5 18l1.5 1.5L8 16.5"/>',
  propositions: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16 9.5"/>',
  journal: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 3.5v5h5"/><path d="M12 7.5V12l3 2"/>',
  connaissances: '<path d="M4 19V5.5A2.5 2.5 0 0 1 6.5 3H20v14H6.5A2.5 2.5 0 0 0 4 19.5 2.5 2.5 0 0 0 6.5 22H20v-5"/><path d="M8.5 7.5h7"/>',
  sortie: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="m10 17-5-5 5-5"/><path d="M5 12h11"/>',
  fleche: '<path d="m9 6 6 6-6 6"/>',
  bas: '<path d="m6 9 6 6 6-6"/>',
  ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  alerte: '<path d="M12 8v5M12 16.5v.01"/><path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  telegram: '<path d="m21.5 4.5-19 7.2 6 2.3 2.3 6.5 3.4-4 4.8 3.5z"/><path d="m8.5 14 7.5-6"/>',
  demande: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-5A8 8 0 1 1 21 12z"/>',
  appel_ia: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><rect x="7" y="7" width="10" height="10" rx="3"/>',
  outil: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
  approbation: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16 9.5"/>',
  execution: '<path d="M21.5 4.5 10 16l-3-3"/><path d="M3 12.5 7 16.5"/>',
  erreur: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.3v.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.7v.01"/>',
  equipe: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.8"/><path d="M16.5 14.2A5.5 5.5 0 0 1 21.5 20"/>',
};
type NomIcone = keyof typeof ICONES;
const icone = (nom: NomIcone, classe = "ic") =>
  brut(`<svg class="${classe}" viewBox="0 0 24 24" aria-hidden="true">${ICONES[nom]}</svg>`);

const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="currentColor"/><circle cx="16" cy="16" r="7.5" fill="none" stroke="var(--bg)" stroke-width="3.6"/><circle cx="23.5" cy="8.5" r="3.4" fill="#ff5a36"/></svg>';
const FAVICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="#16161a"/><circle cx="16" cy="16" r="7.5" fill="none" stroke="#f7f6f3" stroke-width="3.6"/><circle cx="23.5" cy="8.5" r="3.4" fill="#ff5a36"/></svg>')}`;

// Logos des applis (repris du site opsvera.fr)
const LOGOS_APPLIS: Record<string, string> = {
  FlashDevis: '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#111827"/><path d="M36 6 14 36h14l-4 22 22-30H32l4-22z" fill="#f5a800"/></svg>',
  "Ça Joue": '<svg viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" rx="112" fill="#101416"/><g stroke="#101416" stroke-width="14"><rect x="166" y="126" width="150" height="214" rx="26" fill="#3a86ff" transform="rotate(-18 241 233) translate(-52 6)"/><rect x="181" y="140" width="150" height="214" rx="26" fill="#ff4d6d"/><rect x="196" y="126" width="150" height="214" rx="26" fill="#ffbe0b" transform="rotate(18 271 233) translate(52 6)"/></g></svg>',
  SplitEase: '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#4f46e5"/><g fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" transform="translate(8 8)"><path d="M24 6v36"/><path d="M34 15c0-3.8-4.4-6-10-6s-10 2.2-10 6 4.4 5.2 10 6.4 10 2.8 10 6.6-4.4 7-10 7-10-2.8-10-6.6"/></g></svg>',
};

// ---------------------------------------------------------------- Style (charte opsvera.fr)

/** Adresse de la police Inter, servie par le hub lui-même (aucune ressource extérieure). */
export const CHEMIN_POLICE = "/tableau/police/inter.woff2";

const CSS = `
@font-face{font-family:Inter;font-style:normal;font-weight:100 900;font-display:swap;src:url(${CHEMIN_POLICE}) format("woff2")}
:root{--bg:#f7f6f3;--bg-2:#efede8;--surface:#fff;--text:#16161a;--muted:#5b5b66;--faint:#6b6b75;--line:#e6e3dd;
--brand:#cc3d1c;--brand-bg:#cc3d1c;--brand-soft:#ffe6df;--ink:#16161a;--on-ink:#f7f6f3;--barre:#e9a08f;
--ok:#166534;--ok-bg:#dcfce7;--ko:#b42318;--ko-bg:#fde8e6;--att:#8a5a00;--att-bg:#fdf1d6;--info:#1d4ed8;--info-bg:#e5edff;
--shadow:0 1px 2px rgba(22,22,26,.04),0 12px 40px rgba(22,22,26,.06);color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#0c0c0e;--bg-2:#121215;--surface:#17171b;--text:#eeeef0;--muted:#a6a6b0;--faint:#8a8a94;--line:#26262c;
--brand:#ff5a36;--brand-soft:#3a1d16;--ink:#eeeef0;--on-ink:#0c0c0e;--barre:#8a3a28;
--ok:#6fd39b;--ok-bg:#163223;--ko:#ff8a80;--ko-bg:#3b1715;--att:#f5c255;--att-bg:#3a2c0c;--info:#93b4ff;--info-bg:#182544;
--shadow:0 1px 2px rgba(0,0,0,.3),0 12px 40px rgba(0,0,0,.35);color-scheme:dark}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:400 15px/1.55 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit}p{margin:0}button{font:inherit}
h1,h2,h3{margin:0;line-height:1.15;letter-spacing:-.03em;text-wrap:balance}
h1{font-size:clamp(28px,7vw,38px);font-weight:800}h2{font-size:19px;font-weight:800;letter-spacing:-.02em}
h3{font-size:16px;font-weight:700;letter-spacing:-.01em;line-height:1.35}
:focus-visible{outline:2px solid var(--brand);outline-offset:3px;border-radius:8px}
.ic{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.wrap{width:min(1040px,100% - 32px);margin-inline:auto}

/* barre du haut */
.top{position:sticky;top:0;z-index:10;background:color-mix(in srgb,var(--bg) 85%,transparent);-webkit-backdrop-filter:saturate(1.4) blur(12px);backdrop-filter:saturate(1.4) blur(12px);border-bottom:1px solid var(--line)}
.top .wrap{display:flex;align-items:center;gap:14px;min-height:64px}
.logo{display:inline-flex;align-items:center;gap:10px;font-weight:800;font-size:18px;letter-spacing:-.02em;text-decoration:none;margin-right:auto}
.logo svg{width:30px;height:30px;flex:none}
.logo small{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--brand);background:var(--brand-soft);padding:3px 8px;border-radius:999px}
.onglets{display:flex;gap:2px}
.onglets a{position:relative;display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;text-decoration:none;color:var(--muted);font-weight:600;font-size:14px}
.onglets a:hover{color:var(--text);background:var(--bg-2)}
.onglets a[aria-current]{background:var(--ink);color:var(--on-ink)}
.onglets .ic{width:18px;height:18px}.onglets .court{display:none}
.compteur{display:inline-grid;place-items:center;min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:var(--brand-bg);color:#fff;font-size:11.5px;font-weight:700;line-height:1}
.rond{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:none;border:0;color:var(--muted);box-shadow:inset 0 0 0 1.5px var(--line);cursor:pointer;padding:0}
.rond:hover{color:var(--text);background:var(--surface)}
@media (max-width:860px){
.top{-webkit-backdrop-filter:none;backdrop-filter:none;background:var(--bg)}
.onglets{position:fixed;left:0;right:0;bottom:0;z-index:10;display:grid;grid-template-columns:repeat(5,1fr);gap:0;padding:6px 4px calc(6px + env(safe-area-inset-bottom));background:color-mix(in srgb,var(--surface) 92%,transparent);-webkit-backdrop-filter:saturate(1.4) blur(12px);backdrop-filter:saturate(1.4) blur(12px);border-top:1px solid var(--line)}
.onglets a{flex-direction:column;gap:3px;padding:4px 2px;font-size:11px;border-radius:12px}
.onglets a:hover{background:none}
.onglets .pic{display:grid;place-items:center;width:52px;height:30px;border-radius:999px}
.onglets .ic{width:21px;height:21px}
.onglets a[aria-current]{background:none;color:var(--brand)}.onglets a[aria-current] .pic{background:var(--brand-soft)}
.onglets .long{display:none}.onglets .court{display:inline}
.onglets .compteur{position:absolute;top:0;left:calc(50% + 8px);min-width:18px;height:18px;font-size:10.5px;padding:0 5px;box-shadow:0 0 0 2px var(--surface)}
main{padding-bottom:110px!important}}

/* contenu */
main{padding-block:28px 64px}
.intro{margin-bottom:22px}.intro p{color:var(--muted);margin-top:6px;font-size:16px}
.eyebrow{display:inline-block;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--brand);margin-bottom:8px}
.bloc{margin-top:34px}.bloc-tete{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:12px}
.bloc-tete span{color:var(--faint);font-size:13.5px}
.bloc-tete a{color:var(--brand);font-weight:600;font-size:14px;text-decoration:none}.bloc-tete a:hover{text-decoration:underline}
.carte{background:var(--surface);border:1px solid var(--line);border-radius:22px;padding:20px}
.pile{display:grid;gap:10px}
.pied-page{margin-top:40px;text-align:center;color:var(--faint);font-size:13px}

/* bandeau « à valider » */
.alerte{display:flex;align-items:center;gap:14px;padding:16px 18px;border-radius:20px;background:var(--ink);color:var(--on-ink);text-decoration:none;box-shadow:var(--shadow)}
.alerte .pastille{width:44px;height:44px;border-radius:14px;background:var(--brand-bg);color:#fff;display:grid;place-items:center;font-weight:800;font-size:19px;flex:none}
.alerte b{display:block;font-size:16px;letter-spacing:-.01em}.alerte .t{display:block;opacity:.72;font-size:14px;margin-top:1px}
.alerte>.ic{margin-left:auto;opacity:.7}.alerte:hover>.ic{opacity:1}
.calme{display:flex;align-items:center;gap:12px;padding:14px 18px;border-radius:20px;background:var(--ok-bg);color:var(--ok);font-weight:600}
.calme .ic{width:22px;height:22px}

/* chiffres clés */
.kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:12px}
@media (min-width:860px){.kpis{grid-template-columns:repeat(4,minmax(0,1fr))}}
.kpi{background:var(--surface);border:1px solid var(--line);border-radius:20px;padding:16px 16px 14px;text-decoration:none;display:flex;flex-direction:column;min-width:0;transition:border-color .15s,transform .15s}
a.kpi:hover{border-color:var(--brand);transform:translateY(-2px)}
.kpi .lib{color:var(--muted);font-size:13px;font-weight:600}
.kpi b{font-size:clamp(24px,6vw,30px);font-weight:800;letter-spacing:-.03em;font-variant-numeric:tabular-nums;line-height:1.25;margin-top:4px}
.kpi .note{color:var(--faint);font-size:12.5px;margin-top:auto;padding-top:8px;display:flex;align-items:center;gap:4px}
.kpi .note .ic{width:14px;height:14px}a.kpi .note{color:var(--brand);font-weight:600}
.jauge{height:6px;border-radius:999px;background:var(--bg-2);overflow:hidden;margin-top:10px}
.jauge i{display:block;height:100%;background:var(--brand);border-radius:999px}.jauge.haut i{background:var(--att)}

/* histogramme */
.histo .echelle{display:flex;justify-content:space-between;gap:12px;color:var(--faint);font-size:12.5px;margin-bottom:10px}
.barres{display:flex;align-items:flex-end;gap:6px;height:170px;border-bottom:1.5px solid var(--line);background:linear-gradient(var(--line),var(--line)) 0 0/100% 1px no-repeat}
.col{flex:1;height:100%;display:flex;align-items:flex-end;position:relative}
.col i{display:block;width:100%;max-width:34px;margin:0 auto;background:var(--barre);border-radius:4px 4px 0 0;min-height:2px}
.col.auj i{background:var(--brand)}
.col:hover i{background:var(--brand)}
.col .bulle{display:none;position:absolute;bottom:calc(100% + 6px);left:50%;transform:translateX(-50%);background:var(--ink);color:var(--on-ink);font-size:12px;font-weight:600;padding:5px 9px;border-radius:8px;white-space:nowrap;z-index:1}
.col:first-child .bulle{left:0;transform:none}.col:last-child .bulle{left:auto;right:0;transform:none}
.col:hover .bulle{display:block}
.axe{display:flex;gap:6px;margin-top:8px}.axe span{flex:1;text-align:center;font-size:11.5px;color:var(--faint);white-space:nowrap;font-variant-numeric:tabular-nums}
.axe span.auj{color:var(--text);font-weight:700}
@media (max-width:640px){.axe small{display:none}.barres,.axe{gap:4px}}
.chiffres{margin-top:14px}.chiffres summary{cursor:pointer;color:var(--brand);font-weight:600;font-size:14px}
table{width:100%;border-collapse:collapse;font-size:14px;margin-top:8px}td,th{text-align:left;padding:8px 4px;border-bottom:1px solid var(--line)}
th{color:var(--muted);font-weight:600}td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}

/* dépense par agent */
.agents{display:grid;gap:14px}
.agent{display:grid;grid-template-columns:minmax(84px,120px) 1fr auto;gap:12px;align-items:center;font-size:14.5px}
.agent .nom{font-weight:600;text-decoration:none}a.nom:hover{color:var(--brand)}
.agent{grid-template-columns:minmax(110px,170px) 1fr auto}.agent .v{font-variant-numeric:tabular-nums;font-weight:700;text-align:right;min-width:62px}
.agent .piste{height:10px;border-radius:999px;background:var(--bg-2);overflow:hidden}
.agent .piste i{display:block;height:100%;background:var(--brand);border-radius:999px;min-width:4px}

/* filtres */
.filtres{display:grid;gap:10px;margin-bottom:18px}
.segments{display:inline-flex;justify-self:start;background:var(--bg-2);border-radius:999px;padding:4px;gap:2px;max-width:100%;overflow-x:auto}
.segments a{padding:7px 14px;border-radius:999px;text-decoration:none;font-weight:600;font-size:14px;color:var(--muted);white-space:nowrap}
.segments a[aria-current]{background:var(--surface);color:var(--text);box-shadow:0 1px 3px rgba(22,22,26,.12)}
.segments .n{color:var(--faint);font-weight:500;margin-left:5px;font-variant-numeric:tabular-nums}
.puces{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;align-items:center;margin-inline:-16px;padding-inline:16px}
.puces::-webkit-scrollbar{display:none}
.puces .lib{font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--faint);margin-right:4px;white-space:nowrap}
.puces a{white-space:nowrap;text-decoration:none;font-size:13.5px;font-weight:600;padding:6px 13px;border-radius:999px;box-shadow:inset 0 0 0 1.5px var(--line);color:var(--muted)}
.puces a:hover{color:var(--text);box-shadow:inset 0 0 0 1.5px var(--faint)}
.puces a[aria-current]{background:var(--ink);color:var(--on-ink);box-shadow:none}

/* étiquettes */
.statut{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;white-space:nowrap;flex:none}
.statut::before{content:"";width:6px;height:6px;border-radius:50%;background:currentColor}
.tag{display:inline-block;font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px;background:var(--bg-2);color:var(--muted);white-space:nowrap}
.neutre{background:var(--bg-2);color:var(--muted)}.ok{background:var(--ok-bg);color:var(--ok)}.ko{background:var(--ko-bg);color:var(--ko)}
.attente{background:var(--att-bg);color:var(--att)}.info{background:var(--info-bg);color:var(--info)}.marque{background:var(--brand-soft);color:var(--brand)}

/* fiches (tâches, propositions, applis) */
.fiche{background:var(--surface);border:1px solid var(--line);border-radius:20px;padding:16px 18px}
.fiche.urgent{border-color:var(--brand);box-shadow:0 0 0 1px var(--brand)}
.fiche .tete{display:flex;gap:12px;align-items:flex-start;justify-content:space-between}
.fiche h3{overflow-wrap:anywhere}.num{color:var(--faint);font-weight:600;margin-right:2px}
.pied{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;margin-top:10px;color:var(--faint);font-size:13px}
.motif{margin-top:10px;color:var(--muted);font-size:14.5px}
.plus{margin-top:10px}.plus>summary{display:inline-flex;align-items:center;gap:4px;cursor:pointer;color:var(--brand);font-weight:600;font-size:14px;list-style:none}
.plus>summary::-webkit-details-marker{display:none}.plus>summary .ic{width:16px;height:16px;transition:transform .15s}
.plus[open]>summary .ic{transform:rotate(180deg)}
.texte{white-space:pre-wrap;overflow-wrap:anywhere;margin-top:10px;font-size:14.5px;background:var(--bg);border-radius:14px;padding:12px 14px}
.aide{display:flex;gap:10px;align-items:center;margin-top:12px;font-size:13.5px;color:var(--muted)}.aide .ic{width:18px;height:18px;color:var(--brand)}
code{font:600 13px/1 ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--bg-2);padding:2px 6px;border-radius:6px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--bg);border-radius:14px;padding:12px 14px;font:12.5px/1.55 ui-monospace,SFMono-Regular,Menlo,monospace;margin:10px 0 0;max-height:420px;overflow:auto}

/* e-mail proposé */
.mail{margin-top:12px;border:1px solid var(--line);border-radius:16px;overflow:hidden}
.mail dl{margin:0;padding:10px 14px;display:grid;grid-template-columns:auto 1fr;gap:3px 12px;font-size:13.5px;background:var(--bg);border-bottom:1px solid var(--line)}
.mail dt{color:var(--faint)}.mail dd{margin:0;font-weight:600;overflow-wrap:anywhere}
.mail .corps{padding:14px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14.5px}

/* listes (journal, erreurs) */
.liste{background:var(--surface);border:1px solid var(--line);border-radius:20px;overflow:hidden}
.liste>details+details{border-top:1px solid var(--line)}
.liste summary{display:flex;gap:12px;align-items:flex-start;padding:14px 16px;cursor:pointer;list-style:none}
.liste summary::-webkit-details-marker{display:none}.liste summary:hover{background:color-mix(in srgb,var(--bg) 60%,transparent)}
.puce{width:34px;height:34px;border-radius:11px;display:grid;place-items:center;flex:none}.puce .ic{width:17px;height:17px}
.ligne{flex:1;min-width:0}.ligne .resume{font-weight:600;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.ligne .pied{margin-top:3px}
.liste summary>.ic{color:var(--faint);width:18px;height:18px;margin-top:8px;transition:transform .15s}.liste details[open] summary>.ic{transform:rotate(180deg)}
.deplie{padding:0 16px 16px 62px}.deplie pre{margin-top:0}
.jour{font-size:13px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--faint);margin:26px 0 10px}
.jour:first-of-type{margin-top:0}
.activite{display:flex;gap:14px;align-items:flex-start;padding:16px 18px}
.liste>.activite+.activite{border-top:1px solid var(--line)}
.liste.aeree .ligne .resume{-webkit-line-clamp:3;font-weight:500}

/* équipe */
.org{display:grid;gap:0}
.niveau{display:flex;justify-content:center;position:relative;padding-bottom:28px}
.niveau::after{content:"";position:absolute;left:50%;bottom:0;height:28px;border-left:2px solid var(--line)}
.niveau .membre{width:min(420px,100%)}
.poles{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));border-top:2px solid var(--line);padding-top:22px}
.pole{display:grid;gap:10px;align-content:start}
.pole h2{font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--faint);margin:0 0 2px}
.membre{display:flex;flex-direction:column;gap:6px;background:var(--surface);border:1px solid var(--line);border-radius:20px;padding:16px 18px;text-decoration:none;color:inherit;transition:border-color .15s,transform .15s}
a.membre:hover{border-color:var(--faint);transform:translateY(-1px)}
.membre .nom{font-weight:800;font-size:16px;letter-spacing:-.01em;display:flex;align-items:center;gap:8px}
.membre .role{color:var(--muted);font-size:14px;line-height:1.45}
.membre .chiffre{display:flex;align-items:center;gap:4px;margin-top:4px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--brand)}
.membre .chiffre small{font-weight:500;color:var(--faint)}.membre .chiffre .ic{width:15px;height:15px;margin-left:auto}
.membre.chef{background:var(--ink);color:var(--on-ink);border-color:var(--ink)}.membre.chef .role{color:var(--on-ink);opacity:.75}
.membre.bientot{background:transparent;border-style:dashed}.membre.bientot .nom,.membre.bientot .role{color:var(--faint)}
.etiquette{align-self:flex-start;font-size:11.5px;font-weight:700;padding:3px 10px;border-radius:999px;background:var(--bg-2);color:var(--faint)}
.retour{display:inline-flex;align-items:center;gap:6px;color:var(--muted);font-weight:600;font-size:14px;text-decoration:none;margin-bottom:14px}
.retour:hover{color:var(--text)}.ic.inverse{transform:rotate(180deg);width:16px;height:16px}
.fiche-poste{display:grid;grid-template-columns:auto 1fr;gap:6px 16px;margin:0;background:var(--surface);border:1px solid var(--line);border-radius:20px;padding:16px 18px}
.fiche-poste dt{color:var(--faint);font-size:13px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;padding-top:2px}
.fiche-poste dd{margin:0;font-weight:600}
.bloc .kpis+.carte,.bloc .kpis+.discret{margin-top:12px}

/* connaissances */
.applis{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(280px,1fr))}
.appli .tete{display:flex;gap:14px;align-items:center;justify-content:flex-start}
.appli .tete svg,.initiale{width:46px;height:46px;border-radius:13px;flex:none}
.initiale{background:var(--brand-soft);color:var(--brand);display:grid;place-items:center;font-weight:800;font-size:19px}
.appli .etat{display:flex;align-items:center;gap:6px;font-size:13px;color:var(--faint);margin-top:2px}
.point{width:8px;height:8px;border-radius:50%;background:var(--faint);flex:none}.point.ok{background:var(--ok)}

/* états vides */
.vide{display:grid;justify-items:center;gap:6px;text-align:center;background:var(--surface);border:1.5px dashed var(--line);border-radius:20px;padding:28px 20px;color:var(--muted)}
.vide b{color:var(--text)}

/* porte d'entrée */
.porte{min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px 16px}
.porte .carte{max-width:420px;width:100%;text-align:center;padding:36px 26px 30px;box-shadow:var(--shadow)}
.porte .logo-grand{display:flex;justify-content:center;color:var(--text);margin-bottom:18px}.porte .logo-grand svg{width:56px;height:56px}
.porte h1{font-size:30px}.porte p{color:var(--muted);margin-top:10px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:52px;width:100%;padding:0 22px;border-radius:999px;font-weight:700;font-size:16px;text-decoration:none;background:var(--brand-bg);color:#fff;border:0;cursor:pointer;margin-top:24px;transition:transform .15s,opacity .15s}
.btn:hover{opacity:.92}.btn:active{transform:scale(.98)}
.etapes{list-style:none;counter-reset:e;padding:0;margin:24px 0 0;display:grid;gap:10px;text-align:left}
.etapes li{counter-increment:e;display:flex;gap:12px;align-items:center;background:var(--bg);border-radius:14px;padding:12px 14px;font-size:14.5px}
.etapes li::before{content:counter(e);width:28px;height:28px;border-radius:50%;background:var(--ink);color:var(--on-ink);display:grid;place-items:center;font-weight:800;font-size:13px;flex:none}
.discret{font-size:13px;color:var(--faint);margin-top:16px}
`;

// ---------------------------------------------------------------- Cadre commun

export type Onglet = "apercu" | "equipe" | "taches" | "propositions" | "journal" | "connaissances";
const ONGLETS: [Onglet, string, string, string][] = [
  ["apercu", "Aperçu", "Aperçu", "/tableau"],
  ["equipe", "Équipe", "Équipe", "/tableau/equipe"],
  ["propositions", "À valider", "À valider", "/tableau/propositions"],
  ["journal", "Activité", "Activité", "/tableau/journal"],
  ["connaissances", "Connaissances", "Savoir", "/tableau/connaissances"],
];

function document(titre: string, corps: Html, enTete = ""): string {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#f7f6f3" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#0c0c0e" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${FAVICON}">${enTete}<title>${echapper(titre)} · Hub Opsvera</title><style>${CSS}</style></head><body>${corps}</body></html>`;
}

async function page(store: Store, titre: string, corps: Html, onglet: Onglet): Promise<string> {
  const aValider = (await store.listerApprobations("en_attente")).length;
  const entete = html`<header class="top"><div class="wrap">
<a class="logo" href="/tableau">${brut(LOGO)}Opsvera <small>Hub</small></a>
<nav class="onglets" aria-label="Sections">${ONGLETS.map(([id, long, court, url]) => html`<a href="${url}"${id === onglet ? brut(' aria-current="page"') : ""}>
<span class="pic">${icone(id === "taches" ? "taches" : id)}</span><span class="long">${long}</span><span class="court">${court}</span>${id === "propositions" && aValider ? html`<span class="compteur" aria-label="${aValider} à valider">${aValider}</span>` : ""}</a>`)}</nav>
<form method="post" action="/deconnexion"><button class="rond" title="Se déconnecter" aria-label="Se déconnecter">${icone("sortie")}</button></form>
</div></header>`;
  return document(titre, html`${entete}<main class="wrap">${corps}
<p class="pied-page">Lecture seule · les validations se font dans Telegram.</p></main>`);
}

const intro = (titre: string, sous: string | Html, surtitre = "Hub Opsvera") =>
  html`<div class="intro"><span class="eyebrow">${surtitre}</span><h1>${titre}</h1><p>${sous}</p></div>`;
const vide = (titre: string, texte = "") => html`<div class="vide"><b>${titre}</b>${texte ? html`<span>${texte}</span>` : ""}</div>`;

// ---------------------------------------------------------------- Pages sans session

export function pageConnexion(jeton: string): string {
  return document("Connexion", html`<main class="porte"><div class="carte">
<span class="logo-grand">${brut(LOGO)}</span>
<span class="eyebrow">Hub Opsvera</span><h1>Ton tableau de bord</h1>
<p>Tout ce que fait ton équipe d'agents, en un coup d'œil.</p>
<form method="post" action="/connexion"><input type="hidden" name="jeton" value="${jeton}">
<button class="btn">Entrer ${icone("fleche")}</button></form>
<p class="discret">Ce lien ne sert qu'une fois et expire 10 minutes après son envoi.</p>
<p class="discret">Tu préfères Safari ? Ouvre d'abord cette page dans Safari (menu du navigateur de Telegram), puis touche « Entrer » là-bas.</p></div></main>`);
}

/** Après « Entrer » : le cookie est posé par cette page, puis on passe au tableau (sans redirection immédiate, plus sûr sur Safari). */
export function pageConnecte(): string {
  return document("Connecté", html`<main class="porte"><div class="carte">
<span class="logo-grand">${brut(LOGO)}</span>
<span class="eyebrow">Hub Opsvera</span><h1>C'est bon, tu es connecté</h1>
<p>Tu restes connecté 30 jours sur ce navigateur.</p>
<a class="btn" href="/tableau">Ouvrir le tableau de bord ${icone("fleche")}</a></div></main>`, '<meta http-equiv="refresh" content="1;url=/tableau">');
}

export function pageNonConnecte(message = "Pour entrer, envoie /tableau au bot Telegram : il te répond avec un lien personnel."): string {
  return document("Connexion", html`<main class="porte"><div class="carte">
<span class="logo-grand">${brut(LOGO)}</span>
<span class="eyebrow">Hub Opsvera</span><h1>Tableau de bord</h1>
<p>${message}</p>
<ol class="etapes"><li>Ouvre ton bot sur Telegram</li><li>Envoie <code>/tableau</code></li><li>Touche le lien reçu, puis « Entrer »</li></ol>
<p class="discret">Une fois entré, tu restes connecté 30 jours sur ce navigateur. Le navigateur intégré de Telegram et Safari
ne partagent pas la connexion : touche « Entrer » dans celui où tu veux rester.</p></div></main>`);
}

/** Désinscription d'un prospect (pages publiques, en vouvoiement). Le bouton évite qu'un antivirus qui ouvre le lien désinscrive à tort. */
export function pageDesinscription(email: string, signature: string): string {
  return document("Désinscription", html`<main class="porte"><div class="carte">
<span class="logo-grand">${brut(LOGO)}</span>
<span class="eyebrow">Opsvera</span><h1>Ne plus recevoir nos messages</h1>
<p>Adresse concernée : ${email}</p>
<form method="post"><input type="hidden" name="e" value="${email}"><input type="hidden" name="s" value="${signature}">
<button class="btn">Me désinscrire</button></form>
<p class="discret">Vous ne recevrez plus aucun message de prospection d'Opsvera.</p></div></main>`);
}

export function pageDesinscrit(ok: boolean): string {
  return document("Désinscription", html`<main class="porte"><div class="carte">
<span class="logo-grand">${brut(LOGO)}</span>
<span class="eyebrow">Opsvera</span><h1>${ok ? "C'est fait" : "Lien invalide"}</h1>
<p>${ok
    ? "Votre adresse est désinscrite : vous ne recevrez plus de message de prospection de notre part."
    : "Ce lien de désinscription n'est pas valide. Répondez simplement « STOP » à notre e-mail, et nous vous retirerons à la main."}</p>
</div></main>`);
}

// ---------------------------------------------------------------- Aperçu

export function histogramme(couts: CoutJour[], aujourdhui: string, nbJours = 14): Html {
  const jours: string[] = [];
  const d = new Date(`${aujourdhui}T12:00:00Z`);
  for (let i = nbJours - 1; i >= 0; i--) jours.push(new Date(d.getTime() - i * 86_400_000).toISOString().slice(0, 10));
  const parJour = new Map<string, number>();
  for (const c of couts) parJour.set(c.jour, (parJour.get(c.jour) ?? 0) + c.cout);
  const max = Math.max(...jours.map((j) => parJour.get(j) ?? 0), 0.01);
  const total = jours.reduce((s, j) => s + (parJour.get(j) ?? 0), 0);
  return html`<div class="carte histo" role="img" aria-label="Dépense IA par jour sur ${nbJours} jours, total ${dollars(total)}">
<div class="echelle"><span>Jour le plus cher : ${dollars(max)}</span><span>Total ${dollars(total)}</span></div>
<div class="barres">${jours.map((j) => {
    const v = parJour.get(j) ?? 0;
    return html`<div class="col${j === aujourdhui ? " auj" : ""}"><i style="height:${((v / max) * 100).toFixed(1)}%"></i><span class="bulle">${majuscule(jourLong(j))} : ${dollars(v)}</span></div>`;
  })}</div>
<div class="axe">${jours.map((j) => html`<span class="${j === aujourdhui ? "auj" : ""}"><small>${jourSemaine(j)} </small>${Number(j.slice(8))}</span>`)}</div>
<details class="chiffres"><summary>Voir les chiffres</summary><table><tr><th>Jour</th><th class="n">Dépense</th></tr>
${[...jours].reverse().map((j) => html`<tr><td>${majuscule(jourLong(j))}</td><td class="n">${dollars(parJour.get(j) ?? 0)}</td></tr>`)}</table></details></div>`;
}

export async function pageApercu(store: Store, budgetJourUsd: number, maintenant = new Date()): Promise<string> {
  const aujourdhui = jourParis(maintenant);
  const couts = await store.coutsParJour(new Date(maintenant.getTime() - 31 * 86_400_000));
  const duJour = couts.filter((c) => c.jour === aujourdhui).reduce((s, c) => s + c.cout, 0);
  const sur30 = couts.reduce((s, c) => s + c.cout, 0);
  const parAgent = new Map<string, number>();
  for (const c of couts) parAgent.set(c.agent, (parAgent.get(c.agent) ?? 0) + c.cout);
  const agents = [...parAgent].sort((a, b) => b[1] - a[1]);
  const maxAgent = Math.max(...agents.map(([, v]) => v), 0.01);
  const enAttente = await store.listerApprobations("en_attente");
  const taches = await store.listerTaches({ limite: 500 });
  const ouvertes = taches.filter((t) => OUVERTES.includes(t.statut));
  const messages = taches.filter((t) => t.source === "formulaire");
  const nouveaux = messages.filter((t) => OUVERTES.includes(t.statut)).length;
  const erreurs = await store.listerJournal({ type: "erreur", limite: 5 });
  const part = budgetJourUsd > 0 ? Math.min(duJour / budgetJourUsd, 1) : 0;

  const aTraiter = enAttente.length
    ? html`<a class="alerte" href="/tableau/propositions"><span class="pastille">${enAttente.length}</span>
<span><b>${enAttente.length > 1 ? `${enAttente.length} propositions attendent ta validation` : "Une proposition attend ta validation"}</b>
<span class="t">Valide ou refuse dans Telegram, avec /attente.</span></span>${icone("fleche")}</a>`
    : html`<div class="calme">${icone("ok")}Rien n'attend ta validation. Tout est à jour.</div>`;

  return page(store, "Aperçu", html`<div class="intro"><span class="eyebrow">${majuscule(jourLong(aujourdhui))}</span><h1>Aperçu</h1>
<p>Ce que fait ton équipe d'agents, mis à jour à ${heure(maintenant)}.</p></div>
${aTraiter}
<div class="kpis">
<div class="kpi"><span class="lib">Dépense IA aujourd'hui</span><b>${dollars(duJour)}</b>
<div class="jauge${part >= 0.8 ? " haut" : ""}"><i style="width:${(part * 100).toFixed(0)}%"></i></div>
<span class="note">${Math.round(part * 100)} % du plafond de ${dollars(budgetJourUsd)}</span></div>
<div class="kpi"><span class="lib">Sur 30 jours</span><b>${dollars(sur30)}</b><span class="note">environ ${dollars(sur30 / 30)} par jour</span></div>
<a class="kpi" href="/tableau/taches"><span class="lib">Tâches ouvertes</span><b>${ouvertes.length}</b><span class="note">Voir les tâches ${icone("fleche")}</span></a>
<a class="kpi" href="/tableau/taches?filtre=toutes&amp;source=formulaire"><span class="lib">Messages du site</span><b>${messages.length}</b><span class="note">${nouveaux ? `${nouveaux} en cours` : "Voir les messages"} ${icone("fleche")}</span></a>
</div>
<section class="bloc"><div class="bloc-tete"><h2>Dépense IA par jour</h2><span>14 derniers jours</span></div>
${histogramme(couts, aujourdhui)}</section>
<section class="bloc"><div class="bloc-tete"><h2>Par agent</h2><a href="/tableau/equipe">Voir l'équipe</a></div>
${agents.length
    ? html`<div class="carte agents">${agents.map(([a, v]) => {
      const poste = POSTES.find((p) => p.journal === a);
      return html`<div class="agent">${poste ? html`<a class="nom" href="/tableau/equipe/${poste.id}">${poste.nom}</a>` : html`<span class="nom">${nomAgent(a)}</span>`}
<span class="piste"><i style="width:${((v / maxAgent) * 100).toFixed(1)}%"></i></span><span class="v">${dollars(v)}</span></div>`;
    })}</div>`
    : vide("Aucune dépense sur cette période.")}</section>
<section class="bloc"><div class="bloc-tete"><h2>Dernières erreurs</h2>${erreurs.length ? html`<a href="/tableau/journal?type=erreur">Tout voir</a>` : ""}</div>
${erreurs.length ? html`<div class="liste">${erreurs.map((l) => ligneJournal(l, maintenant))}</div>` : html`<div class="calme">${icone("ok")}Aucune erreur récente.</div>`}</section>`, "apercu");
}

// ---------------------------------------------------------------- Tâches

function carteTache(t: Tache, maintenant: Date): Html {
  return html`<article class="fiche"><h3><span class="num">#${t.id}</span> ${t.titre}</h3>
<div class="pied">${statut(STATUTS_TACHE[t.statut] ?? t.statut, TON[t.statut])}${tag(nomAgent(t.agent))}${t.source === "formulaire" ? tag("Formulaire du site") : ""}${t.source === "marketing" ? tag("Idée de publication") : ""}${t.source === "facecam" ? tag("Script facecam") : ""}${t.source === "commentaire" ? tag("Réponse à un commentaire") : ""}
<span>Mise à jour ${depuis(t.maj_le, maintenant)}</span></div>
${t.description ? html`<details class="plus"><summary>Voir le détail ${icone("bas")}</summary><div class="texte">${t.description}</div></details>` : ""}</article>`;
}

export async function pageTaches(store: Store, q: URLSearchParams, maintenant = new Date()): Promise<string> {
  const filtre = ["ouvertes", "finies", "toutes"].includes(q.get("filtre") ?? "") ? q.get("filtre")! : "ouvertes";
  const agent = q.get("agent");
  const source = q.get("source");
  const toutes = await store.listerTaches({ limite: 300 });
  const base = toutes.filter((t) => (!agent || t.agent === agent) && (!source || t.source === source));
  const compte = {
    ouvertes: base.filter((t) => OUVERTES.includes(t.statut)).length,
    finies: base.filter((t) => FINIES.includes(t.statut)).length,
    toutes: base.length,
  };
  const taches = filtre === "ouvertes" ? base.filter((t) => OUVERTES.includes(t.statut))
    : filtre === "finies" ? base.filter((t) => FINIES.includes(t.statut)) : base;
  const lien = (f: string, a: string | null, s: string | null) =>
    `/tableau/taches?${new URLSearchParams({ filtre: f, ...(a ? { agent: a } : {}), ...(s ? { source: s } : {}) })}`;
  const actuel = (oui: boolean) => (oui ? brut(' aria-current="true"') : "");

  return page(store, "Tâches", html`${intro("Tâches", "Ce que tes agents ont à faire, font, ou ont fini.")}
<div class="filtres">
<div class="segments">${(["ouvertes", "finies", "toutes"] as const).map((f) =>
    html`<a href="${lien(f, agent, source)}"${actuel(f === filtre)}>${majuscule(f)}<span class="n">${compte[f]}</span></a>`)}</div>
<div class="puces"><span class="lib">Agent</span><a href="${lien(filtre, null, source)}"${actuel(!agent)}>Tous</a>${["directeur", "commercial", "finance", "marketing"].map((a) =>
    html`<a href="${lien(filtre, a, source)}"${actuel(a === agent)}>${nomAgent(a)}</a>`)}
<a href="${lien(filtre, agent, source === "formulaire" ? null : "formulaire")}"${actuel(source === "formulaire")}>Formulaire du site</a>
<a href="${lien(filtre, agent, source === "facecam" ? null : "facecam")}"${actuel(source === "facecam")}>Scripts facecam</a></div>
</div>
${taches.length ? html`<div class="pile">${taches.map((t) => carteTache(t, maintenant))}</div>`
    : vide(filtre === "ouvertes" ? "Aucune tâche en cours." : "Aucune tâche ici.", filtre === "ouvertes" ? "Demande quelque chose au Directeur sur Telegram." : "")}`, "equipe");
}

// ---------------------------------------------------------------- Propositions

function carteProposition(a: Approbation, maintenant: Date): Html {
  const c = a.contenu as Record<string, string>;
  const res = a.resultat as { erreur?: string } | null;
  const mail = a.type_action === "envoyer_email" || a.type_action === "envoyer_prospection";
  const attente = a.statut === "en_attente";
  const contenu = mail
    ? html`<div class="mail"><dl><dt>À</dt><dd>${c.destinataire}</dd><dt>Objet</dt><dd>${c.sujet}</dd></dl><div class="corps">${c.texte}</div></div>`
    : html`<pre>${JSON.stringify(a.contenu, null, 2)}</pre>`;
  return html`<article class="fiche${attente ? " urgent" : ""}">
<h3><span class="num">#${a.id}</span> ${a.type_action === "envoyer_prospection" ? `Prospection · ${c.entreprise} (${c.metier}, ${c.commune})` : mail ? `E-mail à ${c.destinataire}` : a.type_action}</h3>
<div class="pied">${statut(STATUTS_APPRO[a.statut] ?? a.statut, TON[a.statut])}${tag(nomAgent(a.agent))}<span>Proposée ${depuis(a.cree_le, maintenant)}</span>
${a.decide_le ? html`<span>· décidée ${depuis(a.decide_le, maintenant)}</span>` : ""}${a.tache_id ? html`<span>· tâche #${a.tache_id}</span>` : ""}</div>
${a.motif ? html`<p class="motif">${a.motif}</p>` : ""}
${res?.erreur ? html`<p class="motif">${statut("Erreur", "ko")} ${res.erreur}</p>` : ""}
${attente ? html`${contenu}<p class="aide">${icone("telegram")}<span>Pour valider ou refuser, envoie <code>/attente</code> au bot.</span></p>`
    : html`<details class="plus"><summary>${mail ? "Voir l'e-mail" : "Voir le contenu"} ${icone("bas")}</summary>${contenu}</details>`}</article>`;
}

export async function pagePropositions(store: Store, maintenant = new Date()): Promise<string> {
  const toutes = await store.dernieresApprobations(200);
  const enAttente = toutes.filter((a) => a.statut === "en_attente");
  const autres = toutes.filter((a) => a.statut !== "en_attente");
  return page(store, "Propositions", html`${intro("Propositions", "Ce que tes agents veulent faire en ton nom. Rien ne part sans ton accord.")}
<section><div class="bloc-tete"><h2>À valider</h2><span>${pluriel(enAttente.length, "proposition", "propositions")}</span></div>
${enAttente.length ? html`<div class="pile">${enAttente.map((a) => carteProposition(a, maintenant))}</div>` : html`<div class="calme">${icone("ok")}Rien n'attend ta décision.</div>`}</section>
<section class="bloc"><div class="bloc-tete"><h2>Historique</h2><span>${pluriel(autres.length, "décision", "décisions")}</span></div>
${autres.length ? html`<div class="pile">${autres.map((a) => carteProposition(a, maintenant))}</div>` : vide("Aucune proposition décidée pour l'instant.")}</section>`, "propositions");
}

// ---------------------------------------------------------------- Équipe

const JOUR_MS = 86_400_000;

/** Les données utiles aux pages de l'équipe, lues une fois. */
async function donneesEquipe(store: Store, maintenant: Date) {
  return {
    couts: await store.coutsParJour(new Date(maintenant.getTime() - 31 * JOUR_MS)),
    taches: await store.listerTaches({ limite: 2000 }),
    approbations: await store.dernieresApprobations(1000),
    prospects: await store.listerProspects(5000),
  };
}
type DonneesEquipe = Awaited<ReturnType<typeof donneesEquipe>>;

const tachesDuPoste = (p: Poste, d: DonneesEquipe) =>
  p.id === "directeur" ? d.taches.filter((t) => t.agent === "directeur" && t.source === "directeur")
    : d.taches.filter((t) => p.sources?.includes(t.source));
const propositionsDuPoste = (p: Poste, d: DonneesEquipe) => d.approbations.filter((a) => p.actions?.includes(a.type_action));
const coutPoste = (p: Poste, d: DonneesEquipe, jours: number, maintenant: Date) => {
  const depuisJour = jourParis(new Date(maintenant.getTime() - (jours - 1) * JOUR_MS));
  return d.couts.filter((c) => c.agent === p.journal && c.jour >= depuisJour).reduce((s, c) => s + c.cout, 0);
};

/** Vues totales des vidéos publiées (dernier résultat noté pour chaque tâche). */
function vuesTotales(taches: Tache[]): number {
  let total = 0;
  for (const t of taches) {
    const dernier = t.description.split("\n").filter((l) => l.startsWith("Résultat (")).at(-1);
    const m = dernier && /([\d\s\u202f\u00a0]+) vues/.exec(dernier);
    if (m) total += Number(m[1].replace(/\D/g, ""));
  }
  return total;
}

type Resultat = [libelle: string, valeur: string, note?: string];

/** Ce que le poste a produit sur 30 jours : ce qu'il « rapporte », en chiffres qu'on sait mesurer. */
function resultatsPoste(p: Poste, d: DonneesEquipe, lignes: LigneJournal[], maintenant: Date): Resultat[] {
  const depuis30 = maintenant.getTime() - 30 * JOUR_MS;
  const recent = (x: Date | string) => new Date(x).getTime() >= depuis30;
  const taches = tachesDuPoste(p, d).filter((t) => recent(t.cree_le));
  const props = propositionsDuPoste(p, d).filter((a) => recent(a.cree_le));
  const envoyes = props.filter((a) => a.statut === "executee").length;
  const executions = lignes.filter((l) => l.type === "demande" && recent(l.cree_le)).length;
  const publiees = taches.filter((t) => t.statut === "terminee").length;
  const n = (x: number) => x.toLocaleString("fr-FR");
  switch (p.id) {
    case "directeur":
      return [["Demandes traitées", n(executions)], ["Tâches créées", n(taches.length)]];
    case "commercial":
      return [["Messages reçus", n(taches.length)], ["Réponses envoyées", n(envoyes)], ["En attente de toi", n(props.filter((a) => a.statut === "en_attente").length)]];
    case "prospection": {
      const cout = coutPoste(p, d, 30, maintenant);
      return [
        ["Entreprises étudiées", n(d.prospects.filter((x) => recent(x.cree_le)).length)],
        ["E-mails préparés", n(props.length)],
        ["E-mails envoyés", n(envoyes)],
        ["Coût par e-mail envoyé", envoyes ? dollars(cout / envoyes) : "—"],
      ];
    }
    case "scripts":
    case "commentaires":
      return [
        [p.id === "scripts" ? "Scripts proposés" : "Réponses vidéo proposées", n(taches.length)],
        ["Publiées", n(publiees)],
        ["Vues notées", n(vuesTotales(taches)), "celles que tu donnes au bot"],
      ];
    case "marketing":
      return [["Idées proposées", n(taches.length)], ["Publiées", n(publiees)]];
    case "rapporteur":
      return [
        ["Affaires rapportées", n(taches.length)],
        ["Retenues", n(taches.filter((t) => t.statut === "en_cours" || t.statut === "terminee").length)],
        ["Écartées", n(taches.filter((t) => t.statut === "annulee").length)],
      ];
    case "pub": {
      const lancees = taches.filter((t) => t.statut === "terminee");
      const depense = lancees.reduce((s, t) => s + Number(/Résultat[^\n]*?([\d\s\u202f.,]+)\s*€ dépensés/.exec(t.description)?.[1].replace(/[\s\u202f]/g, "").replace(",", ".") ?? 0), 0);
      return [["Pubs proposées", n(taches.length)], ["Lancées", n(lancees.length)], ["Dépensé en pub", `${depense.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} €`, "ce que tu as noté"]];
    }
    case "seo":
      return [["Actions proposées", n(taches.length)], ["Faites", n(publiees)], ["Écartées", n(taches.filter((t) => t.statut === "annulee").length)]];
    case "finance":
      return [["Briefs préparés", n(executions)]];
    case "veille":
      return [["Relectures du code", n(executions)]];
    default:
      return [];
  }
}

const NOTE_ARGENT: Record<string, string> = {
  commercial: "Les ventes ne sont pas encore reliées à un agent : l'argent encaissé est dans le brief du matin et le bilan du vendredi.",
  prospection: "Quand un artisan répond ou s'abonne, dis-le au Directeur : il le note. Les ventes ne sont pas encore reliées automatiquement.",
  rapporteur: "Une affaire rapporte quand tu la fais : dis au Directeur « je retiens #12 » puis « faite #12 », et ce qu'elle a donné.",
  pub: "Dis au Directeur ce qu'une pub a donné (« pub #12 : 8 €, 6 000 vues, 3 achats ») : l'agent refait ce qui rapporte.",
  seo: "L'effet sur Google se voit en semaines. Pour mesurer les visites venues de Google, il faudra relier la Search Console (plus tard).",
  scripts: "Note tes vues au bot (« publiée #12, 3 400 vues ») : c'est ce qui mesure ce que rapporte cet agent.",
  commentaires: "Note tes vues au bot (« publiée #12, 3 400 vues ») : c'est ce qui mesure ce que rapporte cet agent.",
};

function carteMembre(p: Poste, d: DonneesEquipe, maintenant: Date): Html {
  if (p.bientot) {
    return html`<div class="membre bientot"><span class="nom">${p.nom}</span><span class="role">${p.role}</span><span class="etiquette">Bientôt</span></div>`;
  }
  const cout = coutPoste(p, d, 30, maintenant);
  const attente = propositionsDuPoste(p, d).filter((a) => a.statut === "en_attente").length;
  return html`<a class="membre" href="/tableau/equipe/${p.id}"><span class="nom">${p.nom}${attente ? html` <span class="compteur">${attente}</span>` : ""}</span>
<span class="role">${p.role}</span><span class="chiffre">${dollars(cout)} <small>sur 30 jours</small>${icone("fleche")}</span></a>`;
}

export async function pageEquipe(store: Store, maintenant = new Date()): Promise<string> {
  const d = await donneesEquipe(store, maintenant);
  const total = POSTES.reduce((s, p) => s + coutPoste(p, d, 30, maintenant), 0);
  const actifs = POSTES.filter((p) => !p.bientot).length;
  const directeur = POSTES.find((p) => p.id === "directeur")!;
  return page(store, "Équipe", html`${intro("Ton équipe", `${actifs} agents au travail, ${dollars(total)} sur les 30 derniers jours. Touche un agent pour voir ce qu'il fait, a fait, coûte et rapporte.`, "Organigramme")}
<div class="org">
<div class="niveau"><div class="membre chef"><span class="nom">Toi · Adiel</span><span class="role">Fondateur. Tu décides, tu valides : rien ne part sans ton accord.</span></div></div>
<div class="niveau">${carteMembre(directeur, d, maintenant)}</div>
<div class="poles">${POLES.filter((pole) => pole !== "Direction" || POSTES.some((p) => p.pole === pole && p.id !== "directeur")).map((pole) => html`<section class="pole"><h2>${pole}</h2>
${POSTES.filter((p) => p.pole === pole && p.id !== "directeur").map((p) => carteMembre(p, d, maintenant))}</section>`)}</div>
</div>`, "equipe");
}

const HORAIRES_DEFAUT: Record<string, string> = {
  directeur: "À chaque message sur Telegram, et le vendredi à 17 h pour le bilan",
  commercial: "À chaque message du formulaire du site",
  prospection: "Le vendredi à 17 h, ou avec /prospection",
  seo: "Le mercredi à 11 h, ou avec /seo",
  rapporteur: "Le samedi à 10 h, ou avec /affaires",
  pub: "Le dimanche à 11 h, ou avec /pub",
  scripts: "Chaque jour à 9 h, ou avec /scripts",
  commentaires: "Quand tu envoies un commentaire (/commentaire ou capture d'écran)",
  marketing: "À la demande seulement, avec /idees",
  finance: "Chaque jour à 8 h, ou avec /brief",
  veille: "Chaque nuit à 4 h, ou avec /actualiser",
};

export async function pageAgent(store: Store, id: string, horaires: Record<string, string> = {}, maintenant = new Date()): Promise<string | null> {
  const p = POSTES.find((x) => x.id === id && !x.bientot);
  if (!p) return null;
  const d = await donneesEquipe(store, maintenant);
  const lignes = await store.listerJournal({ agent: p.journal, limite: 500 });
  const c7 = coutPoste(p, d, 7, maintenant);
  const c30 = coutPoste(p, d, 30, maintenant);
  const modele = lignes.find((l) => l.type === "appel_ia");
  const enCours = tachesDuPoste(p, d).filter((t) => OUVERTES.includes(t.statut));
  const attente = propositionsDuPoste(p, d).filter((a) => a.statut === "en_attente");
  const faits = lignes.filter((l) => l.type !== "appel_ia").slice(0, 25);
  const resultats = resultatsPoste(p, d, lignes, maintenant);

  return page(store, p.nom, html`<a class="retour" href="/tableau/equipe">${icone("fleche", "ic inverse")}L'équipe</a>
${intro(p.nom, p.role, `Pôle ${p.pole}`)}
<dl class="fiche-poste"><dt>Quand</dt><dd>${horaires[p.id] ?? HORAIRES_DEFAUT[p.id] ?? "—"}</dd>
<dt>Cerveau</dt><dd>${modele ? nomModele((modele.contenu as Record<string, unknown>).modele) : "Pas encore utilisé"}</dd></dl>
<section class="bloc"><div class="bloc-tete"><h2>Ce qu'il coûte</h2><span>Dépense IA</span></div>
<div class="kpis"><div class="kpi"><span class="lib">7 derniers jours</span><b>${dollars(c7)}</b></div>
<div class="kpi"><span class="lib">30 derniers jours</span><b>${dollars(c30)}</b><span class="note">environ ${dollars(c30 / 30)} par jour</span></div></div>
${histogramme(d.couts.filter((c) => c.agent === p.journal), jourParis(maintenant))}</section>
${resultats.length ? html`<section class="bloc"><div class="bloc-tete"><h2>Ce qu'il rapporte</h2><span>30 derniers jours</span></div>
<div class="kpis">${resultats.map(([lib, v, note]) => html`<div class="kpi"><span class="lib">${lib}</span><b>${v}</b>${note ? html`<span class="note">${note}</span>` : ""}</div>`)}</div>
${NOTE_ARGENT[p.id] ? html`<p class="discret">${NOTE_ARGENT[p.id]}</p>` : ""}</section>` : ""}
<section class="bloc"><div class="bloc-tete"><h2>Ce qu'il fait en ce moment</h2>${p.sources || p.id === "directeur" ? html`<a href="/tableau/taches?filtre=toutes${p.id === "directeur" ? "&agent=directeur" : `&source=${p.sources![0]}`}">Toutes ses tâches</a>` : ""}</div>
${attente.length ? html`<a class="alerte" href="/tableau/propositions"><span class="pastille">${attente.length}</span><span><b>${attente.length > 1 ? `${attente.length} propositions attendent ta validation` : "Une proposition attend ta validation"}</b><span class="t">Valide ou refuse dans Telegram, avec /attente.</span></span>${icone("fleche")}</a>` : ""}
${enCours.length ? html`<div class="pile">${enCours.slice(0, 10).map((t) => carteTache(t, maintenant))}</div>`
    : attente.length ? "" : html`<div class="calme">${icone("ok")}Rien en cours.</div>`}</section>
<section class="bloc"><div class="bloc-tete"><h2>Ce qu'il a fait</h2><a href="/tableau/journal?agent=${p.journal}">Toute son activité</a></div>
${faits.length ? html`<div class="liste aeree">${faits.map((l) => ligneActivite(l, maintenant, false))}</div>` : vide("Rien pour l'instant.")}</section>`, "equipe");
}

// ---------------------------------------------------------------- Journal

const OUTILS: Record<string, string> = {
  proposer_email: "Brouillon d'e-mail préparé", mettre_a_jour_tache: "Tâche mise à jour",
  proposer_publication: "Idée de publication proposée", encaissements: "Lecture Stripe : encaissements",
  abonnements: "Lecture Stripe : abonnements", factures_impayees: "Lecture Stripe : factures impayées",
  proposer_script: "Script facecam écrit", proposer_reponse: "Réponse à un commentaire préparée", noter_video: "Résultat de vidéo noté",
  proposer_prospect: "E-mail de prospection préparé", ecarter_prospect: "Entreprise écartée", creer_tache: "Tâche créée",
  lister_taches: "Tâches relues", enregistrer_connaissance: "Note enregistrée", enregistrer_fiche: "Fiche d'appli mise à jour",
};

function nomModele(m: unknown): string {
  const r = /claude-([a-z]+)-(\d+)-(\d+)/.exec(String(m ?? ""));
  return r ? `${majuscule(r[1]!)} ${r[2]}.${r[3]}` : String(m ?? "IA");
}

/** Une phrase lisible pour chaque ligne du journal. */
export function resume(l: LigneJournal): string {
  const c = (l.contenu ?? {}) as Record<string, any>;
  switch (l.type) {
    case "appel_ia":
      return `Réflexion de l'IA (${nomModele(c.modele)})`;
    case "demande":
      return String(c.entree ?? "").split("\n").find((x) => x.trim() && !x.startsWith("Nous sommes"))?.slice(0, 200) ?? "Demande";
    case "erreur":
      if (c.raison === "budget_depasse") return `Plafond du jour atteint (${dollars(Number(c.depense ?? 0))} sur ${dollars(Number(c.budget ?? 0))})`;
      if (c.raison === "tours_depasses") return `Trop d'étapes pour une seule demande (limite ${c.max})`;
      if (c.appli) return `${c.appli} : ${String(c.erreur ?? "")}`.slice(0, 200);
      if (c.tache) return `Tâche « ${c.tache} » : ${String(c.erreur ?? "")}`.slice(0, 200);
      return String(c.erreur ?? c.raison ?? JSON.stringify(c)).slice(0, 200);
    case "outil":
      return `${OUTILS[c.outil] ?? `Outil ${c.outil ?? ""}`}${c.erreur ? " (échec)" : ""}`;
    case "approbation":
      if (l.agent === "adiel") return `Tu as ${c.decision === "validee" ? "validé" : "refusé"} la proposition #${c.id}`;
      return `Proposition #${c.id} envoyée pour validation`;
    case "execution":
      return `Proposition #${c.approbation} exécutée`;
    case "info":
      if (c.appli && c.nouvelle) return `Fiche ${c.appli} mise à jour d'après le code`;
      if (c.nettoyage) return "Nettoyage de nuit des anciennes données";
      if (c.proprietaire_enregistree) return "Bot lié à ton compte Telegram";
      if (c.refuse) return "Message ignoré : compte Telegram inconnu";
      return JSON.stringify(c).slice(0, 160);
    default:
      return JSON.stringify(c).slice(0, 160);
  }
}

const ICONE_TYPE: Record<string, NomIcone> = {
  demande: "demande", appel_ia: "appel_ia", outil: "outil", approbation: "approbation", execution: "execution", erreur: "erreur", info: "info",
};

/** Une ligne d'activité, lisible d'un coup d'œil. Le détail technique ne s'affiche qu'en mode « détails ». */
function ligneActivite(l: LigneJournal, maintenant: Date, avecAgent = true): Html {
  return html`<div class="activite"><span class="puce ${TON[l.type] ?? "neutre"}">${icone(ICONE_TYPE[l.type] ?? "info")}</span>
<span class="ligne"><span class="resume">${resume(l)}</span><span class="pied">${avecAgent ? tag(nomAgent(l.agent)) : ""}<span>${heure(l.cree_le)}</span>
${!avecAgent ? html`<span>· ${depuis(l.cree_le, maintenant)}</span>` : ""}${l.cout_usd > 0 ? html`<span>· ${dollars(l.cout_usd)}</span>` : ""}</span></span></div>`;
}

function ligneJournal(l: LigneJournal, maintenant: Date): Html {
  return html`<details><summary><span class="puce ${TON[l.type] ?? "neutre"}">${icone(ICONE_TYPE[l.type] ?? "info")}</span>
<span class="ligne"><span class="resume">${resume(l)}</span><span class="pied">${tag(nomAgent(l.agent))}<span>${depuis(l.cree_le, maintenant)}</span>
${l.cout_usd > 0 ? html`<span>· ${dollars(l.cout_usd)}</span>` : ""}${l.tache_id ? html`<span>· tâche #${l.tache_id}</span>` : ""}</span></span>${icone("bas")}</summary>
<div class="deplie"><pre>${JSON.stringify(l.contenu, null, 2).slice(0, 8000)}</pre></div></details>`;
}

export async function pageJournal(store: Store, q: URLSearchParams, maintenant = new Date()): Promise<string> {
  const agent = q.get("agent") ?? undefined;
  const type = (q.get("type") ?? undefined) as LigneJournal["type"] | undefined;
  // Par défaut, on cache les appels à l'IA (le coût reste visible dans l'équipe) : seulement ce qui s'est passé.
  const details = q.get("details") === "1" || type === "appel_ia";
  const lignes = (await store.listerJournal({ agent, type, limite: details ? 150 : 400 }))
    .filter((l) => details || l.type !== "appel_ia").slice(0, 150);
  const lien = (a?: string, t?: string, det = details) =>
    `/tableau/journal?${new URLSearchParams({ ...(a ? { agent: a } : {}), ...(t ? { type: t } : {}), ...(det ? { details: "1" } : {}) })}`;
  const actuel = (oui: boolean) => (oui ? brut(' aria-current="true"') : "");
  const parJour: [string, LigneJournal[]][] = [];
  for (const l of [...lignes].sort((a, b) => new Date(b.cree_le).getTime() - new Date(a.cree_le).getTime())) {
    const j = jourParis(new Date(l.cree_le));
    if (parJour.at(-1)?.[0] !== j) parJour.push([j, []]);
    parJour.at(-1)![1].push(l);
  }
  const titreJour = (j: string) =>
    j === jourParis(maintenant) ? "Aujourd'hui" : j === jourParis(new Date(maintenant.getTime() - 86_400_000)) ? "Hier" : majuscule(jourLong(j));

  const postes = [...POSTES.filter((p) => !p.bientot).map((p) => p.journal), "adiel"];
  return page(store, "Activité", html`${intro("Activité", "Ce qui s'est passé, jour par jour. Pour un agent en particulier, passe par l'Équipe.")}
<div class="filtres">
<div class="puces"><span class="lib">Qui</span><a href="${lien(undefined, type)}"${actuel(!agent)}>Tout le monde</a>${postes.map((a) =>
    html`<a href="${lien(a, type)}"${actuel(a === agent)}>${nomAgent(a)}</a>`)}</div>
<div class="puces"><a href="${lien(agent, type === "erreur" ? undefined : "erreur")}"${actuel(type === "erreur")}>Seulement les erreurs</a>
<a href="${lien(agent, type === "appel_ia" ? undefined : type, !details)}"${actuel(details)}>Détails techniques</a></div>
</div>
${parJour.length ? parJour.map(([j, ls]) => html`<h2 class="jour">${titreJour(j)}</h2><div class="liste aeree">${ls.map((l) => details ? ligneJournal(l, maintenant) : ligneActivite(l, maintenant))}</div>`)
    : vide("Rien ici pour l'instant.")}
<p class="pied-page">Les 150 derniers événements. Tout est effacé au bout de 3 ans.</p>`, "journal");
}

// ---------------------------------------------------------------- Connaissances

export async function pageConnaissances(store: Store, maintenant = new Date()): Promise<string> {
  const fiches: Html[] = [];
  for (const a of APPLIS_SUIVIES) {
    const f = await store.getParametre<FicheEnregistree>(cleFiche(a));
    const logo = LOGOS_APPLIS[a] ? brut(LOGOS_APPLIS[a]) : html`<span class="initiale">${a.charAt(0)}</span>`;
    fiches.push(html`<article class="fiche appli"><div class="tete">${logo}<div><h3>${a}</h3>
<span class="etat"><span class="point${f ? " ok" : ""}"></span>${f ? `Relue dans le code ${depuis(f.maj_le, maintenant)}` : "Fiche de départ"}</span></div></div>
<details class="plus"><summary>Lire la fiche ${icone("bas")}</summary><div class="texte">${f?.texte ?? FICHES_INITIALES[a]}</div></details></article>`);
  }
  const notes = await store.listerConnaissances();
  return page(store, "Connaissances", html`${intro("Connaissances", html`Ce que savent tes agents. Les fiches sont relues dans le code chaque nuit (<code>/actualiser</code> pour le faire tout de suite).`)}
<section><div class="bloc-tete"><h2>Les applis</h2><span>${pluriel(APPLIS_SUIVIES.length, "fiche", "fiches")}</span></div>
<div class="applis">${fiches}</div></section>
<section class="bloc"><div class="bloc-tete"><h2>Tes notes</h2><span>Elles passent toujours avant les fiches</span></div>
${notes.length ? html`<div class="pile">${notes.map((n) => html`<article class="fiche"><h3>${n.sujet}</h3>
<div class="pied"><span>Mise à jour ${depuis(n.maj_le, maintenant)}</span></div><div class="texte">${n.contenu}</div></article>`)}</div>`
    : vide("Aucune note pour l'instant.", "Dis au Directeur ce qu'il doit retenir : il l'enregistre ici.")}</section>`, "connaissances");
}
