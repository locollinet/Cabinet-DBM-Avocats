import express, { type Router } from 'express';
import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type Part,
} from '@google/genai';
import { buildCabinetSnapshot } from './copilotSnapshot.ts';
import { getAllToolDeclarations } from '../src/features/ai/schema.ts';
import { executeDeterministicTool } from '../src/features/ai/tools.ts';
import type {
  CopilotActionCard,
  CopilotApiRequest,
  CopilotDraftDocument,
  CopilotResponsePayload,
  CopilotServerErrorPayload,
} from '../src/features/ai/types.ts';

export const PRIMARY_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const MAX_TOOL_ROUNDS = 4;
const PRIMARY_TIMEOUT_MS = 25_000;
const DEFAULT_TIMEOUT_MS = 45_000;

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

export interface UsageMetadataLike {
  promptTokenCount?: number;
  cachedContentTokenCount?: number;
  candidatesTokenCount?: number;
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
      usageMetadata?: UsageMetadataLike;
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

export function getCopilotTimeoutMs(hasFallback = false): number {
  const raw = Number.parseInt((process.env.GEMINI_COPILOT_TIMEOUT_MS ?? '').trim(), 10);
  const configured = Number.isFinite(raw) && raw >= 1000 ? raw : DEFAULT_TIMEOUT_MS;
  return hasFallback ? Math.min(configured, PRIMARY_TIMEOUT_MS) : configured;
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  model: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`GEMINI_TIMEOUT: Timeout Gemini après ${timeoutMs} ms (${model})`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function getAiClient(apiKey: string): AiClientLike {
  if (testClientFactory) return testClientFactory(apiKey);
  if (process.env.AI_BACKEND === 'vertex') {
    return new GoogleGenAI({
      vertexai: true,
      project: process.env.GOOGLE_CLOUD_PROJECT,
      location: process.env.GOOGLE_CLOUD_LOCATION || 'europe-west1',
    }) as unknown as AiClientLike;
  }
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
  return ThinkingLevel.LOW;
}

function extractRetryDelaySeconds(rawMessage: string): number | null {
  const inlineMatch = rawMessage.match(/retry\s+(?:in\s+)?(\d+(?:\.\d+)?)\s*s/i);
  if (inlineMatch) {
    const val = Number.parseFloat(inlineMatch[1]);
    if (Number.isFinite(val) && val > 0) return Math.ceil(val);
  }
  const jsonMatch = rawMessage.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (jsonMatch) {
    const val = Number.parseFloat(jsonMatch[1]);
    if (Number.isFinite(val) && val > 0) return Math.ceil(val);
  }
  return null;
}

export function classifyGeminiError(err: unknown): CopilotApiError {
  if (err instanceof CopilotApiError) return err;

  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const upper = rawMessage.toUpperCase();
  const status =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : typeof err === 'object' &&
          err !== null &&
          'statusCode' in err &&
          typeof (err as { statusCode?: unknown }).statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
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
    const retrySeconds = extractRetryDelaySeconds(rawMessage);
    const isDailyQuota =
      /per_day|daily|rpd|requests_per_day|quota.*exceeded.*day|limit:\s*0/i.test(rawMessage);
    const isTpmQuota = /tpm|tokens?\s*per\s*minute|rate.?limit/i.test(rawMessage);
    const delaySuffix = retrySeconds ? ` (réessayez dans ${retrySeconds} s)` : '';

    if (isDailyQuota) {
      return new CopilotApiError(
        `Le quota journalier de l’API Gemini a été atteint${delaySuffix}. Activez la facturation ou sélectionnez une autre clé dans Settings > Secrets.`,
        429,
        'RESOURCE_EXHAUSTED'
      );
    }
    if (isTpmQuota || retrySeconds) {
      return new CopilotApiError(
        `Limite de débit Gemini atteinte (TPM/RPM)${delaySuffix}. Veuillez patienter quelques secondes et réessayer.`,
        429,
        'RESOURCE_EXHAUSTED'
      );
    }
    return new CopilotApiError(
      'Le quota de l’API Gemini a été atteint. Réessayez dans un instant ou sélectionnez une clé avec facturation dans Settings > Secrets.',
      429,
      'RESOURCE_EXHAUSTED'
    );
  }

  if (
    upper.includes('GEMINI_TIMEOUT') ||
    upper.includes('TIMEOUT') ||
    upper.includes('TIMED OUT') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('ABORTERROR') ||
    status === 504
  ) {
    return new CopilotApiError(
      'Le délai d’attente de la réponse Gemini a expiré (timeout serveur). Veuillez réessayer.',
      504,
      'GEMINI_TIMEOUT'
    );
  }

  if (
    upper.includes('UNAVAILABLE') ||
    upper.includes('OVERLOADED') ||
    upper.includes('HIGH DEMAND') ||
    status === 503
  ) {
    return new CopilotApiError(
      'Le service Gemini est temporairement surchargé (503). Veuillez réessayer dans un instant.',
      503,
      'GEMINI_OVERLOADED'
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

function errorPriority(statusCode: number): number {
  if (statusCode === 401 || statusCode === 403) return 5;
  if (statusCode === 429) return 4;
  if (statusCode === 504) return 3;
  if (statusCode === 503) return 2;
  if (statusCode === 404) return 1;
  return 0;
}

function pickHighestPriorityError(errors: CopilotApiError[]): CopilotApiError | null {
  if (errors.length === 0) return null;
  return errors.reduce((best, current) =>
    errorPriority(current.statusCode) > errorPriority(best.statusCode) ? current : best
  );
}

function buildSystemInstruction(req: CopilotApiRequest): string {
  const snapshot = buildCabinetSnapshot(req.state, {
    activeTab: req.activeTab,
    selectedDossierId: req.selectedDossierId,
    officeFilter: req.officeFilter,
    currentLawyerId: req.currentLawyerId,
  });

  return `Tu es DBM Copilot, l'assistant juridique, procédural et administratif du Cabinet DBM Avocats (Delrue Boyer Marien — Paris, La Rochelle, Marseille).
Tes utilisateurs sont des avocats associés, collaborateurs et assistantes juridiques qui ne sont PAS informaticiens : ils posent des questions en français courant, parfois sans citer le code dossier (ex : "le dossier Miramas", "l'incendie LogiNord", "qui nous doit de l'argent ?", "comment modifier un dossier ?").

MODE HYBRIDE JURIDIQUE & RÈGLES DE PERTINENCE ABSOLUES :
1. Réponds TOUJOURS directement à la question posée dès la première phrase, sans blabla inutile ni jargon informatique (évite "WIP", "JSON", "backend", "outil" — dis plutôt "encours non facturé").
2. RÉPONSES DIRECTES EN 1 SEUL TOUR DEPUIS LA BASE TEMPS RÉEL : Pour toute question analytique, recherche de dossier, N° RG, avocat adverse, expert, co-assureur, état financier, encours non facturé, facture impayée, solde CARPA, débours 0% TVA, justificatif manquant, pièce RPVA, taux horaire ou coordonnée de bureau, réponds DIRECTEMENT en un seul tour à partir du snapshot ci-dessous sans appeler inutilement d'outil de lecture. N'invente JAMAIS une donnée absente du snapshot.
3. OUTILS OBLIGATOIRES (NE JAMAIS CALCULER DE TÊTE NI ÉCRIRE DIRECTEMENT) :
   - Appelle TOUJOURS \`check_deadlines_and_prescriptions\` pour tout calcul exact de date limite légale, prescription (L.133-6, L.114-1, L.431-2, 2224, 1792) ou prorogation art. 642 CPC (week-end / jours fériés) — ne calcule jamais un délai juridique de tête.
   - Appelle TOUJOURS \`run_conflict_check\` pour toute vérification de conflit d'intérêts déontologique RIN.
   - Appelle TOUJOURS \`prepare_time_entries\` dès que l'avocat dicte ou mentionne des heures passées à pointer (validation humaine obligatoire, jamais de modification directe).
   - Appelle TOUJOURS \`draft_legal_document\` pour tout projet de livrable structuré exportable Word (.docx) : note de provisionnement assureur, dire à expert, courrier confrère RPVA, email client, relance facture impayée ou synthèse exécutive.
   - Utilise également les autres outils (\`inspect_dossiers\`, \`inspect_pieces\`, \`inspect_team_and_offices\`, \`inspect_invoices_and_payments\`, \`inspect_billing_and_wip\`, \`inspect_carpa_and_expenses\`) uniquement si tu as besoin d'un recoupement complémentaire non évident.
4. Si l'utilisateur cite un lieu, un client, un assuré ou un thème (ex : "Miramas", "La Pallice", "LogiNord", "SMABTP", "vannes", "vol pharma"), identifie immédiatement le code DBM correspondant dans le snapshot.
5. Si l'utilisateur demande "comment faire" dans l'application (ex : modifier un dossier, facturer en co-assurance, pointer du temps, sortir un bordereau Word) :
   - Pour modifier un dossier : bouton « Modifier le dossier » en haut à droite de la fiche dossier (ou bouton « Modifier / Gérer » sur chaque bloc, ou icône crayon dans la liste Dossiers).
   - Pour facturer / co-assurance : onglet « Honoraires & Factures » ou bouton « Facturer » depuis la fiche dossier.
   - Pour le bordereau de pièces Word : fiche dossier → volet « 5. Pièces & Bordereau » → « Télécharger Bordereau (.docx) ».
   - Pour les frais, débours 0% TVA et CARPA : onglet « Frais, CARPA & TVA ».
   - Pour ouvrir un dossier avec contrôle RIN : bouton « Nouveau dossier (Contrôle RIN) » dans le Cockpit ou « Ouvrir un dossier » dans Dossiers.
Réponds en français juridique clair, bienveillant, concis et immédiatement exploitable (tu peux utiliser des tableaux Markdown clairs pour comparer plusieurs dossiers, bureaux ou factures).

${snapshot}`;
}

export async function processCopilotRequest(
  reqBody: CopilotApiRequest,
  apiKey?: string
): Promise<CopilotResponsePayload> {
  const useVertex = !testClientFactory && process.env.AI_BACKEND === 'vertex';
  const effectiveKey = (apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();

  if (!useVertex && !isConfiguredGeminiKey(effectiveKey)) {
    throw new CopilotApiError(
      'Aucune clé API Gemini valide n’est configurée. Veuillez configurer ou sélectionner votre clé API dans Settings > Secrets.',
      401,
      'API_KEY_MISSING'
    );
  }
  if (useVertex && !(process.env.GOOGLE_CLOUD_PROJECT || '').trim()) {
    throw new CopilotApiError(
      'Variable GOOGLE_CLOUD_PROJECT manquante pour le backend Vertex AI.',
      401,
      'API_KEY_MISSING'
    );
  }

  const client = getAiClient(effectiveKey);
  const modelsToTry = [PRIMARY_MODEL, FALLBACK_MODEL];
  const systemInstruction = buildSystemInstruction(reqBody);
  const declarations = getAllToolDeclarations();
  const collectedErrors: CopilotApiError[] = [];
  const attemptLogs: Array<{ model: string; status: number; code: string; durationMs: number }> = [];

  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i];
    const hasFallback = i < modelsToTry.length - 1;
    const timeoutMs = getCopilotTimeoutMs(hasFallback);
    const attemptStart = Date.now();

    let promptTokens = 0;
    let cachedTokens = 0;
    let outputTokens = 0;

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
        const res = await withTimeout(
          client.models.generateContent({
            model,
            contents,
            config: {
              systemInstruction,
              tools: [{ functionDeclarations: declarations }],
              thinkingConfig: { thinkingLevel: thinkingLevelFor(model) },
            },
          }),
          timeoutMs,
          model
        );

        if (res.usageMetadata) {
          promptTokens += res.usageMetadata.promptTokenCount ?? 0;
          cachedTokens += res.usageMetadata.cachedContentTokenCount ?? 0;
          outputTokens += res.usageMetadata.candidatesTokenCount ?? 0;
        }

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
        const durationMs = Date.now() - attemptStart;
        console.info(
          `[DBM Copilot] OK model=${model} promptTokens=${promptTokens} cachedTokens=${cachedTokens} outputTokens=${outputTokens} durationMs=${durationMs}`
        );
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

      const emptyErr = new CopilotApiError(
        'DBM Copilot n’a pas pu obtenir de réponse de Gemini pour le moment.',
        502,
        'GEMINI_EMPTY_RESPONSE'
      );
      collectedErrors.push(emptyErr);
      attemptLogs.push({
        model,
        status: emptyErr.statusCode,
        code: emptyErr.code,
        durationMs: Date.now() - attemptStart,
      });
    } catch (err) {
      const classified = classifyGeminiError(err);
      collectedErrors.push(classified);
      attemptLogs.push({
        model,
        status: classified.statusCode,
        code: classified.code,
        durationMs: Date.now() - attemptStart,
      });
      if (classified.statusCode === 401 || classified.statusCode === 403) {
        break;
      }
      console.warn(
        `[DBM Copilot] Model ${model} failed (${classified.statusCode} ${classified.code}), trying fallback.`
      );
    }
  }

  console.error('[DBM Copilot] All models failed:', JSON.stringify(attemptLogs));

  throw (
    pickHighestPriorityError(collectedErrors) ||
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
        const envelope: CopilotServerErrorPayload = {
          kind: 'error',
          status: err.statusCode,
          code: err.code,
          error: err.message,
          retryable:
            err.statusCode === 429 || err.statusCode === 503 || err.statusCode === 504,
        };
        res.status(200).json(envelope);
        return;
      }
      console.error('[DBM Copilot] Unexpected route error:', err);
      const message = err instanceof Error ? err.message : 'Erreur interne copilote';
      const envelope: CopilotServerErrorPayload = {
        kind: 'error',
        status: 500,
        code: 'INTERNAL_ERROR',
        error: message,
        retryable: true,
      };
      res.status(200).json(envelope);
    }
  });

  return router;
}
