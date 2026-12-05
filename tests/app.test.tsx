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
});
