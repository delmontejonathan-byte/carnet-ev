# Installer Carnet EV

Tu vas créer **ta propre copie** de l'app. Tes trajets restent dans ton compte Cloudflare : personne d'autre n'y a accès, pas même l'auteur de l'app. Seules des coordonnées GPS sont envoyées à OpenStreetMap, pour afficher les adresses et la carte.

Aucune connaissance technique n'est nécessaire. Un ordinateur est plus confortable, mais l'iPhone suffit.

## Avant de commencer

Il te faut :

- [ ] une Tesla associée à ton compte Tesla ;
- [ ] un compte **GitHub** gratuit : [github.com/signup](https://github.com/signup) ;
- [ ] un compte **Cloudflare** gratuit : [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up) ;
- [ ] sur ton compte **Tesla**, l'e-mail vérifié et la double authentification activée.

**Prix :** 0 €. Ne donne de carte bancaire ni à Cloudflare ni à Tesla.

## Étape 1 : crée ta copie

1. Touche ce bouton :

   [![Déployer sur Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/delmontejonathan-byte/carnet-ev)

2. Connecte-toi à Cloudflare, puis autorise l'accès à ton compte GitHub.
3. Garde les noms proposés. Si l'option existe, laisse le dépôt **privé**.
4. Dans `APP_PASSWORD`, invente un mot de passe d'au moins 10 caractères et **note-le**. C'est lui qui protège tes trajets.
5. Lance le déploiement et attends la fin.

✅ **C'est bon si** Cloudflare affiche une adresse qui finit par `.workers.dev`. C'est l'adresse de ton app : garde-la.

## Étape 2 : ouvre ton app

1. Ouvre cette adresse dans Safari.
2. Entre ton mot de passe et accepte de l'enregistrer si l'iPhone le propose.

<img src="images/mot-de-passe.png" width="260" alt="Écran Carnet EV avec le champ Mot de passe et le bouton Ouvrir">

✅ **C'est bon si** tu vois l'écran « Connexion à Tesla ». Laisse cette page ouverte, tu vas y revenir.

> L'app affiche « Dernière étape dans Cloudflare » ? Le mot de passe manque ou est trop court : voir [Dépannage](#dépannage).

## Étape 3 : demande ton accès à Tesla

Tesla demande à chaque utilisateur de créer un accès gratuit. C'est l'étape la plus longue.

<img src="images/connexion-tesla.png" width="260" alt="Écran Connexion à Tesla avec ses trois parties : accès développeur, identifiants, autorisation">

1. Dans un **nouvel onglet**, ouvre [developer.tesla.com/request](https://developer.tesla.com/request) et connecte-toi avec ton compte Tesla.
2. Remplis la demande ainsi :

   | Ce que Tesla demande | Ce que tu mets |
   |---|---|
   | Nom de l'application | Un nom **unique**, par exemple `Carnet EV 4821`. Tesla peut refuser un nom déjà pris. |
   | Description et usage | `Carnet de bord personnel pour ma propre voiture, en lecture seule.` |
   | Type d'autorisation | **Authorization Code and Machine-to-Machine** |
   | Allowed Origin URL | L'adresse affichée dans ton app (bouton **Copier**) |
   | Allowed Redirect URI | L'autre adresse affichée dans ton app (bouton **Copier**) |
   | Autorisations | **Vehicle Information** et **Vehicle Location**, rien d'autre |
   | Moyen de paiement | **Aucun** |

3. Valide, puis ouvre **View Details › Credentials & APIs**.

✅ **C'est bon si** tu vois un **Client ID** et un **Client Secret**. Ne les montre à personne.

## Étape 4 : relie ta voiture

1. Reviens dans ton app et colle le **Client ID** et le **Client Secret** dans la partie 2, puis touche **Enregistrer**.
2. Touche **Se connecter à Tesla**, connecte-toi et accepte les deux autorisations.
3. Choisis ta voiture.

✅ **C'est bon si** l'écran « Voiture » s'affiche. S'il indique « En attente du premier relevé », c'est normal : ouvre une portière ou l'app Tesla pour réveiller la voiture, puis attends une minute ou deux.

## Étape 5 : finitions sur l'iPhone

1. **Icône :** dans Safari, touche **Partager › Sur l'écran d'accueil**. Ouvre l'app depuis cette icône et entre le mot de passe une dernière fois.
2. **Réglages :** indique l'autonomie à 100 % de ta voiture **neuve** (sinon la santé de la batterie ne peut pas être calculée) et tes prix d'électricité.
3. **Widget (facultatif) :** passe à l'étape 6.

🎉 C'est fini. L'app enregistre désormais tes trajets et tes charges, même fermée.

## Étape 6 (facultative) : ajoute le widget

Le widget affiche la batterie et l'autonomie sans ouvrir l'app. Fais cette étape **sur l'iPhone**.

### A. Prépare le script

1. Installe l'app gratuite [Scriptable](https://apps.apple.com/app/scriptable/id1405459188).
2. Ouvre Carnet EV › **Réglages › Widget iPhone**, puis touche **Copier le script**.
3. Ouvre Scriptable et touche **+** en haut à droite.
4. Garde le doigt dans la page vide, puis touche **Coller**.
5. Touche le nom du script en haut, et renomme-le **Carnet EV**.
6. Touche le bouton de lecture **▶** pour l'essayer, puis enregistre avec **Done**.

✅ **C'est bon si** un aperçu affiche le pourcentage de batterie.

### B. Place-le sur l'écran d'accueil

1. Garde le doigt sur un endroit vide de l'écran d'accueil, jusqu'à ce que les icônes bougent.
2. Touche **Modifier** (ou **+**) en haut à gauche, puis **Ajouter un widget**.
3. Cherche **Scriptable**, choisis la petite ou la moyenne taille, puis touche **Ajouter le widget**.
4. Garde le doigt sur le nouveau widget et touche **Modifier le widget**.
5. Dans **Script**, choisis **Carnet EV**, puis touche à côté pour fermer.

✅ **C'est bon si** le widget affiche la batterie, l'autonomie et l'heure du dernier relevé.

### C. Ou sur l'écran verrouillé

1. Garde le doigt sur l'écran verrouillé, puis touche **Personnaliser › Écran verrouillé**.
2. Touche la zone sous l'heure, cherche **Scriptable** et ajoute un widget.
3. Touche ce widget, choisis **Carnet EV** dans **Script**, puis touche **OK**.

### Bon à savoir

- **Ne partage jamais le script :** il contient une clé personnelle qui donne accès à la batterie et au kilométrage, mais pas à la position.
- L'iPhone décide du moment où le widget se met à jour, au mieux toutes les 15 minutes environ.
- Toucher le widget ouvre Carnet EV dans le navigateur. La première fois, il faut y entrer le mot de passe.
- Si tu changes `APP_PASSWORD`, copie de nouveau le script.
- **Android :** Scriptable n'existe que sur iPhone et iPad, il n'y a donc pas de widget. Dans Chrome, utilise **⋮ › Ajouter à l'écran d'accueil** pour avoir au moins l'icône de l'app.

## Dépannage

| Problème | Solution |
|---|---|
| « Dernière étape dans Cloudflare » | Dans Cloudflare, ouvre ton Worker › **Settings › Variables and Secrets**. Ajoute un **Secret** nommé `APP_PASSWORD` d'au moins 10 caractères, puis recharge l'app. |
| « Mot de passe incorrect » ou oublié | Remplace le secret `APP_PASSWORD` au même endroit. Tes trajets sont conservés, mais il faudra recopier le script du widget. |
| « Trop d'essais » | Attends 15 minutes. |
| Erreur après **Enregistrer** | Vérifie que le Client ID et le Client Secret sont copiés en entier, et que les deux adresses données à Tesla sont exactement celles de l'app. |
| « Connexion expirée, recommence » | Touche de nouveau **Se connecter à Tesla**, et termine en moins de 15 minutes. |
| « La position n'est pas autorisée » | **Réglages › Reconnecter Tesla**, puis coche la localisation du véhicule. |
| Aucun relevé | La voiture dort et l'app ne la réveille jamais. Ouvre une portière. |
| Mot de passe redemandé à chaque ouverture | Quitte la navigation privée de Safari, et n'utilise pas « Verrouiller l'app » dans Réglages : ce bouton te déconnecte. |
| Mot de passe redemandé depuis le widget | Normal la première fois : l'icône et le navigateur ont chacun leur connexion. |
| Le widget affiche « Clé du widget invalide » | Copie de nouveau le script depuis Réglages et remplace l'ancien dans Scriptable. |
| Le widget affiche « Pas encore de relevé » | Réveille la voiture en ouvrant une portière, puis attends quelques minutes. |
| Le widget demande de choisir un script | Garde le doigt dessus › **Modifier le widget › Script › Carnet EV**. |
| « Budget mensuel atteint » | Les relevés reprennent le mois suivant. Ne dépasse pas 5 000 relevés par mois dans Réglages pour rester dans la remise offerte par Tesla. |

Toujours bloqué ? [Décris ton problème ici](https://github.com/delmontejonathan-byte/carnet-ev/issues), **sans jamais** donner ton mot de passe, ton Client Secret, le script du widget ni le numéro VIN de ta voiture.

## Tout arrêter

1. Dans ton compte Tesla, retire l'accès de l'application.
2. Dans Cloudflare, supprime le Worker, puis la base de données D1. **Cela efface définitivement tes trajets :** exporte-les avant depuis Réglages.

## Mises à jour

Ta copie est indépendante et ne se met pas à jour toute seule.
