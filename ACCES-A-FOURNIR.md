# Accès et informations à fournir (liste unique)

Tout le reste du QG fonctionne sans rien de plus. Seules ces connexions externes attendent un accès.
Les valeurs secrètes se saisissent dans Vercel → Settings → Environment Variables (jamais dans le code, jamais dans une conversation), puis redéployer.

| # | Nom exact | Fonction débloquée | Pourquoi | Où l'obtenir | Format |
|---|-----------|--------------------|----------|--------------|--------|
| 1 | `ANTHROPIC_API_KEY` | « Idées du jour » générées par l'IA | Sans clé, la page indique « configuration manquante » (aucune idée inventée) | console.anthropic.com → API keys | `sk-ant-…` |
| 2 | `YOUTUBE_API_KEY` + `YOUTUBE_CHANNEL_HANDLE` (ou `YOUTUBE_CHANNEL_ID`) | Statistiques YouTube publiques en direct : abonnés, vues, vidéos, par vidéo (vues, likes, commentaires) | Lecture des chiffres publics sans OAuth | Google Cloud Console → activer « YouTube Data API v3 » → Identifiants → Clé d'API ; le pseudo de la chaîne | clé `AIza…` ; `@pseudo` |
| 3 | `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` | Google Drive (dossiers d'épisodes, sélecteur de fichiers) et YouTube Analytics (durée de visionnage) | L'erreur « Identifiant Google manquant » vient de l'absence de ces deux valeurs | Google Cloud Console → Identifiants → ID client OAuth (application Web) ; URI de redirection : `https://interface-de-l-ombre-la-lumi-re.vercel.app/api/integrations/callback/google` | deux chaînes |
| 4 | `META_APP_ID` + `META_APP_SECRET` | Statistiques Instagram (abonnés, portée, interactions, par publication) | L'API Instagram exige une application Meta et un compte Instagram Pro relié à une Page Facebook | developers.facebook.com → créer une application (Facebook Login), permissions `instagram_basic`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement` | deux chaînes |
| 5 | `TIKTOK_CLIENT_KEY` + `TIKTOK_CLIENT_SECRET` | Statistiques TikTok (abonnés, vidéos, vues, likes, commentaires, partages) | L'API TikTok exige une application validée par TikTok (Login Kit + Display API) | developers.tiktok.com | deux chaînes |
| 6 | `RESEND_API_KEY` (facultatif) | E-mails d'invitation et de rappel | Aujourd'hui les liens d'invitation se copient depuis le QG | resend.com | `re_…` |
| 7 | Dates et montants du tournage de Joanne Bell | Lignes de finance « frais de studio » et « coût Arthur » | Montants non communiqués : ils restent « en attente » (aucun chiffre inventé) | À saisir dans Finances → modifier la ligne | euros, date |
| 8 | Fichiers de marque non trouvés dans le Drive | Logos animés, polices d'origine, modèles de miniatures | Le Drive ne contient que les logos déjà importés et deux images de miniatures de Joanne Bell | Déposer les fichiers dans le Drive (ou les ajouter dans Ressources → Identité visuelle) | PNG/MP4/OTF/TTF |
| 9 | Heure du point hebdomadaire | Événement dominical « POINT HEBDOMADAIRE » | Disponibilités non consultables (aucun agenda connecté) | À fixer ensemble ; modifier l'événement | HH:MM |

Mots de passe : changez celui du compte d'Eliott dès que possible (il a été partagé dans une conversation).

## Veille & opportunités

| Élément | Fonction débloquée | Remarque |
|---------|--------------------|----------|
| `ANTHROPIC_API_KEY` (recommandé) ou une clé Gemini disposant d'un quota | Analyse par IA avec recherche web : priorités 1 à 4 justifiées, personnalités présentes, possibilités d'interview, **toute la partie Europe**, détection des annulations | L'API Anthropic est payante (prépaiement possible, plafond réglable). Le palier gratuit Gemini de ce compte répond « quota dépassé ». Variable facultative `VEILLE_MODEL` pour choisir le modèle. |
| Rien | Flux officiel « Que faire à Paris » (Ville de Paris) : événements culturels de Paris, ajoutés chaque matin avec leur page officielle | Actif. Les fiches sont marquées « À évaluer » tant qu'aucune IA ne les a analysées. |

## Refonte du 1er décembre 2026 — ce qui reste à fournir

1. **Mot de passe du QG, à me redonner dans la conversation** : il me sert uniquement à me connecter en production pour déposer dans Ressources les fichiers (charte PDF, logos, miniature Joanne Bell, visuels de communication) et pour la vérification finale. Il n'est jamais écrit dans un fichier.
2. **Accès réseau aux sites officiels des festivals** (hellfest.fr, eurockeennes.fr, primaverasound.com, vieillescharrues.asso.fr, solidays.org…) : depuis mon environnement ces sites ne se résolvent pas, donc je ne peux pas lire leurs pages d'accréditation presse. Une seule fiche (Hellfest 2027) est saisie, avec uniquement ce qui est sourcé ; le reste doit attendre cet accès (ou être saisi par vous via « Ajouter un événement »).
3. **Droits d'Arthur sur les Finances** : pour qu'Arthur puisse joindre lui-même la facture du studio Joanne Bell, son compte doit avoir « Voir les finances » et « Modifier les finances » (Paramètres → Équipe). Le rappel, lui, s'affiche déjà sur son espace quel que soit son profil.
