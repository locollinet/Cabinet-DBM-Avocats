import React, { useMemo, useState } from 'react';
import { Calculator, CalendarClock, CheckCircle2, Plus } from 'lucide-react';
import { useCabinet } from '../app/store';
import {
  calculateLegalDeadline,
  getUrgentEvents,
  LEGAL_DEADLINE_RULES,
  type LegalRuleId,
} from '../domain/legalRules';
import { OFFICE_SHORT_LABELS } from '../domain/types';

export const AgendaView: React.FC = () => {
  const {
    state,
    officeFilter,
    openDossier,
    toggleProceduralEventStatus,
    addProceduralEvent,
  } = useCabinet();

  const [ruleId, setRuleId] = useState<LegalRuleId>('transport_l133_6');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [targetDossierId, setTargetDossierId] = useState(state.dossiers[0]?.id || 'dos_001');

  const calcResult = useMemo(() => {
    try {
      return calculateLegalDeadline(startDate, ruleId);
    } catch {
      return null;
    }
  }, [startDate, ruleId]);

  const urgentEvents = useMemo(
    () => getUrgentEvents(state, officeFilter),
    [state, officeFilter]
  );

  const handleInjectCalculatedDeadline = () => {
    if (!calcResult) return;
    const dos = state.dossiers.find((d) => d.id === targetDossierId);
    if (!dos) return;
    addProceduralEvent({
      dossierId: dos.id,
      kind: ruleId.includes('appel') || ruleId.includes('conclusions') ? 'delai_rpva' : 'prescription',
      title: `${calcResult.rule.label} (${calcResult.rule.legalBasis})`,
      dueDate: calcResult.effectiveExpirationDate,
      office: dos.office,
      legalBasis: calcResult.prorogationReason
        ? `${calcResult.rule.legalBasis} · ${calcResult.prorogationReason}`
        : calcResult.rule.legalBasis,
      assignedToId: dos.leadPartnerId,
      urgency: 'critique',
      notes: `Calculé depuis le ${calcResult.startDate}.`,
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-2xl font-bold text-[#02085A]">
          Agenda Procédural & Calculateur de Prescriptions
        </h1>
        <p className="text-xs text-slate-500">
          Échéancier consolidé (Paris, La Rochelle, Marseille) et moteur déterministe Code de commerce / Assurances / CPC (art. 642)
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Consolidated Agenda */}
        <div className="lg:col-span-7 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-[#02085A]" />
            <h2 className="font-serif text-lg font-bold text-[#02085A]">
              Échéancier RPVA, Audiences & Accédits ({urgentEvents.length})
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {urgentEvents.map((ev) => (
              <div key={ev.id} className="py-3 flex items-start justify-between gap-3 text-xs">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md px-2 py-0.5 font-mono font-bold ${
                        ev.daysRemaining <= 4
                          ? 'bg-rose-100 text-rose-800'
                          : ev.daysRemaining <= 10
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {ev.dueDate} ({ev.daysRemaining >= 0 ? `J-${ev.daysRemaining}` : `J+${Math.abs(ev.daysRemaining)}`})
                    </span>
                    <button
                      type="button"
                      onClick={() => openDossier(ev.dossierId, 'procedure')}
                      className="font-mono font-bold text-[#02085A] hover:underline"
                    >
                      {ev.dossierCode}
                    </button>
                    <span className="text-slate-500">{OFFICE_SHORT_LABELS[ev.office]}</span>
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">{ev.title}</div>
                  <div className="text-slate-500">
                    {ev.location} {ev.legalBasis ? `· ${ev.legalBasis}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleProceduralEventStatus(ev.id)}
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-600 hover:border-emerald-500 hover:text-emerald-700"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Fait
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Deterministic Legal Deadline & Prescription Calculator */}
        <div className="lg:col-span-5 rounded-2xl bg-white border border-slate-200 p-5 space-y-4 h-fit">
          <div className="flex items-center gap-2">
            <Calculator className="h-5 w-5 text-[#B5945B]" />
            <h2 className="font-serif text-lg font-bold text-[#02085A]">
              Calculateur de Délais & Prescriptions
            </h2>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Fondement juridique DBM
              </label>
              <select
                value={ruleId}
                onChange={(e) => setRuleId(e.target.value as LegalRuleId)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium"
              >
                {LEGAL_DEADLINE_RULES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label} — {r.legalBasis}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-600 mb-1">
                Point de départ (livraison, sinistre ou signification)
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
              />
            </div>

            {calcResult && (
              <div className="rounded-xl border border-[#02085A]/20 bg-[#F7F8FB] p-4 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#015292]">
                  {calcResult.rule.legalBasis}
                </div>
                <p className="text-slate-600 leading-relaxed">{calcResult.rule.summary}</p>
                <div className="border-t border-slate-200 pt-2 flex items-center justify-between">
                  <span className="font-semibold text-slate-700">Échéance utile :</span>
                  <span className="font-mono text-lg font-bold text-[#02085A]">
                    {calcResult.effectiveExpirationDate}
                  </span>
                </div>
                {calcResult.prorogatedArt642 && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-900">
                    Prorogation automatique appliquée (date brute {calcResult.rawExpirationDate}) :{' '}
                    <strong>{calcResult.prorogationReason}</strong>
                  </div>
                )}
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <label className="block font-semibold text-slate-600">
                Rattacher cette échéance au dossier :
              </label>
              <div className="flex gap-2">
                <select
                  value={targetDossierId}
                  onChange={(e) => setTargetDossierId(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  {state.dossiers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.clientName}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleInjectCalculatedDeadline}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#02085A] px-3.5 py-2 font-semibold text-white hover:bg-[#015292]"
                >
                  <Plus className="h-3.5 w-3.5" /> Ajouter
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
