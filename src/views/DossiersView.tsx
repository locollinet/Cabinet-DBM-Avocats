import React, { useMemo, useState } from 'react';
import { ArrowRight, FolderPlus, Pencil, Search, Star } from 'lucide-react';
import { useCabinet } from '../app/store';
import { EditDossierModal } from '../components/EditDossierModal';
import {
  computeDossierFinancials,
  formatEur,
  formatHours,
  normalizeTextForMatch,
} from '../domain/legalRules';
import {
  DOSSIER_STATUS_LABELS,
  OFFICE_SHORT_LABELS,
  PRACTICE_AREA_LABELS,
  type DossierStatus,
  type PracticeArea,
} from '../domain/types';

export const DossiersView: React.FC<{
  onOpenCreateDossier: () => void;
}> = ({ onOpenCreateDossier }) => {
  const { state, officeFilter, openDossier, togglePinDossier } = useCabinet();
  const [search, setSearch] = useState('');
  const [practiceFilter, setPracticeFilter] = useState<PracticeArea | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<DossierStatus | 'all'>('all');
  const [editingDossierId, setEditingDossierId] = useState<string | null>(null);
  const editingDossier = useMemo(
    () => state.dossiers.find((d) => d.id === editingDossierId) || null,
    [state.dossiers, editingDossierId]
  );

  const filtered = useMemo(() => {
    const nq = normalizeTextForMatch(search);
    return state.dossiers.filter((d) => {
      if (officeFilter !== 'all' && d.office !== officeFilter) return false;
      if (practiceFilter !== 'all' && d.practiceArea !== practiceFilter) return false;
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!nq) return true;
      const blob = normalizeTextForMatch(
        `${d.code} ${d.title} ${d.clientName} ${d.insuredParty || ''} ${d.rgNumber || ''} ${d.jurisdiction} ${d.adverseParties.map((a) => a.name).join(' ')}`
      );
      return blob.includes(nq);
    });
  }, [state.dossiers, officeFilter, practiceFilter, statusFilter, search]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#02085A]">
            Portefeuille des Dossiers & Contentieux
          </h1>
          <p className="text-xs text-slate-500">
            {filtered.length} dossier{filtered.length > 1 ? 's' : ''} affiché{filtered.length > 1 ? 's' : ''} · Structure en binôme Associé / Collaborateur
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCreateDossier}
          className="inline-flex items-center gap-2 rounded-xl bg-[#02085A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#015292] transition"
        >
          <FolderPlus className="h-4 w-4" /> Ouvrir un dossier
        </button>
      </div>

      {/* Filters */}
      <div className="rounded-2xl bg-white border border-slate-200 p-4 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par code DBM, assureur, assuré, partie adverse, N° RG..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-sm focus:border-[#02085A] focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={practiceFilter}
          onChange={(e) => setPracticeFilter(e.target.value as PracticeArea | 'all')}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700"
        >
          <option value="all">Tous pôles DBM (6)</option>
          {Object.entries(PRACTICE_AREA_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as DossierStatus | 'all')}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700"
        >
          <option value="all">Tous stades</option>
          {Object.entries(DOSSIER_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Code & Bureau</th>
                <th className="px-4 py-3">Affaire & Juridiction</th>
                <th className="px-4 py-3">Client / Co-assurance</th>
                <th className="px-4 py-3">Binôme DBM</th>
                <th className="px-4 py-3 text-right">Enjeu HT</th>
                <th className="px-4 py-3 text-right">Encours WIP</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((d) => {
                const fin = computeDossierFinancials(d, state);
                const lead = state.lawyers.find((l) => l.id === d.leadPartnerId);
                const collab = state.lawyers.find((l) => l.id === d.collaboratorId);
                return (
                  <tr key={d.id} className="hover:bg-slate-50/80 transition">
                    <td className="px-4 py-3.5 align-top whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => togglePinDossier(d.id)}
                          title="Épingler au cockpit"
                          className="text-slate-300 hover:text-[#B5945B]"
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${
                              d.isPinned ? 'fill-[#B5945B] text-[#B5945B]' : ''
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => openDossier(d.id)}
                          className="font-mono text-xs font-bold text-[#02085A] hover:underline"
                        >
                          {d.code}
                        </button>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        {OFFICE_SHORT_LABELS[d.office]}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top max-w-md">
                      <button
                        type="button"
                        onClick={() => openDossier(d.id)}
                        className="text-left font-semibold text-slate-900 hover:text-[#015292]"
                      >
                        {d.title}
                      </button>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded-md bg-blue-50 px-2 py-0.5 font-medium text-[#015292]">
                          {PRACTICE_AREA_LABELS[d.practiceArea].split(' (')[0]}
                        </span>
                        <span className="text-slate-500">
                          {d.jurisdiction} {d.rgNumber ? `· ${d.rgNumber}` : ''}
                        </span>
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top text-xs">
                      <div className="font-medium text-slate-800">{d.clientName}</div>
                      {d.insuredParty && (
                        <div className="text-slate-500">Assuré : {d.insuredParty}</div>
                      )}
                      {d.coInsurers.length >= 2 && (
                        <span className="mt-1 inline-block rounded bg-[#B5945B]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#8A6D3B]">
                          Co-assurance {d.coInsurers.map((c) => `${c.percentage}%`).join('/')}
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap">
                      <div className="font-semibold text-[#02085A]">{lead?.shortName}</div>
                      <div className="text-slate-500">{collab?.shortName}</div>
                    </td>

                    <td className="px-4 py-3.5 align-top text-right font-mono text-xs font-semibold text-slate-800 whitespace-nowrap">
                      {formatEur(d.stakeHT)}
                    </td>

                    <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                      <div
                        className={`font-mono text-xs font-bold ${
                          fin.thresholdExceeded ? 'text-amber-700' : 'text-[#02085A]'
                        }`}
                      >
                        {formatEur(fin.unbilledTotalHT)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatHours(fin.unbilledHours)}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditingDossierId(d.id)}
                          title={`Modifier ${d.code}`}
                          aria-label={`Modifier ${d.code}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-600 hover:border-[#B5945B] hover:text-[#02085A] transition"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openDossier(d.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-[#02085A] hover:bg-[#02085A] hover:text-white transition"
                        >
                          Ouvrir <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <EditDossierModal
        dossier={editingDossier}
        isOpen={Boolean(editingDossier)}
        onClose={() => setEditingDossierId(null)}
      />
    </div>
  );
};
