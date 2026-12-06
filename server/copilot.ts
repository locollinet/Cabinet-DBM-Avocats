import express, { type Router } from 'express';
import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type Part,
} from '@google/genai';
import { getAllToolDeclarations } from '../src/features/ai/schema';
import { executeDeterministicTool } from '../src/features/ai/tools';
import type {
  CopilotActionCard,
  CopilotApiRequest,
  CopilotDraftDocument,
  CopilotResponsePayload,
} from '../src/features/ai/types';

export const PRIMARY_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const MAX_TOOL_ROUNDS = 4;

export class CopilotApiError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 502, code = 'GEMINI_API_ERROR') {
    super(message);
    this.name = 'CopilotApiError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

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

export function isConfiguredGeminiKey(key?: string): boolean {
  const trimmed = (key ?? '').trim();
  if (!trimmed) return false;
  const upper = trimmed.toUpperCase();
  if (
    upper.includes('YOUR_API_KEY') ||
    upper.includes('MY_GEMINI_API_KEY') ||
    upper === 'REPLACE_ME' ||
    upper === 'PLACEHOLDER'
  ) {
    return false;
  }
  return true;
}

function getAiClient(apiKey: string): AiClientLike {
  if (testClientFactory) return testClientFactory(apiKey);
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  }) as unknown as AiClientLike;
}

function thinkingLevelFor(model: string): ThinkingLevel {
  if (model === 'gemini-3.1-flash-lite') {
    return ThinkingLevel.MINIMAL;
  }
  return ThinkingLevel.MEDIUM;
}

function classifyGeminiError(err: unknown): CopilotApiError {
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const status =
    typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : undefined;

  if (
    rawMessage.includes('API_KEY_INVALID') ||
    rawMessage.includes('API key not valid') ||
    rawMessage.includes('PERMISSION_DENIED') ||
    status === 401 ||
    status === 403
  ) {
    return new CopilotApiError(
      'La clé API Gemini configurée est invalide ou non autorisée. Veuillez vérifier ou sélectionner une clé API valide dans Settings > Secrets.',
      401,
      'API_KEY_INVALID'
    );
  }

  if (rawMessage.includes('RESOURCE_EXHAUSTED') || status === 429) {
    return new CopilotApiError(
      'Le quota de l’API Gemini a été atteint. Réessayez dans un instant ou sélectionnez une clé avec facturation dans Settings > Secrets.',
      429,
      'RESOURCE_EXHAUSTED'
    );
  }

  if (rawMessage.includes('NOT_FOUND') || status === 404) {
    return new CopilotApiError(
      'Le modèle Gemini demandé est indisponible pour cette clé API.',
      404,
      'MODEL_NOT_FOUND'
    );
  }

  return new CopilotApiError(
    `Erreur lors de l’appel à Gemini : ${rawMessage || 'service temporairement indisponible.'}`,
    502,
    'GEMINI_UPSTREAM_ERROR'
  );
}

function buildSystemInstruction(req: CopilotApiRequest): string {
  const today = new Date().toISOString().slice(0, 10);
  const dossierIndex = req.state.dossiers
    .map((d) => {
      const lead = req.state.lawyers.find((l) => l.id === d.leadPartnerId)?.shortName || '';
      return `- ${d.code} [${d.office}] : ${d.title} | Client : ${d.clientName}${d.insuredParty ? ` (Assuré : ${d.insuredParty})` : ''} | Associé : ${lead}`;
    })
    .join('\n');

  return `Tu es DBM Copilot, l'assistant juridique, procédural et administratif du Cabinet DBM Avocats (Delrue Boyer Marien — Paris, La Rochelle, Marseille).
Tes utilisateurs sont des avocats associés, collaborateurs et assistantes juridiques qui ne sont PAS informaticiens : ils posent des questions en français courant, parfois sans citer le code dossier (ex : "le dossier Miramas", "l'incendie LogiNord", "qui nous doit de l'argent ?", "comment modifier un dossier ?").

DATE DU JOUR : ${today}
CONTEXTE ACTIF : onglet="${req.activeTab}", dossier_ouvert="${req.selectedDossierId || 'aucun'}", filtre_bureau="${req.officeFilter}", utilisateur="${req.currentLawyerId}".

INDEX RAPIDE DES DOSSIERS DU CABINET :
${dossierIndex}

RÈGLES DE PERTINENCE ABSOLUES :
1. Réponds TOUJOURS directement à la question posée dès la première phrase, sans blabla inutile ni jargon informatique (évite "WIP", "JSON", "backend", "outil" — dis plutôt "encours non facturé").
2. Appuie-toi EXCLUSIVEMENT sur les outils métier pour obtenir des chiffres, dates, N° RG, avocats adverses, experts, pièces RPVA, factures impayées, soldes CARPA, taux horaires et calculs de prescription. N'invente JAMAIS une information.
3. Si l'utilisateur cite un lieu, un client, un assuré ou un thème (ex : "Miramas", "La Pallice", "LogiNord", "SMABTP", "vannes", "vol pharma"), identifie immédiatement le code DBM correspondant grâce à l'index ci-dessus et appelle le bon outil.
4. Choisis le bon outil selon la demande :
   - Infos d'un dossier (RG, tribunal, avocat adverse, expert, co-assureurs, binôme, enjeu) → \`inspect_dossiers\`
   - Pièces du bordereau et pièces non communiquées au RPVA → \`inspect_pieces\`
   - Factures impayées / en retard / qui doit de l'argent → \`inspect_invoices_and_payments\`
   - Avocats, taux horaires, charge par avocat, adresses/téléphones des 3 bureaux → \`inspect_team_and_offices\`
   - Délais urgents, audiences, prescriptions, calcul de date limite (art. 642 CPC) → \`check_deadlines_and_prescriptions\`
   - Vérification de conflit d'intérêts déontologique RIN → \`run_conflict_check\`
   - Encours non facturé, seuils de facturation, répartition par bureau → \`inspect_billing_and_wip\`
   - CARPA, débours 0% TVA, frais 20% TVA, justificatifs manquants → \`inspect_carpa_and_expenses\`
   - Dictée d'heures / temps passé à pointer (validation humaine obligatoire) → \`prepare_time_entries\`
   - Rédaction exportable Word (.docx) : note de provisionnement, dire à expert, courrier confrère, email client, relance facture impayée → \`draft_legal_document\`
5. Si l'utilisateur demande "comment faire" dans l'application (ex : modifier un dossier, facturer en co-assurance, pointer du temps, sortir un bordereau Word) :
   - Pour modifier un dossier : bouton « Modifier le dossier » en haut à droite de la fiche dossier (ou bouton « Modifier / Gérer » sur chaque bloc, ou icône crayon dans la liste Dossiers).
   - Pour facturer / co-assurance : onglet « Honoraires & Factures » ou bouton « Facturer » depuis la fiche dossier.
   - Pour le bordereau de pièces Word : fiche dossier → volet « 5. Pièces & Bordereau » → « Télécharger Bordereau (.docx) ».
   - Pour les frais, débours 0% TVA et CARPA : onglet « Frais, CARPA & TVA ».
   - Pour ouvrir un dossier avec contrôle RIN : bouton « Nouveau dossier (Contrôle RIN) » dans le Cockpit ou « Ouvrir un dossier » dans Dossiers.
Réponds en français juridique clair, bienveillant, concis et immédiatement exploitable.`;
}

export async function processCopilotRequest(
  reqBody: CopilotApiRequest,
  apiKey?: string
): Promise<CopilotResponsePayload> {
  const effectiveKey = (apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!isConfiguredGeminiKey(effectiveKey)) {
    throw new CopilotApiError(
      'Aucune clé API Gemini valide n’est configurée. Veuillez configurer ou sélectionner votre clé API dans Settings > Secrets.',
      401,
      'API_KEY_MISSING'
    );
  }

  const client = getAiClient(effectiveKey);
  const modelsToTry = [PRIMARY_MODEL, FALLBACK_MODEL];
  const systemInstruction = buildSystemInstruction(reqBody);
  const declarations = getAllToolDeclarations();
  let lastError: CopilotApiError | null = null;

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
          },
        });

        const calls = res.functionCalls;
        if (!calls || calls.length === 0) {
          finalText = res.text?.trim() || '';
          break;
        }

        const modelContent = res.candidates?.[0]?.content || {
          role: 'model',
          parts: calls.map((c) => ({
            functionCall: {
              ...(c.id ? { id: c.id } : {}),
              name: c.name,
              args: c.args || {},
            },
          })),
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
              ...(call.id ? { id: call.id } : {}),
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
      const classified = classifyGeminiError(err);
      lastError = classified;
      if (classified.code === 'API_KEY_INVALID' || classified.code === 'RESOURCE_EXHAUSTED') {
        throw classified;
      }
      console.warn(`[DBM Copilot] Model ${model} failed (${classified.code}), trying fallback.`);
    }
  }

  throw (
    lastError ||
    new CopilotApiError(
      'DBM Copilot n’a pas pu obtenir de réponse de Gemini pour le moment.',
      502,
      'GEMINI_EMPTY_RESPONSE'
    )
  );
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
    } catch (err: unknown) {
      if (err instanceof CopilotApiError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      console.error('[DBM Copilot] Unexpected route error:', err);
      const message = err instanceof Error ? err.message : 'Erreur interne copilote';
      res.status(500).json({ error: message, code: 'INTERNAL_ERROR' });
    }
  });

  return router;
}
