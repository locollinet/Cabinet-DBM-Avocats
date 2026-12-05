import React, { useMemo, useState } from 'react';
import { CalendarRange, Clock, Plus, Trash2 } from 'lucide-react';
import { useCabinet } from '../app/store';
import { formatEur, formatHours, roundCents } from '../domain/legalRules';
import { TIME_CATEGORY_LABELS } from '../domain/types';

function getCurrentWeekDays(): Array<{ iso: string; label: string }> {
  const now = new Date();
  const dow = (now.getDay() + 6) % 7; // 0 = Mon
  const monday = new Date(now);
  monday.setDate(now.getDate() - dow);

  const dayNames = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven'];
  return dayNames.map((name, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { iso, label: `${name} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}` };
  });
}

export const TimesheetView: React.FC<{
  onOpenQuickLog: (tab: 'time') => void;
}> = ({ onOpenQuickLog }) => {
  const { state, officeFilter, currentLawyerId, addTimeEntry, deleteTimeEntry, openDossier } =
    useCabinet();
  const [mode, setMode] = useState<'weekly' | 'chronological'>('weekly');
  const weekDays = useMemo(() => getCurrentWeekDays(), []);

  const dossiers = useMemo(
    () =>
      state.dossiers.filter(
        (d) => (officeFilter === 'all' || d.office === officeFilter) && d.status !== 'cloture'
      ),
    [state.dossiers, officeFilter]
  );

  const entries = useMemo(() => {
    const ids = new Set(dossiers.map((d) => d.id));
    return state.timeEntries.filter((t) => ids.has(t.dossierId));
  }, [state.timeEntries, dossiers]);

  const totalHours = roundCents(entries.reduce((s, t) => s + t.hours, 0));
  const unbilledHT = roundCents(
    entries
      .filter((t) => t.billingStatus === 'a_facturer')
      .reduce((s, t) => s + t.hours * t.hourlyRateHT, 0)
  );

  const effectiveLawyerId = currentLawyerId === 'law_finance' ? 'law_boyer' : currentLawyerId;

  const handleCellAdd = (dossierId: string, isoDate: string, deltaHours: number) => {
    addTimeEntry({
      dossierId,
      lawyerId: effectiveLawyerId,
      date: isoDate,
      category: 'etude_dossier',
      hours: deltaHours,
      description: 'Saisie grille hebdomadaire',
      isFlashToast: true,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#02085A]">
            Temps Passés & Feuille Hebdomadaire
          </h1>
          <p className="text-xs text-slate-500">
            Total cumulé : <strong>{formatHours(totalHours)}</strong> · Encours à facturer :{' '}
            <strong className="font-mono text-[#02085A]">{formatEur(unbilledHT)} HT</strong>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setMode('weekly')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                mode === 'weekly' ? 'bg-[#02085A] text-white' : 'text-slate-600'
              }`}
            >
              <CalendarRange className="h-3.5 w-3.5" /> Grille Semaine
            </button>
            <button
              type="button"
              onClick={() => setMode('chronological')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                mode === 'chronological' ? 'bg-[#02085A] text-white' : 'text-slate-600'
              }`}
            >
              <Clock className="h-3.5 w-3.5" /> Journal Chronologique
            </button>
          </div>
          <button
            type="button"
            onClick={() => onOpenQuickLog('time')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#02085A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#015292]"
          >
            <Plus className="h-4 w-4" /> Saisir temps
          </button>
        </div>
      </div>

      {mode === 'weekly' ? (
        <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Dossier</th>
                  {weekDays.map((wd) => (
                    <th key={wd.iso} className="px-3 py-3 text-center">
                      {wd.label}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right">Total Dossier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dossiers.map((d) => {
                  const dosHours = roundCents(
                    entries.filter((e) => e.dossierId === d.id).reduce((s, e) => s + e.hours, 0)
                  );
                  return (
                    <tr key={d.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openDossier(d.id, 'diligences')}
                          className="font-mono font-bold text-[#02085A] hover:underline"
                        >
                          {d.code}
                        </button>
                        <div className="text-[11px] text-slate-500 truncate max-w-[230px]">
                          {d.clientName}
                        </div>
                      </td>
                      {weekDays.map((wd) => {
                        const daySum = roundCents(
                          entries
                            .filter((e) => e.dossierId === d.id && e.date === wd.iso)
                            .reduce((s, e) => s + e.hours, 0)
                        );
                        return (
                          <td key={wd.iso} className="px-2 py-2.5 text-center">
                            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
                              <span
                                className={`font-mono font-semibold ${
                                  daySum > 0 ? 'text-[#02085A]' : 'text-slate-400'
                                }`}
                              >
                                {daySum > 0 ? formatHours(daySum) : '—'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCellAdd(d.id, wd.iso, 0.5)}
                                title="Ajouter 30 min"
                                className="rounded bg-white px-1 text-[10px] font-bold text-[#015292] hover:bg-[#02085A] hover:text-white border border-slate-200"
                              >
                                +0,5
                              </button>
                            </div>
                          </td>
                        );
                      })}
                      <td className="px-4 py-3 text-right font-mono font-bold text-[#02085A]">
                        {formatHours(dosHours)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Dossier</th>
                  <th className="px-4 py-3">Avocat</th>
                  <th className="px-4 py-3">Diligence</th>
                  <th className="px-4 py-3 text-right">Heures</th>
                  <th className="px-4 py-3 text-right">Valorisation HT</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entries.map((te) => {
                  const lawyer = state.lawyers.find((l) => l.id === te.lawyerId);
                  return (
                    <tr key={te.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-mono">{te.date}</td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openDossier(te.dossierId, 'diligences')}
                          className="font-mono font-bold text-[#02085A] hover:underline"
                        >
                          {te.dossierCode}
                        </button>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-700">{lawyer?.shortName}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#02085A]">
                          {TIME_CATEGORY_LABELS[te.category]}
                        </div>
                        <div className="text-slate-500">{te.description}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">{formatHours(te.hours)}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">
                        {formatEur(roundCents(te.hours * te.hourlyRateHT))}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            te.billingStatus === 'facture'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {te.billingStatus === 'facture' ? 'Facturé' : 'À facturer'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {te.billingStatus === 'a_facturer' && (
                          <button
                            type="button"
                            onClick={() => deleteTimeEntry(te.id)}
                            title="Supprimer cette ligne"
                            className="rounded p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
