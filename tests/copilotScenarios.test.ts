import { describe, expect, it } from 'vitest';
import { createInitialCabinetState } from '../src/domain/seed';
import { getAllToolDeclarations } from '../src/features/ai/schema';
import { executeDeterministicTool, runOfflineCopilot } from '../src/features/ai/tools';

describe('Batterie de Tests Cabinet Avocat (Usage Quotidien Non-Tech)', () => {
  const state = createInitialCabinetState();

  const ask = (prompt: string, selectedDossierId: string | null = null) =>
    runOfflineCopilot({
      prompt,
      state,
      selectedDossierId,
      officeFilter: 'all',
      currentLawyerId: 'law_boyer',
    });

  describe('1. Questions simples sur un dossier (sans connaître le code DBM)', () => {
    it('trouve le numéro de RG de l’incendie LogiNord', () => {
      const res = ask("C'est quoi le numéro de RG de l'incendie LogiNord ?");
      expect(res.text).toContain('DBM-26-002');
      expect(res.text).toContain('RG 25/11294');
      expect(res.text).toContain('Tribunal Judiciaire de Paris');
    });

    it('trouve qui est l’avocat adverse sur le dossier Miramas (même avec "peux-tu me dire")', () => {
      const res = ask('Peux-tu me dire qui est l’avocat adverse sur le dossier Miramas ?');
      expect(res.draftDocument).toBeUndefined(); // Ne doit PAS générer un Dire à expert !
      expect(res.text).toContain('DBM-26-001');
      expect(res.text).toContain('Me Hélène Valmont');
      expect(res.text).toContain('Me Marc Deschamps');
    });

    it('répond sur la partie adverse de DBM-26-001 sans déclencher un contrôle RIN par erreur', () => {
      const res = ask('Qui est la partie adverse sur DBM-26-001 ?');
      expect(res.text).not.toContain('Contrôle déontologique RIN');
      expect(res.text).toContain('SNCF Réseau');
      expect(res.text).toContain('Ateliers Mécaniques du Rhône');
    });

    it('trouve qui est l’expert judiciaire sur le quai portuaire de La Rochelle', () => {
      const res = ask('Qui est l’expert judiciaire sur le quai de La Rochelle ?');
      expect(res.text).toContain('DBM-26-003');
      expect(res.text).toContain('Pierre-Yves Castel');
      expect(res.text).not.toContain('Pilotage Financier');
    });

    it('indique qui s’occupe du dossier conteneurs Fos-sur-Mer', () => {
      const res = ask('Qui s’occupe du dossier Fos-sur-Mer ?');
      expect(res.text).toContain('DBM-26-004');
      expect(res.text).toContain('Me Étienne Boyer');
      expect(res.text).toContain('Me Camille Cezanne');
    });

    it('donne la répartition co-assurance sur le déraillement FretRail', () => {
      const res = ask('Quelle est la répartition co-assurance sur le dossier FretRail ?');
      expect(res.text).toContain('DBM-26-001');
      expect(res.text).toContain('AXA XL Insurance SE');
      expect(res.text).toContain('60%');
      expect(res.text).toContain('Allianz Global Corporate & Specialty');
      expect(res.text).toContain('40%');
    });

    it('liste les pièces non encore communiquées au RPVA sur DBM-26-001', () => {
      const res = ask('Quelles pièces manquent ou ne sont pas encore communiquées au RPVA sur DBM-26-001 ?');
      expect(res.text).toContain('Pièce n°4');
      expect(res.text).toContain('Valentine Pécheux');
      expect(res.text).toContain('À COMMUNIQUER RPVA');
    });

    it('répond sur le dossier actuellement ouvert quand on dit "ce dossier"', () => {
      const res = ask('Quel est le numéro de RG de ce dossier ?', 'dos_007');
      expect(res.text).toContain('DBM-26-007');
      expect(res.text).toContain('RG 26/01988');
      expect(res.text).toContain('Cour d’appel de Paris');
    });

    it('donne la situation financière et CARPA du dossier rupture brutale', () => {
      const res = ask('Combien avons-nous en CARPA et d’enjeu sur le dossier rupture brutale ?');
      expect(res.text).toContain('DBM-26-008');
      expect(res.text).toContain('CARPA-PAR-2026-09184');
      expect(res.text).toMatch(/120[\s\u202f]000/);
    });
  });

  describe('2. Finance, factures impayées, encours & CARPA en langage courant', () => {
    it('répond clairement à "Qui nous doit de l’argent ?"', () => {
      const res = ask('Qui nous doit de l’argent ?');
      expect(res.text).toContain('DBM-2026-045');
      expect(res.text).toContain('SMABTP');
      expect(res.text).toMatch(/4[\s\u202f]968/);
    });

    it('liste les justificatifs de notes de frais manquants et débours 0% TVA', () => {
      const res = ask('Quels justificatifs de notes de frais manquent et quel est le solde CARPA ?');
      expect(res.text).toContain('CARPA');
      expect(res.text).toContain('DBM-26-001');
      expect(res.text).toContain('DBM-26-006');
      expect(res.text).toContain('Justificatifs de frais manquants');
    });

    it('liste les dossiers qui dépassent le seuil de facturation', () => {
      const res = ask('Quels dossiers dépassent le seuil de facturation ?');
      expect(res.text).toContain('DBM-26-001');
      expect(res.text).toContain('DBM-26-002');
      expect(res.text).toContain('Co-assurance');
    });
  });

  describe('3. Agenda, délais critiques & calculateur de prescriptions (art. 642 CPC)', () => {
    it('liste les urgences des 10 prochains jours', () => {
      const res = ask('Qu’est-ce qu’on a d’urgent dans les 10 prochains jours ?');
      expect(res.text).toContain('DBM-26-007');
      expect(res.text).toContain('DBM-26-005');
      expect(res.text).toContain('DBM-26-004');
    });

    it('ne confond PAS "On a une audience à 14h ?" avec un pointage de 14 heures !', () => {
      const res = ask('On a une audience à 14h bientôt ?');
      expect(res.actionCards).toBeUndefined();
      expect(res.text).toContain('Échéances procédurales');
    });

    it('filtre les audiences d’un associé précis (Me Baptiste Delrue)', () => {
      const res = ask('Quelles sont les prochaines audiences de Me Baptiste Delrue ?');
      expect(res.text).toContain('Baptiste Delrue');
      expect(res.text).toContain('DBM-26-005');
      expect(res.text).not.toContain('DBM-26-007');
    });

    it('calcule un délai d’appel au fond depuis une date en français naturel', () => {
      const res = ask('J’ai reçu un jugement signifié le 10 mars 2026, jusqu’à quand je peux faire appel ?');
      expect(res.text).toContain('2026-04-10');
      expect(res.text).toContain('Art. 538');
    });

    it('calcule une prescription transport (art. L.133-6) avec date au format JJ/MM/AAAA', () => {
      const res = ask('Un sinistre transport a eu lieu le 15/05/2026, quelle est la date limite de prescription ?');
      expect(res.text).toContain('L.133-6');
      expect(res.text).toContain('2027-05-'); // 15 mai 2027 est un samedi -> prorogé au lundi 17 mai 2027
      expect(res.text).toContain('Prorogation appliquée');
    });

    it('explique la règle de prescription décennale même sans date fournie', () => {
      const res = ask('Quel est le délai de la garantie décennale ?');
      expect(res.text).toContain('1792');
      expect(res.text).toContain('10 ans');
    });
  });

  describe('4. Dictée de temps naturelle (sans syntaxe technique)', () => {
    it('comprend "J’ai passé deux heures sur le dossier Miramas avec l’expert"', () => {
      const res = ask('J’ai passé deux heures sur le dossier Miramas avec l’expert');
      expect(res.actionCards).toHaveLength(1);
      const card = res.actionCards?.[0];
      expect(card?.actionType).toBe('time_entry');
      if (card?.actionType === 'time_entry') {
        expect(card.dossierCode).toBe('DBM-26-001');
        expect(card.hours).toBe(2);
        expect(card.category).toBe('expertise_accedit');
      }
    });

    it('comprend "Note une demi-heure de téléphone avec Chubb sur LogiNord et 1 heure 30 sur les vannes"', () => {
      const res = ask('Note une demi-heure de téléphone avec Chubb sur LogiNord et 1 heure 30 étude sur les vannes');
      expect(res.actionCards).toHaveLength(2);
      const [c0, c1] = res.actionCards || [];
      if (c0?.actionType === 'time_entry' && c1?.actionType === 'time_entry') {
        expect(c0.dossierCode).toBe('DBM-26-002');
        expect(c0.hours).toBe(0.5);
        expect(c1.dossierCode).toBe('DBM-26-006');
        expect(c1.hours).toBe(1.5);
      }
    });
  });

  describe('5. Rédaction de courriers, relances & notes Word (.docx)', () => {
    it('prépare un mail de relance pour la facture impayée SMABTP', () => {
      const res = ask('Prépare un mail de relance pour la facture impayée SMABTP');
      expect(res.draftDocument).toBeDefined();
      expect(res.draftDocument?.documentKind).toBe('relance_impaye');
      expect(res.draftDocument?.content).toContain('DBM-2026-045');
      expect(res.draftDocument?.content).toContain('SMABTP');
    });

    it('prépare un mail d’actualisation client pour Chubb', () => {
      const res = ask('Prépare un email de point d’étape client sur LogiNord');
      expect(res.draftDocument).toBeDefined();
      expect(res.draftDocument?.documentKind).toBe('email_client');
      expect(res.draftDocument?.dossierCode).toBe('DBM-26-002');
      expect(res.draftDocument?.content).toContain('Chubb');
    });

    it('prépare un projet de dire à l’expert sur le dossier Miramas', () => {
      const res = ask('Rédige un projet de dire à l’expert pour Miramas');
      expect(res.draftDocument).toBeDefined();
      expect(res.draftDocument?.documentKind).toBe('dire_expert');
      expect(res.draftDocument?.dossierCode).toBe('DBM-26-001');
    });
  });

  describe('6. Contrôle déontologique RIN en langage naturel', () => {
    it('détecte le conflit sur "Peut-on défendre SNCF Réseau ?"', () => {
      const res = ask('Peut-on défendre SNCF Réseau ?');
      expect(res.text).toContain('CONFLIT AVÉRÉ');
      expect(res.text).toContain('DBM-26-001');
    });

    it('confirme la voie libre pour un prospect inconnu du cabinet', () => {
      const res = ask('Est-ce qu’on peut prendre un nouveau client nommé Transporteurs Bretons SAS ?');
      expect(res.text).toContain('Voie libre');
    });
  });

  describe('7. Équipe, taux horaires, bureaux & filtres portefeuille', () => {
    it('donne le profil, le taux horaire et les dossiers de Me Leslie Marien', () => {
      const res = ask('Quels sont les dossiers et le taux horaire de Leslie Marien ?');
      expect(res.text).toContain('Me Leslie Marien');
      expect(res.text).toContain('390 € HT/h');
      expect(res.text).toContain('DBM-26-002');
      expect(res.text).toContain('DBM-26-006');
      expect(res.text).toContain('DBM-26-008');
    });

    it('donne l’adresse et le téléphone du bureau de La Rochelle', () => {
      const res = ask('Quelle est l’adresse et le téléphone du bureau de La Rochelle ?');
      expect(res.text).toContain('7 avenue de la Porte Neuve');
      expect(res.text).toContain('05 46 50 88 86');
    });

    it('liste tous les dossiers du bureau de Marseille', () => {
      const res = ask('Quels dossiers avons-nous au bureau de Marseille ?');
      expect(res.text).toContain('DBM-26-004');
      expect(res.text).toContain('DBM-26-006');
      expect(res.text).not.toContain('DBM-26-001');
    });
  });

  describe('8. Guide pratique pour utilisateurs peu digitaux ("Comment faire...")', () => {
    it('explique clairement où modifier les informations d’un dossier', () => {
      const res = ask('Je ne vois pas où modifier les infos d’un dossier, comment faire ?');
      expect(res.text).toContain('Modifier le dossier');
      expect(res.text).toContain('crayon');
    });

    it('explique comment faire une facture en co-assurance', () => {
      const res = ask('Comment faire une facture en co-assurance ?');
      expect(res.text).toContain('Honoraires & Factures');
      expect(res.text).toContain('co-assurance');
    });

    it('donne un point du jour utile sur un simple "Bonjour"', () => {
      const res = ask('Bonjour, quel est le point du jour au cabinet ?');
      expect(res.text).toContain('Point express du Cabinet DBM');
      expect(res.text).toContain('Prochaines urgences');
      expect(res.text).toContain('Factures en retard');
    });
  });

  describe('9. Couverture complète des 10 outils exposés à Gemini', () => {
    it('déclare et exécute les 10 outils métier sans erreur', () => {
      const declarations = getAllToolDeclarations();
      expect(declarations.length).toBe(10);

      const ctx = { selectedDossierId: 'dos_001', officeFilter: 'all' as const, currentLawyerId: 'law_boyer' };

      const piecesRes = executeDeterministicTool('inspect_pieces', { onlyUncommunicated: true }, state, ctx);
      expect((piecesRes.result as { uncommunicatedCount: number }).uncommunicatedCount).toBeGreaterThan(0);

      const teamRes = executeDeterministicTool('inspect_team_and_offices', { office: 'marseille' }, state, ctx);
      expect((teamRes.result as { offices: unknown[] }).offices).toHaveLength(1);

      const invRes = executeDeterministicTool('inspect_invoices_and_payments', { status: 'en_retard' }, state, ctx);
      expect((invRes.result as { invoices: unknown[] }).invoices).toHaveLength(1);

      const dosRes = executeDeterministicTool('inspect_dossiers', { lawyerName: 'Marien' }, state, ctx);
      expect((dosRes.result as unknown[]).length).toBe(3);
    });
  });
});
