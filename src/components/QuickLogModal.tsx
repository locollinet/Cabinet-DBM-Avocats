import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  Layers,
  Plus,
  Receipt,
  Trash2,
  X,
} from 'lucide-react';
import { useCabinet } from '../app/store';
import {
  formatEur,
  formatHours,
  KM_RATE_EUR,
  roundCents,
  STANDARD_VAT_RATE,
} from '../domain/legalRules';
import {
  EXPENSE_CATEGORY_LABELS,
  TIME_CATEGORY_LABELS,
  type ExpenseCategory,
  type ExpenseKind,
  type ProceduralEventKind,
  type ProceduralUrgency,
  type TimeCategory,
} from '../domain/types';

export type QuickRowKind = 'time' | 'expense' | 'event';

interface QuickDraftRow {
  id: string;
  rowKind: QuickRowKind;
  dossierId: string;
  date: string;
  // Time fields
  hours: string;
  timeCategory: TimeCategory;
  timeDesc: string;
  // Expense fields
  expKind: ExpenseKind;
  expCat: ExpenseCategory;
  supplier: string;
  expLabel: string;
  amountHT: string;
  km: string;
  hasReceipt: boolean;
  // Event fields
  evKind: ProceduralEventKind;
  evTitle: string;
  evUrgency: ProceduralUrgency;
  evLocation: string;
}

const DURATION_PRESETS: Array<{ label: string; value: string }> = [
  { label: '15m', value: '0.25' },
  { label: '30m', value: '0.5' },
  { label: '1h', value: '1' },
  { label: '1h30', value: '1.5' },
  { label: '2h', value: '2' },
];

let rowSeq = 1;

function createDraftRow(
  rowKind: QuickRowKind,
  dossierId: string,
  date: string,
  defaultLocation = ''
): QuickDraftRow {
  rowSeq += 1;
  return {
    id: `qrow_${Date.now()}_${rowSeq}`,
    rowKind,
    dossierId,
    date,
    hours: '0.5',
    timeCategory: 'redaction_actes',
    timeDesc: '',
    expKind: 'frais_refacturable_tva',
    expCat: 'train_transport',
    supplier: '',
    expLabel: '',
    amountHT: '',
    km: '',
    hasReceipt: true,
    evKind: 'delai_rpva',
    evTitle: '',
    evUrgency: 'haute',
    evLocation: defaultLocation,
  };
}

function parsePositiveNumber(raw: string): number {
  const n = parseFloat(raw.replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function isRowValid(row: QuickDraftRow): boolean {
  if (!row.dossierId) return false;
  if (row.rowKind === 'time') {
    return parsePositiveNumber(row.hours) > 0;
  }
  if (row.rowKind === 'expense') {
    return row.expCat === 'deplacement_km'
      ? parsePositiveNumber(row.km) > 0
      : parsePositiveNumber(row.amountHT) > 0;
  }
  return row.evTitle.trim().length > 0 && Boolean(row.date);
}

export const QuickLogModal: React.FC<{
  isOpen: boolean;
  initialTab?: QuickRowKind;
  defaultDossierId?: string;
  onClose: () => void;
}> = ({ isOpen, initialTab = 'time', defaultDossierId, onClose }) => {
  const { state, currentLawyerId, addQuickLogBatch } = useCabinet();

  const today = new Date().toISOString().slice(0, 10);
  const billableLawyers = useMemo(
    () => state.lawyers.filter((l) => l.role !== 'direction_financiere'),
    [state.lawyers]
  );

  const defaultLawyerId =
    currentLawyerId === 'law_finance' ? 'law_boyer' : currentLawyerId;

  const [lawyerId, setLawyerId] = useState<string>(defaultLawyerId);
  const [defaultDate, setDefaultDate] = useState<string>(today);
  const [rows, setRows] = useState<QuickDraftRow[]>(() => [
    createDraftRow(
      initialTab,
      defaultDossierId || state.dossiers[0]?.id || '',
      today,
      state.dossiers.find((d) => d.id === (defaultDossierId || state.dossiers[0]?.id))
        ?.jurisdiction || ''
    ),
  ]);
  const [sessionSaved, setSessionSaved] = useState<{
    count: number;
    hours: number;
    expenseTTC: number;
    events: number;
  }>({ count: 0, hours: 0, expenseTTC: 0, events: 0 });
  const [validationMessage, setValidationMessage] = useState<string | null>(null);

  // Resynchroniser proprement à chaque ouverture de la fenêtre
  useEffect(() => {
    if (!isOpen) return;
    const baseDossierId = defaultDossierId || state.dossiers[0]?.id || '';
    const baseDossier = state.dossiers.find((d) => d.id === baseDossierId);
    const freshToday = new Date().toISOString().slice(0, 10);
    setLawyerId(currentLawyerId === 'law_finance' ? 'law_boyer' : currentLawyerId);
    setDefaultDate(freshToday);
    setRows([
      createDraftRow(initialTab, baseDossierId, freshToday, baseDossier?.jurisdiction || ''),
    ]);
    setSessionSaved({ count: 0, hours: 0, expenseTTC: 0, events: 0 });
    setValidationMessage(null);
  }, [isOpen, initialTab, defaultDossierId, currentLawyerId, state.dossiers]);

  const quickDossiers = useMemo(() => {
    const pinned = state.dossiers.filter((d) => d.isPinned && d.status !== 'cloture');
    const others = state.dossiers.filter((d) => !d.isPinned && d.status !== 'cloture');
    return [...pinned, ...others].slice(0, 5);
  }, [state.dossiers]);

  const getLawyerRateForDossier = (dossierId: string): number => {
    const dossier = state.dossiers.find((d) => d.id === dossierId);
    if (dossier?.hourlyRateOverride) return dossier.hourlyRateOverride;
    const lawyer = state.lawyers.find((l) => l.id === lawyerId);
    return lawyer?.hourlyRateHT || 390;
  };

  const computeRowExpenseAmounts = (row: QuickDraftRow) => {
    const ht =
      row.expCat === 'deplacement_km'
        ? roundCents(parsePositiveNumber(row.km) * KM_RATE_EUR)
        : roundCents(parsePositiveNumber(row.amountHT));
    const ttc =
      row.expKind === 'debours_exonere_tva'
        ? ht
        : roundCents(ht * (1 + STANDARD_VAT_RATE));
    return { ht, ttc };
  };

  const summary = useMemo(() => {
    let validCount = 0;
    let totalHours = 0;
    let totalTimeHT = 0;
    let totalExpTTC = 0;
    let eventCount = 0;
    const touchedDossiers = new Set<string>();

    for (const r of rows) {
      if (!isRowValid(r)) continue;
      validCount += 1;
      touchedDossiers.add(r.dossierId);
      if (r.rowKind === 'time') {
        const h = parsePositiveNumber(r.hours);
        totalHours = roundCents(totalHours + h);
        totalTimeHT = roundCents(totalTimeHT + h * getLawyerRateForDossier(r.dossierId));
      } else if (r.rowKind === 'expense') {
        const { ttc } = computeRowExpenseAmounts(r);
        totalExpTTC = roundCents(totalExpTTC + ttc);
      } else {
        eventCount += 1;
      }
    }

    return {
      validCount,
      totalHours,
      totalTimeHT,
      totalExpTTC,
      eventCount,
      dossierCount: touchedDossiers.size,
    };
  }, [rows, lawyerId, state.dossiers, state.lawyers]);

  if (!isOpen) return null;

  const updateRow = (id: string, patch: Partial<QuickDraftRow>) => {
    setValidationMessage(null);
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const addRow = (kind: QuickRowKind, overrideDossierId?: string) => {
    setValidationMessage(null);
    setRows((prev) => {
      const last = prev[prev.length - 1];
      const targetDossierId =
        overrideDossierId || last?.dossierId || defaultDossierId || state.dossiers[0]?.id || '';
      const targetDate = last?.date || defaultDate;
      const dossier = state.dossiers.find((d) => d.id === targetDossierId);
      return [
        ...prev,
        createDraftRow(kind, targetDossierId, targetDate, dossier?.jurisdiction || ''),
      ];
    });
  };

  const duplicateRow = (row: QuickDraftRow) => {
    setValidationMessage(null);
    rowSeq += 1;
    const copy: QuickDraftRow = {
      ...row,
      id: `qrow_${Date.now()}_${rowSeq}`,
    };
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.id === row.id);
      if (idx === -1) return [...prev, copy];
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  const removeRow = (id: string) => {
    setValidationMessage(null);
    setRows((prev) => {
      if (prev.length <= 1) {
        const baseDossierId = defaultDossierId || state.dossiers[0]?.id || '';
        const dossier = state.dossiers.find((d) => d.id === baseDossierId);
        return [createDraftRow('time', baseDossierId, defaultDate, dossier?.jurisdiction || '')];
      }
      return prev.filter((r) => r.id !== id);
    });
  };

  const handleQuickDossierClick = (dossierId: string) => {
    const last = rows[rows.length - 1];
    const dossier = state.dossiers.find((d) => d.id === dossierId);
    // Si la feuille n'a qu'une seule ligne encore vierge, on lui affecte directement le dossier
    const isSinglePristine =
      rows.length === 1 &&
      !last.timeDesc.trim() &&
      !last.expLabel.trim() &&
      !last.amountHT.trim() &&
      !last.km.trim() &&
      !last.evTitle.trim();

    if (isSinglePristine) {
      updateRow(last.id, {
        dossierId,
        evLocation: dossier?.jurisdiction || last.evLocation,
      });
    } else {
      addRow(last?.rowKind || 'time', dossierId);
    }
  };

  const commitRows = (closeAfter: boolean) => {
    const validRows = rows.filter(isRowValid);
    if (validRows.length === 0) {
      setValidationMessage(
        'Complétez au moins une ligne valide (une durée pour un temps, un montant/km pour un frais, ou un intitulé pour un délai).'
      );
      return;
    }

    const timeEntries = validRows
      .filter((r) => r.rowKind === 'time')
      .map((r) => ({
        dossierId: r.dossierId,
        lawyerId,
        date: r.date || defaultDate,
        category: r.timeCategory,
        hours: parsePositiveNumber(r.hours),
        description: r.timeDesc.trim() || TIME_CATEGORY_LABELS[r.timeCategory],
      }));

    const expenses = validRows
      .filter((r) => r.rowKind === 'expense')
      .map((r) => {
        const dossier = state.dossiers.find((d) => d.id === r.dossierId);
        const kilometers =
          r.expCat === 'deplacement_km' ? parsePositiveNumber(r.km) : undefined;
        const amountHT =
          r.expCat === 'deplacement_km'
            ? roundCents((kilometers || 0) * KM_RATE_EUR)
            : parsePositiveNumber(r.amountHT);
        return {
          dossierId: r.dossierId,
          lawyerId,
          date: r.date || defaultDate,
          kind: r.expKind,
          category: r.expCat,
          supplier: r.supplier.trim() || 'Prestataire / Greffe',
          label: r.expLabel.trim() || EXPENSE_CATEGORY_LABELS[r.expCat],
          amountHT,
          kilometers,
          hasReceipt: r.hasReceipt,
          receiptName: r.hasReceipt
            ? `Justif_${dossier?.code || 'DBM'}_${r.date || defaultDate}.pdf`
            : undefined,
        };
      });

    const events = validRows
      .filter((r) => r.rowKind === 'event')
      .map((r) => {
        const dossier = state.dossiers.find((d) => d.id === r.dossierId);
        return {
          dossierId: r.dossierId,
          kind: r.evKind,
          title: r.evTitle.trim(),
          dueDate: r.date || defaultDate,
          office: dossier?.office || 'paris',
          assignedToId: dossier?.leadPartnerId || lawyerId,
          urgency: r.evUrgency,
          location: r.evLocation.trim() || dossier?.jurisdiction || '',
        };
      });

    const created = addQuickLogBatch({ timeEntries, expenses, events });

    if (closeAfter) {
      onClose();
      return;
    }

    const addedHours = roundCents(created.timeEntries.reduce((s, t) => s + t.hours, 0));
    const addedExpTTC = roundCents(created.expenses.reduce((s, e) => s + e.totalTTC, 0));
    const addedCount =
      created.timeEntries.length + created.expenses.length + created.events.length;

    setSessionSaved((prev) => ({
      count: prev.count + addedCount,
      hours: roundCents(prev.hours + addedHours),
      expenseTTC: roundCents(prev.expenseTTC + addedExpTTC),
      events: prev.events + created.events.length,
    }));

    const lastRow = validRows[validRows.length - 1];
    const lastDossier = state.dossiers.find((d) => d.id === lastRow.dossierId);
    setRows([
      createDraftRow(
        lastRow.rowKind,
        lastRow.dossierId,
        lastRow.date || defaultDate,
        lastDossier?.jurisdiction || ''
      ),
    ]);
    setValidationMessage(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02085A]/45 p-3 sm:p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-label="Saisie en rafale Cabinet DBM"
        className="w-full max-w-5xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between bg-[#02085A] px-5 py-4 text-white shrink-0">
          <div>
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-wider text-[#E5C98B] font-semibold">
              <Layers className="h-3.5 w-3.5" />
              <span>Multi-lignes · Multi-dossiers</span>
            </div>
            <h3 className="mt-0.5 font-serif text-xl font-semibold">
              Saisie en rafale — Temps, Frais & Délais
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Enchaînez plusieurs pointages, frais/débours et échéances sur un ou plusieurs dossiers, puis validez tout en un seul clic.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la saisie rapide"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Barre de réglages globaux + dossiers favoris 1-clic */}
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-2 font-semibold text-slate-600">
                <span>Intervenant</span>
                <select
                  aria-label="Intervenant"
                  value={lawyerId}
                  onChange={(e) => setLawyerId(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                >
                  {billableLawyers.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.shortName} ({l.hourlyRateHT} €/h)
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-2 font-semibold text-slate-600">
                <span>Date par défaut</span>
                <input
                  type="date"
                  aria-label="Date par défaut"
                  value={defaultDate}
                  onChange={(e) => setDefaultDate(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-800"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500 mr-1">
                Ajouter sur :
              </span>
              {quickDossiers.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => handleQuickDossierClick(d.id)}
                  title={`${d.code} — ${d.title}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-[#02085A] hover:border-[#02085A] hover:bg-[#02085A]/5 transition"
                >
                  <Plus className="h-3 w-3 text-[#B5945B]" />
                  <span className="font-mono font-bold">{d.code.replace('DBM-26-', '')}</span>
                  <span className="max-w-[90px] truncate text-slate-600">{d.clientName}</span>
                </button>
              ))}
            </div>
          </div>

          {sessionSaved.count > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>
                  <strong>{sessionSaved.count} ligne{sessionSaved.count > 1 ? 's' : ''}</strong> déjà enregistrée{sessionSaved.count > 1 ? 's' : ''} dans cette session
                  {sessionSaved.hours > 0 ? ` · ${formatHours(sessionSaved.hours)}` : ''}
                  {sessionSaved.expenseTTC > 0 ? ` · ${formatEur(sessionSaved.expenseTTC)} TTC` : ''}
                  {sessionSaved.events > 0 ? ` · ${sessionSaved.events} délai${sessionSaved.events > 1 ? 's' : ''}` : ''}
                  {' — continuez ci-dessous.'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Liste scrollable des lignes de saisie */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-[#F7F8FB]">
          {rows.map((row, idx) => {
            const valid = isRowValid(row);
            const rate = getLawyerRateForDossier(row.dossierId);
            const timeEstHT =
              row.rowKind === 'time' ? roundCents(parsePositiveNumber(row.hours) * rate) : 0;
            const expAmounts =
              row.rowKind === 'expense' ? computeRowExpenseAmounts(row) : { ht: 0, ttc: 0 };

            const accentBorder =
              row.rowKind === 'time'
                ? 'border-l-[#02085A]'
                : row.rowKind === 'expense'
                  ? 'border-l-[#B5945B]'
                  : 'border-l-[#015292]';

            return (
              <div
                key={row.id}
                data-testid={`quick-row-${idx}`}
                className={`rounded-xl border border-slate-200 border-l-4 ${accentBorder} bg-white p-3.5 shadow-2xs space-y-3`}
              >
                {/* Ligne 1 : Numéro + Type inline + Dossier + Date + Total + Dupliquer/Supprimer */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] font-bold text-slate-400 w-6">
                    #{idx + 1}
                  </span>

                  {/* Sélecteur de type inline (Temps / Frais / Délai) */}
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 shrink-0">
                    {(
                      [
                        { id: 'time', label: 'Temps', icon: Clock },
                        { id: 'expense', label: 'Frais', icon: Receipt },
                        { id: 'event', label: 'Délai', icon: CalendarClock },
                      ] as const
                    ).map((t) => {
                      const Icon = t.icon;
                      const active = row.rowKind === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => updateRow(row.id, { rowKind: t.id })}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                            active
                              ? t.id === 'time'
                                ? 'bg-[#02085A] text-white'
                                : t.id === 'expense'
                                  ? 'bg-[#B5945B] text-white'
                                  : 'bg-[#015292] text-white'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Icon className="h-3 w-3" /> {t.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Dossier */}
                  <select
                    aria-label={`Dossier ligne ${idx + 1}`}
                    value={row.dossierId}
                    onChange={(e) => {
                      const nextDossier = state.dossiers.find((d) => d.id === e.target.value);
                      updateRow(row.id, {
                        dossierId: e.target.value,
                        evLocation: nextDossier?.jurisdiction || row.evLocation,
                      });
                    }}
                    className="flex-1 min-w-[220px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:bg-white focus:border-[#02085A] focus:outline-none"
                  >
                    {state.dossiers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.clientName} ({d.title})
                      </option>
                    ))}
                  </select>

                  {/* Date */}
                  <input
                    type="date"
                    aria-label={
                      row.rowKind === 'event'
                        ? `Échéance ligne ${idx + 1}`
                        : `Date ligne ${idx + 1}`
                    }
                    value={row.date}
                    onChange={(e) => updateRow(row.id, { date: e.target.value })}
                    className="w-[132px] rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-mono text-slate-700"
                  />

                  {/* Valorisation en direct + actions ligne */}
                  <div className="flex items-center gap-1.5 ml-auto">
                    {row.rowKind === 'time' && (
                      <span
                        className={`font-mono text-xs font-semibold px-2 py-1 rounded-md ${
                          valid ? 'bg-slate-100 text-[#02085A]' : 'text-slate-400'
                        }`}
                      >
                        {timeEstHT > 0 ? `${formatEur(timeEstHT)} HT` : '0,00 €'}
                      </span>
                    )}
                    {row.rowKind === 'expense' && (
                      <span
                        className={`font-mono text-xs font-semibold px-2 py-1 rounded-md ${
                          valid ? 'bg-amber-50 text-amber-900' : 'text-slate-400'
                        }`}
                      >
                        {expAmounts.ttc > 0 ? `${formatEur(expAmounts.ttc)} TTC` : '0,00 €'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => duplicateRow(row)}
                      title="Dupliquer cette ligne"
                      aria-label={`Dupliquer la ligne ${idx + 1}`}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#02085A] transition"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeRow(row.id)}
                      title="Supprimer cette ligne"
                      aria-label={`Supprimer la ligne ${idx + 1}`}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Ligne 2 : Champs spécifiques au type */}
                {row.rowKind === 'time' && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                    <div className="md:col-span-4 flex items-center gap-1.5 flex-wrap">
                      <div className="inline-flex items-center gap-1">
                        {DURATION_PRESETS.map((p) => (
                          <button
                            key={p.value}
                            type="button"
                            onClick={() => updateRow(row.id, { hours: p.value })}
                            className={`rounded-md border px-2 py-1 text-[11px] font-mono font-semibold transition ${
                              row.hours === p.value
                                ? 'border-[#02085A] bg-[#02085A] text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.25"
                          min="0.25"
                          aria-label={`Durée en heures ligne ${idx + 1}`}
                          value={row.hours}
                          onChange={(e) => updateRow(row.id, { hours: e.target.value })}
                          className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-xs font-mono text-right focus:border-[#02085A] focus:outline-none"
                        />
                        <span className="text-[11px] text-slate-500">h</span>
                      </div>
                    </div>

                    <div className="md:col-span-3">
                      <select
                        aria-label={`Nature diligence ligne ${idx + 1}`}
                        value={row.timeCategory}
                        onChange={(e) =>
                          updateRow(row.id, { timeCategory: e.target.value as TimeCategory })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                      >
                        {Object.entries(TIME_CATEGORY_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-5">
                      <input
                        type="text"
                        aria-label={`Libellé diligence ligne ${idx + 1}`}
                        value={row.timeDesc}
                        onChange={(e) => updateRow(row.id, { timeDesc: e.target.value })}
                        placeholder="Libellé facture (ex : Rédaction dire n°2, appel assureur...)"
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-[#02085A] focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {row.rowKind === 'expense' && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                    <div className="md:col-span-3">
                      <select
                        aria-label={`Régime TVA ligne ${idx + 1}`}
                        value={row.expKind}
                        onChange={(e) =>
                          updateRow(row.id, { expKind: e.target.value as ExpenseKind })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="frais_refacturable_tva">Frais refact. (TVA 20%)</option>
                        <option value="debours_exonere_tva">Débours tiers (0% TVA)</option>
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      <select
                        aria-label={`Catégorie frais ligne ${idx + 1}`}
                        value={row.expCat}
                        onChange={(e) =>
                          updateRow(row.id, { expCat: e.target.value as ExpenseCategory })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      {row.expCat === 'deplacement_km' ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min="1"
                            aria-label={`Distance km ligne ${idx + 1}`}
                            value={row.km}
                            onChange={(e) => updateRow(row.id, { km: e.target.value })}
                            placeholder="Km"
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono"
                          />
                          <span className="text-[11px] text-slate-500 shrink-0">km</span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            aria-label={`Montant HT ligne ${idx + 1}`}
                            value={row.amountHT}
                            onChange={(e) => updateRow(row.id, { amountHT: e.target.value })}
                            placeholder="Montant HT"
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-mono"
                          />
                          <span className="text-[11px] text-slate-500 shrink-0">€ HT</span>
                        </div>
                      )}
                    </div>

                    <div className="md:col-span-2">
                      <input
                        type="text"
                        aria-label={`Fournisseur ligne ${idx + 1}`}
                        value={row.supplier}
                        onChange={(e) => updateRow(row.id, { supplier: e.target.value })}
                        placeholder="SNCF, Greffe..."
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    </div>

                    <div className="md:col-span-3 flex items-center gap-2">
                      <input
                        type="text"
                        aria-label={`Objet frais ligne ${idx + 1}`}
                        value={row.expLabel}
                        onChange={(e) => updateRow(row.id, { expLabel: e.target.value })}
                        placeholder="Objet (ex : TGV accédit)"
                        className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                      <label
                        title="Justificatif déjà joint"
                        className="inline-flex items-center gap-1 text-[11px] text-slate-600 shrink-0 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={row.hasReceipt}
                          onChange={(e) => updateRow(row.id, { hasReceipt: e.target.checked })}
                        />
                        Justif.
                      </label>
                    </div>
                  </div>
                )}

                {row.rowKind === 'event' && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
                    <div className="md:col-span-3">
                      <select
                        aria-label={`Type délai ligne ${idx + 1}`}
                        value={row.evKind}
                        onChange={(e) =>
                          updateRow(row.id, { evKind: e.target.value as ProceduralEventKind })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="delai_rpva">Délai RPVA / Conclusions</option>
                        <option value="audience">Audience / Plaidoirie</option>
                        <option value="prescription">Prescription / Forclusion</option>
                        <option value="accedit_expertise">Accédit d’expertise</option>
                        <option value="dire_a_expert">Dire à expert</option>
                        <option value="deplacement">Déplacement inter-bureaux</option>
                      </select>
                    </div>

                    <div className="md:col-span-2">
                      <select
                        aria-label={`Urgence délai ligne ${idx + 1}`}
                        value={row.evUrgency}
                        onChange={(e) =>
                          updateRow(row.id, { evUrgency: e.target.value as ProceduralUrgency })
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="critique">Critique</option>
                        <option value="haute">Haute</option>
                        <option value="normale">Normale</option>
                      </select>
                    </div>

                    <div className="md:col-span-4">
                      <input
                        type="text"
                        aria-label={`Intitulé délai ligne ${idx + 1}`}
                        value={row.evTitle}
                        onChange={(e) => updateRow(row.id, { evTitle: e.target.value })}
                        placeholder="Intitulé (ex : Signification conclusions récapitulatives)"
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-[#015292] focus:outline-none"
                      />
                    </div>

                    <div className="md:col-span-3">
                      <input
                        type="text"
                        aria-label={`Lieu délai ligne ${idx + 1}`}
                        value={row.evLocation}
                        onChange={(e) => updateRow(row.id, { evLocation: e.target.value })}
                        placeholder="Juridiction / RPVA"
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* Boutons d'ajout instantané en bas de la feuille */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => addRow('time')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#02085A]/30 bg-white px-3.5 py-2 text-xs font-semibold text-[#02085A] hover:bg-[#02085A] hover:text-white transition"
              >
                <Plus className="h-3.5 w-3.5" />
                <Clock className="h-3.5 w-3.5" /> Ligne Temps
              </button>
              <button
                type="button"
                onClick={() => addRow('expense')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#B5945B]/50 bg-white px-3.5 py-2 text-xs font-semibold text-[#7A5E2B] hover:bg-[#B5945B] hover:text-white transition"
              >
                <Plus className="h-3.5 w-3.5" />
                <Receipt className="h-3.5 w-3.5" /> Ligne Frais / Débours
              </button>
              <button
                type="button"
                onClick={() => addRow('event')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#015292]/35 bg-white px-3.5 py-2 text-xs font-semibold text-[#015292] hover:bg-[#015292] hover:text-white transition"
              >
                <Plus className="h-3.5 w-3.5" />
                <CalendarClock className="h-3.5 w-3.5" /> Ligne Délai / Audience
              </button>
            </div>
            <span className="text-[11px] text-slate-500">
              Chaque nouvelle ligne reprend le dossier précédent (modifiable librement).
            </span>
          </div>

          {validationMessage && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {validationMessage}
            </div>
          )}
        </div>

        {/* Footer récapitulatif & double action d'enregistrement */}
        <div className="border-t border-slate-200 bg-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="font-semibold text-[#02085A]">
              {summary.validCount} ligne{summary.validCount > 1 ? 's' : ''} prête{summary.validCount > 1 ? 's' : ''}
              {summary.dossierCount > 0
                ? ` · ${summary.dossierCount} dossier${summary.dossierCount > 1 ? 's' : ''}`
                : ''}
            </span>
            {summary.totalHours > 0 && (
              <span className="text-slate-600">
                Temps : <strong className="font-mono text-[#02085A]">{formatHours(summary.totalHours)}</strong>{' '}
                <span className="font-mono text-slate-500">({formatEur(summary.totalTimeHT)} HT)</span>
              </span>
            )}
            {summary.totalExpTTC > 0 && (
              <span className="text-slate-600">
                Frais/Débours :{' '}
                <strong className="font-mono text-[#7A5E2B]">{formatEur(summary.totalExpTTC)} TTC</strong>
              </span>
            )}
            {summary.eventCount > 0 && (
              <span className="text-slate-600">
                Délais : <strong className="text-[#015292]">{summary.eventCount}</strong>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition"
            >
              {sessionSaved.count > 0 ? 'Terminer' : 'Annuler'}
            </button>
            <button
              type="button"
              onClick={() => commitRows(false)}
              disabled={summary.validCount === 0}
              className="rounded-xl border border-[#02085A] bg-white px-4 py-2 text-xs font-semibold text-[#02085A] hover:bg-[#02085A]/5 disabled:opacity-40 transition"
            >
              Enregistrer & continuer
            </button>
            <button
              type="button"
              onClick={() => commitRows(true)}
              disabled={summary.validCount === 0}
              className="rounded-xl bg-[#02085A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#015292] disabled:opacity-40 transition"
            >
              Enregistrer tout{summary.validCount > 0 ? ` (${summary.validCount})` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
