# Carnet EV

Carnet de bord pour Tesla, à la manière de TeslaMate, sans Mac ni serveur à la maison.
Une app web s'ajoute à l'écran d'accueil de l'iPhone ; un petit programme gratuit chez Cloudflare
enregistre les trajets et les charges, même quand l'app est fermée.

- Voiture : batterie, autonomie, kilométrage, position, températures, pneus, verrouillage
- Trajets : carte, distance, durée, vitesse, consommation
- Charges : lente (AC) ou rapide (DC), kWh, puissance, coût estimé
- Batterie : santé (SOH) estimée, capacité utile, évolution
- Export CSV

Accès **en lecture seule** : l'app ne peut pas commander la voiture.

## Installation (depuis Safari sur l'iPhone)

1. **Cloudflare** : crée un compte gratuit sur dash.cloudflare.com.
2. **Déploiement** : Workers & Pages › Create › importe ce dépôt GitHub (il peut rester privé).
   Garde le nom `carnet-ev` et la commande de déploiement `npx wrangler deploy`. La base de données est créée toute seule.
3. **Mot de passe** : dans le Worker, Settings › Variables and Secrets › ajoute un *Secret*
   nommé `APP_PASSWORD`, long et unique (10 caractères minimum).
4. **App** : ouvre l'adresse `https://carnet-ev.….workers.dev`, puis suis les 3 étapes affichées
   (accès développeur Tesla, identifiants, autorisation).
5. **Écran d'accueil** : Partager › Sur l'écran d'accueil.
6. **Réglages** : renseigne l'autonomie à 100 % de la voiture neuve, sinon la santé de batterie ne peut pas être calculée.

**Widget** : Réglages › Widget iPhone donne un script à coller dans l'app gratuite Scriptable.

Démo sans compte Tesla : ajoute `/?demo=1` à l'adresse.

## À savoir

- L'historique commence à l'installation : Tesla ne fournit pas les trajets passés.
- Un relevé par minute au mieux pendant un trajet : le tracé et la vitesse max sont approchés.
- Si la voiture est éveillée mais immobile, les relevés sont espacés de 21 min pour la laisser s'endormir.
  Un trajet commencé dans cet intervalle est complété grâce au compteur, avec une heure de départ estimée.
- Tesla facture 1 $ les 500 relevés et offre 10 $ par mois, soit 5 000 relevés. L'app s'arrête à 4 500 (réglable).
  Sans moyen de paiement enregistré, Tesla suspend l'accès au lieu de facturer.
- Les coordonnées GPS des lieux sont envoyées à OpenStreetMap pour obtenir les adresses, et l'iPhone y charge le fond de carte.
- Les données et le jeton Tesla sont dans ta base Cloudflare. Pour couper l'accès, retire l'app dans ton compte Tesla.

## Développement

```bash
npm install
```

```bash
npm test
```
