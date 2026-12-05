import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CalendarClock,
  Clock,
  Cloud,
  CloudOff,
  Compass,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  MapPin,
  Pause,
  Play,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Undo2,
  UserCheck,
  X,
} from 'lucide-react';
import { useCabinet, type NavTabId } from '../app/store';
import { computeCabinetKPIs, getUrgentEvents } from '../domain/legalRules';
import { OFFICE_SHORT_LABELS, PERSONAS, type OfficeId, type UserPersonaId } from '../domain/types';

function formatTimerClock(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const AppShell: React.FC<{
  children: React.ReactNode;
  onOpenCommandPalette: () => void;
  onOpenQuickLog: (tab?: 'time' | 'expense' | 'event') => void;
  onOpenCopilot: () => void;
  onOpenDemoGuide: () => void;
}> = ({
  children,
  onOpenCommandPalette,
  onOpenQuickLog,
  onOpenCopilot,
  onOpenDemoGuide,
}) => {
  const {
    state,
    personaId,
    setPersonaId,
    officeFilter,
    setOfficeFilter,
    activeTab,
    setActiveTab,
    closeDossier,
    activeTimer,
    pauseTimer,
    resumeTimer,
    stopAndSaveTimer,
    discardTimer,
    flashToast,
    dismissToast,
    undoLastFlashTime,
    resetDemoData,
    cloudEnabled,
    cloudUser,
    cloudSyncStatus,
    signInCloud,
    signOutCloud,
  } = useCabinet();

  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!activeTimer.running) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [activeTimer.running]);

  const elapsedSeconds = useMemo(() => {
    void tick;
    return (
      activeTimer.accumulatedSeconds +
      (activeTimer.running && activeTimer.startedAtMs
        ? Math.max(0, Math.floor((Date.now() - activeTimer.startedAtMs) / 1000))
        : 0)
    );
  }, [activeTimer, tick]);

  const timerDossier = state.dossiers.find((d) => d.id === activeTimer.dossierId);
  const kpis = useMemo(() => computeCabinetKPIs(state, officeFilter), [state, officeFilter]);
  const urgentCount = useMemo(
    () => getUrgentEvents(state, officeFilter).filter((e) => e.daysRemaining <= 7).length,
    [state, officeFilter]
  );

  const navItems: Array<{
    id: NavTabId;
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: number | string;
    badgeTone?: 'red' | 'amber' | 'gold';
  }> = [
    { id: 'cockpit', label: 'Aujourd’hui', icon: LayoutDashboard, badge: urgentCount > 0 ? urgentCount : undefined, badgeTone: 'red' },
    { id: 'dossiers', label: 'Dossiers & Litiges', icon: FolderKanban, badge: kpis.activeDossiersCount, badgeTone: 'gold' },
    { id: 'timesheet', label: 'Temps & Diligences', icon: Clock },
    { id: 'billing', label: 'Honoraires & Factures', icon: Receipt, badge: kpis.overdueCount > 0 ? `${kpis.overdueCount} ret.` : undefined, badgeTone: 'red' },
    { id: 'finance', label: 'Frais, CARPA & TVA', icon: Landmark, badge: kpis.missingReceiptsCount > 0 ? kpis.missingReceiptsCount : undefined, badgeTone: 'amber' },
    { id: 'agenda', label: 'Agenda & Prescriptions', icon: CalendarClock },
  ];

  const currentPersona = PERSONAS.find((p) => p.id === personaId) || PERSONAS[0];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F7F8FB] text-[#171C28]">
      {/* Sidebar Desktop / Top Nav Mobile */}
      <aside className="w-full lg:w-68 shrink-0 bg-[#02085A] text-white flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#010538]">
        <div>
          {/* Brand Crest */}
          <div className="px-5 py-5 border-b border-white/10">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 border border-[#B5945B]/60 shadow-inner">
                <svg viewBox="0 0 40 40" className="h-7 w-7" aria-hidden="true">
                  <rect x="2" y="2" width="36" height="36" rx="8" fill="none" stroke="#B5945B" strokeWidth="1.5" />
                  <text
                    x="20"
                    y="25"
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize="13.5"
                    fontWeight="700"
                    fontFamily="Georgia, serif"
                    letterSpacing="1"
                  >
                    DBM
                  </text>
                </svg>
              </div>
              <div>
                <div className="font-serif text-lg font-bold tracking-wider text-white leading-none">
                  DBM AVOCATS
                </div>
                <div className="mt-1 text-[10px] uppercase tracking-[0.18em] text-[#E5C98B]">
                  Delrue · Boyer · Marien
                </div>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-300">
              <MapPin className="h-3 w-3 text-[#B5945B]" />
              <span>Paris · La Rochelle · Marseille</span>
            </div>
          </div>

          {/* Navigation */}
          <nav className="px-3 py-4 flex lg:flex-col gap-1 overflow-x-auto" aria-label="Navigation principale">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'dossiers') closeDossier();
                    else setActiveTab(item.id);
                  }}
                  className={`flex items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition whitespace-nowrap ${
                    isActive
                      ? 'bg-white text-[#02085A] shadow-sm'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`h-4 w-4 ${isActive ? 'text-[#02085A]' : 'text-[#E5C98B]'}`} />
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== undefined && (
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                        isActive
                          ? 'bg-[#02085A]/10 text-[#02085A]'
                          : item.badgeTone === 'red'
                            ? 'bg-rose-500/20 text-rose-200'
                            : item.badgeTone === 'amber'
                              ? 'bg-amber-500/20 text-amber-200'
                              : 'bg-white/15 text-[#E5C98B]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Role & Office Switcher */}
        <div className="hidden lg:block p-4 border-t border-white/10 space-y-3 bg-[#010538]/60">
          <div>
            <label className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#E5C98B] mb-1">
              <UserCheck className="h-3 w-3" /> Profil / Rôle actif
            </label>
            <select
              value={personaId}
              onChange={(e) => {
                const nextId = e.target.value as UserPersonaId;
                setPersonaId(nextId);
                const p = PERSONAS.find((x) => x.id === nextId);
                if (p && p.office !== 'all') setOfficeFilter(p.office);
              }}
              aria-label="Profil actif"
              className="w-full rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#B5945B]"
            >
              {PERSONAS.map((p) => (
                <option key={p.id} value={p.id} className="text-slate-900">
                  {p.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-300 truncate">{currentPersona.subtitle}</p>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-white/10 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              {cloudEnabled ? (
                <Cloud className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <CloudOff className="h-3.5 w-3.5 text-[#E5C98B]" />
              )}
              {cloudEnabled
                ? cloudUser
                  ? `Firestore (${cloudSyncStatus})`
                  : 'Cloud prêt (Connexion)'
                : 'Démo Locale (Prêt Firebase)'}
            </span>
            {cloudEnabled && (
              <button
                type="button"
                onClick={() => (cloudUser ? signOutCloud() : signInCloud())}
                className="text-[#E5C98B] hover:underline"
              >
                {cloudUser ? 'Déco.' : 'Google'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenDemoGuide}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#B5945B]/50 bg-[#B5945B]/15 px-2.5 py-1.5 text-xs font-medium text-[#E5C98B] hover:bg-[#B5945B]/25 transition"
            >
              <Compass className="h-3.5 w-3.5" /> Visite guidée
            </button>
            <button
              type="button"
              onClick={resetDemoData}
              title="Réinitialiser les données de démo"
              className="rounded-lg border border-white/15 p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Utility Bar */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* Office Filter & Search Shortcut */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              {(['all', 'paris', 'larochelle', 'marseille'] as const).map((off) => (
                <button
                  key={off}
                  type="button"
                  onClick={() => setOfficeFilter(off)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    officeFilter === off
                      ? 'bg-[#02085A] text-white shadow-xs'
                      : 'text-slate-600 hover:text-[#02085A]'
                  }`}
                >
                  {off === 'all' ? 'Tous bureaux (3)' : OFFICE_SHORT_LABELS[off]}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-500 hover:border-[#02085A]/40 hover:text-[#02085A] transition"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Rechercher dossier, RG, ou pointer…</span>
              <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 border border-slate-200">
                ⌘K
              </kbd>
            </button>
          </div>

          {/* Live Chronometer + Quick Add + Copilot */}
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Live Chronometer Pill */}
            {(activeTimer.running || elapsedSeconds > 0) && (
              <div className="inline-flex items-center gap-2 rounded-xl border border-[#B5945B]/50 bg-[#FDFBF7] px-3 py-1.5 text-xs shadow-xs">
                <span
                  className={`h-2 w-2 rounded-full ${
                    activeTimer.running ? 'bg-rose-600 animate-pulse' : 'bg-amber-500'
                  }`}
                />
                <span className="font-mono font-semibold text-[#02085A] tabular-nums">
                  {formatTimerClock(elapsedSeconds)}
                </span>
                <span className="hidden md:inline text-slate-600 font-medium">
                  {timerDossier?.code}
                </span>
                {activeTimer.running ? (
                  <button
                    type="button"
                    onClick={pauseTimer}
                    title="Pause"
                    className="rounded p-1 hover:bg-slate-200 text-slate-700"
                  >
                    <Pause className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={resumeTimer}
                    title="Reprendre"
                    className="rounded p-1 hover:bg-slate-200 text-slate-700"
                  >
                    <Play className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopAndSaveTimer}
                  title="Arrêter & enregistrer au pointage"
                  className="inline-flex items-center gap-1 rounded-md bg-[#02085A] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#015292]"
                >
                  <Square className="h-3 w-3" /> Enregistrer
                </button>
                <button
                  type="button"
                  onClick={discardTimer}
                  title="Annuler le chrono"
                  className="rounded p-1 text-slate-400 hover:text-rose-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => onOpenQuickLog('time')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#02085A] bg-white px-3.5 py-2 text-xs font-semibold text-[#02085A] hover:bg-[#02085A] hover:text-white transition"
            >
              <Plus className="h-3.5 w-3.5" /> Saisie rapide
            </button>

            <button
              type="button"
              onClick={onOpenCopilot}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#02085A] to-[#015292] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 transition"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#E5C98B]" />
              <span>DBM Copilot IA</span>
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Flash Toast with Undo */}
      {flashToast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-xl bg-[#02085A] px-4 py-3 text-sm text-white shadow-xl border border-[#B5945B]/50">
          <Briefcase className="h-4 w-4 text-[#E5C98B] shrink-0" />
          <span>{flashToast.message}</span>
          {flashToast.undoEntryId && (
            <button
              type="button"
              onClick={undoLastFlashTime}
              className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-semibold text-[#E5C98B] hover:bg-white/25"
            >
              <Undo2 className="h-3 w-3" /> Annuler
            </button>
          )}
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Fermer notification"
            className="text-slate-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
};
