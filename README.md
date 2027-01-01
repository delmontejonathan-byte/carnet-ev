# Carnet EV

**Le carnet de bord gratuit de ta Tesla, sur ton iPhone.** Trajets, charges, santé de la batterie : tout s'enregistre tout seul, et tes données restent chez toi.

[![Déployer sur Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/delmontejonathan-byte/carnet-ev)

### 👉 [Suivre le guide d'installation](docs/INSTALLATION.md) · [Essayer la démo](https://delmontejonathan-byte.github.io/carnet-ev/public/?demo=1)

| Voiture | Trajets | Charges | Batterie |
|---|---|---|---|
| ![Écran Voiture](docs/images/voiture.png) | ![Écran Trajets](docs/images/trajets.png) | ![Écran Charges](docs/images/charges.png) | ![Écran Batterie](docs/images/batterie.png) |

*Captures réalisées avec des données fictives.*

## Ce que fait l'app

- **Voiture :** batterie, autonomie, kilométrage, position, températures, pneus, verrouillage
- **Trajets :** carte, distance, durée, vitesse, consommation
- **Charges :** lente (AC) ou rapide (DC), kWh, puissance, coût estimé
- **Batterie :** santé (SOH) estimée, capacité utile, évolution
- **[Widget iPhone](docs/INSTALLATION.md#étape-6-facultative--ajoute-le-widget)** (avec l'app gratuite Scriptable) et **export CSV**

Elle est **en lecture seule** : elle ne peut ni ouvrir, ni démarrer, ni commander la voiture.

## Comment ça marche

Chacun installe sa propre copie, à la manière de TeslaMate mais sans ordinateur ni serveur à la maison. Un petit programme gratuit chez Cloudflare interroge Tesla et enregistre les données, même quand l'app est fermée. L'auteur n'a accès à rien.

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

Pour essayer en local : copie `.dev.vars.example` vers `.dev.vars`, renseigne un mot de passe, puis :

```bash
npm run dev
```

## Licence

[MIT](LICENSE). Projet indépendant, ni affilié à Tesla, Inc. ni approuvé par elle. « Tesla » est une marque de Tesla, Inc.
