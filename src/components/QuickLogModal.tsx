import React, { useState } from 'react';
import { CalendarClock, Clock, Receipt, X } from 'lucide-react';
import { useCabinet } from '../app/store';
import { KM_RATE_EUR, roundCents } from '../domain/legalRules';
import {
  EXPENSE_CATEGORY_LABELS,
  TIME_CATEGORY_LABELS,
  type ExpenseCategory,
  type ExpenseKind,
  type ProceduralEventKind,
  type ProceduralUrgency,
  type TimeCategory,
} from '../domain/types';

export const QuickLogModal: React.FC<{
  isOpen: boolean;
  initialTab?: 'time' | 'expense' | 'event';
  defaultDossierId?: string;
  onClose: () => void;
}> = ({ isOpen, initialTab = 'time', defaultDossierId, onClose }) => {
  const {
    state,
    currentLawyerId,
    addTimeEntry,
    addExpense,
    addProceduralEvent,
  } = useCabinet();

  const [tab, setTab] = useState<'time' | 'expense' | 'event'>(initialTab);
  const [dossierId, setDossierId] = useState(
    defaultDossierId || state.dossiers[0]?.id || ''
  );
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));

  // Time state
  const [hours, setHours] = useState('1.5');
  const [timeCategory, setTimeCategory] = useState<TimeCategory>('redaction_actes');
  const [timeDesc, setTimeDesc] = useState('');

  // Expense state
  const [expKind, setExpKind] = useState<ExpenseKind>('frais_refacturable_tva');
  const [expCat, setExpCat] = useState<ExpenseCategory>('train_transport');
  const [supplier, setSupplier] = useState('');
  const [expLabel, setExpLabel] = useState('');
  const [amountHT, setAmountHT] = useState('120');
  const [km, setKm] = useState('45');
  const [hasReceipt, setHasReceipt] = useState(true);

  // Event state
  const [evKind, setEvKind] = useState<ProceduralEventKind>('delai_rpva');
  const [evTitle, setEvTitle] = useState('');
  const [evDueDate, setEvDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [evUrgency, setEvUrgency] = useState<ProceduralUrgency>('haute');
  const [evLocation, setEvLocation] = useState('');

  if (!isOpen) return null;

  const activeLawyerId = currentLawyerId === 'law_finance' ? 'law_boyer' : currentLawyerId;
  const selectedDossier = state.dossiers.find((d) => d.id === dossierId) || state.dossiers[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDossier) return;

    if (tab === 'time') {
      const h = parseFloat(hours.replace(',', '.'));
      if (!Number.isFinite(h) || h <= 0) return;
      addTimeEntry({
        dossierId: selectedDossier.id,
        lawyerId: activeLawyerId,
        date,
        category: timeCategory,
        hours: h,
        description: timeDesc.trim() || TIME_CATEGORY_LABELS[timeCategory],
        isFlashToast: true,
      });
    } else if (tab === 'expense') {
      const amt = parseFloat(amountHT.replace(',', '.')) || 0;
      const kilometers = parseFloat(km.replace(',', '.')) || 0;
      addExpense({
        dossierId: selectedDossier.id,
        lawyerId: activeLawyerId,
        date,
        kind: expKind,
        category: expCat,
        supplier: supplier.trim() || 'Prestataire / Greffe',
        label: expLabel.trim() || EXPENSE_CATEGORY_LABELS[expCat],
        amountHT: expCat === 'deplacement_km' ? roundCents(kilometers * KM_RATE_EUR) : amt,
        kilometers: expCat === 'deplacement_km' ? kilometers : undefined,
        hasReceipt,
        receiptName: hasReceipt ? `Justif_${selectedDossier.code}_${date}.pdf` : undefined,
      });
    } else {
      addProceduralEvent({
        dossierId: selectedDossier.id,
        kind: evKind,
        title: evTitle.trim() || 'Échéance procédurale',
        dueDate: evDueDate,
        office: selectedDossier.office,
        assignedToId: selectedDossier.leadPartnerId,
        urgency: evUrgency,
        location: evLocation.trim() || selectedDossier.jurisdiction,
      });
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02085A]/40 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between bg-[#02085A] px-5 py-4 text-white">
          <h3 className="font-serif text-lg font-semibold">Saisie rapide Cabinet DBM</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex border-b border-slate-200 bg-slate-50 px-4 pt-3 gap-2">
          {[
            { id: 'time' as const, label: 'Temps / Diligence', icon: Clock },
            { id: 'expense' as const, label: 'Frais / Débours', icon: Receipt },
            { id: 'event' as const, label: 'Délai / Audience', icon: CalendarClock },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-t-xl px-3.5 py-2 text-xs font-semibold border-b-2 transition ${
                  tab === t.id
                    ? 'border-[#02085A] bg-white text-[#02085A]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-sm">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Dossier</label>
            <select
              value={dossierId}
              onChange={(e) => setDossierId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
            >
              {state.dossiers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.title}
                </option>
              ))}
            </select>
          </div>

          {tab === 'time' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Durée (heures)
                  </label>
                  <input
                    type="number"
                    step="0.25"
                    min="0.25"
                    value={hours}
                    onChange={(e) => setHours(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Nature de la diligence
                </label>
                <select
                  value={timeCategory}
                  onChange={(e) => setTimeCategory(e.target.value as TimeCategory)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                >
                  {Object.entries(TIME_CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Libellé précis (affiché sur la note d’honoraires)
                </label>
                <textarea
                  rows={2}
                  value={timeDesc}
                  onChange={(e) => setTimeDesc(e.target.value)}
                  placeholder="Ex: Rédaction Dire n°2 et échange avec le sapiteur..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
            </>
          )}

          {tab === 'expense' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Régime TVA</label>
                  <select
                    value={expKind}
                    onChange={(e) => setExpKind(e.target.value as ExpenseKind)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  >
                    <option value="frais_refacturable_tva">Frais refacturable (TVA 20%)</option>
                    <option value="debours_exonere_tva">Débours tiers (0% TVA — CGI 267)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Catégorie</label>
                  <select
                    value={expCat}
                    onChange={(e) => setExpCat(e.target.value as ExpenseCategory)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  >
                    {Object.entries(EXPENSE_CATEGORY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {expCat === 'deplacement_km' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Distance (km × {KM_RATE_EUR} €)
                    </label>
                    <input
                      type="number"
                      value={km}
                      onChange={(e) => setKm(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      Montant HT (€)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={amountHT}
                      onChange={(e) => setAmountHT(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Fournisseur / Greffe
                  </label>
                  <input
                    type="text"
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                    placeholder="SNCF, Commissaire de justice..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Objet</label>
                <input
                  type="text"
                  value={expLabel}
                  onChange={(e) => setExpLabel(e.target.value)}
                  placeholder="Ex: Billet TGV accédit Marseille"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={hasReceipt}
                  onChange={(e) => setHasReceipt(e.target.checked)}
                />
                Justificatif déjà joint
              </label>
            </>
          )}

          {tab === 'event' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Type</label>
                  <select
                    value={evKind}
                    onChange={(e) => setEvKind(e.target.value as ProceduralEventKind)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  >
                    <option value="delai_rpva">Délai RPVA / Conclusions</option>
                    <option value="audience">Audience / Plaidoirie</option>
                    <option value="prescription">Prescription / Forclusion</option>
                    <option value="accedit_expertise">Accédit d’expertise</option>
                    <option value="dire_a_expert">Dire à expert</option>
                    <option value="deplacement">Déplacement inter-bureaux</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Échéance</label>
                  <input
                    type="date"
                    value={evDueDate}
                    onChange={(e) => setEvDueDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Intitulé</label>
                <input
                  type="text"
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                  placeholder="Ex: Signification conclusions récapitulatives"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Urgence</label>
                  <select
                    value={evUrgency}
                    onChange={(e) => setEvUrgency(e.target.value as ProceduralUrgency)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  >
                    <option value="critique">Critique (impératif)</option>
                    <option value="haute">Haute</option>
                    <option value="normale">Normale</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Lieu / Juridiction</label>
                  <input
                    type="text"
                    value={evLocation}
                    onChange={(e) => setEvLocation(e.target.value)}
                    placeholder="RPVA / Salle..."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#02085A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#015292]"
            >
              Enregistrer
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
