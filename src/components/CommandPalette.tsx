import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Clock, FolderKanban, Search, X, Zap } from 'lucide-react';
import { useCabinet } from '../app/store';
import { formatEur, formatHours, normalizeTextForMatch, roundCents } from '../domain/legalRules';
import type { Dossier, TimeCategory } from '../domain/types';

function parseFlashCommand(
  raw: string,
  dossiers: Dossier[],
  defaultRate = 420
): {
  dossier: Dossier;
  hours: number;
  category: TimeCategory;
  description: string;
  estimatedHT: number;
} | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const hMin = trimmed.match(/(?:^|\s)(\d+)\s*h\s*(\d{1,2})\b/i);
  const hDec = trimmed.match(/(?:^|\s)(\d+(?:[.,]\d+)?)\s*h\b/i);
  const mins = trimmed.match(/(?:^|\s)(\d+)\s*(?:min|mn|m)\b/i);

  let hours = 0;
  let idx = -1;
  let end = -1;

  if (hMin && hMin.index !== undefined) {
    hours = roundCents(parseInt(hMin[1], 10) + parseInt(hMin[2], 10) / 60);
    idx = hMin.index;
    end = idx + hMin[0].length;
  } else if (hDec && hDec.index !== undefined) {
    hours = roundCents(parseFloat(hDec[1].replace(',', '.')));
    idx = hDec.index;
    end = idx + hDec[0].length;
  } else if (mins && mins.index !== undefined) {
    hours = roundCents(parseInt(mins[1], 10) / 60);
    idx = mins.index;
    end = idx + mins[0].length;
  }

  if (idx < 0 || hours <= 0 || hours > 24) return null;
  const before = normalizeTextForMatch(trimmed.slice(0, idx));
  const after = trimmed.slice(end).trim();
  if (!before) return null;

  const dossier =
    dossiers.find((d) => normalizeTextForMatch(d.code) === before) ||
    dossiers.find((d) => normalizeTextForMatch(d.code).endsWith(before)) ||
    dossiers.find((d) => normalizeTextForMatch(d.title).includes(before)) ||
    dossiers.find((d) => normalizeTextForMatch(d.clientName).includes(before));
  if (!dossier) return null;

  const na = normalizeTextForMatch(after);
  let category: TimeCategory = 'redaction_actes';
  if (/(accedit|expertise)/.test(na)) category = 'expertise_accedit';
  else if (/(audience|plaidoirie)/.test(na)) category = 'audience_plaidoirie';
  else if (/(client|tel|appel|axa|chubb)/.test(na)) category = 'conseil_client';
  else if (/(trajet|train|tgv|depl)/.test(na)) category = 'deplacement';
  else if (/(etude|analyse)/.test(na)) category = 'etude_dossier';

  return {
    dossier,
    hours,
    category,
    description: after || `Diligence flash sur ${dossier.code}`,
    estimatedHT: roundCents(hours * defaultRate),
  };
}

export const CommandPalette: React.FC<{
  isOpen: boolean;
  onClose: () => void;
}> = ({ isOpen, onClose }) => {
  const { state, currentLawyerId, openDossier, addTimeEntry, setActiveTab } = useCabinet();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const activeLawyer = state.lawyers.find((l) => l.id === currentLawyerId);
  const effectiveLawyerId =
    currentLawyerId === 'law_finance' ? 'law_boyer' : currentLawyerId;
  const effectiveRate =
    activeLawyer && activeLawyer.hourlyRateHT > 0 ? activeLawyer.hourlyRateHT : 420;

  const flashParsed = useMemo(
    () => parseFlashCommand(query, state.dossiers, effectiveRate),
    [query, state.dossiers, effectiveRate]
  );

  const matchingDossiers = useMemo(() => {
    const q = normalizeTextForMatch(query);
    if (!q) return state.dossiers.slice(0, 5);
    return state.dossiers
      .filter((d) =>
        normalizeTextForMatch(
          `${d.code} ${d.title} ${d.clientName} ${d.insuredParty || ''} ${d.rgNumber || ''}`
        ).includes(q)
      )
      .slice(0, 6);
  }, [query, state.dossiers]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (flashParsed) {
      addTimeEntry({
        dossierId: flashParsed.dossier.id,
        lawyerId: effectiveLawyerId,
        date: new Date().toISOString().slice(0, 10),
        category: flashParsed.category,
        hours: flashParsed.hours,
        description: flashParsed.description,
        isFlashToast: true,
      });
      onClose();
      return;
    }
    if (matchingDossiers[0]) {
      openDossier(matchingDossiers[0].id);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#02085A]/40 pt-20 px-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Palette de commande rapide"
      >
        <form onSubmit={handleSubmit} className="flex items-center gap-3 border-b border-slate-200 px-4 py-3.5">
          <Search className="h-5 w-5 text-[#02085A]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Chercher un dossier / N° RG, ou pointer : ex. « 001 1h30 dire expert »"
            className="flex-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </form>

        <div className="max-h-96 overflow-y-auto p-3 space-y-2">
          {flashParsed && (
            <button
              type="button"
              onClick={handleSubmit}
              className="w-full flex items-center justify-between rounded-xl border border-[#B5945B] bg-[#FDFBF7] px-4 py-3 text-left hover:bg-[#FAF5EA] transition"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#02085A] text-[#E5C98B]">
                  <Zap className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#02085A]">
                    Pointage Flash sur {flashParsed.dossier.code} · {formatHours(flashParsed.hours)}
                  </div>
                  <div className="text-xs text-slate-600">{flashParsed.description}</div>
                </div>
              </div>
              <div className="text-right">
                <div className="font-mono text-sm font-bold text-[#02085A]">
                  {formatEur(flashParsed.estimatedHT)}
                </div>
                <div className="text-[10px] text-slate-500">Appuyer sur Entrée</div>
              </div>
            </button>
          )}

          <div className="px-2 pt-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Dossiers correspondants
          </div>
          {matchingDossiers.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => {
                openDossier(d.id);
                onClose();
              }}
              className="w-full flex items-center justify-between rounded-xl px-3 py-2.5 text-left hover:bg-slate-50 transition"
            >
              <div className="flex items-center gap-3 min-w-0">
                <FolderKanban className="h-4 w-4 text-[#015292] shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#02085A]">
                      {d.code}
                    </span>
                    <span className="truncate text-sm font-medium text-slate-800">
                      {d.title}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 truncate">
                    {d.clientName} · {d.rgNumber || d.jurisdiction}
                  </div>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-slate-400 shrink-0" />
            </button>
          ))}

          <div className="border-t border-slate-100 pt-2 flex flex-wrap gap-2 px-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('billing');
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              Aller à la Facturation
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('agenda');
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
            >
              <Clock className="h-3.5 w-3.5" /> Calculateur de Prescriptions
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
