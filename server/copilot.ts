import express, { type Router } from 'express';
import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type Part,
} from '@google/genai';
import { getAllToolDeclarations } from '../src/features/ai/schema';
import { executeDeterministicTool, runOfflineCopilot } from '../src/features/ai/tools';
import type {
  CopilotActionCard,
  CopilotApiRequest,
  CopilotDraftDocument,
  CopilotResponsePayload,
} from '../src/features/ai/types';

export const PRIMARY_MODEL = 'gemini-3.5-flash-lite';
export const FALLBACK_MODEL = 'gemini-3.8-flash';
const MAX_TOOL_ROUNDS = 4;

export interface AiClientLike {
  models: {
    generateContent(params: {
      model: string;
      contents: Content[];
      config?: Record<string, unknown>;
    }): Promise<{
      text?: string;
      functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
      candidates?: Array<{ content?: Content }>;
    }>;
  };
}

let testClientFactory: ((apiKey: string) => AiClientLike) | null = null;
export function setTestCopilotClientFactory(factory: ((apiKey: string) => AiClientLike) | null) {
  testClientFactory = factory;
}

function getAiClient(apiKey: string): AiClientLike {
  if (testClientFactory) return testClientFactory(apiKey);
  return new GoogleGenAI({ apiKey }) as unknown as AiClientLike;
}

function thinkingLevelFor(model: string): ThinkingLevel {
  if (model.startsWith('gemini-3.5-flash-lite') || model.startsWith('gemini-3.6-flash')) {
    return ThinkingLevel.MINIMAL;
  }
  return ThinkingLevel.LOW;
}

function buildSystemInstruction(req: CopilotApiRequest): string {
  return `Tu es DBM Copilot, l'assistant juridique, procédural et financier de pointe du Cabinet DBM Avocats (Delrue Boyer Marien), implanté à Paris, La Rochelle et Marseille.
Domaine d'excellence du cabinet : Droit des transports (ferroviaire, routier, maritime), Risques industriels & responsabilité des produits, Assurances & réassurance, Génie civil/BTP, Faute inexcusable (FIE) et Contentieux commercial.

RÈGLES ABSOLUES :
1. Appuie-toi EXCLUSIVEMENT sur les outils métier fournis pour lire les dossiers, délais, conflits RIN, CARPA, encours et factures. N'invente jamais un chiffre, un N° RG ou une date.
2. Cite toujours les codes dossiers exacts (ex: DBM-26-001).
3. Validation humaine obligatoire : tu ne modifies jamais la base directement. Lorsque l'utilisateur dicte des heures ou demande de pointer, appelle \`prepare_time_entries\` pour générer des cartes à valider.
4. Pour toute demande de rédaction (note de provisionnement assureur, dire à expert, courrier RPVA), appelle \`draft_legal_document\` afin que l'avocat puisse l'exporter directement en .docx.
5. Contexte actif : onglet="${req.activeTab}", dossier_ouvert="${req.selectedDossierId || 'aucun'}", filtre_bureau="${req.officeFilter}", utilisateur="${req.currentLawyerId}".
Réponds en français juridique précis, concis et structuré.`;
}

export async function processCopilotRequest(
  reqBody: CopilotApiRequest,
  apiKey?: string
): Promise<CopilotResponsePayload> {
  const effectiveKey = (apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!effectiveKey) {
    return runOfflineCopilot({
      prompt: reqBody.prompt,
      state: reqBody.state,
      selectedDossierId: reqBody.selectedDossierId,
      officeFilter: reqBody.officeFilter,
      currentLawyerId: reqBody.currentLawyerId,
    });
  }

  const client = getAiClient(effectiveKey);
  const modelsToTry = [PRIMARY_MODEL, FALLBACK_MODEL];
  const systemInstruction = buildSystemInstruction(reqBody);
  const declarations = getAllToolDeclarations();

  for (const model of modelsToTry) {
    try {
      const contents: Content[] = [
        ...(reqBody.history || []).slice(-8).map((h) => ({
          role: h.role,
          parts: [{ text: h.text }],
        })),
        { role: 'user', parts: [{ text: reqBody.prompt }] },
      ];

      let collectedCards: CopilotActionCard[] = [];
      let collectedDraft: CopilotDraftDocument | undefined;
      let finalText = '';

      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const res = await client.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            tools: [{ functionDeclarations: declarations }],
            thinkingConfig: { thinkingLevel: thinkingLevelFor(model) },
            temperature: 0.2,
          },
        });

        const calls = res.functionCalls;
        if (!calls || calls.length === 0) {
          finalText = res.text?.trim() || '';
          break;
        }

        const modelContent = res.candidates?.[0]?.content || {
          role: 'model',
          parts: calls.map((c) => ({ functionCall: { name: c.name, args: c.args || {} } })),
        };
        contents.push(modelContent);

        const responseParts: Part[] = [];
        for (const call of calls) {
          const toolName = call.name || '';
          const exec = executeDeterministicTool(
            toolName,
            (call.args || {}) as Record<string, unknown>,
            reqBody.state,
            {
              selectedDossierId: reqBody.selectedDossierId,
              officeFilter: reqBody.officeFilter,
              currentLawyerId: reqBody.currentLawyerId,
            }
          );
          if (exec.actionCards) {
            collectedCards = [...collectedCards, ...exec.actionCards];
          }
          if (exec.draftDocument) {
            collectedDraft = exec.draftDocument;
          }
          responseParts.push({
            functionResponse: {
              name: toolName,
              response: { output: exec.result },
            },
          });
        }
        contents.push({ role: 'user', parts: responseParts });
      }

      if (finalText || collectedCards.length > 0 || collectedDraft) {
        return {
          mode: 'gemini',
          modelUsed: model,
          text:
            finalText ||
            (collectedCards.length > 0
              ? 'Voici les diligences préparées pour votre validation :'
              : 'Document préparé ci-dessous.'),
          actionCards: collectedCards.length > 0 ? collectedCards : undefined,
          draftDocument: collectedDraft,
        };
      }
    } catch (err) {
      console.warn(`[DBM Copilot] Model ${model} failed, trying fallback:`, err);
    }
  }

  return runOfflineCopilot({
    prompt: reqBody.prompt,
    state: reqBody.state,
    selectedDossierId: reqBody.selectedDossierId,
    officeFilter: reqBody.officeFilter,
    currentLawyerId: reqBody.currentLawyerId,
  });
}

export function createCopilotRouter(): Router {
  const router = express.Router();

  router.post('/', async (req, res) => {
    try {
      const body = req.body as CopilotApiRequest;
      if (!body || typeof body.prompt !== 'string' || !body.state) {
        res.status(400).json({ error: 'Requête copilote invalide (prompt et state requis).' });
        return;
      }
      const reply = await processCopilotRequest(body);
      res.json(reply);
    } catch (err: any) {
      console.error('[DBM Copilot] Unexpected route error:', err);
      res.status(500).json({ error: err?.message || 'Erreur interne copilote' });
    }
  });

  return router;
}
