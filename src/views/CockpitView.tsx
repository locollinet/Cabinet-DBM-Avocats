import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  FolderPlus,
  Landmark,
  Play,
  Plus,
  Receipt,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useCabinet } from '../app/store';
import {
  computeCabinetKPIs,
  computeDossierFinancials,
  computeOfficeStats,
  formatEur,
  formatHours,
  getUrgentEvents,
} from '../domain/legalRules';
import { OFFICE_LABELS, OFFICE_SHORT_LABELS, PRACTICE_AREA_LABELS } from '../domain/types';

export const CockpitView: React.FC<{
  onOpenCreateDossier: () => void;
  onOpenCopilot: () => void;
}> = ({ onOpenCreateDossier, onOpenCopilot }) => {
  const {
    state,
    officeFilter,
    currentLawyerId,
    openDossier,
    setActiveTab,
    addTimeEntry,
    startTimerForDossier,
    toggleProceduralEventStatus,
  } = useCabinet();

  const kpis = useMemo(() => computeCabinetKPIs(state, officeFilter), [state, officeFilter]);
  const urgentEvents = useMemo(
    () => getUrgentEvents(state, officeFilter).slice(0, 6),
    [state, officeFilter]
  );
  const officeStats = useMemo(() => computeOfficeStats(state), [state]);

  const pinnedDossiers = useMemo(
    () =>
      state.dossiers
        .filter((d) => (officeFilter === 'all' || d.office === officeFilter) && d.status !== 'cloture')
        .sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)))
        .slice(0, 4),
    [state.dossiers, officeFilter]
  );

  const billingAlerts = useMemo(
    () =>
      state.dossiers
        .filter((d) => officeFilter === 'all' || d.office === officeFilter)
        .map((d) => ({ dossier: d, fin: computeDossierFinancials(d, state) }))
        .filter((x) => x.fin.thresholdExceeded),
    [state, officeFilter]
  );

  const missingReceipts = useMemo(
    () =>
      state.expenses.filter((e) => {
        if (e.hasReceipt) return false;
        if (officeFilter === 'all') return true;
        const dos = state.dossiers.find((d) => d.id === e.dossierId);
        return dos?.office === officeFilter;
      }),
    [state.expenses, state.dossiers, officeFilter]
  );

  const effectiveLawyerId = currentLawyerId === 'law_finance' ? 'law_boyer' : currentLawyerId;
  const activeLawyer = state.lawyers.find((l) => l.id === currentLawyerId);

  const handleFlashLog = (dossierId: string, hours: number) => {
    addTimeEntry({
      dossierId,
      lawyerId: effectiveLawyerId,
      date: new Date().toISOString().slice(0, 10),
      category: 'etude_dossier',
      hours,
      description: `Diligence flash (+${formatHours(hours)}) enregistrée depuis le cockpit`,
      isFlashToast: true,
    });
  };

  return (
    <div className="space-y-6">
      {/* Executive Welcome Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-[#02085A] via-[#051070] to-[#015292] p-6 text-white shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#E5C98B]">
            Cabinet DBM · Delrue Boyer Marien
          </div>
          <h1 className="mt-1 font-serif text-2xl sm:text-3xl font-bold">
            Bonjour {activeLawyer?.shortName || 'Maître'} — Tableau de Pilotage
          </h1>
          <p className="mt-1 text-sm text-slate-200">
            {officeFilter === 'all'
              ? 'Vue consolidée Paris, La Rochelle & Marseille'
              : `Périmètre : Bureau de ${OFFICE_LABELS[officeFilter]}`}{' '}
            · Enjeu cumulé suivi :{' '}
            <span className="font-mono font-semibold text-[#E5C98B] whitespace-nowrap">
              {formatEur(kpis.totalStakesHT)}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={onOpenCreateDossier}
            className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-[#02085A] shadow-sm hover:bg-slate-100 transition"
          >
            <FolderPlus className="h-4 w-4" /> Nouveau dossier (Contrôle RIN)
          </button>
          <button
            type="button"
            onClick={onOpenCopilot}
            className="inline-flex items-center gap-2 rounded-xl border border-[#B5945B]/70 bg-[#B5945B]/20 px-4 py-2.5 text-xs font-semibold text-[#F6E4BA] hover:bg-[#B5945B]/30 transition"
          >
            <Sparkles className="h-4 w-4" /> Dicter au Copilote
          </button>
        </div>
      </div>

      {/* 4 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white p-5 border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Encours à facturer (WIP)
            </span>
            <Clock className="h-4 w-4 text-[#015292]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#02085A] tabular-nums">
            {formatEur(kpis.totalWipHT)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Dont <strong className="text-slate-700">{formatHours(kpis.wipHours)}</strong> de diligences non facturées
          </div>
        </div>

        <div className="rounded-2xl bg-white p-5 border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Échéances & RPVA ≤ 7j
            </span>
            <CalendarClock className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-rose-700 tabular-nums">
            {urgentEvents.filter((e) => e.daysRemaining <= 7).length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Sur {urgentEvents.length} jalons procéduraux actifs
          </div>
        </div>

        <div className="rounded-2xl bg-white p-5 border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Fonds Tiers CARPA
            </span>
            <Landmark className="h-4 w-4 text-[#B5945B]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#02085A] tabular-nums">
            {formatEur(kpis.carpaSegregatedBalance)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Ségrégués hors CA · {state.carpaMovements.length} mouvements tracés
          </div>
        </div>

        <div className="rounded-2xl bg-white p-5 border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Facturation & Impayés
            </span>
            <Receipt className="h-4 w-4 text-[#02085A]" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold text-[#02085A] tabular-nums">
            {formatEur(kpis.totalBilledHT)}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {kpis.overdueCount > 0 ? (
              <span className="font-semibold text-rose-600">
                {kpis.overdueCount} facture(s) en retard ({formatEur(kpis.overdueTTC)})
              </span>
            ) : (
              <span className="text-emerald-700">Aucun retard de règlement</span>
            )}
          </div>
        </div>
      </div>

      {/* Main Grid: Urgent Deadlines + Billing/Receipts Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Procedural Deadlines */}
        <section className="lg:col-span-7 rounded-2xl bg-white border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="font-serif text-lg font-bold text-[#02085A]">
                Échéances Critiques, Audiences & Prescriptions
              </h2>
              <p className="text-xs text-slate-500">
                Délais impératifs RPVA, art. 908 CPC et prescriptions transport / assurance
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('agenda')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#015292] hover:underline"
            >
              Agenda & Calculateur <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {urgentEvents.map((ev) => {
              const isCritical = ev.daysRemaining <= 4 || ev.urgency === 'critique';
              return (
                <div
                  key={ev.id}
                  className="flex items-start justify-between gap-3 px-5 py-3.5 hover:bg-slate-50/70 transition"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`mt-0.5 shrink-0 rounded-lg px-2 py-1 font-mono text-xs font-bold ${
                        ev.daysRemaining <= 3
                          ? 'bg-rose-100 text-rose-800'
                          : isCritical
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {ev.daysRemaining >= 0 ? `J-${ev.daysRemaining}` : `J+${Math.abs(ev.daysRemaining)}`}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openDossier(ev.dossierId, 'procedure')}
                          className="font-mono text-xs font-bold text-[#02085A] hover:underline"
                        >
                          {ev.dossierCode}
                        </button>
                        <span className="text-sm font-semibold text-slate-800">{ev.title}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {ev.dueDate} {ev.dueTime ? `· ${ev.dueTime}` : ''} · {ev.location}
                        {ev.legalBasis ? ` · ${ev.legalBasis}` : ''}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleProceduralEventStatus(ev.id)}
                    title="Marquer comme signifié / traité"
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-emerald-500 hover:text-emerald-700 transition"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Traiter
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Billing & Receipt Alerts + Multi-office Breakdown */}
        <div className="lg:col-span-5 space-y-5">
          {/* Threshold Alerts */}
          <section className="rounded-2xl bg-white border border-slate-200/80 shadow-xs p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-serif text-lg font-bold text-[#02085A]">
                Dossiers Prêts à Facturer
              </h2>
              <span className="rounded-full bg-[#B5945B]/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-[#8A6D3B]">
                {billingAlerts.length} alerte{billingAlerts.length > 1 ? 's' : ''}
              </span>
            </div>
            <div className="space-y-2.5">
              {billingAlerts.map(({ dossier, fin }) => (
                <div
                  key={dossier.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#F7F8FB] p-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#02085A]">
                        {dossier.code}
                      </span>
                      {dossier.coInsurers.length >= 2 && (
                        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#015292]">
                          Co-assurance ({dossier.coInsurers.length})
                        </span>
                      )}
                    </div>
                    <div className="truncate text-xs font-medium text-slate-700">
                      {dossier.clientName}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-xs font-bold text-[#02085A]">
                      {formatEur(fin.unbilledTotalHT)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('billing')}
                      className="rounded-lg bg-[#02085A] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#015292]"
                    >
                      Facturer
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {missingReceipts.length > 0 && (
              <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>
                    <strong>{missingReceipts.length}</strong> frais en attente de justificatif PDF
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('finance')}
                  className="text-xs font-semibold text-amber-900 underline shrink-0"
                >
                  Régulariser
                </button>
              </div>
            )}
          </section>

          {/* 3 Offices Performance */}
          <section className="rounded-2xl bg-white border border-slate-200/80 shadow-xs p-5">
            <div className="flex items-center gap-2 mb-3">
              <Building2 className="h-4 w-4 text-[#02085A]" />
              <h2 className="font-serif text-lg font-bold text-[#02085A]">
                Activité par Implantation DBM
              </h2>
            </div>
            <div className="space-y-2.5">
              {officeStats.map((st) => (
                <div
                  key={st.office}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-[#02085A]">{OFFICE_LABELS[st.office]}</div>
                    <div className="text-slate-500">
                      {st.activeCount} dossiers actifs · {formatHours(st.hours)} pointées
                    </div>
                  </div>
                  <div className="text-right font-mono">
                    <div className="font-semibold text-[#02085A]">{formatEur(st.wipHT)}</div>
                    <div className="text-[10px] text-slate-500">encours WIP</div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Pinned Dossiers with Flash Time Logging (+30m / +1h / Live Chrono) */}
      <section className="rounded-2xl bg-white border border-slate-200/80 shadow-xs p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-serif text-lg font-bold text-[#02085A]">
              Dossiers Prioritaires — Pointage Flash & Chronomètre
            </h2>
            <p className="text-xs text-slate-500">
              Ajoutez +30 min ou +1 h en un clic (annulation immédiate possible) ou démarrez le chrono
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('dossiers')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#015292] hover:underline"
          >
            Tous les dossiers <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pinnedDossiers.map((d) => {
            const fin = computeDossierFinancials(d, state);
            const lead = state.lawyers.find((l) => l.id === d.leadPartnerId);
            return (
              <div
                key={d.id}
                className="rounded-xl border border-slate-200 p-4 hover:border-[#02085A]/40 transition flex flex-col justify-between gap-3 bg-[#F7F8FB]/50"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openDossier(d.id)}
                        className="rounded-md bg-[#02085A] px-2 py-0.5 font-mono text-xs font-bold text-white hover:bg-[#015292]"
                      >
                        {d.code}
                      </button>
                      <span className="text-[11px] font-medium text-slate-500">
                        {OFFICE_SHORT_LABELS[d.office]} · {lead?.shortName}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-semibold text-[#8A6D3B]">
                      Enjeu {formatEur(d.stakeHT)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openDossier(d.id)}
                    className="mt-2 block text-left text-sm font-semibold text-slate-900 hover:text-[#015292]"
                  >
                    {d.title}
                  </button>
                  <div className="mt-1 text-xs text-slate-500">
                    {PRACTICE_AREA_LABELS[d.practiceArea]} · {d.clientName}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80">
                  <div className="text-xs text-slate-600">
                    Encours :{' '}
                    <strong className="font-mono text-[#02085A]">
                      {formatEur(fin.unbilledTotalHT)}
                    </strong>{' '}
                    ({formatHours(fin.unbilledHours)})
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleFlashLog(d.id, 0.5)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#02085A] hover:bg-[#02085A] hover:text-white transition"
                    >
                      <Zap className="h-3 w-3 text-[#B5945B]" /> +30m
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFlashLog(d.id, 1)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#02085A] hover:bg-[#02085A] hover:text-white transition"
                    >
                      <Plus className="h-3 w-3" /> +1h
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        startTimerForDossier(d.id, 'etude_dossier', `Travail sur ${d.code}`)
                      }
                      title="Démarrer le chronomètre"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#015292] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#02085A] transition"
                    >
                      <Play className="h-3 w-3" /> Chrono
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
