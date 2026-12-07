import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useCabinet } from '../../app/store';
import { formatEur, formatHours } from '../../domain/legalRules';
import { TIME_CATEGORY_LABELS, type TimeCategory } from '../../domain/types';
import { generateLegalNoteDocxBlob, triggerBlobDownload } from '../../infra/docxExport';
import { runOfflineCopilot } from './tools';
import type {
  CopilotActionCard,
  CopilotCardMetric,
  CopilotDraftDocument,
  CopilotResponsePayload,
  CopilotServerErrorPayload,
} from './types';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  mode?: 'gemini' | 'offline';
  modelUsed?: string;
  isError?: boolean;
  retryPrompt?: string;
  retryable?: boolean;
  metrics?: CopilotCardMetric[];
  actionCards?: CopilotActionCard[];
  draftDocument?: CopilotDraftDocument;
  suggestedFollowUps?: string[];
}

const CLIENT_FETCH_TIMEOUT_MS = 65_000;

function renderInlineMarkdown(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|_[^_]+_|`[^`]+`)/g);
  return parts.map((part, j) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={j} className="font-semibold text-[#02085A]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('_') && part.endsWith('_')) {
      return (
        <em key={j} className="text-slate-600">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={j}
          className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-[#02085A]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={j}>{part}</React.Fragment>;
  });
}

function parseTableRow(line: string): string[] {
  const trimmed = line.trim();
  const inner = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return inner.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line.trim());
}

function renderSimpleMarkdown(text: string): React.ReactNode {
  const lines = text.split('\n');
  const nodes: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = parseTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }
      nodes.push(
        <div
          key={`tbl-${i}`}
          className="my-2 overflow-x-auto rounded-lg border border-slate-200 bg-white"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-slate-50 text-[#02085A]">
              <tr>
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className="border-b border-slate-200 px-2.5 py-1.5 font-semibold whitespace-nowrap"
                  >
                    {renderInlineMarkdown(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-slate-50/60">
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-2.5 py-1.5 text-slate-700 align-top">
                      {renderInlineMarkdown(row[cIdx] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (trimmed === '') {
      nodes.push(<div key={`sp-${i}`} className="h-2" />);
      i++;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      nodes.push(
        <p
          key={`h-${i}`}
          className={`font-semibold text-[#02085A] ${
            level === 1 ? 'text-sm mt-2' : level === 2 ? 'text-[13px] mt-1.5' : 'text-xs mt-1'
          }`}
        >
          {renderInlineMarkdown(headingMatch[2])}
        </p>
      );
      i++;
      continue;
    }

    const bulletMatch = trimmed.match(/^(?:[-*•])\s+(.+)$/);
    if (bulletMatch) {
      nodes.push(
        <div key={`b-${i}`} className="flex items-start gap-2 leading-relaxed">
          <span className="mt-0.5 text-[#B5945B] select-none">•</span>
          <span className="flex-1">{renderInlineMarkdown(bulletMatch[1])}</span>
        </div>
      );
      i++;
      continue;
    }

    nodes.push(
      <p key={`p-${i}`} className="leading-relaxed">
        {renderInlineMarkdown(line)}
      </p>
    );
    i++;
  }

  return nodes;
}

export const CopilotDrawer: React.FC<{
  isOpen: boolean;
  onClose: () => void;
}> = ({ isOpen, onClose }) => {
  const {
    state,
    activeTab,
    selectedDossierId,
    officeFilter,
    currentLawyerId,
    addTimeEntriesBatch,
  } = useCabinet();

  const activeDossier = useMemo(
    () => state.dossiers.find((d) => d.id === selectedDossierId) || null,
    [state.dossiers, selectedDossierId]
  );

  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [geminiHealthy, setGeminiHealthy] = useState<boolean | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'model',
      mode: 'offline',
      text: `Bonjour. Je suis **DBM Copilot**, connecté en temps réel au portefeuille de **${state.dossiers.length} dossiers** (Paris, La Rochelle, Marseille).\n\n• **Dictée multi-dossiers** : dictez ou écrivez plusieurs pointages d’un coup, je vous propose chaque carte à valider.\n• **Contrôle déontologique RIN** : vérifiez un conflit d’intérêts avant d’ouvrir un dossier.\n• **Rédaction Word (.docx)** : demandez une note de provisionnement assureur, un dire à expert ou un courrier RPVA.`,
    },
  ]);

  const recognitionRef = useRef<any>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    fetch('/api/health')
      .then((r) => r.json())
      .then((d) => setGeminiHealthy(Boolean(d?.geminiConfigured)))
      .catch(() => setGeminiHealthy(false));
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [isOpen, messages, loading]);

  const contextualSuggestions = useMemo(() => {
    if (activeDossier) {
      return [
        `Qui est l’avocat adverse sur ${activeDossier.code} ?`,
        `Quelles pièces ne sont pas communiquées au RPVA sur ${activeDossier.code} ?`,
        `Rédige une note de provisionnement assureur sur ${activeDossier.code}`,
        `J’ai passé 1h30 sur ${activeDossier.code} pour préparer le dire`,
      ];
    }
    return [
      'Qui nous doit de l’argent ?',
      'Quelles sont les urgences des 10 prochains jours ?',
      'Qui est l’avocat adverse sur le dossier Miramas ?',
      'Peut-on défendre SNCF Réseau ?',
      'Comment modifier les informations d’un dossier ?',
    ];
  }, [activeDossier]);

  const sendPrompt = async (rawPrompt?: string) => {
    const text = (rawPrompt ?? input).trim();
    if (!text || loading) return;
    if (!rawPrompt) setInput('');

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: 'user', text };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    try {
      // Moteur Local DBM uniquement hors-ligne réel ou lorsque aucune clé Gemini n'est configurée.
      // Ne jamais masquer une erreur API Gemini derrière une réponse locale.
      if (!navigator.onLine || geminiHealthy === false) {
        const localReply = runOfflineCopilot({
          prompt: text,
          state,
          selectedDossierId,
          officeFilter,
          currentLawyerId,
        });
        setMessages((prev) => [
          ...prev,
          {
            id: `m-${Date.now()}`,
            role: 'model',
            text: localReply.text,
            mode: 'offline',
            metrics: localReply.metrics,
            actionCards: localReply.actionCards,
            draftDocument: localReply.draftDocument,
            suggestedFollowUps: localReply.suggestedFollowUps,
          },
        ]);
        return;
      }

      const history = messages
        .filter((m) => m.id !== 'welcome' && !m.isError)
        .slice(-6)
        .map((m) => ({ role: m.role, text: m.text }));

      const controller = new AbortController();
      timeoutId = setTimeout(() => controller.abort(), CLIENT_FETCH_TIMEOUT_MS);

      const res = await fetch('/api/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          prompt: text,
          state,
          activeTab,
          selectedDossierId,
          officeFilter,
          currentLawyerId,
          history,
        }),
      });

      const contentType = res.headers.get('content-type') || 'inconnu';
      const rawText = await res.text();
      let parsed:
        | CopilotResponsePayload
        | CopilotServerErrorPayload
        | { error?: string; code?: string }
        | null = null;

      if (rawText.trim()) {
        try {
          parsed = JSON.parse(rawText) as
            | CopilotResponsePayload
            | CopilotServerErrorPayload
            | { error?: string; code?: string };
        } catch {
          parsed = null;
        }
      }

      if (!parsed) {
        const snippet = rawText.replace(/\s+/g, ' ').trim().slice(0, 140);
        setMessages((prev) => [
          ...prev,
          {
            id: `m-${Date.now()}`,
            role: 'model',
            isError: true,
            retryPrompt: text,
            retryable: true,
            text: `Réponse non JSON du serveur DBM Copilot (HTTP ${res.status}, type ${contentType})${snippet ? ` : ${snippet}` : '.'}`,
          },
        ]);
        return;
      }

      if (!res.ok || ('kind' in parsed && parsed.kind === 'error')) {
        const errPayload = parsed as Partial<CopilotServerErrorPayload> & {
          error?: string;
          code?: string;
        };
        if (errPayload.code === 'API_KEY_MISSING') {
          setGeminiHealthy(false);
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `m-${Date.now()}`,
            role: 'model',
            isError: true,
            retryPrompt: text,
            retryable:
              errPayload.retryable ??
              (errPayload.code !== 'API_KEY_MISSING' && errPayload.code !== 'API_KEY_INVALID'),
            text:
              errPayload.error ||
              `Le service DBM Copilot a renvoyé une erreur (HTTP ${res.status}, type ${contentType}).`,
          },
        ]);
        return;
      }

      const data = parsed as CopilotResponsePayload;

      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: data.text,
          mode: data.mode,
          modelUsed: data.modelUsed,
          metrics: data.metrics,
          actionCards: data.actionCards,
          draftDocument: data.draftDocument,
          suggestedFollowUps: data.suggestedFollowUps,
        },
      ]);
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      setMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          isError: true,
          retryPrompt: text,
          retryable: true,
          text: isAbort
            ? 'Le délai d’attente client (65 s) a expiré avant la réponse de Gemini. Cliquez sur Réessayer.'
            : 'Impossible de joindre le serveur DBM Copilot. Vérifiez la connexion et réessayez.',
        },
      ]);
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
      setLoading(false);
    }
  };

  const toggleDictation = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-mic-${Date.now()}`,
          role: 'model',
          mode: 'offline',
          text: 'La dictée vocale native n’est pas disponible sur ce navigateur (utilisez Chrome/Safari ou saisissez directement votre dictée texte ci-dessous).',
        },
      ]);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'fr-FR';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleUpdateActionCard = (
    messageId: string,
    cardId: string,
    patch: Partial<CopilotActionCard>
  ) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id !== messageId
          ? m
          : {
              ...m,
              actionCards: m.actionCards?.map((c) =>
                c.id === cardId ? ({ ...c, ...patch } as CopilotActionCard) : c
              ),
            }
      )
    );
  };

  const handleCommitCard = (messageId: string, card: CopilotActionCard) => {
    if (card.actionType !== 'time_entry' || card.status !== 'pending') return;
    addTimeEntriesBatch([
      {
        dossierId: card.dossierId,
        date: card.date,
        category: card.category,
        hours: card.hours,
        description: card.description,
      },
    ]);
    handleUpdateActionCard(messageId, card.id, { status: 'committed' });
  };

  const handleCommitAllInMessage = (messageId: string, cards: CopilotActionCard[]) => {
    const pendingTime = cards.filter(
      (c): c is Extract<CopilotActionCard, { actionType: 'time_entry' }> =>
        c.actionType === 'time_entry' && c.status === 'pending'
    );
    if (pendingTime.length === 0) return;
    addTimeEntriesBatch(
      pendingTime.map((c) => ({
        dossierId: c.dossierId,
        date: c.date,
        category: c.category,
        hours: c.hours,
        description: c.description,
      }))
    );
    setMessages((prev) =>
      prev.map((m) =>
        m.id !== messageId
          ? m
          : {
              ...m,
              actionCards: m.actionCards?.map((c) =>
                c.status === 'pending' ? { ...c, status: 'committed' } : c
              ),
            }
      )
    );
  };

  const handleDownloadDraftWord = async (draft: CopilotDraftDocument) => {
    const dossier = state.dossiers.find((d) => d.id === draft.dossierId) || state.dossiers[0];
    if (!dossier) return;
    const author = state.lawyers.find((l) => l.id === currentLawyerId)?.name || 'Me Étienne Boyer';
    const blob = await generateLegalNoteDocxBlob(draft.title, dossier, draft.content, author);
    triggerBlobDownload(blob, `${dossier.code}_${draft.documentKind}.docx`);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#02085A]/30 backdrop-blur-[2px]">
      <div
        className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl border-l border-slate-200"
        role="dialog"
        aria-label="DBM Copilot IA"
      >
        {/* Header */}
        <div className="flex items-center justify-between bg-[#02085A] px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#B5945B]/20 border border-[#B5945B]/50 text-[#E5C98B]">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-serif text-lg font-semibold tracking-wide">DBM Copilot</h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-[#E5C98B]">
                  <ShieldCheck className="h-3 w-3" />
                  {geminiHealthy ? 'Gemini 4 Flash' : 'Moteur Local DBM'}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                {activeDossier
                  ? `Contexte actif : ${activeDossier.code} (${activeDossier.clientName})`
                  : 'Validation humaine requise avant toute écriture comptable'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMessages((prev) => [prev[0]])}
              title="Réinitialiser la conversation"
              className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white transition"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer DBM Copilot"
              className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white transition"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {geminiHealthy === false && (
          <div className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-[11px] text-amber-900">
            <strong>Mode Moteur Local DBM actif</strong> — Pour activer Gemini 4 Flash, sélectionnez
            une clé API Gemini dans <strong>Settings &gt; Secrets</strong>.
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 bg-[#F7F8FB]">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm shadow-xs ${
                  msg.role === 'user'
                    ? 'bg-[#02085A] text-white rounded-br-sm'
                    : msg.isError
                      ? 'bg-rose-50 text-rose-900 border border-rose-200 rounded-bl-sm'
                      : 'bg-white text-slate-800 border border-slate-200/80 rounded-bl-sm'
                }`}
              >
                {msg.role === 'model' && (
                  <div
                    className={`mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider ${
                      msg.isError ? 'text-rose-700' : 'text-[#B5945B]'
                    }`}
                  >
                    <Bot className="h-3.5 w-3.5" />
                    <span>
                      DBM Copilot ·{' '}
                      {msg.isError
                        ? 'Erreur API Gemini'
                        : msg.mode === 'gemini'
                          ? msg.modelUsed || 'Gemini 4 Flash'
                          : 'Moteur Local DBM'}
                    </span>
                  </div>
                )}
                <div className={msg.role === 'user' ? 'text-white' : 'space-y-1'}>
                  {msg.role === 'user' ? msg.text : renderSimpleMarkdown(msg.text)}
                </div>

                {msg.isError && msg.retryPrompt && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => sendPrompt(msg.retryPrompt)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-xs font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-50 transition"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Réessayer
                    </button>
                  </div>
                )}

                {/* Metrics */}
                {msg.metrics && msg.metrics.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {msg.metrics.map((m, idx) => (
                      <div
                        key={idx}
                        className="rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-2"
                      >
                        <div className="text-[10px] uppercase tracking-wider text-slate-500">
                          {m.label}
                        </div>
                        <div
                          className={`font-mono text-sm font-semibold ${
                            m.tone === 'red'
                              ? 'text-rose-700'
                              : m.tone === 'amber'
                                ? 'text-amber-700'
                                : m.tone === 'green'
                                  ? 'text-emerald-700'
                                  : 'text-[#02085A]'
                          }`}
                        >
                          {m.value}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Action Cards (Human-in-the-loop) */}
                {msg.actionCards && msg.actionCards.length > 0 && (
                  <div className="mt-3 space-y-2.5 border-t border-slate-100 pt-3">
                    {msg.actionCards.map((card) => {
                      if (card.actionType !== 'time_entry') return null;
                      return (
                        <div
                          key={card.id}
                          className={`rounded-xl border p-3 transition ${
                            card.status === 'committed'
                              ? 'border-emerald-200 bg-emerald-50/60'
                              : card.status === 'cancelled'
                                ? 'border-slate-200 bg-slate-100/60 opacity-60'
                                : 'border-[#B5945B]/40 bg-[#FDFBF7]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="inline-block rounded bg-[#02085A] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white">
                                {card.dossierCode}
                              </span>
                              <span className="ml-2 text-xs font-medium text-slate-700">
                                {TIME_CATEGORY_LABELS[card.category as TimeCategory]}
                              </span>
                            </div>
                            <span className="font-mono text-xs font-semibold text-[#02085A]">
                              {formatHours(card.hours)} · {formatEur(card.estimatedHT)}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs text-slate-700">{card.description}</p>

                          {card.status === 'pending' && (
                            <div className="mt-2.5 flex flex-wrap items-center gap-2">
                              <select
                                value={card.dossierId}
                                onChange={(e) => {
                                  const nextD = state.dossiers.find((d) => d.id === e.target.value);
                                  if (nextD) {
                                    handleUpdateActionCard(msg.id, card.id, {
                                      dossierId: nextD.id,
                                      dossierCode: nextD.code,
                                      dossierTitle: nextD.title,
                                    });
                                  }
                                }}
                                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px]"
                              >
                                {state.dossiers.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.code}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => handleCommitCard(msg.id, card)}
                                className="inline-flex items-center gap-1 rounded-md bg-[#02085A] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#015292]"
                              >
                                <Check className="h-3 w-3" /> Valider
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateActionCard(msg.id, card.id, { status: 'cancelled' })
                                }
                                className="rounded-md border border-slate-200 px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100"
                              >
                                Ignorer
                              </button>
                            </div>
                          )}

                          {card.status === 'committed' && (
                            <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Enregistré au pointage
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {msg.actionCards.filter((c) => c.status === 'pending').length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleCommitAllInMessage(msg.id, msg.actionCards!)}
                        className="w-full rounded-lg bg-[#02085A] py-2 text-xs font-semibold text-white hover:bg-[#015292] transition"
                      >
                        Valider tout le lot (
                        {msg.actionCards.filter((c) => c.status === 'pending').length} lignes)
                      </button>
                    )}
                  </div>
                )}

                {/* Draft Legal Document */}
                {msg.draftDocument && (
                  <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                      <span className="text-xs font-semibold text-[#02085A]">
                        {msg.draftDocument.title}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(msg.draftDocument!.content);
                            setCopiedId(msg.draftDocument!.id);
                            setTimeout(() => setCopiedId(null), 2000);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          {copiedId === msg.draftDocument.id ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedId === msg.draftDocument.id ? 'Copié' : 'Copier'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadDraftWord(msg.draftDocument!)}
                          className="inline-flex items-center gap-1 rounded-md bg-[#02085A] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#015292]"
                        >
                          <Download className="h-3 w-3" /> Word (.docx)
                        </button>
                      </div>
                    </div>
                    <pre className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700">
                      {msg.draftDocument.content}
                    </pre>
                  </div>
                )}

                {msg.suggestedFollowUps && msg.suggestedFollowUps.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {msg.suggestedFollowUps.map((s, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => sendPrompt(s)}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-[#015292] hover:border-[#015292] hover:bg-blue-50/50 transition"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <div className="h-2 w-2 animate-ping rounded-full bg-[#B5945B]" />
              Analyse des dossiers DBM en cours...
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Contextual Quick Prompts */}
        <div className="border-t border-slate-200 bg-white px-4 py-2.5">
          <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
            {contextualSuggestions.map((s, i) => (
              <button
                key={i}
                type="button"
                onClick={() => sendPrompt(s)}
                className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-700 hover:border-[#02085A] hover:text-[#02085A] transition"
              >
                {s}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt();
            }}
            className="flex items-center gap-2"
          >
            <button
              type="button"
              onClick={toggleDictation}
              title={listening ? 'Arrêter la dictée' : 'Dictée vocale'}
              className={`rounded-xl p-2.5 transition ${
                listening
                  ? 'bg-rose-600 text-white animate-pulse'
                  : 'border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Dicter un pointage, vérifier un conflit RIN, rédiger une note..."
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#02085A] focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#02085A] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#015292] disabled:opacity-40 transition"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
