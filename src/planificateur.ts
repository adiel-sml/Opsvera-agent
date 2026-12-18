// Tâches planifiées du hub : nettoyage, brief du matin, idées de la semaine.
// Chaque tâche note le jour de sa dernière exécution dans la base : un redémarrage ne la relance pas deux fois.
import { jourParis, type Store } from "./db/store.js";

export interface TacheQuotidienne {
  nom: string;
  /** Heure de Paris (0 à 23) à partir de laquelle la tâche peut tourner. */
  heure: number;
  /** Jours de la semaine (1 = lundi … 7 = dimanche, heure de Paris). Absent : tous les jours. */
  jours?: number[];
  executer: (maintenant: Date) => Promise<void>;
}

const JOURS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const jourSemaineParis = (d: Date) =>
  JOURS.indexOf(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", weekday: "short" }).format(d)) + 1;

const heureParis = (d: Date) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hourCycle: "h23" }).format(d));

/** Lance les tâches dues. Exportée pour les tests ; en production, appelée chaque minute. */
export async function verifierTaches(store: Store, taches: TacheQuotidienne[], maintenant: Date, journal: Pick<Console, "error"> = console) {
  const jour = jourParis(maintenant);
  for (const t of taches) {
    const cle = `derniere_execution:${t.nom}`;
    if (t.jours && !t.jours.includes(jourSemaineParis(maintenant))) continue;
    if (heureParis(maintenant) < t.heure || (await store.getParametre<string>(cle)) === jour) continue;
    // Noté avant d'exécuter : en cas d'erreur, on ne réessaie pas en boucle toute la journée.
    await store.setParametre(cle, jour);
    try {
      await t.executer(maintenant);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      journal.error(`Tâche « ${t.nom} » :`, message);
      await store.journaliser({ agent: "hub", type: "erreur", contenu: { tache: t.nom, erreur: message } });
    }
  }
}

export function demarrerPlanificateur(store: Store, taches: TacheQuotidienne[], signal: AbortSignal): Promise<void> {
  return new Promise((fin) => {
    let enCours = Promise.resolve();
    const tic = () => {
      enCours = enCours.then(() => verifierTaches(store, taches, new Date())).catch(() => {});
    };
    tic();
    const minuterie = setInterval(tic, 60_000);
    signal.addEventListener("abort", () => {
      clearInterval(minuterie);
      enCours.then(() => fin());
    }, { once: true });
  });
}

/** Les données sont gardées 3 ans au plus, comme annoncé dans les mentions légales du site. */
export const DUREE_CONSERVATION_ANS = 3;

export function tacheNettoyage(store: Store, journal: Pick<Console, "log"> = console): TacheQuotidienne {
  return {
    nom: "nettoyage",
    heure: 3,
    async executer(maintenant) {
      const limite = new Date(maintenant);
      limite.setFullYear(limite.getFullYear() - DUREE_CONSERVATION_ANS);
      // Liens et sessions du tableau de bord expirés.
      await store.supprimerParametresExpires("acces:", maintenant.getTime());
      const n = await store.purger(limite);
      const total = n.taches + n.journal + n.approbations + n.echanges + n.prospects;
      if (total > 0) {
        journal.log(`Nettoyage : ${total} élément(s) de plus de ${DUREE_CONSERVATION_ANS} ans effacé(s).`);
        await store.journaliser({ agent: "hub", type: "info", contenu: { nettoyage: n } });
      }
    },
  };
}
