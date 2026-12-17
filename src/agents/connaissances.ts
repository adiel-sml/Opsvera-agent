// Ce que tous les agents savent d'Opsvera. Uniquement des informations déjà publiques
// Source pour chaque appli : son code (liste des jeux, prix), pas seulement son README ni le site, qui peuvent être en retard.
// (site opsvera.fr, pages des applis, conditions de vente) : ce dépôt peut être public.
// Ce qu'Adiel apprend aux agents en conversation est enregistré dans la base (table connaissances), pas ici.

export const CONNAISSANCES_OPSVERA = `# Opsvera

Micro-entreprise d'Adiel Sanga (entrepreneur individuel, nom commercial Opsvera), 2 rue du Génie, 13003 Marseille.
SIRET 133 059 097 00013. TVA non applicable (article 293 B du CGI) : les prix s'entendent sans TVA.
Fondée en novembre 2026. Adiel est ingénieur logiciel et DevOps (3iL, puis Optimum Tracker et Dooke Consulting).
Site : opsvera.fr. Contact : contact@opsvera.fr. Paiements des applis : Stripe. E-mails : Brevo.
Valeurs affichées : simple d'abord, fiable, transparent (délai et prix écrits avant de commencer), un seul interlocuteur.

Deux activités :
1. Éditer ses propres applis (ci-dessous).
2. Services sur mesure pour indépendants, commerces et petites entreprises : applis web et mobiles
   (outil métier, réservation, suivi, espace client, appli installable qui marche hors ligne, paiement, notifications),
   mise en ligne et hébergement (domaine, e-mails pro, HTTPS, base de données, déploiements automatiques),
   suivi et évolutions. Méthode : premier échange gratuit et sans engagement, proposition écrite (fonctions, délai, prix),
   construction étape par étape avec tests sur téléphone, mise en ligne puis suivi.

# FlashDevis (flashdevis.opsvera.fr) : en ligne

Pour : artisans et indépendants. Promesse : « le devis prêt avant de quitter le chantier ».
- L'artisan dicte la prestation ; l'appli rédige les lignes du devis (quantités, unités, TVA, prix) avec ses propres tarifs,
  qu'elle mémorise. Les prix estimés par l'assistant sont signalés comme à vérifier.
- Le client signe en ligne par un lien, sans compte ; le devis devient une facture en un clic.
- Documents conformes : SIRET, TVA ou franchise, validité, assurance, acompte, pénalités de retard, indemnité de recouvrement.
- Suivi : brouillon, envoyé, signé, facturé, payé ; tableau de bord des montants en attente et impayés ; relance d'impayé par e-mail ;
  e-mail à l'artisan quand son client signe ; carnet de clients ; factures d'acompte ; logo sur les documents.
- Connexion sans mot de passe (lien ou code par e-mail), données synchronisées entre téléphone et ordinateur.
- Prix : gratuit jusqu'à 3 devis par mois, puis FlashDevis Pro à 12 €/mois, 14 jours d'essai au premier abonnement,
  résiliable en ligne.
- Argument fort à venir : la facture électronique devient obligatoire pour les TPE et micro-entreprises au 1er septembre 2027
  (prévu dans la feuille de route de FlashDevis).

# Ça Joue (cajoue.opsvera.fr) : en ligne

Pour : soirées entre amis, couples, et jeu en solo. Jeux de soirée sur un seul téléphone qu'on se passe,
ou en « mode salon » (chacun sur son téléphone, avec un code). Gratuit, sans compte, sans publicité, hors ligne,
s'installe sur l'écran d'accueil (iPhone, iPad, Android).
Plus de vingt jeux, rangés dans l'appli en trois univers (Soirée, Couple, Solo) :
- Rôles secrets : La House (des secrets, une Voix qui sait tout : le jeu qui tient toute la soirée en mode salon,
  avec cagnottes, buzz, indices, missions, votes et finale), L'Héritage (un testament, des complices cachés),
  Bunker, Le Psy, Undercover, Loup-garou (l'appli fait le meneur).
- Tous ensemble : Action ou Vérité (de Chill à +18, cartes surprises), Je n'ai jamais, Tu préfères,
  Le plus susceptible de, La Bombe, 2 vérités 1 mensonge, Trouve ton duo, Je parie que je peux, Contact.
- En équipes : Faire deviner (mimes, chansons, mots interdits), Time's Up, Quiz (4 choix et estimations).
- Solo : Mot mystère, Mots mêlés, Mini mots croisés.
- En couple, en mode salon : It's a Match, You Know Me?, Sur 10, Télépathie, Flashback.
- Pendant les fêtes : Secret Santa (tirage au sort, à distance par liens secrets, idées de cadeaux selon le budget).
Classement de la soirée, gages au choix, pas de carte répétée.

Ça Joue+ : 2,99 €, payés une seule fois, sans abonnement (Stripe : carte, Apple Pay, Google Pay).
Débloque les jeux La House, L'Héritage, Bunker et Le Psy, les niveaux Épicé et +18, les thèmes de soirée
(EVJF / EVG, Collègues…), tous les contenus des jeux en couple et les grilles solo illimitées.
Peut s'offrir : le paiement donne un code cadeau.
Le jeu « Missions secrètes » n'existe plus en tant que jeu : les missions font désormais partie de La House.

# SplitEase (splitease.opsvera.fr) : en ligne

Pour : voyages, colocations, sorties. Les comptes entre amis : on note les dépenses du groupe, l'appli calcule
qui doit combien à qui avec le moins de remboursements possible. Groupes partagés par lien, lecture des tickets,
export CSV. Gratuit, sans pub.

# GoWithMe : en préparation

Appli mobile (iPhone et Android) de covalisage entre l'Afrique et l'Europe : des voyageurs proposent les kilos libres
de leur valise, des particuliers leur confient un colis.`;
