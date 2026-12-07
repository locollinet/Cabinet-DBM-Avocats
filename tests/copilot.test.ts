import http from 'node:http';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CopilotApiError,
  createCopilotRouter,
  FALLBACK_MODEL,
  PRIMARY_MODEL,
  processCopilotRequest,
  setTestCopilotClientFactory,
} from '../server/copilot';
import { buildCabinetSnapshot, MAX_CABINET_SNAPSHOT_CHARS } from '../server/copilotSnapshot';
import { createInitialCabinetState } from '../src/domain/seed';
import { executeDeterministicTool, runOfflineCopilot } from '../src/features/ai/tools';

describe('DBM Copilot IA — Outils Déterministes, Offline & Gemini Function Calling', () => {
  afterEach(() => {
    setTestCopilotClientFactory(null);
  });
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

  it('construit un snapshot complet (< 50 000 chars sur seed) incluant 3 bureaux, dossiers, WIP, CARPA et délais', () => {
    const state = createInitialCabinetState();
    const snapshot = buildCabinetSnapshot(state, {
      activeTab: 'cockpit',
      selectedDossierId: 'dos_001',
      officeFilter: 'all',
      currentLawyerId: 'law_boyer',
    });

    expect(snapshot.length).toBeLessThan(50_000);
    expect(snapshot.length).toBeLessThanOrEqual(MAX_CABINET_SNAPSHOT_CHARS);
    expect(snapshot).toContain('Paris (Siège)');
    expect(snapshot).toContain('La Rochelle');
    expect(snapshot).toContain('Marseille');
    expect(snapshot).toContain('DBM-26-001');
    expect(snapshot).toContain('DBM-26-008');
    expect(snapshot).toContain('WIP_NON_FACTURE');
    expect(snapshot).toContain('CARPA_ET_FRAIS');
    expect(snapshot).toContain('CARPA-PAR-2026-09184');
    expect(snapshot).toContain('ECHEANCES, AUDIENCES & PRESCRIPTIONS');
    expect(snapshot).toContain('DOSSIER ACTIF EN DETAIL (DBM-26-001)');
  });

  it('préserve une erreur 429 sur gemini-4-hydrogen même si le fallback 3.1-flash-lite renvoie 503', async () => {
    const state = createInitialCabinetState();
    const calledModels: string[] = [];

    setTestCopilotClientFactory(() => ({
      models: {
        async generateContent({ model }) {
          calledModels.push(model);
          if (model === PRIMARY_MODEL) {
            const err = new Error('RESOURCE_EXHAUSTED: quota exceeded, retry in 12s') as Error & {
              status: number;
            };
            err.status = 429;
            throw err;
          }
          const err = new Error('503 UNAVAILABLE: model overloaded') as Error & { status: number };
          err.status = 503;
          throw err;
        },
      },
    }));

    let caught: unknown;
    try {
      await processCopilotRequest(
        {
          prompt: 'Quel est le solde CARPA ?',
          state,
          activeTab: 'cockpit',
          selectedDossierId: null,
          officeFilter: 'all',
          currentLawyerId: 'law_boyer',
        },
        'fake-test-key'
      );
    } catch (e) {
      caught = e;
    }

    expect(calledModels).toEqual([PRIMARY_MODEL, FALLBACK_MODEL]);
    expect(caught).toBeInstanceOf(CopilotApiError);
    expect((caught as CopilotApiError).statusCode).toBe(429);
    expect((caught as CopilotApiError).code).toBe('RESOURCE_EXHAUSTED');
    expect((caught as CopilotApiError).message).toContain('12 s');
  });

  it('renvoie HTTP 200 avec enveloppe erreur structurée { kind: "error", status: 503, retryable: true } sur surcharge', async () => {
    const state = createInitialCabinetState();
    const prevKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'fake-test-key';

    setTestCopilotClientFactory(() => ({
      models: {
        async generateContent() {
          const err = new Error('503 UNAVAILABLE: service overloaded') as Error & { status: number };
          err.status = 503;
          throw err;
        },
      },
    }));

    const app = express();
    app.use(express.json());
    app.use('/api/copilot', createCopilotRouter());

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Adresse serveur introuvable');
      }
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/copilot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'Analyse les encours',
          state,
          activeTab: 'cockpit',
          selectedDossierId: null,
          officeFilter: 'all',
          currentLawyerId: 'law_boyer',
        }),
      });
      const json = (await res.json()) as Record<string, unknown>;
      expect(res.status).toBe(200);
      expect(json.kind).toBe('error');
      expect(json.status).toBe(503);
      expect(json.code).toBe('GEMINI_OVERLOADED');
      expect(json.retryable).toBe(true);
    } finally {
      if (prevKey === undefined) {
        delete process.env.GEMINI_API_KEY;
      } else {
        process.env.GEMINI_API_KEY = prevKey;
      }
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });
});
