import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { useCabinet } from '../app/store';
import { checkConflictOfInterest } from '../domain/legalRules';
import {
  DOSSIER_STATUS_LABELS,
  OFFICE_LABELS,
  PRACTICE_AREA_LABELS,
  type AdverseParty,
  type CoInsurerShare,
  type Dossier,
  type DossierStatus,
  type FeeArrangementType,
  type OfficeId,
  type PracticeArea,
  type TechnicalExpert,
} from '../domain/types';

export type EditDossierTab = 'general' | 'client_finance' | 'adverse' | 'experts';

interface EditDossierModalProps {
  dossier: Dossier | null;
  isOpen: boolean;
  initialTab?: EditDossierTab;
  onClose: () => void;
}

const FEE_LABELS: Record<FeeArrangementType, string> = {
  temps_passe: 'Temps passé (taux horaire)',
  forfait_etape: 'Forfait par étape',
  mixte_resultat: 'Mixte + Honoraire de résultat',
};

export const EditDossierModal: React.FC<EditDossierModalProps> = ({
  dossier,
  isOpen,
  initialTab = 'general',
  onClose,
}) => {
  const { state, updateDossier } = useCabinet();
  const [activeTab, setActiveTab] = useState<EditDossierTab>(initialTab);

  // Général & Procédure
  const [title, setTitle] = useState('');
  const [practiceArea, setPracticeArea] = useState<PracticeArea>('transport_ferroviaire_routier');
  const [office, setOffice] = useState<OfficeId>('paris');
  const [status, setStatus] = useState<DossierStatus>('instruction');
  const [leadPartnerId, setLeadPartnerId] = useState('law_boyer');
  const [collaboratorId, setCollaboratorId] = useState('law_magnier');
  const [jurisdiction, setJurisdiction] = useState('');
  const [rgNumber, setRgNumber] = useState('');
  const [proceduralStage, setProceduralStage] = useState('');
  const [incidentDate, setIncidentDate] = useState('');
  const [summary, setSummary] = useState('');

  // Client & Finances
  const [clientName, setClientName] = useState('');
  const [clientReference, setClientReference] = useState('');
  const [clientAddress, setClientAddress] = useState('');
  const [insuredParty, setInsuredParty] = useState('');
  const [feeArrangement, setFeeArrangement] = useState<FeeArrangementType>('temps_passe');
  const [hourlyRateOverride, setHourlyRateOverride] = useState('');
  const [billingThresholdHT, setBillingThresholdHT] = useState('3500');
  const [stakeHT, setStakeHT] = useState('0');
  const [stakeNote, setStakeNote] = useState('');
  const [coInsurers, setCoInsurers] = useState<CoInsurerShare[]>([]);

  // Parties adverses & Experts
  const [adverseParties, setAdverseParties] = useState<AdverseParty[]>([]);
  const [experts, setExperts] = useState<TechnicalExpert[]>([]);

  useEffect(() => {
    if (!isOpen || !dossier) return;
    setActiveTab(initialTab);
    setTitle(dossier.title);
    setPracticeArea(dossier.practiceArea);
    setOffice(dossier.office);
    setStatus(dossier.status);
    setLeadPartnerId(dossier.leadPartnerId);
    setCollaboratorId(dossier.collaboratorId);
    setJurisdiction(dossier.jurisdiction);
    setRgNumber(dossier.rgNumber || '');
    setProceduralStage(dossier.proceduralStage);
    setIncidentDate(dossier.incidentDate || '');
    setSummary(dossier.summary);

    setClientName(dossier.clientName);
    setClientReference(dossier.clientReference || '');
    setClientAddress(dossier.clientAddress);
    setInsuredParty(dossier.insuredParty || '');
    setFeeArrangement(dossier.feeArrangement);
    setHourlyRateOverride(
      dossier.hourlyRateOverride !== undefined ? String(dossier.hourlyRateOverride) : ''
    );
    setBillingThresholdHT(String(dossier.billingThresholdHT));
    setStakeHT(String(dossier.stakeHT));
    setStakeNote('');
    setCoInsurers(dossier.coInsurers.map((c) => ({ ...c })));
    setAdverseParties(dossier.adverseParties.map((a) => ({ ...a })));
    setExperts(dossier.experts.map((e) => ({ ...e })));
  }, [isOpen, dossier, initialTab]);

  // Contrôle RIN en direct sur les autres dossiers du cabinet
  const conflictReport = useMemo(() => {
    if (!dossier) return null;
    const otherDossiers = state.dossiers.filter((d) => d.id !== dossier.id);
    const clientTerms = [clientName, insuredParty].filter((t) => t.trim().length >= 3);
    const adverseTerms = adverseParties
      .map((a) => a.name)
      .filter((t) => t.trim().length >= 3);
    const rClient = checkConflictOfInterest(clientTerms, otherDossiers, 'client');
    const rAdverse = checkConflictOfInterest(adverseTerms, otherDossiers, 'adverse');
    const allMatches = [...rClient.matches, ...rAdverse.matches];
    const hasSevere = allMatches.some((m) => m.severity === 'conflit_avere');
    return {
      level: hasSevere ? 'conflit_avere' : allMatches.length > 0 ? 'vigilance' : 'aucun',
      matches: allMatches,
      recommendation: hasSevere
        ? rClient.matches.some((m) => m.severity === 'conflit_avere')
          ? rClient.recommendation
          : rAdverse.recommendation
        : allMatches.length > 0
          ? rClient.recommendation
          : '',
    } as const;
  }, [dossier, state.dossiers, clientName, insuredParty, adverseParties]);

  if (!isOpen || !dossier) return null;

  const partners = state.lawyers.filter((l) => l.role === 'associe' || l.role === 'honoraire');
  const collabs = state.lawyers.filter((l) => l.role === 'collaborateur');
  const coInsurerSum = coInsurers.reduce((sum, c) => sum + (Number(c.percentage) || 0), 0);
  const parsedStake = parseFloat(stakeHT) || 0;
  const stakeChanged = parsedStake !== dossier.stakeHT;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !clientName.trim()) return;

    const cleanCoInsurers = coInsurers
      .filter((c) => c.insurerName.trim())
      .map((c) => ({
        ...c,
        insurerName: c.insurerName.trim(),
        claimReference: c.claimReference?.trim() || undefined,
        billingAddress: c.billingAddress.trim() || clientAddress.trim(),
        percentage: Math.max(0, Math.min(100, Number(c.percentage) || 0)),
      }));

    const cleanAdverse = adverseParties
      .filter((a) => a.name.trim())
      .map((a) => ({
        ...a,
        name: a.name.trim(),
        roleLabel: a.roleLabel.trim() || 'Partie adverse',
        insurerName: a.insurerName?.trim() || undefined,
        counselName: a.counselName?.trim() || undefined,
        counselFirm: a.counselFirm?.trim() || undefined,
        counselBarreau: a.counselBarreau?.trim() || undefined,
      }));

    const cleanExperts = experts
      .filter((ex) => ex.name.trim())
      .map((ex) => ({
        ...ex,
        name: ex.name.trim(),
        firm: ex.firm.trim(),
        specialty: ex.specialty.trim(),
      }));

    const overrideNum = hourlyRateOverride.trim() ? parseFloat(hourlyRateOverride) : undefined;

    updateDossier(
      dossier.id,
      {
        title: title.trim(),
        practiceArea,
        office,
        status,
        leadPartnerId,
        collaboratorId,
        jurisdiction: jurisdiction.trim(),
        rgNumber: rgNumber.trim() || undefined,
        proceduralStage: proceduralStage.trim(),
        incidentDate: incidentDate.trim() || undefined,
        summary: summary.trim(),
        clientName: clientName.trim(),
        clientReference: clientReference.trim() || undefined,
        clientAddress: clientAddress.trim(),
        insuredParty: insuredParty.trim() || undefined,
        feeArrangement,
        hourlyRateOverride:
          overrideNum !== undefined && !Number.isNaN(overrideNum) && overrideNum > 0
            ? overrideNum
            : undefined,
        billingThresholdHT: Math.max(0, parseFloat(billingThresholdHT) || 0),
        stakeHT: parsedStake,
        coInsurers: cleanCoInsurers,
        adverseParties: cleanAdverse,
        experts: cleanExperts,
      },
      stakeNote
    );
    onClose();
  };

  const tabs: Array<{ id: EditDossierTab; label: string }> = [
    { id: 'general', label: 'Général & Procédure' },
    { id: 'client_finance', label: 'Client, Honoraires & Co-assurance' },
    { id: 'adverse', label: `Parties adverses (${adverseParties.length})` },
    { id: 'experts', label: `Experts (${experts.length})` },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02085A]/45 p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-label={`Modifier le dossier ${dossier.code}`}
        className="w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="flex items-center justify-between bg-[#02085A] px-6 py-4 text-white">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#E5C98B] font-mono">
              <span>{dossier.code}</span>
              <span aria-hidden="true">·</span>
              <span>Modification de la fiche dossier</span>
            </div>
            <h3 className="mt-0.5 font-serif text-xl font-semibold">
              Modifier les informations du dossier
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fenêtre de modification"
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50 px-6 py-2">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                  isActive
                    ? 'bg-white text-[#02085A] shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-[#02085A]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
          {/* Alerte RIN si conflit détecté sur un autre dossier */}
          {conflictReport && conflictReport.level !== 'aucun' && (
            <div
              className={`rounded-xl border p-3.5 text-xs ${
                conflictReport.level === 'conflit_avere'
                  ? 'border-rose-300 bg-rose-50 text-rose-900'
                  : 'border-amber-300 bg-amber-50 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {conflictReport.level === 'conflit_avere' ? (
                  <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                )}
                <span>
                  Contrôle RIN :{' '}
                  {conflictReport.level === 'conflit_avere'
                    ? 'CONFLIT AVÉRÉ SUR UN AUTRE DOSSIER'
                    : 'Point de vigilance déontologique'}
                </span>
              </div>
              <p className="mt-1">{conflictReport.recommendation}</p>
            </div>
          )}

          {/* TAB 1: GÉNÉRAL & PROCÉDURE */}
          {activeTab === 'general' && (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="edit-dossier-title"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Intitulé du litige / sinistre *
                </label>
                <input
                  id="edit-dossier-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-slate-900 focus:border-[#02085A] focus:outline-none"
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="edit-dossier-office"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Bureau pilote
                  </label>
                  <select
                    id="edit-dossier-office"
                    value={office}
                    onChange={(e) => setOffice(e.target.value as OfficeId)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
                  >
                    {Object.entries(OFFICE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="edit-dossier-status"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Statut du dossier
                  </label>
                  <select
                    id="edit-dossier-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as DossierStatus)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
                  >
                    {Object.entries(DOSSIER_STATUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="edit-dossier-incident-date"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Date du sinistre / faits
                  </label>
                  <input
                    id="edit-dossier-incident-date"
                    type="date"
                    value={incidentDate}
                    onChange={(e) => setIncidentDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-dossier-practice"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Pôle métier DBM
                  </label>
                  <select
                    id="edit-dossier-practice"
                    value={practiceArea}
                    onChange={(e) => setPracticeArea(e.target.value as PracticeArea)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
                  >
                    {Object.entries(PRACTICE_AREA_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="edit-dossier-rg"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Numéro de RG
                  </label>
                  <input
                    id="edit-dossier-rg"
                    type="text"
                    value={rgNumber}
                    onChange={(e) => setRgNumber(e.target.value)}
                    placeholder="Ex: RG 2026/04819"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-dossier-jurisdiction"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Juridiction saisie
                  </label>
                  <input
                    id="edit-dossier-jurisdiction"
                    type="text"
                    value={jurisdiction}
                    onChange={(e) => setJurisdiction(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-dossier-stage"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Stade procédural actuel
                  </label>
                  <input
                    id="edit-dossier-stage"
                    type="text"
                    value={proceduralStage}
                    onChange={(e) => setProceduralStage(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-dossier-lead"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Associé responsable
                  </label>
                  <select
                    id="edit-dossier-lead"
                    value={leadPartnerId}
                    onChange={(e) => setLeadPartnerId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
                  >
                    {partners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.hourlyRateHT} €/h)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="edit-dossier-collab"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Collaborateur en binôme
                  </label>
                  <select
                    id="edit-dossier-collab"
                    value={collaboratorId}
                    onChange={(e) => setCollaboratorId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
                  >
                    {collabs.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.hourlyRateHT} €/h)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-dossier-summary"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Exposé des faits & stratégie DBM
                </label>
                <textarea
                  id="edit-dossier-summary"
                  rows={4}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 leading-relaxed"
                />
              </div>
            </div>
          )}

          {/* TAB 2: CLIENT, HONORAIRES & CO-ASSURANCE */}
          {activeTab === 'client_finance' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-dossier-client"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Client / Compagnie apéritrice *
                  </label>
                  <input
                    id="edit-dossier-client"
                    type="text"
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                    required
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-dossier-client-ref"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Référence sinistre / client
                  </label>
                  <input
                    id="edit-dossier-client-ref"
                    type="text"
                    value={clientReference}
                    onChange={(e) => setClientReference(e.target.value)}
                    placeholder="Ex: AXL-FER-2026-88412"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="edit-dossier-insured"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Assuré (si client assureur)
                  </label>
                  <input
                    id="edit-dossier-insured"
                    type="text"
                    value={insuredParty}
                    onChange={(e) => setInsuredParty(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-dossier-address"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Adresse de facturation
                  </label>
                  <input
                    id="edit-dossier-address"
                    type="text"
                    value={clientAddress}
                    onChange={(e) => setClientAddress(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4 space-y-3">
                <h4 className="text-xs font-bold text-[#02085A]">
                  Convention d’honoraires & Enjeu financier
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="edit-dossier-fee"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Mode de facturation
                    </label>
                    <select
                      id="edit-dossier-fee"
                      value={feeArrangement}
                      onChange={(e) => setFeeArrangement(e.target.value as FeeArrangementType)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 bg-white"
                    >
                      {Object.entries(FEE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="edit-dossier-rate"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Taux horaire dérogatoire (€ HT/h, optionnel)
                    </label>
                    <input
                      id="edit-dossier-rate"
                      type="number"
                      min="0"
                      step="10"
                      value={hourlyRateOverride}
                      onChange={(e) => setHourlyRateOverride(e.target.value)}
                      placeholder="Laisser vide = taux standard avocat"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="edit-dossier-threshold"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Seuil d’alerte facturation (€ HT)
                    </label>
                    <input
                      id="edit-dossier-threshold"
                      type="number"
                      min="0"
                      step="100"
                      value={billingThresholdHT}
                      onChange={(e) => setBillingThresholdHT(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-dossier-stake"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Enjeu financier estimé (€ HT)
                    </label>
                    <input
                      id="edit-dossier-stake"
                      type="number"
                      min="0"
                      step="1000"
                      value={stakeHT}
                      onChange={(e) => setStakeHT(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono tabular-nums"
                    />
                  </div>
                </div>

                {stakeChanged && (
                  <div>
                    <label
                      htmlFor="edit-dossier-stake-note"
                      className="block text-xs font-semibold text-amber-800 mb-1"
                    >
                      Motif de réévaluation de l’enjeu (enregistré dans l’historique)
                    </label>
                    <input
                      id="edit-dossier-stake-note"
                      type="text"
                      value={stakeNote}
                      onChange={(e) => setStakeNote(e.target.value)}
                      placeholder="Ex: Actualisation après dépôt du pré-rapport d’expertise"
                      className="w-full rounded-xl border border-amber-300 bg-amber-50/50 px-3 py-2 text-xs"
                    />
                  </div>
                )}
              </div>

              {/* Co-assureurs */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-[#02085A]">
                      Pool Co-Assurance (ventilation automatique des factures)
                    </h4>
                    {coInsurers.length > 0 && (
                      <p
                        className={`text-[11px] font-mono tabular-nums ${
                          coInsurerSum === 100 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        Total quotes-parts : {coInsurerSum}%{' '}
                        {coInsurerSum === 100 ? '— Équilibré' : '— Doit totaliser 100%'}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCoInsurers((prev) => [
                        ...prev,
                        {
                          id: `co_${Date.now()}`,
                          insurerName: '',
                          claimReference: '',
                          percentage: prev.length === 0 ? 100 : Math.max(0, 100 - coInsurerSum),
                          isLeader: prev.length === 0,
                          billingAddress: clientAddress,
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#02085A] hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" /> Ajouter un assureur
                  </button>
                </div>

                {coInsurers.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Aucun partage de co-assurance configuré (facturation à 100% au client principal).
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {coInsurers.map((co, idx) => (
                      <div
                        key={co.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <input
                            type="text"
                            value={co.insurerName}
                            onChange={(e) =>
                              setCoInsurers((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, insurerName: e.target.value } : item
                                )
                              )
                            }
                            placeholder="Nom de la compagnie"
                            className="sm:col-span-5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            value={co.claimReference || ''}
                            onChange={(e) =>
                              setCoInsurers((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, claimReference: e.target.value } : item
                                )
                              )
                            }
                            placeholder="Réf. sinistre"
                            className="sm:col-span-3 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono"
                          />
                          <div className="sm:col-span-2 flex items-center gap-1">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              value={co.percentage}
                              onChange={(e) =>
                                setCoInsurers((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? { ...item, percentage: parseFloat(e.target.value) || 0 }
                                      : item
                                  )
                                )
                              }
                              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-mono tabular-nums text-right"
                            />
                            <span className="text-xs text-slate-500">%</span>
                          </div>
                          <div className="sm:col-span-2 flex items-center justify-end gap-2">
                            <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={co.isLeader}
                                onChange={(e) =>
                                  setCoInsurers((prev) =>
                                    prev.map((item, i) =>
                                      i === idx ? { ...item, isLeader: e.target.checked } : item
                                    )
                                  )
                                }
                              />
                              Apériteur
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setCoInsurers((prev) => prev.filter((_, i) => i !== idx))
                              }
                              aria-label="Supprimer ce co-assureur"
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <input
                          type="text"
                          value={co.billingAddress}
                          onChange={(e) =>
                            setCoInsurers((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, billingAddress: e.target.value } : item
                              )
                            )
                          }
                          placeholder="Adresse de facturation de cette compagnie"
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: PARTIES ADVERSES */}
          {activeTab === 'adverse' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-600">
                  Parties adverses, appelés en garantie, assureurs tiers et confrères adverses.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setAdverseParties((prev) => [
                      ...prev,
                      {
                        id: `adv_${Date.now()}`,
                        name: '',
                        roleLabel: 'Partie adverse',
                        insurerName: '',
                        counselName: '',
                        counselFirm: '',
                        counselBarreau: '',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#02085A] hover:bg-slate-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" /> Ajouter une partie adverse
                </button>
              </div>

              {adverseParties.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  Aucune partie adverse renseignée. Cliquez sur « Ajouter une partie adverse ».
                </p>
              ) : (
                adverseParties.map((adv, idx) => (
                  <div
                    key={adv.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#02085A]">
                        Partie adverse #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setAdverseParties((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Supprimer cette partie adverse"
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Supprimer
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={adv.name}
                        onChange={(e) =>
                          setAdverseParties((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, name: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Nom de la société ou personne *"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={adv.roleLabel}
                        onChange={(e) =>
                          setAdverseParties((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, roleLabel: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Qualité (ex: Demandeur, Appelé en garantie...)"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={adv.insurerName || ''}
                        onChange={(e) =>
                          setAdverseParties((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, insurerName: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Assureur adverse (optionnel)"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={adv.counselName || ''}
                        onChange={(e) =>
                          setAdverseParties((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, counselName: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Avocat adverse (ex: Me Claire Aubert)"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={adv.counselFirm || ''}
                        onChange={(e) =>
                          setAdverseParties((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, counselFirm: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Cabinet adverse"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={adv.counselBarreau || ''}
                        onChange={(e) =>
                          setAdverseParties((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, counselBarreau: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Barreau (ex: Paris, Lyon)"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 4: EXPERTS & SAPITEURS */}
          {activeTab === 'experts' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-600">
                  Experts judiciaires, experts amiables et sapiteurs techniques désignés.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setExperts((prev) => [
                      ...prev,
                      {
                        id: `exp_${Date.now()}`,
                        name: '',
                        firm: '',
                        specialty: '',
                        kind: 'judiciaire',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#02085A] hover:bg-slate-50 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" /> Ajouter un expert
                </button>
              </div>

              {experts.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
                  Aucun expert désigné sur ce dossier. Cliquez sur « Ajouter un expert ».
                </p>
              ) : (
                experts.map((ex, idx) => (
                  <div
                    key={ex.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#02085A]">
                        Expert #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExperts((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Supprimer cet expert"
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Supprimer
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={ex.name}
                        onChange={(e) =>
                          setExperts((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, name: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Nom de l’expert *"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <select
                        value={ex.kind}
                        onChange={(e) =>
                          setExperts((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, kind: e.target.value as TechnicalExpert['kind'] }
                                : item
                            )
                          )
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="judiciaire">Expert judiciaire</option>
                        <option value="amiable">Expert amiable</option>
                        <option value="sapiteur">Sapiteur technique</option>
                      </select>
                      <input
                        type="text"
                        value={ex.firm}
                        onChange={(e) =>
                          setExperts((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, firm: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Cabinet / Cour d’appel"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={ex.specialty}
                        onChange={(e) =>
                          setExperts((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, specialty: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Spécialité (ex: Génie ferroviaire)"
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Footer actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
            <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Modifications enregistrées immédiatement sur la fiche et synchronisées.
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#02085A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#015292] whitespace-nowrap transition"
              >
                <Save className="h-3.5 w-3.5" /> Enregistrer les modifications
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
