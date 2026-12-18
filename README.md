# Opsvera · équipe d'agents IA

L'équipe d'agents IA d'Opsvera. Tu écris au **Directeur IA** sur Telegram : il organise le travail en tâches et prépare
les actions. Tout ce qui engage l'entreprise (un e-mail à envoyer, par exemple) t'est présenté avec deux boutons,
**Valider** et **Refuser**, et ne se fait qu'après ton accord.

Le plan complet (agents, règles, étapes) est dans [docs/plan.md](docs/plan.md).

**Étape 1, ce qui fonctionne :**
- le bot Telegram, qui n'obéit qu'à toi ;
- le Directeur (Claude Opus 5.5), qui crée, liste et met à jour des tâches et prépare des e-mails ;
- la file de validation : un e-mail ne part par Brevo qu'après ton clic sur « Valider », et jamais deux fois ;
- le journal de tout ce qui se passe, avec le coût de chaque appel à l'IA ;
- les garde-fous : plafond de dépense par jour et nombre d'étapes limité par demande.

**Étape 2, ce qui fonctionne :**
- chaque message du formulaire de contact d'opsvera.fr est aussi transmis au hub (le site continue de te l'envoyer par e-mail) ;
- l'agent Commercial (Claude Sonnet 5.5) te le résume sur Telegram et prépare une réponse, qui ne peut aller qu'à
  l'adresse du visiteur et ne part qu'après ton clic sur « Valider ».

**Étape 3, ce qui fonctionne :**
- chaque matin (8 h par défaut), un brief sur Telegram : l'agent Finance (Claude Haiku 5.5) lit Stripe en lecture seule
  (encaissements d'hier, du mois et de l'année, abonnements, impayés), situe le CA par rapport au seuil de franchise de TVA
  et rappelle la prochaine déclaration URSSAF ; suit la liste de ce qui attend ta décision ;
- la commande `/brief` pour l'avoir tout de suite ;
- le nettoyage automatique : chaque nuit, ce qui a plus de 3 ans est effacé (journal, échanges, tâches, propositions déjà
  décidées). Tes notes sont gardées.

**Étape 4, ce qui fonctionne :**
- à la demande seulement (`/idees`), l'agent Marketing (Claude Sonnet 5.5) t'envoie 3 à 5 idées de publications prêtes
  à l'emploi (Reels ou carrousels Instagram, posts LinkedIn ou Facebook pour FlashDevis et Opsvera), une par message ;
- s'il reste au moins 5 idées pas encore faites, il te les rappelle au lieu d'en écrire d'autres (`/idees encore` pour
  en avoir quand même) ;
- rien n'est publié : chaque idée devient une tâche. Dis au Directeur « publiée #12 » ou « écarte #13 » ; l'agent
  Marketing s'en sert pour ne pas se répéter ;
- les règles de communication sont vérifiées par le code : jamais « gratuit », pas de prix, pas de +18 ni de #apéro,
  pas de GoWithMe.

**Connaissances à jour :**
- chaque nuit à 4 h, le hub relit le code des applis sur GitHub (FlashDevis, Ça Joue, SplitEase) et met à jour la fiche
  de chaque appli que lisent tous les agents. Une appli n'est relue que si son dépôt a de nouveaux commits ;
- tu reçois sur Telegram ce qui a changé (nouveau jeu, prix modifié…), et une alerte si un dépôt n'a pas pu être lu ;
- la commande `/actualiser` relit tout de suite.

**Scripts facecam Ça Joue :**
- chaque jour à 9 h, 3 scripts TikTok / Shorts de 30 à 45 secondes à lire face caméra, un par message : accroche ciblée,
  texte complet, plans, public visé, description et hashtags. Rien n'est publié : Adiel tourne et publie lui-même ;
- chaque script est vérifié (règles de contenu Ça Joue, longueur, écriture pour la voix) et devient une tâche ;
- après le tournage, dire au bot « tournée #12 », « publiée #12, 3 400 vues » ou « bof #13 » : l'agent s'en sert
  pour refaire ce qui marche ;
- la commande `/scripts` les envoie tout de suite.

**Réponses aux commentaires :**
- envoyer au bot une capture d'écran d'un commentaire, ou « /commentaire » suivi du commentaire (avec « #12 » pour
  préciser la vidéo) ;
- l'agent choisit : réponse vidéo de 15 à 30 secondes à tourner (texte, plans, réponse écrite), simple réponse écrite,
  ou ne pas répondre (trolls, sujets glissants). Mêmes règles de contenu que les scripts ; rien n'est publié.

**Prospection FlashDevis :**
- le vendredi à 17 h (`JOURS_PROSPECTION`, 1 = lundi ; `HEURE_PROSPECTION`), l'agent tire de la base publique Sirene (INSEE) des artisans du bâtiment créés il y a 3 semaines
  à 4 mois (plomberie, électricité, maçonnerie…), seulement ceux dont les données sont publiques ;
- il cherche sur le web une adresse e-mail professionnelle publiée par l'entreprise elle-même ; l'adresse est vérifiée
  sur la page source, sinon l'entreprise est écartée (jamais d'adresse devinée) ;
- il prépare un e-mail personnalisé (vouvoiement, 60 à 170 mots, aucun lien hors Opsvera / FlashDevis), qui arrive sur
  Telegram avec « Valider » / « Refuser ». Rien ne part sans validation ;
- chaque e-mail se termine par la signature, l'origine des données et un lien de désinscription signé (plus l'en-tête
  de désabonnement en un clic) ; une adresse désinscrite n'est plus jamais contactée, une entreprise n'est contactée
  qu'une fois ;
- la commande `/prospection` lance une recherche tout de suite. Réglages : `NB_PROSPECTS`, `PROSPECTION_DEPARTEMENTS`.

**Référencement (SEO) :**
- le mercredi à 11 h (`JOUR_SEO`, `HEURE_SEO`), un programme contrôle les sites (`SITES_SEO`) sans IA : titre et
  description des pages, grand titre, langue, image de partage, robots.txt, plan du site, pages en erreur ou lentes,
  titres en double ; il signale ce qui est nouveau ou réglé depuis la semaine précédente ;
- l'agent SEO lit ce contrôle et les dernières trouvailles du rapporteur d'affaires (c'est le rapporteur qui fait les
  recherches web ; `SEO_RECHERCHES`, 0 par défaut), et propose au plus 4 actions (correction, texte, page ou article à
  écrire, avec les textes exacts). Chaque action devient une tâche ; aucun site n'est modifié ;
- s'il n'y a aucun problème nouveau et que des actions attendent encore, l'IA n'est pas appelée : tu reçois le contrôle
  et le rappel des actions en attente (`/seo encore` pour de nouvelles idées quand même) ;
- `/seo` lance le contrôle tout de suite. La position réelle sur Google n'est pas connue tant que la Search Console
  n'est pas reliée.

**Rapporteur d'affaires :**
- le samedi à 10 h (`JOUR_RAPPORT`, `HEURE_RAPPORT`), il cherche sur le web (`RAPPORT_RECHERCHES`, 8 au plus) une à trois
  occasions concrètes : un jeu très recherché absent de Ça Joue, une fonctionnalité que les artisans réclament pour
  FlashDevis, un marché où les gens paient un abonnement… ;
- chaque affaire arrive avec ses preuves (adresses des pages, vérifiées : une adresse qui ne s'ouvre pas est refusée),
  ce qu'elle peut rapporter, l'effort et la prochaine étape. Elle devient une tâche ; Adiel décide ;
- `/affaires` lance le rapport tout de suite.

**Publicité :**
- le dimanche à 11 h (`JOUR_PUB`, `HEURE_PUB`), l'agent Publicité part des vues notées par Adiel (« publiée #12, 3 400 vues »)
  et propose au plus 2 pubs : quoi booster, sur quelle plateforme, pour quel public (18 ans et plus), quel budget
  (`PUB_BUDGET_MAX_EUR` au total, 20 € par défaut) et quand arrêter. Sans aucune vue notée, il ne propose rien
  (et l'IA n'est pas appelée) ;
- il n'a accès à aucun compte publicitaire : Adiel lance la pub lui-même, puis dit au Directeur ce qu'elle a donné
  (« pub #12 : 8 €, 6 000 vues, 3 achats »), que l'agent relit la semaine suivante ;
- `/pub` lance la proposition tout de suite.

**Bilan du vendredi :**
- chaque vendredi à 17 h, le bilan des 7 derniers jours : argent encaissé et abonnements (Stripe), messages du site et
  réponses envoyées, tâches, idées de publications, dépense IA, comparés à la semaine d'avant ;
- les chiffres sont calculés sans IA ; le Directeur ajoute seulement 2 ou 3 priorités pour la semaine suivante ;
- la commande `/bilan` l'envoie tout de suite.

**Tableau de bord web :**
- envoie `/tableau` au bot : il te répond un lien personnel, valable 10 minutes et une seule fois ;
- tu y vois la dépense IA par jour et par agent, les tâches, les propositions, le journal et ce que savent les agents ;
- la session dure 30 jours sur ton téléphone ou ton ordinateur ; « Se déconnecter » la ferme. Le tableau ne fait que
  montrer : les validations restent sur Telegram.

## Ce qu'il te faut

1. **Une clé API Anthropic** : sur [console.anthropic.com](https://console.anthropic.com), crée un compte (ce n'est pas
   l'abonnement Claude.ai), ajoute du crédit dans **Billing**, fixe une limite mensuelle dans **Limits**, puis crée une clé
   dans **API Keys**.
2. **Un bot Telegram** : écris `/newbot` à **@BotFather** (le compte officiel, avec la coche bleue), choisis un nom puis
   un identifiant qui finit par `bot`. Il te donne un token.
3. **Un hébergeur** qui fait tourner le hub en permanence : **Railway** (recommandé, aucune commande à taper),
   ou un VPS si tu préfères tout gérer toi-même.

## Mettre en ligne sur Railway (recommandé, sans aucune commande)

Railway récupère le code sur GitHub, le construit (`Dockerfile`, réglages dans `railway.json`) et le fait tourner.
Chaque mise à jour de la branche `main` est mise en ligne automatiquement. Coût : environ 5 $ par mois (forfait Hobby).

1. Sur [railway.com](https://railway.com), connecte-toi **avec ton compte GitHub** et choisis le forfait **Hobby**.
2. **New Project**, puis **Deploy from GitHub repo**, puis **opsvera-agent** (autorise Railway à lire ce dépôt si on te le demande).
3. Dans le projet : **+ New**, puis **Database**, puis **PostgreSQL**.
4. Ouvre le service **opsvera-agent**, onglet **Variables**, et ajoute :

   | Variable | Valeur |
   |---|---|
   | `ANTHROPIC_API_KEY` | ta clé Claude |
   | `TELEGRAM_BOT_TOKEN` | le token donné par @BotFather |
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (à copier tel quel : Railway le remplace par l'adresse de la base) |

   Facultatif : `BREVO_API_KEY` pour que les e-mails validés partent, et les autres réglages de `.env.example`
   (`BUDGET_JOUR_USD`, `MODELE_DIRECTEUR`…).
5. Railway redémarre le service tout seul. Dans l'onglet **Deployments**, puis **View logs**, tu dois voir
   « Hub Opsvera démarré ».
6. Ouvre ton bot sur Telegram et envoie **/start**.

**Relier Stripe (étape 3).** Dans Stripe : **Développeurs**, **Clés API**, **Créer une clé restreinte**. Nomme-la
« Hub Opsvera (lecture) » et donne-lui seulement l'accès **Lecture** à *Charges*, *Subscriptions* et *Invoices*
(aucune écriture). Copie la clé (`rk_live_…`) dans la variable `STRIPE_CLE` du service sur Railway. Si une appli a son
propre compte Stripe, mets sa clé dans `STRIPE_CLE_2` (et des noms dans `STRIPE_NOM` / `STRIPE_NOM_2`). Ajoute aussi
`URSSAF_PERIODICITE` (`mensuelle` ou `trimestrielle`).

**Relier GitHub (connaissances à jour).** Sur GitHub : **Settings**, **Developer settings**, **Personal access tokens**,
**Fine-grained tokens**, **Generate new token**. Nom « Hub Opsvera (lecture) », propriétaire `adiel-sml`, accès
**Only select repositories** (flashdevis, ca-joue, SplitEaseV2), permission **Contents : Read-only** et rien d'autre.
Copie le jeton (`github_pat_…`) dans la variable `GITHUB_TOKEN` du service sur Railway.

**Relier le formulaire du site (étape 2).** Dans **Settings**, **Networking**, **Generate Domain** donne une adresse
publique au hub. Ajoute la variable `HUB_SECRET` (au moins 32 caractères aléatoires). Côté Vercel, dans le projet du
site, ajoute `HUB_URL` (l'adresse publique suivie de `/entrees/contact`) et le même `HUB_SECRET`, puis redéploie.

Ne mets jamais plus d'une instance du service (réglage *Replicas* à 1) : deux bots lancés avec le même token se gênent.

## Installer sur un VPS (alternative)

Connecte-toi au serveur (`ssh root@ADRESSE_DU_SERVEUR`), puis :

```bash
# 1. Installer Docker (une seule fois)
curl -fsSL https://get.docker.com | sh

# 2. Récupérer le code (dépôt privé : GitHub te demande ton identifiant
#    et un jeton d'accès, à créer dans GitHub > Settings > Developer settings > Personal access tokens,
#    avec l'accès en lecture au seul dépôt opsvera-agent)
git clone https://github.com/adiel-sml/opsvera-agent.git
cd opsvera-agent

# 3. Créer le fichier de configuration et le remplir
cp .env.example .env
openssl rand -hex 24     # copie le résultat dans POSTGRES_PASSWORD
nano .env                # colle ANTHROPIC_API_KEY, TELEGRAM_BOT_TOKEN, POSTGRES_PASSWORD (Ctrl+O, Entrée, Ctrl+X)
chmod 600 .env

# 4. Lancer
docker compose up -d --build
docker compose logs -f hub   # tu dois voir « Hub Opsvera démarré » (Ctrl+C pour quitter l'affichage)
```

Ensuite, ouvre ton bot sur Telegram et envoie **/start** : le bot se lie à ton compte et ignorera toute autre personne.
Écris-lui par exemple : « Crée une tâche pour relancer les essais FlashDevis de la semaine dernière ».

### Mettre à jour (VPS)

```bash
cd opsvera-agent && git pull && docker compose up -d --build
```

### Commandes du bot

| Commande | Effet |
|---|---|
| (texte libre) | Demande transmise au Directeur |
| `/taches` | Tâches en cours |
| `/attente` | Actions qui attendent ta validation (renvoyées avec leurs boutons) |
| `/cout` | Dépense IA du jour |
| `/brief` | Le brief du matin, tout de suite |
| `/idees` | Des idées de publications, tout de suite |
| `/scripts` | Les scripts facecam Ça Joue du jour, tout de suite |
| `/commentaire …` | La réponse à un commentaire (ou envoyer une capture d'écran) |
| `/pub` | Quelle vidéo booster, pour qui et avec quel petit budget |
| `/affaires` | Le rapport d'affaires de la semaine, tout de suite |
| `/seo` | Contrôler les sites et voir quoi améliorer sur Google |
| `/prospection` | Chercher tout de suite des artisans à contacter pour FlashDevis |
| `/bilan` | Le bilan de la semaine, tout de suite |
| `/actualiser` | Relire le code des applis pour mettre à jour ce que savent les agents |
| `/tableau` | Lien vers le tableau de bord web (10 minutes, une seule fois) |
| `/aide` | Rappel des commandes |

## Sécurité

- **Les clés ne vont que dans `.env`**, sur le serveur. Ce fichier n'est jamais versionné. Ne colle jamais une clé dans une
  conversation, un ticket ou un e-mail.
- **L'IA n'exécute rien d'engageant.** Elle crée une proposition ; c'est du code ordinaire (`src/executeur.ts`) qui
  l'exécute, uniquement après ton clic, et une seule fois.
- **Le bot n'obéit qu'à un seul compte** : celui qui envoie `/start` en premier (ou `TELEGRAM_PROPRIETAIRE_ID`).
  Pour le lier à un autre compte, mets son identifiant dans `TELEGRAM_PROPRIETAIRE_ID` et relance.
- **La base n'est pas exposée** sur Internet : seul le hub y accède, à l'intérieur de Docker.
- Les contenus extérieurs (e-mails, documents, messages du formulaire) sont donnés aux agents comme des données,
  jamais comme des ordres.
- **L'entrée web du hub** (`/entrees/contact`) n'accepte que les requêtes signées avec `HUB_SECRET`. Sans cette variable,
  elle reste fermée. La réponse que prépare le Commercial ne peut viser que l'adresse du visiteur.
- **Le tableau de bord** ne s'ouvre qu'avec un lien envoyé par le bot au seul compte lié. Le hub ne garde que l'empreinte
  (SHA-256) des liens et des sessions ; le cookie est `HttpOnly`, `Secure`, `SameSite=Strict`. Les pages n'ont aucun
  JavaScript et interdisent tout contenu extérieur.

## Coûts et garde-fous

- Chaque appel à Claude est noté dans la table `journal` avec son coût en dollars.
- Au-delà de `BUDGET_JOUR_USD` (1 $ par défaut), le Directeur s'arrête jusqu'au lendemain (minuit, heure de Paris).
- Une demande s'arrête après `MAX_TOURS` étapes (10 par défaut).
- Garde aussi une limite mensuelle dans la console Anthropic : c'est le filet de sécurité ultime.
- Si un filtre de sécurité de Claude refuse une demande, l'API la rejoue d'elle-même sur un modèle de repli
  (paramètre `fallbacks` dans `src/ia.ts`). Pour désactiver ce comportement, retire les lignes `betas` et `fallbacks`.

Pour consulter le journal :

```bash
docker compose exec db psql -U hub -d hub -c "SELECT cree_le, agent, type, cout_usd FROM journal ORDER BY id DESC LIMIT 20;"
```

## Développement

```bash
npm install
npm test              # tests sans clé ni réseau (Claude et Telegram sont simulés)
npm run typecheck
TEST_DATABASE_URL=postgres://… npm test   # teste aussi la base PostgreSQL (base jetable : elle est vidée)
```

Organisation du code :

```
src/index.ts            démarrage
src/config.ts           lecture de .env
src/hub.ts              ce qui se passe quand tu envoies une demande
src/ia.ts               appels à Claude et calcul des coûts
src/agents/boucle.ts    boucle d'un agent (outils, journal, budget, limite d'étapes)
src/agents/directeur.ts instructions et outils du Directeur
src/executeur.ts        exécution des actions validées (e-mail par Brevo)
src/canaux/bot.ts       bot Telegram : commandes, boutons Valider / Refuser
src/canaux/telegram.ts  accès à l'API Telegram
src/db/                 schéma et accès à la base
```
