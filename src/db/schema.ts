// Schéma de la base du hub, appliqué au démarrage (chaque instruction peut être rejouée sans risque).
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS taches (
  id          SERIAL PRIMARY KEY,
  titre       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  agent       TEXT NOT NULL DEFAULT 'directeur'
              CHECK (agent IN ('directeur', 'finance', 'commercial', 'marketing')),
  statut      TEXT NOT NULL DEFAULT 'a_faire'
              CHECK (statut IN ('a_faire', 'en_cours', 'en_attente_validation', 'terminee', 'en_echec', 'annulee')),
  source      TEXT NOT NULL DEFAULT 'directeur',
  cree_le     TIMESTAMPTZ NOT NULL DEFAULT now(),
  maj_le      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS taches_statut ON taches (statut);

-- Tout ce qui se passe : demandes, appels à l'IA (avec leur coût), outils, décisions, exécutions, erreurs.
CREATE TABLE IF NOT EXISTS journal (
  id       BIGSERIAL PRIMARY KEY,
  tache_id INTEGER REFERENCES taches (id) ON DELETE SET NULL,
  agent    TEXT NOT NULL,
  type     TEXT NOT NULL
           CHECK (type IN ('demande', 'appel_ia', 'outil', 'approbation', 'execution', 'erreur', 'info')),
  contenu  JSONB NOT NULL DEFAULT '{}'::jsonb,
  cout_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
  cree_le  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS journal_cree_le ON journal (cree_le);

-- Les actions engageantes proposées par les agents, en attente de la décision d'Adiel.
CREATE TABLE IF NOT EXISTS approbations (
  id          SERIAL PRIMARY KEY,
  tache_id    INTEGER REFERENCES taches (id) ON DELETE SET NULL,
  agent       TEXT NOT NULL,
  type_action TEXT NOT NULL,
  contenu     JSONB NOT NULL,
  motif       TEXT NOT NULL DEFAULT '',
  statut      TEXT NOT NULL DEFAULT 'en_attente'
              CHECK (statut IN ('en_attente', 'validee', 'refusee', 'executee', 'echec')),
  resultat    JSONB,
  cree_le     TIMESTAMPTZ NOT NULL DEFAULT now(),
  decide_le   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS approbations_statut ON approbations (statut);

-- Derniers échanges avec Adiel, redonnés au Directeur comme contexte.
CREATE TABLE IF NOT EXISTS echanges (
  id      BIGSERIAL PRIMARY KEY,
  role    TEXT NOT NULL CHECK (role IN ('adiel', 'directeur')),
  texte   TEXT NOT NULL,
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ce qu'Adiel a appris aux agents (offres, clients, cibles, préférences…), redonné à chaque demande.
CREATE TABLE IF NOT EXISTS connaissances (
  sujet   TEXT PRIMARY KEY,
  contenu TEXT NOT NULL,
  maj_le  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prospection : chaque entreprise n'est étudiée qu'une fois (contactée, écartée faute d'e-mail public…).
CREATE TABLE IF NOT EXISTS prospects (
  siren          TEXT PRIMARY KEY,
  nom            TEXT NOT NULL,
  email          TEXT,
  statut         TEXT NOT NULL CHECK (statut IN ('propose', 'sans_email', 'envoye')),
  approbation_id INTEGER,
  details        JSONB NOT NULL DEFAULT '{}'::jsonb,
  cree_le        TIMESTAMPTZ NOT NULL DEFAULT now(),
  maj_le         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Adresses qui ont demandé à ne plus recevoir de prospection (gardées même après le nettoyage).
CREATE TABLE IF NOT EXISTS opposition (
  email   TEXT PRIMARY KEY,
  cree_le TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS parametres (
  cle    TEXT PRIMARY KEY,
  valeur JSONB NOT NULL
);
`;
