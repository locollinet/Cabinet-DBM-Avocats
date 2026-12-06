import { describe, expect, it } from 'vitest';
import {
  CopilotApiError,
  processCopilotRequest,
  setTestCopilotClientFactory,
} from '../server/copilot';
import { createInitialCabinetState } from '../src/domain/seed';
import { executeDeterministicTool, runOfflineCopilot } from '../src/features/ai/tools';

describe('DBM Copilot IA — Outils Déterministes, Offline & Gemini Function Calling', () => {
  it('découpe une dictée multi-dossiers en cartes de validation humaine', () => {
    const state = createInitialCabinetState();
    const res = runOfflineCopilot({
      prompt: 'Pointe 2h dire sur DBM-26-001 et 1h30 assignation sur DBM-26-004',
      state,
      selectedDossierId: null,
      officeFilter: 'all',
      currentLawyerId: 'law_boyer',
    });

    expect(res.mode).toBe('offline');
    expect(res.actionCards).toHaveLength(2);
    const c0 = res.actionCards?.[0];
    const c1 = res.actionCards?.[1];
    expect(c0?.actionType).toBe('time_entry');
    expect(c1?.actionType).toBe('time_entry');
    if (c0?.actionType === 'time_entry' && c1?.actionType === 'time_entry') {
      expect(c0.dossierCode).toBe('DBM-26-001');
      expect(c0.hours).toBe(2);
      expect(c1.dossierCode).toBe('DBM-26-004');
      expect(c1.hours).toBe(1.5);
    }
  });

  it('répond sur le contrôle de conflit RIN et les échéances critiques en mode déterministe', () => {
    const state = createInitialCabinetState();
    const conflict = runOfflineCopilot({
      prompt: 'Vérifie un conflit d’intérêts sur SNCF Réseau',
      state,
      selectedDossierId: null,
      officeFilter: 'all',
      currentLawyerId: 'law_boyer',
    });
    expect(conflict.text).toContain('CONFLIT AVÉRÉ');

    const deadlines = runOfflineCopilot({
      prompt: 'Quelles sont les échéances critiques ?',
      state,
      selectedDossierId: null,
      officeFilter: 'all',
      currentLawyerId: 'law_boyer',
    });
    expect(deadlines.text).toContain('DBM-26-007');
  });

  it('génère un projet de note de provisionnement assureur prêt pour export Word', () => {
    const state = createInitialCabinetState();
    const exec = executeDeterministicTool(
      'draft_legal_document',
      { dossierCode: 'DBM-26-001', documentKind: 'note_provisionnement' },
      state,
      { selectedDossierId: 'dos_001', officeFilter: 'all', currentLawyerId: 'law_boyer' }
    );
    expect(exec.draftDocument).toBeDefined();
    expect(exec.draftDocument?.content).toContain('DBM-26-001');
    expect(exec.draftDocument?.content).toContain('AXA XL');
  });

  it('exécute la boucle tool-calling Gemini via mock client et signale une clé absente', async () => {
    const state = createInitialCabinetState();

    // 1. Sans clé API -> erreur explicite (ne masque pas l'erreur silencieusement)
    await expect(
      processCopilotRequest(
        {
          prompt: 'Quel est le solde CARPA ?',
          state,
          activeTab: 'cockpit',
          selectedDossierId: null,
          officeFilter: 'all',
          currentLawyerId: 'law_boyer',
        },
        ''
      )
    ).rejects.toBeInstanceOf(CopilotApiError);

    // 2. Avec clé + mock Gemini function call
    let callCount = 0;
    setTestCopilotClientFactory(() => ({
      models: {
        async generateContent() {
          callCount += 1;
          if (callCount === 1) {
            return {
              functionCalls: [
                { name: 'inspect_billing_and_wip', args: { office: 'all' } },
              ],
              candidates: [
                {
                  content: {
                    role: 'model',
                    parts: [{ functionCall: { name: 'inspect_billing_and_wip', args: { office: 'all' } } }],
                  },
                },
              ],
            };
          }
          return {
            text: 'Synthèse Gemini : DBM-26-001 et DBM-26-002 dépassent le seuil de facturation.',
          };
        },
      },
    }));

    const withGemini = await processCopilotRequest(
      {
        prompt: 'Analyse les encours',
        state,
        activeTab: 'billing',
        selectedDossierId: null,
        officeFilter: 'all',
        currentLawyerId: 'law_boyer',
      },
      'fake-test-key'
    );

    setTestCopilotClientFactory(null);
    expect(withGemini.mode).toBe('gemini');
    expect(withGemini.text).toContain('DBM-26-001');
  });
});
