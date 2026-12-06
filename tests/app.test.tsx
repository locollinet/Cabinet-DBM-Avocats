import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../src/App';

describe('Interface Cabinet DBM Avocats — Tests Fonctionnels UI', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('affiche le Cockpit DBM, permet le pointage flash (+30m) avec Annuler, et navigue entre les vues', () => {
    render(<App />);

    expect(screen.getByText(/DBM AVOCATS/i)).toBeInTheDocument();
    expect(screen.getByText(/Tableau de Pilotage/i)).toBeInTheDocument();
    expect(screen.getAllByText(/DBM-26-001/).length).toBeGreaterThan(0);

    // Pointage flash +30m sur le premier dossier
    const flashBtns = screen.getAllByRole('button', { name: /\+30m/i });
    fireEvent.click(flashBtns[0]);
    expect(screen.getByText(/0\.5h pointées/i)).toBeInTheDocument();

    // Navigation vers Facturation
    fireEvent.click(screen.getByRole('button', { name: /Honoraires & Factures/i }));
    expect(
      screen.getByText(/Atelier de Facturation Déterministe & Co-Assurance/i)
    ).toBeInTheDocument();

    // Navigation vers Agenda & Prescriptions
    fireEvent.click(screen.getByRole('button', { name: /Agenda & Prescriptions/i }));
    expect(screen.getByText(/Calculateur de Délais & Prescriptions/i)).toBeInTheDocument();

    // Navigation vers Frais, CARPA & TVA
    fireEvent.click(screen.getByRole('button', { name: /Frais, CARPA & TVA/i }));
    expect(
      screen.getByRole('heading', { name: /Frais, Débours, Registre CARPA & TVA/i })
    ).toBeInTheDocument();
  });

  it('détecte un conflit d’intérêts en direct à l’ouverture de dossier et ouvre DBM Copilot', () => {
    render(<App />);

    // Ouvrir Nouveau Dossier
    fireEvent.click(screen.getByRole('button', { name: /Nouveau dossier \(Contrôle RIN\)/i }));
    const clientInput = screen.getByPlaceholderText(/Ex: AXA XL, SMABTP/i);
    fireEvent.change(clientInput, { target: { value: 'SNCF Réseau' } });
    expect(screen.getByText(/CONFLIT AVÉRÉ DÉTECTÉ/i)).toBeInTheDocument();

    // Fermer la modale et ouvrir DBM Copilot
    fireEvent.click(screen.getByRole('button', { name: /Annuler/i }));
    fireEvent.click(screen.getByRole('button', { name: /DBM Copilot IA/i }));
    expect(screen.getByRole('dialog', { name: /DBM Copilot IA/i })).toBeInTheDocument();
  });

  it('permet de modifier les informations d’un dossier depuis sa fiche et enregistre les changements', () => {
    render(<App />);

    // Naviguer vers le portefeuille des dossiers et ouvrir DBM-26-001
    fireEvent.click(screen.getByRole('button', { name: /Dossiers & Litiges/i }));
    const openButtons = screen.getAllByRole('button', { name: /^Ouvrir$/i });
    fireEvent.click(openButtons[0]);

    // Cliquer sur "Modifier le dossier"
    fireEvent.click(screen.getByRole('button', { name: /Modifier le dossier/i }));
    expect(screen.getByRole('dialog', { name: /Modifier le dossier DBM-26-001/i })).toBeInTheDocument();

    // Modifier le numéro de RG et le stade procédural
    const rgInput = screen.getByLabelText(/Numéro de RG/i);
    fireEvent.change(rgInput, { target: { value: 'RG 2026/99999' } });

    const stageInput = screen.getByLabelText(/Stade procédural actuel/i);
    fireEvent.change(stageInput, { target: { value: 'Dépôt rapport définitif attendu' } });

    // Enregistrer les modifications
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer les modifications/i }));

    // Vérifier que les nouvelles informations sont affichées sur la fiche
    expect(screen.getByText(/RG 2026\/99999/)).toBeInTheDocument();
    expect(screen.getByText(/Dépôt rapport définitif attendu/)).toBeInTheDocument();
  });

  it('permet d’enchaîner plusieurs pointages temps, frais et délais sur plusieurs dossiers dans la Saisie en rafale', () => {
    render(<App />);

    // Ouvrir la Saisie rapide depuis la barre supérieure
    fireEvent.click(screen.getByRole('button', { name: /Saisie rapide/i }));
    expect(screen.getByRole('dialog', { name: /Saisie en rafale Cabinet DBM/i })).toBeInTheDocument();

    // Ligne 1 : Temps 1h30 sur le premier dossier
    fireEvent.change(screen.getByLabelText(/Durée en heures ligne 1/i), { target: { value: '1.5' } });
    fireEvent.change(screen.getByLabelText(/Libellé diligence ligne 1/i), {
      target: { value: 'Rédaction Dire n°3 batch' },
    });

    // Ligne 2 : Ajouter un Frais sur le 2e dossier (dos_2)
    fireEvent.click(screen.getByRole('button', { name: /Ligne Frais \/ Débours/i }));
    const dossierSelect2 = screen.getByLabelText(/Dossier ligne 2/i) as HTMLSelectElement;
    fireEvent.change(dossierSelect2, { target: { value: dossierSelect2.options[1].value } });
    fireEvent.change(screen.getByLabelText(/Montant HT ligne 2/i), { target: { value: '85' } });
    fireEvent.change(screen.getByLabelText(/Objet frais ligne 2/i), {
      target: { value: 'TGV accédit batch' },
    });

    // Ligne 3 : Ajouter une 2e ligne Temps sur le même 2e dossier
    fireEvent.click(screen.getByRole('button', { name: /Ligne Temps/i }));
    fireEvent.change(screen.getByLabelText(/Durée en heures ligne 3/i), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText(/Libellé diligence ligne 3/i), {
      target: { value: 'Appel assureur batch' },
    });

    // Cliquer sur "Enregistrer & continuer" -> reste ouvert et confirme 3 lignes
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer & continuer/i }));
    expect(screen.getByRole('dialog', { name: /Saisie en rafale Cabinet DBM/i })).toBeInTheDocument();
    expect(screen.getByText(/3 lignes/i)).toBeInTheDocument();
    expect(screen.getByText(/déjà enregistrées dans cette session/i)).toBeInTheDocument();

    // Enchaîner directement avec un Délai puis valider et fermer
    fireEvent.click(screen.getByRole('button', { name: /^Délai$/i }));
    fireEvent.change(screen.getByLabelText(/Intitulé délai ligne 1/i), {
      target: { value: 'Signification conclusions batch' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer tout \(1\)/i }));

    // La fenêtre est fermée et les saisies sont visibles dans les vues
    expect(
      screen.queryByRole('dialog', { name: /Saisie en rafale Cabinet DBM/i })
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Frais, CARPA & TVA/i }));
    expect(screen.getByText(/TGV accédit batch/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Temps & Diligences/i }));
    fireEvent.click(screen.getByRole('button', { name: /Journal Chronologique/i }));
    expect(screen.getByText(/Rédaction Dire n°3 batch/i)).toBeInTheDocument();
    expect(screen.getByText(/Appel assureur batch/i)).toBeInTheDocument();
  });
});
