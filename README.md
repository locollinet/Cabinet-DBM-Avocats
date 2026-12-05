# DBM Avocats — Espace Cabinet (Delrue · Boyer · Marien)

Prototype métier sur-mesure conçu pour le **Cabinet DBM (Delrue Boyer Marien)** — **Maître Étienne Boyer**, **Maître Leslie Marien**, **Maître Baptiste Delrue** et leurs équipes réparties entre **Paris**, **La Rochelle** et **Marseille**.

---

## 1. Fonctionnalités Principales

- **Cockpit Multi-Bureaux (« Aujourd’hui »)** : Vue consolidée ou filtrée par bureau (Paris / La Rochelle / Marseille), échéances RPVA et prescriptions critiques (`J-2`, `J-4`…), alertes seuils de facturation, justificatifs manquants et **pointage flash (`+30m` / `+1h` + Chronomètre Live)** avec annulation immédiate.
- **Portefeuille Dossiers & Fiche Contentieux (6 Volets)** :
  1. *Synthèse & Parties* (Client, Apériteur, Pool Co-assurance en %, Parties adverses & Confrères, Experts judiciaires & sapiteurs, Évolution de l’enjeu).
  2. *Procédure, Délais & RPVA* (Suivi chronologique & marquage `Signifié / Fait`).
  3. *Diligences & Pointage en binôme Associé / Collaborateur*.
  4. *Frais, Débours (0% TVA) & CARPA*.
  5. *Pièces & Bordereau RPVA* avec **export natif Word (`.docx`)**.
  6. *Écrits & Notes Assureurs* (génération de trame + **export Word `.docx`**).
- **Contrôle Déontologique RIN** : Détection instantanée des conflits d’intérêts dès l’ouverture d’un dossier (`checkConflictOfInterest`).
- **Calculateur de Délais & Prescriptions** : Transport (`Art. L.133-6 C. com.`), Assurance (`Art. L.114-1`), FIE (`Art. L.431-2`), Responsabilité (`Art. 2224 C. civ.`), Décennale (`Art. 1792-4-1`), Appel & RPVA (`Art. 538 / 490 / 908 / 909 CPC`) avec prorogation automatique **Art. 642 CPC** (week-ends et jours fériés français).
- **Atelier de Facturation Déterministe & Co-Assurance** :
  - Séparation stricte Honoraires/Frais (TVA 20%) et **Débours tiers exonérés (0% TVA — art. 267-II CGI)**.
  - Ventilation multi-compagnies en **co-assurance** au centime exact (ex. AXA XL 60% / Allianz 40%).
  - Verrou anti-double facturation, déduction de provisions, avoirs rectificatifs, et export **Note d’Honoraires Word (`.docx`)**.
- **Frais, Registre CARPA & TVA** : Ségrégation stricte des fonds tiers CARPA (délai de bonne fin), synthèse TVA mensuelle et **export comptable Excel (`.csv`)**.
- **DBM Copilot IA** : Modèles **Gemini 3.5 Flash Lite / Gemini 3.8 Flash** (`@google/genai`) avec **7 outils métier déterministes** et basculement transparent sur un **moteur déterministe local** (dictée multi-dossiers avec validation humaine obligatoire, contrôle RIN, rédaction de notes assureur/dires).

---

## 2. Démarrage Local

```bash
npm install
cp .env.example .env
npm run dev
```

Application disponible sur `http://localhost:3000`.

### Tests & Build

```bash
npm run typecheck
npm test
npm run build
```

---

## 3. Déploiement GitHub → Google AI Studio & Firebase

1. **GitHub** : Créer le dépôt privé `locollinet/Cabinet-DBM-Avocats` et pousser la branche `main`.
2. **Google AI Studio (Build Mode)** : Importer le dépôt GitHub. Ajouter `GEMINI_API_KEY` dans les Secrets/Variables d’environnement pour activer Gemini 3.8 Flash (en l’absence de clé, le moteur déterministe reste 100% opérationnel). Cliquer sur **Publish**.
3. **Firebase Firestore** : Les fichiers `firebase.json`, `firestore.indexes.json`, `firestore.rules`, `src/infra/firebase.ts` et `src/infra/firestoreSync.ts` sont déjà prêts. Activer Firestore depuis AI Studio (ou via `npx firebase-tools login` puis `npx firebase-tools deploy --only firestore`) et renseigner les variables `VITE_FIREBASE_*`.
