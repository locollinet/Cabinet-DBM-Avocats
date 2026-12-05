import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  Landmark,
  Paperclip,
  Plus,
  Receipt,
} from 'lucide-react';
import { useCabinet } from '../app/store';
import {
  computeMonthlyAccounting,
  computeOfficeStats,
  formatEur,
  formatHours,
} from '../domain/legalRules';
import { OFFICE_LABELS } from '../domain/types';
import { triggerBlobDownload } from '../infra/docxExport';
import { buildAccountingCsvContent } from '../infra/excelExport';

export const FinanceView: React.FC<{
  onOpenQuickLog: (tab: 'expense') => void;
}> = ({ onOpenQuickLog }) => {
  const { state, officeFilter, attachExpenseReceipt, addCarpaMovement, openDossier } =
    useCabinet();
  const [subTab, setSubTab] = useState<'expenses' | 'carpa' | 'accounting'>('expenses');

  // CARPA form
  const [carpaDossierId, setCarpaDossierId] = useState(state.dossiers[0]?.id || 'dos_001');
  const [carpaDir, setCarpaDir] = useState<'encaissement_tiers' | 'decaissement_beneficiaire'>(
    'encaissement_tiers'
  );
  const [carpaParty, setCarpaParty] = useState('');
  const [carpaLabel, setCarpaLabel] = useState('');
  const [carpaAmount, setCarpaAmount] = useState('15000');

  const dossierIds = useMemo(
    () =>
      new Set(
        state.dossiers
          .filter((d) => officeFilter === 'all' || d.office === officeFilter)
          .map((d) => d.id)
      ),
    [state.dossiers, officeFilter]
  );

  const expenses = state.expenses.filter((e) => dossierIds.has(e.dossierId));
  const carpaMovements = state.carpaMovements.filter((c) => dossierIds.has(c.dossierId));
  const monthly = useMemo(() => computeMonthlyAccounting(state), [state]);
  const offices = useMemo(() => computeOfficeStats(state), [state]);

  const carpaTotal = carpaMovements.reduce(
    (s, c) => s + (c.direction === 'encaissement_tiers' ? c.amount : -c.amount),
    0
  );

  const handleExportCsv = () => {
    const csv = buildAccountingCsvContent(state);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, `DBM_Compta_TVA_CARPA_${new Date().toISOString().slice(0, 7)}.csv`);
  };

  const handleAddCarpa = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(carpaAmount) || 0;
    if (amt <= 0) return;
    const today = new Date().toISOString().slice(0, 10);
    const avail = new Date(Date.now() + 21 * 86400_000).toISOString().slice(0, 10);
    addCarpaMovement({
      dossierId: carpaDossierId,
      date: today,
      direction: carpaDir,
      counterparty: carpaParty.trim() || 'Tiers / Assureur',
      label: carpaLabel.trim() || 'Mouvement CARPA',
      amount: amt,
      carpaReference: `CARPA-DBM-${Date.now().toString().slice(-5)}`,
      availabilityDate: avail,
      status: carpaDir === 'encaissement_tiers' ? 'en_delai_bonne_fin' : 'regle',
    });
    setCarpaParty('');
    setCarpaLabel('');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#02085A]">
            Frais, Débours, Registre CARPA & TVA
          </h1>
          <p className="text-xs text-slate-500">
            Ségrégation stricte des fonds tiers CARPA · TVA déductible & export comptable Excel/CSV
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenQuickLog('expense')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#02085A] px-3.5 py-2 text-xs font-semibold text-[#02085A] hover:bg-[#02085A] hover:text-white transition"
          >
            <Plus className="h-3.5 w-3.5" /> Nouveau frais / débours
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#02085A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#015292]"
          >
            <Download className="h-3.5 w-3.5" /> Export Comptable Excel (.csv)
          </button>
        </div>
      </div>

      {/* Subtabs */}
      <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
        {[
          { id: 'expenses' as const, label: `Frais & Débours (${expenses.length})`, icon: Receipt },
          { id: 'carpa' as const, label: `Registre CARPA (${formatEur(carpaTotal)})`, icon: Landmark },
          { id: 'accounting' as const, label: 'TVA & Performance Bureaux', icon: Building2 },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                subTab === t.id ? 'bg-[#02085A] text-white' : 'text-slate-600 hover:text-[#02085A]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {subTab === 'expenses' && (
        <div className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Dossier</th>
                  <th className="px-4 py-3">Libellé & Fournisseur</th>
                  <th className="px-4 py-3">Régime TVA</th>
                  <th className="px-4 py-3 text-right">HT</th>
                  <th className="px-4 py-3 text-right">TTC</th>
                  <th className="px-4 py-3">Justificatif</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((ex) => (
                  <tr key={ex.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono">{ex.date}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => openDossier(ex.dossierId, 'frais_carpa')}
                        className="font-mono font-bold text-[#02085A] hover:underline"
                      >
                        {ex.dossierCode}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{ex.label}</div>
                      <div className="text-slate-500">{ex.supplier}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          ex.kind === 'debours_exonere_tva'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {ex.kind === 'debours_exonere_tva' ? 'Débours (0% TVA)' : 'Frais (TVA 20%)'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{formatEur(ex.amountHT)}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">
                      {formatEur(ex.totalTTC)}
                    </td>
                    <td className="px-4 py-3">
                      {ex.hasReceipt ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="h-3.5 w-3.5" /> {ex.receiptName || 'Reçu joint'}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            attachExpenseReceipt(ex.id, `Justif_${ex.dossierCode}_${ex.date}.pdf`)
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          <Paperclip className="h-3 w-3" /> Joindre justificatif
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'carpa' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-8 rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-bold text-[#02085A]">
                Mouvements Sous-Comptes CARPA (Fonds Tiers Hors CA)
              </h2>
              <span className="font-mono text-sm font-bold text-emerald-700">
                Solde : {formatEur(carpaTotal)}
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {carpaMovements.map((c) => (
                <div key={c.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[#02085A]">{c.carpaReference}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]">
                        {c.dossierCode}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          c.status === 'disponible'
                            ? 'bg-emerald-100 text-emerald-800'
                            : c.status === 'en_delai_bonne_fin'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {c.status === 'en_delai_bonne_fin'
                          ? `Bonne fin le ${c.availabilityDate}`
                          : c.status === 'disponible'
                            ? 'Disponible'
                            : 'Réglé'}
                      </span>
                    </div>
                    <div className="mt-1 font-medium text-slate-800">{c.label}</div>
                    <div className="text-slate-500">
                      {c.date} · Contrepartie : {c.counterparty}
                    </div>
                  </div>
                  <div
                    className={`font-mono text-sm font-bold ${
                      c.direction === 'encaissement_tiers' ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {c.direction === 'encaissement_tiers' ? '+' : '-'} {formatEur(c.amount)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <form
            onSubmit={handleAddCarpa}
            className="lg:col-span-4 rounded-2xl bg-white border border-slate-200 p-5 space-y-3 text-xs h-fit"
          >
            <h3 className="font-serif text-lg font-bold text-[#02085A]">
              Enregistrer un mouvement CARPA
            </h3>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Dossier</label>
              <select
                value={carpaDossierId}
                onChange={(e) => setCarpaDossierId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              >
                {state.dossiers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.clientName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Sens</label>
              <select
                value={carpaDir}
                onChange={(e) => setCarpaDir(e.target.value as any)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              >
                <option value="encaissement_tiers">Encaissement / Séquestre tiers (+)</option>
                <option value="decaissement_beneficiaire">Décaissement bénéficiaire (-)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Contrepartie</label>
              <input
                type="text"
                value={carpaParty}
                onChange={(e) => setCarpaParty(e.target.value)}
                placeholder="Ex: AXA France, Régie TJ..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Objet</label>
              <input
                type="text"
                value={carpaLabel}
                onChange={(e) => setCarpaLabel(e.target.value)}
                placeholder="Ex: Consignation expertise"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Montant (€)</label>
              <input
                type="number"
                value={carpaAmount}
                onChange={(e) => setCarpaAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-[#02085A] py-2.5 font-semibold text-white hover:bg-[#015292]"
            >
              Inscrire au registre CARPA
            </button>
          </form>
        </div>
      )}

      {subTab === 'accounting' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {offices.map((o) => (
              <div key={o.office} className="rounded-2xl bg-white border border-slate-200 p-5">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {OFFICE_LABELS[o.office]}
                </div>
                <div className="mt-2 font-mono text-xl font-bold text-[#02085A]">
                  {formatEur(o.billedHT)} <span className="text-xs font-normal text-slate-500">facturé HT</span>
                </div>
                <div className="mt-1 text-xs text-slate-600">
                  {o.activeCount} dossiers · {formatHours(o.hours)} · Encours {formatEur(o.wipHT)}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-5">
            <h2 className="font-serif text-lg font-bold text-[#02085A] mb-3">
              Synthèse Mensuelle TVA (Recettes vs Dépenses — Hors Débours)
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-2.5">Mois</th>
                    <th className="px-4 py-2.5 text-right">Factures</th>
                    <th className="px-4 py-2.5 text-right">CA Taxable HT</th>
                    <th className="px-4 py-2.5 text-right">TVA Collectée</th>
                    <th className="px-4 py-2.5 text-right">Débours 0%</th>
                    <th className="px-4 py-2.5 text-right">TVA Déductible</th>
                    <th className="px-4 py-2.5 text-right">TVA Nette Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthly.map((m) => (
                    <tr key={m.month}>
                      <td className="px-4 py-2.5 font-mono font-bold text-[#02085A]">{m.month}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{m.invoiceCount}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatEur(m.revenueHT)}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatEur(m.vatCollected)}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatEur(m.deboursPassedThrough)}</td>
                      <td className="px-4 py-2.5 text-right font-mono">{formatEur(m.vatDeductible)}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold text-[#02085A]">
                        {formatEur(m.netVatDue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
