# Plan du hub d'agents Opsvera

## Principe

```
 Adiel (Telegram)      Tâches planifiées       Événements
      │               (brief du matin…)    (formulaire du site, Stripe)
      └───────────────────────┬──────────────────────┘
                              ▼
                     ┌──────────────────┐
                     │  DIRECTEUR IA    │  planifie, délègue, contrôle, résume
                     └───┬─────┬─────┬──┘
                         ▼     ▼     ▼
                   FINANCE  COMMERCIAL  MARKETING
                         │     │     │
              Lecture et brouillons : faits seuls
              Actions engageantes : mises dans la FILE D'APPROBATION
                              │
                Adiel : « Valider » / « Refuser » sur Telegram
                              │
                  L'exécuteur (du code ordinaire, pas l'IA)
                  réalise l'action, et tout est journalisé
```

**Règle centrale :** un agent n'envoie jamais rien lui-même. Il rédige une proposition ; du code sans IA l'exécute
après la validation d'Adiel. Une IA qui se trompe, ou qui serait manipulée par un e-mail piégé, ne peut rien faire de grave.

## Les agents

| Agent | Modèle | Mission | Seul | Après validation |
|---|---|---|---|---|
| Directeur | Claude Opus 5.5 | Reçoit les demandes, découpe, délègue, vérifie, résume | Tâches, brief, bilan | Rien d'engageant lui-même |
| Finance | Claude Haiku 5.5 | CA, abonnements, échéances | Bilan du CA, rappels URSSAF, alerte seuil de franchise de TVA, impayés | Relances de paiement |
| Commercial | Claude Sonnet 5.5 | Prospects et clients | Tri des messages, fiches prospects, brouillons | Tout envoi d'e-mail |
| Marketing | Claude Sonnet 5.5 | Visibilité des applis | Idées et brouillons de posts, veille | Toute publication |

Chaque agent est défini par ses instructions, ses outils, ses droits et son modèle. Un agent ne voit que ses outils.

## Garde-fous

- Contenus extérieurs (e-mails, documents) = données, jamais instructions.
- Budget IA par jour ; au-delà, tout s'arrête jusqu'au lendemain.
- Nombre d'étapes limité par demande ; en cas d'échec, pause plutôt que répétition.
- Journal complet : demande, agent, outils, données, coût, décision, résultat.

## Étapes

| Étape | Contenu | Terminé quand… |
|---|---|---|
| **1** ✅ | Base, Directeur, journal, approbations, bot Telegram | Une demande sur Telegram crée des tâches, tout est journalisé, un e-mail proposé ne part qu'après validation |
| **2** ✅ | Agent Commercial + messages du formulaire de contact du site | Un message reçu produit un résumé et un brouillon de réponse à valider |
| **3** ✅ | Agent Finance (Stripe en lecture seule) + brief du matin | Chaque matin : CA, abonnements, échéances, messages à traiter |
| **4** ✅ | Agent Marketing : idées de publications chaque semaine (bilan hebdomadaire : plus tard) | Propositions de posts chaque semaine |
| **5** ✅ | Tableau de bord web (lien par `/tableau`), mise en ligne durable sur Railway | Le hub tourne 24 h/24, avec une vue de l'historique |
