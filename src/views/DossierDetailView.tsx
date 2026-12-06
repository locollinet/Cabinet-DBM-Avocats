import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Landmark,
  Pencil,
  Play,
  Plus,
  Receipt,
  Scale,
  Sparkles,
  Users,
} from 'lucide-react';
import { useCabinet, type DossierVolet } from '../app/store';
import { EditDossierModal, type EditDossierTab } from '../components/EditDossierModal';
import {
  computeDossierFinancials,
  formatEur,
  formatHours,
  roundCents,
} from '../domain/legalRules';
import {
  DOSSIER_STATUS_LABELS,
  OFFICE_LABELS,
  PRACTICE_AREA_LABELS,
  TIME_CATEGORY_LABELS,
} from '../domain/types';
import { buildDeterministicDraftDocument } from '../features/ai/tools';
import {
  generateBordereauDocxBlob,
  generateLegalNoteDocxBlob,
  triggerBlobDownload,
} from '../infra/docxExport';

export const DossierDetailView: React.FC<{
  onBack: () => void;
  onOpenQuickLog: (tab: 'time' | 'expense' | 'event', dossierId: string) => void;
  onOpenCopilot: () => void;
}> = ({ onBack, onOpenQuickLog, onOpenCopilot }) => {
  const {
    state,
    selectedDossierId,
    selectedDossierVolet,
    setSelectedDossierVolet,
    startTimerForDossier,
    toggleProceduralEventStatus,
    addPiece,
    togglePieceCommunicated,
    setActiveTab,
    currentLawyerId,
  } = useCabinet();

  const dossier = useMemo(
    () => state.dossiers.find((d) => d.id === selectedDossierId) || state.dossiers[0],
    [state.dossiers, selectedDossierId]
  );

  const [newPieceTitle, setNewPieceTitle] = useState('');
  const [newPieceOrigin, setNewPieceOrigin] = useState<'client' | 'adverse' | 'expert'>('client');
  const [draftKind, setDraftKind] = useState<
    'note_provisionnement' | 'dire_expert' | 'courrier_confrere'
  >('note_provisionnement');
  const [draftText, setDraftText] = useState<string>('');
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editModalTab, setEditModalTab] = useState<EditDossierTab>('general');

  const openEditModal = (tab: EditDossierTab = 'general') => {
    setEditModalTab(tab);
    setEditModalOpen(true);
  };

  if (!dossier) return null;

  const fin = computeDossierFinancials(dossier, state);
  const lead = state.lawyers.find((l) => l.id === dossier.leadPartnerId);
  const collab = state.lawyers.find((l) => l.id === dossier.collaboratorId);
  const events = state.events.filter((e) => e.dossierId === dossier.id);
  const timeEntries = state.timeEntries.filter((t) => t.dossierId === dossier.id);
  const expenses = state.expenses.filter((e) => e.dossierId === dossier.id);
  const carpa = state.carpaMovements.filter((c) => c.dossierId === dossier.id);
  const pieces = state.pieces
    .filter((p) => p.dossierId === dossier.id)
    .sort((a, b) => a.number - b.number);

  const volets: Array<{ id: DossierVolet; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'synthese', label: '1. Synthèse & Parties', icon: Users },
    { id: 'procedure', label: `2. Procédure & RPVA (${events.length})`, icon: CalendarClock },
    { id: 'diligences', label: `3. Diligences (${timeEntries.length})`, icon: Clock },
    { id: 'frais_carpa', label: `4. Frais & CARPA`, icon: Landmark },
    { id: 'pieces', label: `5. Pièces & Bordereau (${pieces.length})`, icon: FileText },
    { id: 'ecrits', label: '6. Écrits & Livrables', icon: Scale },
  ];

  const handleDownloadBordereau = async () => {
    const blob = await generateBordereauDocxBlob(
      dossier,
      pieces,
      lead?.name || 'Me Étienne Boyer'
    );
    triggerBlobDownload(blob, `${dossier.code}_Bordereau_Pieces.docx`);
  };

  const handleGenerateDraft = () => {
    const nextEv = events.find((e) => e.status === 'a_faire');
    const doc = buildDeterministicDraftDocument(dossier, draftKind, {
      leadName: lead?.name || 'Me Étienne Boyer',
      collabName: collab?.name || '',
      unbilledHT: fin.unbilledTotalHT,
      nextEventTitle: nextEv ? `${nextEv.title} (${nextEv.dueDate})` : dossier.proceduralStage,
    });
    setDraftText(doc.content);
  };

  const handleDownloadDraftWord = async () => {
    const body =
      draftText.trim() ||
      buildDeterministicDraftDocument(dossier, draftKind, {
        leadName: lead?.name || 'Me Étienne Boyer',
        collabName: collab?.name || '',
        unbilledHT: fin.unbilledTotalHT,
        nextEventTitle: dossier.proceduralStage,
      }).content;
    const author = state.lawyers.find((l) => l.id === currentLawyerId)?.name || 'Me Étienne Boyer';
    const blob = await generateLegalNoteDocxBlob(
      draftKind === 'dire_expert'
        ? 'Dire à Expert'
        : draftKind === 'courrier_confrere'
          ? 'Courrier Confrère'
          : 'Note de Provisionnement Assureur',
      dossier,
      body,
      author
    );
    triggerBlobDownload(blob, `${dossier.code}_${draftKind}.docx`);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#02085A]"
          >
            <ArrowLeft className="h-4 w-4" /> Retour au portefeuille
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openEditModal('general')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#B5945B]/60 bg-[#FDFBF7] px-3 py-1.5 text-xs font-semibold text-[#02085A] hover:bg-[#B5945B]/15 whitespace-nowrap transition"
            >
              <Pencil className="h-3.5 w-3.5 text-[#8A6D3B]" /> Modifier le dossier
            </button>
            <button
              type="button"
              onClick={() => startTimerForDossier(dossier.id, 'etude_dossier', `Diligence ${dossier.code}`)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#02085A] hover:bg-slate-50 whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5 text-[#015292]" /> Chrono sur ce dossier
            </button>
            <button
              type="button"
              onClick={() => onOpenQuickLog('time', dossier.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#02085A] px-3 py-1.5 text-xs font-semibold text-[#02085A] hover:bg-[#02085A] hover:text-white whitespace-nowrap transition"
            >
              <Plus className="h-3.5 w-3.5" /> Pointer
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('billing')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#02085A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#015292] whitespace-nowrap"
            >
              <Receipt className="h-3.5 w-3.5" /> Facturer ({formatEur(fin.unbilledTotalHT)})
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-[#02085A] px-2.5 py-1 font-mono text-xs font-bold text-white">
                {dossier.code}
              </span>
              <span className="rounded-md bg-blue-50 px-2.5 py-1 text-xs font-semibold text-[#015292]">
                {PRACTICE_AREA_LABELS[dossier.practiceArea]}
              </span>
              <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                {OFFICE_LABELS[dossier.office]} · {DOSSIER_STATUS_LABELS[dossier.status]}
              </span>
            </div>
            <h1 className="mt-2 font-serif text-2xl font-bold text-[#02085A]">
              {dossier.title}
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              {dossier.jurisdiction} {dossier.rgNumber ? `· ${dossier.rgNumber}` : ''} ·{' '}
              {dossier.proceduralStage}
            </p>
          </div>

          <div className="flex flex-wrap gap-3 shrink-0">
            <div className="rounded-xl bg-[#F7F8FB] border border-slate-200 px-3.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-slate-500">Enjeu HT</div>
              <div className="font-mono text-base font-bold text-[#02085A]">
                {formatEur(dossier.stakeHT)}
              </div>
            </div>
            <div className="rounded-xl bg-[#FDFBF7] border border-[#B5945B]/40 px-3.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[#8A6D3B]">Encours WIP</div>
              <div className="font-mono text-base font-bold text-[#02085A]">
                {formatEur(fin.unbilledTotalHT)}
              </div>
            </div>
            {fin.carpaBalance > 0 && (
              <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-3.5 py-2">
                <div className="text-[10px] uppercase tracking-wider text-emerald-700">CARPA</div>
                <div className="font-mono text-base font-bold text-emerald-800">
                  {formatEur(fin.carpaBalance)}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 6 Volets Tabs */}
        <div className="mt-5 flex gap-1.5 overflow-x-auto border-t border-slate-100 pt-3">
          {volets.map((v) => {
            const Icon = v.icon;
            const active = selectedDossierVolet === v.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setSelectedDossierVolet(v.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition ${
                  active
                    ? 'bg-[#02085A] text-white'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-[#02085A]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {v.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Volet Content */}
      {selectedDossierVolet === 'synthese' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h2 className="font-serif text-lg font-bold text-[#02085A]">
                  Exposé des faits & Stratégie DBM
                </h2>
                <button
                  type="button"
                  onClick={() => openEditModal('general')}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#015292] hover:bg-blue-50 transition"
                >
                  <Pencil className="h-3 w-3" /> Modifier
                </button>
              </div>
              <p className="text-sm text-slate-700 leading-relaxed">{dossier.summary}</p>
              <div className="mt-4 grid grid-cols-2 gap-3 text-xs border-t border-slate-100 pt-3">
                <div>
                  <span className="text-slate-500">Associé responsable :</span>{' '}
                  <strong className="text-[#02085A]">{lead?.name}</strong> ({lead?.hourlyRateHT} €/h)
                </div>
                <div>
                  <span className="text-slate-500">Collaborateur :</span>{' '}
                  <strong className="text-[#02085A]">{collab?.name}</strong> ({collab?.hourlyRateHT} €/h)
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="font-serif text-lg font-bold text-[#02085A]">
                  Parties Adverses, Assureurs Tiers & Confrères
                </h2>
                <button
                  type="button"
                  onClick={() => openEditModal('adverse')}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#015292] hover:bg-blue-50 transition"
                >
                  <Pencil className="h-3 w-3" /> Gérer
                </button>
              </div>
              <div className="space-y-2.5">
                {dossier.adverseParties.map((adv) => (
                  <div key={adv.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                    <div className="font-semibold text-slate-900">{adv.name}</div>
                    <div className="text-slate-600">{adv.roleLabel}</div>
                    {(adv.insurerName || adv.counselName) && (
                      <div className="mt-1 text-slate-500">
                        {adv.insurerName ? `Assureur : ${adv.insurerName} · ` : ''}
                        {adv.counselName ? `Conseil : ${adv.counselName} (${adv.counselFirm || ''})` : ''}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="font-serif text-lg font-bold text-[#02085A]">
                  Client & Pool Co-Assurance
                </h2>
                <button
                  type="button"
                  onClick={() => openEditModal('client_finance')}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#015292] hover:bg-blue-50 transition"
                >
                  <Pencil className="h-3 w-3" /> Modifier
                </button>
              </div>
              <div className="text-sm font-semibold text-slate-900">{dossier.clientName}</div>
              {dossier.clientReference && (
                <div className="text-xs font-mono text-slate-500 mt-0.5">
                  Réf. client : {dossier.clientReference}
                </div>
              )}
              {dossier.insuredParty && (
                <div className="text-xs text-slate-600 mt-0.5">Assuré : {dossier.insuredParty}</div>
              )}
              <div className="text-xs text-slate-500 mt-1">{dossier.clientAddress}</div>

              {dossier.coInsurers.length > 0 && (
                <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8A6D3B]">
                    Ventilation Co-assurance
                  </div>
                  {dossier.coInsurers.map((co) => (
                    <div
                      key={co.id}
                      className="flex items-center justify-between rounded-lg bg-[#FDFBF7] border border-[#B5945B]/30 px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">{co.insurerName}</div>
                        <div className="text-[11px] text-slate-500">
                          {co.isLeader ? 'Apériteur' : 'Co-assureur'} · Réf. {co.claimReference}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-[#02085A]">{co.percentage}%</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="font-serif text-lg font-bold text-[#02085A]">
                  Experts Judiciaires & Sapiteurs
                </h2>
                <button
                  type="button"
                  onClick={() => openEditModal('experts')}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#015292] hover:bg-blue-50 transition"
                >
                  <Pencil className="h-3 w-3" /> Gérer
                </button>
              </div>
              {dossier.experts.length === 0 ? (
                <p className="text-xs text-slate-500">Aucun expert désigné sur ce dossier.</p>
              ) : (
                <div className="space-y-2">
                  {dossier.experts.map((ex) => (
                    <div key={ex.id} className="rounded-xl border border-slate-200 p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <strong className="text-[#02085A]">{ex.name}</strong>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] uppercase font-semibold text-slate-600">
                          {ex.kind}
                        </span>
                      </div>
                      <div className="text-slate-600 mt-0.5">{ex.firm} — {ex.specialty}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {selectedDossierVolet === 'procedure' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-bold text-[#02085A]">
              Chronologie Procédurale, Délais RPVA & Prescriptions
            </h2>
            <button
              type="button"
              onClick={() => onOpenQuickLog('event', dossier.id)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#02085A] px-3.5 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Ajouter un jalon
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {events.map((ev) => (
              <div key={ev.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#02085A]">{ev.dueDate}</span>
                    <span
                      className={`text-sm font-semibold ${
                        ev.status === 'signifie_termine' ? 'line-through text-slate-400' : 'text-slate-900'
                      }`}
                    >
                      {ev.title}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {ev.location} {ev.legalBasis ? `· ${ev.legalBasis}` : ''}
                    {ev.notes ? ` — ${ev.notes}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleProceduralEventStatus(ev.id)}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                    ev.status === 'signifie_termine'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 text-slate-700 hover:border-emerald-500'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {ev.status === 'signifie_termine' ? 'Signifié / Fait' : 'Marquer fait'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {selectedDossierVolet === 'diligences' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-serif text-lg font-bold text-[#02085A]">
                Diligences & Pointage du Binôme
              </h2>
              <p className="text-xs text-slate-500">
                Total enregistré : {formatHours(fin.totalHours)} · Dont non facturé :{' '}
                {formatEur(fin.unbilledTimeHT)} HT
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenQuickLog('time', dossier.id)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#02085A] px-3.5 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Saisir une diligence
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Avocat</th>
                  <th className="px-3 py-2.5">Catégorie & Libellé</th>
                  <th className="px-3 py-2.5 text-right">Heures</th>
                  <th className="px-3 py-2.5 text-right">Montant HT</th>
                  <th className="px-3 py-2.5">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {timeEntries.map((te) => {
                  const lawyer = state.lawyers.find((l) => l.id === te.lawyerId);
                  return (
                    <tr key={te.id}>
                      <td className="px-3 py-2.5 font-mono">{te.date}</td>
                      <td className="px-3 py-2.5 font-medium text-slate-800">{lawyer?.shortName}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[#02085A]">
                          {TIME_CATEGORY_LABELS[te.category]}
                        </div>
                        <div className="text-slate-600">{te.description}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">{formatHours(te.hours)}</td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold">
                        {formatEur(roundCents(te.hours * te.hourlyRateHT))}
                      </td>
                      <td className="px-3 py-2.5">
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
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selectedDossierVolet === 'frais_carpa' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-bold text-[#02085A]">
                Frais (TVA 20%) & Débours Tiers (0% TVA)
              </h2>
              <button
                type="button"
                onClick={() => onOpenQuickLog('expense', dossier.id)}
                className="rounded-lg bg-[#02085A] px-3 py-1.5 text-xs font-semibold text-white"
              >
                + Frais / Débours
              </button>
            </div>
            {expenses.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun frais enregistré sur ce dossier.</p>
            ) : (
              expenses.map((ex) => (
                <div key={ex.id} className="rounded-xl border border-slate-200 p-3 text-xs flex justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{ex.label}</div>
                    <div className="text-slate-500">
                      {ex.date} · {ex.supplier} ·{' '}
                      <span className="font-semibold">
                        {ex.kind === 'debours_exonere_tva' ? 'Débours 0% TVA' : 'Frais TVA 20%'}
                      </span>
                    </div>
                  </div>
                  <div className="text-right font-mono font-semibold text-[#02085A]">
                    {formatEur(ex.totalTTC)}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
            <h2 className="font-serif text-lg font-bold text-[#02085A]">
              Mouvements CARPA du Dossier
            </h2>
            {carpa.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun mouvement CARPA sur ce dossier.</p>
            ) : (
              carpa.map((c) => (
                <div key={c.id} className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 text-xs flex justify-between gap-2">
                  <div>
                    <div className="font-mono font-bold text-emerald-900">{c.carpaReference}</div>
                    <div className="font-medium text-slate-800">{c.label}</div>
                    <div className="text-slate-500">
                      {c.counterparty} · Disponibilité : {c.availabilityDate}
                    </div>
                  </div>
                  <div className="font-mono font-bold text-emerald-800">{formatEur(c.amount)}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {selectedDossierVolet === 'pieces' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-lg font-bold text-[#02085A]">
                Pièces & Bordereau de Communication RPVA
              </h2>
              <p className="text-xs text-slate-500">
                Numérotation continue automatique · Export Word prêt pour signification
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadBordereau}
              className="inline-flex items-center gap-2 rounded-xl bg-[#02085A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#015292]"
            >
              <Download className="h-4 w-4" /> Télécharger Bordereau (.docx)
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newPieceTitle.trim()) return;
              addPiece({
                dossierId: dossier.id,
                title: newPieceTitle.trim(),
                pieceDate: new Date().toISOString().slice(0, 10),
                origin: newPieceOrigin,
                communicatedRPVA: false,
              });
              setNewPieceTitle('');
            }}
            className="flex flex-wrap gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200"
          >
            <input
              type="text"
              value={newPieceTitle}
              onChange={(e) => setNewPieceTitle(e.target.value)}
              placeholder="Intitulé de la nouvelle pièce à ajouter au bordereau..."
              className="flex-1 min-w-[220px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
            />
            <select
              value={newPieceOrigin}
              onChange={(e) => setNewPieceOrigin(e.target.value as any)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="client">Client / Assuré</option>
              <option value="expert">Expert / Sapiteur</option>
              <option value="adverse">Adverse</option>
            </select>
            <button
              type="submit"
              className="rounded-lg bg-[#015292] px-3.5 py-1.5 text-xs font-semibold text-white"
            >
              + Ajouter pièce
            </button>
          </form>

          <div className="divide-y divide-slate-100">
            {pieces.map((p) => (
              <div key={p.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3">
                  <span className="rounded bg-[#02085A]/10 px-2 py-1 font-mono font-bold text-[#02085A]">
                    N°{p.number}
                  </span>
                  <div>
                    <div className="font-medium text-slate-900">{p.title}</div>
                    <div className="text-slate-500">
                      {p.pieceDate} · Origine : {p.origin}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => togglePieceCommunicated(p.id)}
                  className={`rounded-lg px-2.5 py-1 font-semibold border ${
                    p.communicatedRPVA
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-amber-200 bg-amber-50 text-amber-700'
                  }`}
                >
                  {p.communicatedRPVA ? 'Communiquée RPVA' : 'À communiquer'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {selectedDossierVolet === 'ecrits' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-serif text-lg font-bold text-[#02085A]">
                Atelier de Rédaction & Notes Assureurs
              </h2>
              <p className="text-xs text-slate-500">
                Génération structurée depuis les données du dossier + export Word papier à en-tête DBM
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onOpenCopilot}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#B5945B] bg-[#FDFBF7] px-3 py-2 text-xs font-semibold text-[#02085A]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#B5945B]" /> Demander au Copilote IA
              </button>
              <button
                type="button"
                onClick={handleDownloadDraftWord}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#02085A] px-3.5 py-2 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" /> Exporter Word (.docx)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={draftKind}
              onChange={(e) => setDraftKind(e.target.value as any)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium"
            >
              <option value="note_provisionnement">Note de Synthèse & Provisionnement Assureur</option>
              <option value="dire_expert">Dire à l’Expert Judiciaire</option>
              <option value="courrier_confrere">Courrier Officiel Confrère / RPVA</option>
            </select>
            <button
              type="button"
              onClick={handleGenerateDraft}
              className="rounded-xl bg-[#015292] px-4 py-2 text-xs font-semibold text-white hover:bg-[#02085A]"
            >
              Générer la trame
            </button>
          </div>

          <textarea
            rows={14}
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder="Cliquez sur « Générer la trame » pour pré-remplir le document avec les parties, le N° RG, l’enjeu et les échéances du dossier..."
            className="w-full rounded-xl border border-slate-200 bg-[#F7F8FB] p-4 text-sm leading-relaxed text-slate-800 focus:border-[#02085A] focus:bg-white focus:outline-none"
          />
        </div>
      )}
      <EditDossierModal
        dossier={dossier}
        isOpen={editModalOpen}
        initialTab={editModalTab}
        onClose={() => setEditModalOpen(false)}
      />
    </div>
  );
};
