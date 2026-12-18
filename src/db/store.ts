// Accès aux données. Deux implémentations du même contrat : PostgreSQL (production) et mémoire (tests).
import pg from "pg";
import { SCHEMA } from "./schema.js";

export const AGENTS = ["directeur", "finance", "commercial", "marketing"] as const;
export type NomAgent = (typeof AGENTS)[number];

export const STATUTS_TACHE = ["a_faire", "en_cours", "en_attente_validation", "terminee", "en_echec", "annulee"] as const;
export type StatutTache = (typeof STATUTS_TACHE)[number];

export type StatutApprobation = "en_attente" | "validee" | "refusee" | "executee" | "echec";
export type TypeJournal = "demande" | "appel_ia" | "outil" | "approbation" | "execution" | "erreur" | "info";

export interface Tache {
  id: number;
  titre: string;
  description: string;
  agent: NomAgent;
  statut: StatutTache;
  source: string;
  cree_le: Date;
  maj_le: Date;
}

export interface Approbation {
  id: number;
  tache_id: number | null;
  agent: NomAgent;
  type_action: string;
  contenu: Record<string, unknown>;
  motif: string;
  statut: StatutApprobation;
  resultat: unknown;
  cree_le: Date;
  decide_le: Date | null;
}

export interface EntreeJournal {
  tache_id?: number | null;
  agent: string;
  type: TypeJournal;
  contenu?: unknown;
  cout_usd?: number;
}

export interface LigneJournal {
  id: number;
  tache_id: number | null;
  agent: string;
  type: TypeJournal;
  contenu: unknown;
  cout_usd: number;
  cree_le: Date;
}

export interface CoutJour {
  /** AAAA-MM-JJ, heure de Paris. */
  jour: string;
  agent: string;
  cout: number;
}

export interface Echange {
  role: "adiel" | "directeur";
  texte: string;
  cree_le: Date;
}

export interface Connaissance {
  sujet: string;
  contenu: string;
  maj_le: Date;
}

export type StatutProspect = "propose" | "sans_email" | "envoye";

export interface Prospect {
  siren: string;
  nom: string;
  email: string | null;
  statut: StatutProspect;
  approbation_id: number | null;
  details: Record<string, unknown>;
  cree_le: Date;
  maj_le: Date;
}

export interface Store {
  initialiser(): Promise<void>;
  fermer(): Promise<void>;

  creerTache(t: { titre: string; description?: string; agent?: NomAgent; source?: string }): Promise<Tache>;
  majTache(id: number, maj: { statut?: StatutTache; description?: string }): Promise<Tache | null>;
  getTache(id: number): Promise<Tache | null>;
  listerTaches(filtre?: { statut?: StatutTache; limite?: number }): Promise<Tache[]>;

  journaliser(e: EntreeJournal): Promise<void>;
  /** Somme des coûts IA depuis minuit, heure de Paris. */
  coutDuJour(): Promise<number>;

  creerApprobation(a: {
    tache_id?: number | null;
    agent: NomAgent;
    type_action: string;
    contenu: Record<string, unknown>;
    motif?: string;
  }): Promise<Approbation>;
  getApprobation(id: number): Promise<Approbation | null>;
  listerApprobations(statut: StatutApprobation): Promise<Approbation[]>;
  /** Passe une approbation de « en_attente » à « validee » ou « refusee ». Renvoie null si elle n'était plus en attente. */
  decider(id: number, decision: "validee" | "refusee"): Promise<Approbation | null>;
  /** Passe une approbation de « validee » à « executee » ou « echec ». Renvoie null si elle n'était pas validée. */
  terminerExecution(id: number, statut: "executee" | "echec", resultat: unknown): Promise<Approbation | null>;

  ajouterEchange(role: Echange["role"], texte: string): Promise<void>;
  derniersEchanges(n: number): Promise<Echange[]>;

  /** Crée ou remplace la connaissance d'un sujet ; un contenu vide la supprime. */
  enregistrerConnaissance(sujet: string, contenu: string): Promise<void>;
  listerConnaissances(): Promise<Connaissance[]>;

  getParametre<T>(cle: string): Promise<T | null>;
  setParametre(cle: string, valeur: unknown): Promise<void>;

  /** Lignes du journal, les plus récentes d'abord. */
  listerJournal(filtre?: { agent?: string; type?: TypeJournal; limite?: number }): Promise<LigneJournal[]>;
  /** Dépense IA par jour (heure de Paris) et par agent, depuis `depuis`. */
  coutsParJour(depuis: Date): Promise<CoutJour[]>;
  /** Toutes les propositions, les plus récentes d'abord. */
  dernieresApprobations(limite: number): Promise<Approbation[]>;
  supprimerParametre(cle: string): Promise<void>;
  /** Supprime les paramètres dont la clé commence par `prefixe` et dont `valeur.expire` (ms) est passé. Renvoie leur nombre. */
  supprimerParametresExpires(prefixe: string, maintenant: number): Promise<number>;

  /**
   * Efface ce qui est plus ancien que `avant` : journal, échanges, tâches sans activité depuis,
   * propositions déjà décidées. Les notes (connaissances) et les propositions en attente sont gardées.
   */
  purger(avant: Date): Promise<Purge>;

  /** Crée ou met à jour un prospect (une entreprise, par son SIREN). */
  enregistrerProspect(p: {
    siren: string; nom: string; email?: string | null; statut: StatutProspect; approbation_id?: number | null; details?: Record<string, unknown>;
  }): Promise<void>;
  /** Les prospects, les plus récents d'abord. */
  listerProspects(limite?: number): Promise<Prospect[]>;
  /** Parmi ces SIREN, ceux déjà étudiés. */
  sirensConnus(sirens: string[]): Promise<Set<string>>;
  /** Note qu'une adresse ne veut plus être contactée (sans effet si elle l'est déjà). */
  ajouterOpposition(email: string): Promise<void>;
  estOppose(email: string): Promise<boolean>;
}

export interface Purge {
  taches: number;
  journal: number;
  approbations: number;
  echanges: number;
  prospects: number;
}

/** Date du jour à Paris, au format AAAA-MM-JJ. */
export function jourParis(d: Date): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(d);
}

// ---------------------------------------------------------------- PostgreSQL

export class PgStore implements Store {
  private pool: pg.Pool;

  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url, max: 5 });
  }

  async initialiser() {
    await this.pool.query(SCHEMA);
  }

  async fermer() {
    await this.pool.end();
  }

  private async un<T>(sql: string, params: unknown[] = []): Promise<T | null> {
    const r = await this.pool.query(sql, params);
    return (r.rows[0] as T) ?? null;
  }

  private async tous<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pool.query(sql, params)).rows as T[];
  }

  async creerTache(t: { titre: string; description?: string; agent?: NomAgent; source?: string }) {
    return (await this.un<Tache>(
      `INSERT INTO taches (titre, description, agent, source) VALUES ($1, $2, $3, $4) RETURNING *`,
      [t.titre, t.description ?? "", t.agent ?? "directeur", t.source ?? "directeur"],
    ))!;
  }

  async getTache(id: number) {
    return this.un<Tache>(`SELECT * FROM taches WHERE id = $1`, [id]);
  }

  async majTache(id: number, maj: { statut?: StatutTache; description?: string }) {
    return this.un<Tache>(
      `UPDATE taches SET statut = COALESCE($2, statut), description = COALESCE($3, description), maj_le = now()
       WHERE id = $1 RETURNING *`,
      [id, maj.statut ?? null, maj.description ?? null],
    );
  }

  async listerTaches(filtre: { statut?: StatutTache; limite?: number } = {}) {
    return this.tous<Tache>(
      `SELECT * FROM taches WHERE ($1::text IS NULL OR statut = $1) ORDER BY id DESC LIMIT $2`,
      [filtre.statut ?? null, filtre.limite ?? 50],
    );
  }

  async journaliser(e: EntreeJournal) {
    await this.pool.query(
      `INSERT INTO journal (tache_id, agent, type, contenu, cout_usd) VALUES ($1, $2, $3, $4, $5)`,
      [e.tache_id ?? null, e.agent, e.type, JSON.stringify(e.contenu ?? {}), e.cout_usd ?? 0],
    );
  }

  async coutDuJour() {
    const r = await this.un<{ total: string }>(
      `SELECT COALESCE(SUM(cout_usd), 0) AS total FROM journal
       WHERE cree_le >= (date_trunc('day', now() AT TIME ZONE 'Europe/Paris') AT TIME ZONE 'Europe/Paris')`,
    );
    return Number(r?.total ?? 0);
  }

  async creerApprobation(a: {
    tache_id?: number | null;
    agent: NomAgent;
    type_action: string;
    contenu: Record<string, unknown>;
    motif?: string;
  }) {
    return (await this.un<Approbation>(
      `INSERT INTO approbations (tache_id, agent, type_action, contenu, motif) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [a.tache_id ?? null, a.agent, a.type_action, JSON.stringify(a.contenu), a.motif ?? ""],
    ))!;
  }

  async getApprobation(id: number) {
    return this.un<Approbation>(`SELECT * FROM approbations WHERE id = $1`, [id]);
  }

  async listerApprobations(statut: StatutApprobation) {
    return this.tous<Approbation>(`SELECT * FROM approbations WHERE statut = $1 ORDER BY id`, [statut]);
  }

  async decider(id: number, decision: "validee" | "refusee") {
    return this.un<Approbation>(
      `UPDATE approbations SET statut = $2, decide_le = now() WHERE id = $1 AND statut = 'en_attente' RETURNING *`,
      [id, decision],
    );
  }

  async terminerExecution(id: number, statut: "executee" | "echec", resultat: unknown) {
    return this.un<Approbation>(
      `UPDATE approbations SET statut = $2, resultat = $3 WHERE id = $1 AND statut = 'validee' RETURNING *`,
      [id, statut, JSON.stringify(resultat ?? null)],
    );
  }

  async ajouterEchange(role: Echange["role"], texte: string) {
    await this.pool.query(`INSERT INTO echanges (role, texte) VALUES ($1, $2)`, [role, texte]);
  }

  async derniersEchanges(n: number) {
    const lignes = await this.tous<Echange>(
      `SELECT role, texte, cree_le FROM echanges ORDER BY id DESC LIMIT $1`,
      [n],
    );
    return lignes.reverse();
  }

  async enregistrerConnaissance(sujet: string, contenu: string) {
    if (!contenu.trim()) {
      await this.pool.query(`DELETE FROM connaissances WHERE sujet = $1`, [sujet]);
      return;
    }
    await this.pool.query(
      `INSERT INTO connaissances (sujet, contenu) VALUES ($1, $2)
       ON CONFLICT (sujet) DO UPDATE SET contenu = EXCLUDED.contenu, maj_le = now()`,
      [sujet, contenu],
    );
  }

  async listerConnaissances() {
    return this.tous<Connaissance>(`SELECT sujet, contenu, maj_le FROM connaissances ORDER BY sujet`);
  }

  async getParametre<T>(cle: string) {
    const r = await this.un<{ valeur: T }>(`SELECT valeur FROM parametres WHERE cle = $1`, [cle]);
    return r ? r.valeur : null;
  }

  async setParametre(cle: string, valeur: unknown) {
    await this.pool.query(
      `INSERT INTO parametres (cle, valeur) VALUES ($1, $2) ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur`,
      [cle, JSON.stringify(valeur)],
    );
  }

  async listerJournal(filtre: { agent?: string; type?: TypeJournal; limite?: number } = {}) {
    const lignes = await this.tous<LigneJournal & { id: string; cout_usd: string }>(
      `SELECT * FROM journal WHERE ($1::text IS NULL OR agent = $1) AND ($2::text IS NULL OR type = $2)
       ORDER BY id DESC LIMIT $3`,
      [filtre.agent ?? null, filtre.type ?? null, filtre.limite ?? 100],
    );
    return lignes.map((l) => ({ ...l, id: Number(l.id), cout_usd: Number(l.cout_usd) }));
  }

  async coutsParJour(depuis: Date) {
    const lignes = await this.tous<{ jour: string; agent: string; cout: string }>(
      `SELECT to_char(cree_le AT TIME ZONE 'Europe/Paris', 'YYYY-MM-DD') AS jour, agent, SUM(cout_usd) AS cout
       FROM journal WHERE cree_le >= $1 AND cout_usd > 0 GROUP BY 1, 2 ORDER BY 1, 2`,
      [depuis],
    );
    return lignes.map((l) => ({ jour: l.jour, agent: l.agent, cout: Number(l.cout) }));
  }

  async dernieresApprobations(limite: number) {
    return this.tous<Approbation>(`SELECT * FROM approbations ORDER BY id DESC LIMIT $1`, [limite]);
  }

  async supprimerParametre(cle: string) {
    await this.pool.query(`DELETE FROM parametres WHERE cle = $1`, [cle]);
  }

  async supprimerParametresExpires(prefixe: string, maintenant: number) {
    const r = await this.pool.query(
      `DELETE FROM parametres WHERE starts_with(cle, $1) AND jsonb_typeof(valeur->'expire') = 'number'
       AND (valeur->>'expire')::numeric < $2`,
      [prefixe, maintenant],
    );
    return r.rowCount ?? 0;
  }

  async purger(avant: Date): Promise<Purge> {
    const n = async (sql: string) => (await this.pool.query(sql, [avant])).rowCount ?? 0;
    return {
      approbations: await n(`DELETE FROM approbations WHERE cree_le < $1 AND statut <> 'en_attente'`),
      taches: await n(`DELETE FROM taches WHERE maj_le < $1`),
      journal: await n(`DELETE FROM journal WHERE cree_le < $1`),
      echanges: await n(`DELETE FROM echanges WHERE cree_le < $1`),
      prospects: await n(`DELETE FROM prospects WHERE maj_le < $1`),
    };
  }

  async enregistrerProspect(p: {
    siren: string; nom: string; email?: string | null; statut: StatutProspect; approbation_id?: number | null; details?: Record<string, unknown>;
  }) {
    await this.pool.query(
      `INSERT INTO prospects (siren, nom, email, statut, approbation_id, details) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (siren) DO UPDATE SET nom = EXCLUDED.nom, email = COALESCE(EXCLUDED.email, prospects.email),
         statut = EXCLUDED.statut, approbation_id = COALESCE(EXCLUDED.approbation_id, prospects.approbation_id),
         details = prospects.details || EXCLUDED.details, maj_le = now()`,
      [p.siren, p.nom, p.email ?? null, p.statut, p.approbation_id ?? null, JSON.stringify(p.details ?? {})],
    );
  }

  async listerProspects(limite = 200) {
    return this.tous<Prospect>(`SELECT * FROM prospects ORDER BY maj_le DESC LIMIT $1`, [limite]);
  }

  async sirensConnus(sirens: string[]) {
    if (!sirens.length) return new Set<string>();
    const r = await this.tous<{ siren: string }>(`SELECT siren FROM prospects WHERE siren = ANY($1)`, [sirens]);
    return new Set(r.map((x) => x.siren));
  }

  async ajouterOpposition(email: string) {
    await this.pool.query(`INSERT INTO opposition (email) VALUES ($1) ON CONFLICT DO NOTHING`, [email.trim().toLowerCase()]);
  }

  async estOppose(email: string) {
    return (await this.un(`SELECT 1 FROM opposition WHERE email = $1`, [email.trim().toLowerCase()])) !== null;
  }
}

// ---------------------------------------------------------------- Mémoire (tests)

export class MemoireStore implements Store {
  taches: Tache[] = [];
  journal: (EntreeJournal & { cree_le: Date })[] = [];
  approbations: Approbation[] = [];
  echanges: Echange[] = [];
  parametres = new Map<string, unknown>();
  connaissances = new Map<string, Connaissance>();
  prospects = new Map<string, Prospect>();
  opposition = new Set<string>();

  async initialiser() {}
  async fermer() {}

  async creerTache(t: { titre: string; description?: string; agent?: NomAgent; source?: string }) {
    const maintenant = new Date();
    const tache: Tache = {
      id: this.taches.reduce((m, x) => Math.max(m, x.id), 0) + 1,
      titre: t.titre,
      description: t.description ?? "",
      agent: t.agent ?? "directeur",
      statut: "a_faire",
      source: t.source ?? "directeur",
      cree_le: maintenant,
      maj_le: maintenant,
    };
    this.taches.push(tache);
    return { ...tache };
  }

  async getTache(id: number) {
    const t = this.taches.find((x) => x.id === id);
    return t ? { ...t } : null;
  }

  async majTache(id: number, maj: { statut?: StatutTache; description?: string }) {
    const t = this.taches.find((x) => x.id === id);
    if (!t) return null;
    if (maj.statut) t.statut = maj.statut;
    if (maj.description !== undefined) t.description = maj.description;
    t.maj_le = new Date();
    return { ...t };
  }

  async listerTaches(filtre: { statut?: StatutTache; limite?: number } = {}) {
    return this.taches
      .filter((t) => !filtre.statut || t.statut === filtre.statut)
      .sort((a, b) => b.id - a.id)
      .slice(0, filtre.limite ?? 50)
      .map((t) => ({ ...t }));
  }

  async journaliser(e: EntreeJournal) {
    this.journal.push({ ...e, cree_le: new Date() });
  }

  async coutDuJour() {
    const aujourdhui = jourParis(new Date());
    return this.journal
      .filter((e) => jourParis(e.cree_le) === aujourdhui)
      .reduce((s, e) => s + (e.cout_usd ?? 0), 0);
  }

  async creerApprobation(a: {
    tache_id?: number | null;
    agent: NomAgent;
    type_action: string;
    contenu: Record<string, unknown>;
    motif?: string;
  }) {
    const ap: Approbation = {
      id: this.approbations.reduce((m, x) => Math.max(m, x.id), 0) + 1,
      tache_id: a.tache_id ?? null,
      agent: a.agent,
      type_action: a.type_action,
      contenu: structuredClone(a.contenu),
      motif: a.motif ?? "",
      statut: "en_attente",
      resultat: null,
      cree_le: new Date(),
      decide_le: null,
    };
    this.approbations.push(ap);
    return structuredClone(ap);
  }

  async getApprobation(id: number) {
    const a = this.approbations.find((x) => x.id === id);
    return a ? structuredClone(a) : null;
  }

  async listerApprobations(statut: StatutApprobation) {
    return this.approbations.filter((a) => a.statut === statut).map((a) => structuredClone(a));
  }

  async decider(id: number, decision: "validee" | "refusee") {
    const a = this.approbations.find((x) => x.id === id);
    if (!a || a.statut !== "en_attente") return null;
    a.statut = decision;
    a.decide_le = new Date();
    return structuredClone(a);
  }

  async terminerExecution(id: number, statut: "executee" | "echec", resultat: unknown) {
    const a = this.approbations.find((x) => x.id === id);
    if (!a || a.statut !== "validee") return null;
    a.statut = statut;
    a.resultat = resultat ?? null;
    return structuredClone(a);
  }

  async ajouterEchange(role: Echange["role"], texte: string) {
    this.echanges.push({ role, texte, cree_le: new Date() });
  }

  async derniersEchanges(n: number) {
    return this.echanges.slice(-n).map((e) => ({ ...e }));
  }

  async enregistrerConnaissance(sujet: string, contenu: string) {
    if (!contenu.trim()) this.connaissances.delete(sujet);
    else this.connaissances.set(sujet, { sujet, contenu, maj_le: new Date() });
  }

  async listerConnaissances() {
    return [...this.connaissances.values()].sort((a, b) => a.sujet.localeCompare(b.sujet)).map((c) => ({ ...c }));
  }

  async getParametre<T>(cle: string) {
    return this.parametres.has(cle) ? (structuredClone(this.parametres.get(cle)) as T) : null;
  }

  async setParametre(cle: string, valeur: unknown) {
    this.parametres.set(cle, structuredClone(valeur));
  }

  async listerJournal(filtre: { agent?: string; type?: TypeJournal; limite?: number } = {}) {
    return this.journal
      .map((e, i) => ({ ...e, i }))
      .filter((e) => (!filtre.agent || e.agent === filtre.agent) && (!filtre.type || e.type === filtre.type))
      .reverse()
      .slice(0, filtre.limite ?? 100)
      .map((e) => ({
        id: e.i + 1, tache_id: e.tache_id ?? null, agent: e.agent, type: e.type,
        contenu: e.contenu ?? {}, cout_usd: e.cout_usd ?? 0, cree_le: e.cree_le,
      }));
  }

  async coutsParJour(depuis: Date) {
    const totaux = new Map<string, CoutJour>();
    for (const e of this.journal) {
      if (e.cree_le < depuis || !e.cout_usd) continue;
      const jour = jourParis(e.cree_le);
      const cle = `${jour}|${e.agent}`;
      const c = totaux.get(cle) ?? { jour, agent: e.agent, cout: 0 };
      c.cout += e.cout_usd;
      totaux.set(cle, c);
    }
    return [...totaux.values()].sort((a, b) => a.jour.localeCompare(b.jour) || a.agent.localeCompare(b.agent));
  }

  async dernieresApprobations(limite: number) {
    return [...this.approbations].sort((a, b) => b.id - a.id).slice(0, limite).map((a) => ({ ...a }));
  }

  async supprimerParametre(cle: string) {
    this.parametres.delete(cle);
  }

  async supprimerParametresExpires(prefixe: string, maintenant: number) {
    let n = 0;
    for (const [cle, v] of this.parametres) {
      const expire = (v as { expire?: unknown } | null)?.expire;
      if (cle.startsWith(prefixe) && typeof expire === "number" && expire < maintenant) {
        this.parametres.delete(cle);
        n++;
      }
    }
    return n;
  }

  async purger(avant: Date): Promise<Purge> {
    const garder = <T>(liste: T[], vieux: (x: T) => boolean) => {
      const avantNb = liste.length;
      const reste = liste.filter((x) => !vieux(x));
      return { reste, n: avantNb - reste.length };
    };
    const a = garder(this.approbations, (x) => x.cree_le < avant && x.statut !== "en_attente");
    const t = garder(this.taches, (x) => x.maj_le < avant);
    const j = garder(this.journal, (x) => x.cree_le < avant);
    const e = garder(this.echanges, (x) => x.cree_le < avant);
    let prospects = 0;
    for (const [siren, p] of this.prospects) if (p.maj_le < avant) { this.prospects.delete(siren); prospects++; }
    this.approbations = a.reste;
    this.taches = t.reste;
    this.journal = j.reste;
    this.echanges = e.reste;
    const supprimees = new Set(this.taches.map((x) => x.id));
    for (const x of this.approbations) if (x.tache_id && !supprimees.has(x.tache_id)) x.tache_id = null;
    return { approbations: a.n, taches: t.n, journal: j.n, echanges: e.n, prospects };
  }

  async enregistrerProspect(p: {
    siren: string; nom: string; email?: string | null; statut: StatutProspect; approbation_id?: number | null; details?: Record<string, unknown>;
  }) {
    const avant = this.prospects.get(p.siren);
    const maintenant = new Date();
    this.prospects.set(p.siren, {
      siren: p.siren,
      nom: p.nom,
      email: p.email ?? avant?.email ?? null,
      statut: p.statut,
      approbation_id: p.approbation_id ?? avant?.approbation_id ?? null,
      details: { ...avant?.details, ...p.details },
      cree_le: avant?.cree_le ?? maintenant,
      maj_le: maintenant,
    });
  }

  async listerProspects(limite = 200) {
    return [...this.prospects.values()].sort((a, b) => b.maj_le.getTime() - a.maj_le.getTime()).slice(0, limite).map((p) => ({ ...p }));
  }

  async sirensConnus(sirens: string[]) {
    return new Set(sirens.filter((s) => this.prospects.has(s)));
  }

  async ajouterOpposition(email: string) {
    this.opposition.add(email.trim().toLowerCase());
  }

  async estOppose(email: string) {
    return this.opposition.has(email.trim().toLowerCase());
  }
}
