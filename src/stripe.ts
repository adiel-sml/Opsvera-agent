// Lecture seule de Stripe pour l'agent Finance : encaissements, abonnements, factures impayées.
// Uniquement des requêtes GET, avec une clé restreinte (lecture) créée dans Stripe.

export interface CompteStripe {
  nom: string;
  cle: string;
}

/** Montants en euros (ou autre devise), déjà divisés par 100. */
export interface Encaissements {
  compte: string;
  devise: string;
  nb_paiements: number;
  brut: number;
  rembourse: number;
  net: number;
  dont_abonnements: number;
  dont_paiements_uniques: number;
  tronque: boolean;
}

export interface EtatAbonnements {
  compte: string;
  par_statut: Record<string, number>;
  /** Revenu mensuel récurrent des abonnements actifs (hors essais), par devise. */
  revenu_mensuel: Record<string, number>;
  essais_finissant_sous_7_jours: number;
  resiliations_prevues: number;
}

/** Abonnements commencés et terminés sur une période. */
export interface MouvementsAbonnements {
  compte: string;
  nouveaux: number;
  termines: number;
}

export interface Impaye {
  compte: string;
  numero: string | null;
  montant: number;
  devise: string;
  client: string | null;
  echeance: string | null;
}

// Version d'API fixée : les champs lus ci-dessous (charge.invoice notamment) y existent.
const VERSION_API = "2024-06-20";
const MAX_OBJETS = 2000;

const euros = (centimes: number) => Math.round(centimes) / 100;
const jour = (s: number | null | undefined) => (s ? new Date(s * 1000).toISOString().slice(0, 10) : null);

type Objet = Record<string, any>;

export class StripeLecture {
  constructor(
    private comptes: CompteStripe[],
    private f: typeof fetch = fetch,
  ) {}

  get relie(): boolean {
    return this.comptes.length > 0;
  }

  private async get(cle: string, chemin: string, params: Record<string, string>): Promise<Objet> {
    const url = `https://api.stripe.com/v1/${chemin}?${new URLSearchParams(params)}`;
    const r = await this.f(url, {
      headers: { authorization: `Bearer ${cle}`, "stripe-version": VERSION_API },
      signal: AbortSignal.timeout(20_000),
    });
    const corps = (await r.json().catch(() => ({}))) as Objet;
    if (!r.ok) throw new Error(`Stripe ${r.status} : ${corps?.error?.message ?? "erreur inconnue"}`);
    return corps;
  }

  /** Parcourt une liste Stripe page par page (au plus MAX_OBJETS objets). */
  private async lister(cle: string, chemin: string, params: Record<string, string>) {
    const objets: Objet[] = [];
    let apres: string | undefined;
    for (;;) {
      const page = await this.get(cle, chemin, { ...params, limit: "100", ...(apres ? { starting_after: apres } : {}) });
      const data = (page.data ?? []) as Objet[];
      objets.push(...data);
      if (!page.has_more || data.length === 0) return { objets, tronque: false };
      if (objets.length >= MAX_OBJETS) return { objets, tronque: true };
      apres = data[data.length - 1].id;
    }
  }

  /** Paiements réussis créés entre `debut` (inclus) et `fin` (exclu). */
  async encaissements(debut: Date, fin: Date): Promise<Encaissements[]> {
    const res: Encaissements[] = [];
    for (const c of this.comptes) {
      const { objets, tronque } = await this.lister(c.cle, "charges", {
        "created[gte]": String(Math.floor(debut.getTime() / 1000)),
        "created[lt]": String(Math.floor(fin.getTime() / 1000)),
      });
      const parDevise = new Map<string, Encaissements>();
      for (const ch of objets) {
        if (ch.status !== "succeeded" || !ch.paid) continue;
        const devise = String(ch.currency).toUpperCase();
        const e = parDevise.get(devise) ?? {
          compte: c.nom, devise, nb_paiements: 0, brut: 0, rembourse: 0, net: 0,
          dont_abonnements: 0, dont_paiements_uniques: 0, tronque,
        };
        const brut = ch.amount_captured ?? ch.amount ?? 0;
        const rembourse = ch.amount_refunded ?? 0;
        e.nb_paiements++;
        e.brut += brut;
        e.rembourse += rembourse;
        if (ch.invoice) e.dont_abonnements += brut - rembourse;
        else e.dont_paiements_uniques += brut - rembourse;
        parDevise.set(devise, e);
      }
      for (const e of parDevise.values()) {
        res.push({
          ...e, brut: euros(e.brut), rembourse: euros(e.rembourse), net: euros(e.brut - e.rembourse),
          dont_abonnements: euros(e.dont_abonnements), dont_paiements_uniques: euros(e.dont_paiements_uniques),
        });
      }
      if (parDevise.size === 0) {
        res.push({ compte: c.nom, devise: "EUR", nb_paiements: 0, brut: 0, rembourse: 0, net: 0, dont_abonnements: 0, dont_paiements_uniques: 0, tronque });
      }
    }
    return res;
  }

  async abonnements(maintenant = new Date()): Promise<EtatAbonnements[]> {
    const res: EtatAbonnements[] = [];
    const dans7j = maintenant.getTime() / 1000 + 7 * 86400;
    for (const c of this.comptes) {
      const { objets } = await this.lister(c.cle, "subscriptions", { status: "all" });
      const e: EtatAbonnements = { compte: c.nom, par_statut: {}, revenu_mensuel: {}, essais_finissant_sous_7_jours: 0, resiliations_prevues: 0 };
      for (const s of objets) {
        if (s.status === "canceled" || s.status === "incomplete_expired") continue;
        e.par_statut[s.status] = (e.par_statut[s.status] ?? 0) + 1;
        if (s.status === "trialing" && s.trial_end && s.trial_end <= dans7j) e.essais_finissant_sous_7_jours++;
        if (s.cancel_at_period_end || s.cancel_at) e.resiliations_prevues++;
        if (s.status !== "active" && s.status !== "past_due") continue;
        for (const it of (s.items?.data ?? []) as Objet[]) {
          const p = it.price ?? {};
          const rec = p.recurring;
          if (!rec || p.unit_amount == null) continue;
          const parMois = { day: 365 / 12, week: 52 / 12, month: 1, year: 1 / 12 }[rec.interval as string] ?? 1;
          const devise = String(p.currency).toUpperCase();
          e.revenu_mensuel[devise] = (e.revenu_mensuel[devise] ?? 0) + (p.unit_amount * (it.quantity ?? 1) * parMois) / (rec.interval_count ?? 1);
        }
      }
      for (const d of Object.keys(e.revenu_mensuel)) e.revenu_mensuel[d] = euros(e.revenu_mensuel[d]);
      res.push(e);
    }
    return res;
  }

  /** Abonnements créés et abonnements terminés (résiliés) entre deux dates. */
  async mouvements(debut: Date, fin: Date): Promise<MouvementsAbonnements[]> {
    const [d, f] = [debut.getTime() / 1000, fin.getTime() / 1000];
    const dans = (s: number | null | undefined) => !!s && s >= d && s < f;
    const res: MouvementsAbonnements[] = [];
    for (const c of this.comptes) {
      const { objets } = await this.lister(c.cle, "subscriptions", { status: "all" });
      const m: MouvementsAbonnements = { compte: c.nom, nouveaux: 0, termines: 0 };
      for (const s of objets) {
        if (s.status === "incomplete" || s.status === "incomplete_expired") continue;
        if (dans(s.created)) m.nouveaux++;
        if (s.status === "canceled" && dans(s.ended_at ?? s.canceled_at)) m.termines++;
      }
      res.push(m);
    }
    return res;
  }

  /** Factures ouvertes (envoyées mais pas encore payées). */
  async impayes(): Promise<Impaye[]> {
    const res: Impaye[] = [];
    for (const c of this.comptes) {
      const { objets } = await this.lister(c.cle, "invoices", { status: "open" });
      for (const f of objets) {
        res.push({
          compte: c.nom,
          numero: f.number ?? null,
          montant: euros(f.amount_remaining ?? f.amount_due ?? 0),
          devise: String(f.currency).toUpperCase(),
          client: f.customer_email ?? f.customer_name ?? null,
          echeance: jour(f.due_date ?? f.next_payment_attempt),
        });
      }
    }
    return res;
  }
}
