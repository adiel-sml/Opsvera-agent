// Lecture de la base Sirene de l'INSEE (API publique, clé gratuite) : les entreprises du bâtiment créées récemment.
// Seules les entreprises dont les données sont publiques (« diffusibles ») sont gardées : les autres ont demandé
// à ne pas apparaître, on ne les prospecte pas.

const BASE = "https://api.insee.fr/api-sirene/3.11";

/** Activités du bâtiment (NAF) où un artisan fait des devis et des factures, avec leur libellé. */
export const ACTIVITES_BATIMENT: Record<string, string> = {
  "43.21A": "électricité",
  "43.22A": "plomberie (eau et gaz)",
  "43.22B": "chauffage et climatisation",
  "43.29A": "isolation",
  "43.29B": "autres installations",
  "43.31Z": "plâtrerie",
  "43.32A": "menuiserie bois et PVC",
  "43.32B": "menuiserie métallique et serrurerie",
  "43.33Z": "revêtement des sols et des murs (carrelage…)",
  "43.34Z": "peinture et vitrerie",
  "43.39Z": "travaux de finition",
  "43.91A": "charpente",
  "43.91B": "couverture",
  "43.99A": "étanchéité",
  "43.99C": "maçonnerie générale",
  "43.99D": "travaux spécialisés de construction",
};

export interface EntrepriseSirene {
  siren: string;
  nom: string;
  /** Enseigne ou nom commercial, s'il y en a un. */
  enseigne: string | null;
  activite: string;
  libelleActivite: string;
  codePostal: string;
  commune: string;
  /** AAAA-MM-JJ */
  creeeLe: string;
  /** Entrepreneur individuel (micro-entreprise comprise) ou société. */
  individuelle: boolean;
}

interface EtablissementApi {
  siren: string;
  statutDiffusionEtablissement?: string;
  uniteLegale?: {
    statutDiffusionUniteLegale?: string;
    denominationUniteLegale?: string | null;
    nomUniteLegale?: string | null;
    nomUsageUniteLegale?: string | null;
    prenom1UniteLegale?: string | null;
    prenomUsuelUniteLegale?: string | null;
    categorieJuridiqueUniteLegale?: string | null;
    activitePrincipaleUniteLegale?: string | null;
    dateCreationUniteLegale?: string | null;
  };
  adresseEtablissement?: { codePostalEtablissement?: string | null; libelleCommuneEtablissement?: string | null };
  periodesEtablissement?: { dateFin?: string | null; enseigne1Etablissement?: string | null; denominationUsuelleEtablissement?: string | null }[];
}

interface ReponseApi {
  header?: { total?: number };
  etablissements?: EtablissementApi[];
}

const jour = (d: Date) => d.toISOString().slice(0, 10);
const titre = (s: string) => s.toLowerCase().replace(/(^|[\s\-'])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());

/** Transforme une réponse de l'API en entreprises utilisables (diffusibles, du bâtiment, avec un nom). */
export function lireEtablissements(r: ReponseApi): EntrepriseSirene[] {
  const sortie: EntrepriseSirene[] = [];
  for (const e of r.etablissements ?? []) {
    const u = e.uniteLegale ?? {};
    if (e.statutDiffusionEtablissement !== "O" || u.statutDiffusionUniteLegale !== "O") continue;
    const activite = u.activitePrincipaleUniteLegale ?? "";
    if (!(activite in ACTIVITES_BATIMENT)) continue;
    const personne = [u.prenomUsuelUniteLegale || u.prenom1UniteLegale, u.nomUsageUniteLegale || u.nomUniteLegale].filter(Boolean).join(" ");
    const nom = u.denominationUniteLegale || (personne ? titre(personne) : "");
    if (!nom) continue;
    const periode = e.periodesEtablissement?.find((p) => !p.dateFin) ?? e.periodesEtablissement?.[0];
    const enseigne = periode?.enseigne1Etablissement || periode?.denominationUsuelleEtablissement || null;
    sortie.push({
      siren: e.siren,
      nom,
      enseigne: enseigne && enseigne !== nom ? enseigne : null,
      activite,
      libelleActivite: ACTIVITES_BATIMENT[activite],
      codePostal: e.adresseEtablissement?.codePostalEtablissement ?? "",
      commune: titre(e.adresseEtablissement?.libelleCommuneEtablissement ?? ""),
      creeeLe: u.dateCreationUniteLegale ?? "",
      individuelle: u.categorieJuridiqueUniteLegale === "1000",
    });
  }
  return sortie;
}

/** La requête Sirene : sièges ouverts et diffusibles du bâtiment, créés entre deux dates, dans certains départements. */
export function requeteSirene(du: Date, au: Date, departements: string[] = []): string {
  const conditions = [
    `dateCreationUniteLegale:[${jour(du)} TO ${jour(au)}]`,
    "activitePrincipaleUniteLegale:43*",
    "etablissementSiege:true",
    "statutDiffusionEtablissement:O",
    "periode(etatAdministratifEtablissement:A)",
  ];
  const cps = departements.map((d) => d.trim().toUpperCase()).filter((d) => /^(\d{2,3}|2A|2B)$/.test(d))
    .map((d) => `codePostalEtablissement:${d === "2A" || d === "2B" ? "20" : d}*`);
  if (cps.length) conditions.push(`(${cps.join(" OR ")})`);
  return conditions.join(" AND ");
}

export class SireneLecture {
  constructor(private cle: string, private f: typeof fetch = fetch, private hasard: () => number = Math.random) {}

  private async appel(q: string, nombre: number, debut: number): Promise<ReponseApi> {
    const url = `${BASE}/siret?${new URLSearchParams({ q, nombre: String(nombre), debut: String(debut) })}`;
    const r = await this.f(url, { headers: { "X-INSEE-Api-Key-Integration": this.cle, accept: "application/json" } });
    // L'API répond 404 quand aucune entreprise ne correspond.
    if (r.status === 404) return { header: { total: 0 }, etablissements: [] };
    // Le message d'erreur ne contient jamais la clé.
    if (!r.ok) throw new Error(`API Sirene : HTTP ${r.status} ${(await r.text().catch(() => "")).slice(0, 200)}`);
    return (await r.json()) as ReponseApi;
  }

  /**
   * Des entreprises du bâtiment créées il y a entre `ageMinJours` et `ageMaxJours` jours.
   * On tire une semaine au hasard dans cette période, puis une page au hasard, pour varier d'un jour à l'autre.
   */
  async nouvellesEntreprises(p: {
    maintenant?: Date; ageMinJours: number; ageMaxJours: number; departements?: string[]; nombre?: number;
  }): Promise<EntrepriseSirene[]> {
    const maintenant = p.maintenant ?? new Date();
    const nombre = p.nombre ?? 100;
    const jours = (n: number) => new Date(maintenant.getTime() - n * 86_400_000);
    const ecart = Math.max(0, p.ageMaxJours - p.ageMinJours - 7);
    const debutSemaine = p.ageMinJours + Math.floor(this.hasard() * (ecart + 1));
    const q = requeteSirene(jours(debutSemaine + 7), jours(debutSemaine), p.departements);
    const total = (await this.appel(q, 1, 0)).header?.total ?? 0;
    if (total === 0) return [];
    const debut = Math.floor(this.hasard() * Math.max(0, Math.min(total - nombre, 900)));
    return lireEtablissements(await this.appel(q, nombre, debut));
  }
}
