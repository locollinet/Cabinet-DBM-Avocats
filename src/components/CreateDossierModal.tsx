import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import { useCabinet } from '../app/store';
import { checkConflictOfInterest } from '../domain/legalRules';
import {
  OFFICE_LABELS,
  PRACTICE_AREA_LABELS,
  type OfficeId,
  type PracticeArea,
} from '../domain/types';

export const CreateDossierModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
}> = ({ isOpen, onClose }) => {
  const { state, createDossier, openDossier } = useCabinet();

  const [title, setTitle] = useState('');
  const [practiceArea, setPracticeArea] = useState<PracticeArea>('transport_ferroviaire_routier');
  const [office, setOffice] = useState<OfficeId>('paris');
  const [leadPartnerId, setLeadPartnerId] = useState('law_boyer');
  const [collaboratorId, setCollaboratorId] = useState('law_magnier');
  const [clientName, setClientName] = useState('');
  const [insuredParty, setInsuredParty] = useState('');
  const [adverseName, setAdverseName] = useState('');
  const [jurisdiction, setJurisdiction] = useState('Tribunal des Activités Économiques de Paris');
  const [stakeHT, setStakeHT] = useState('450000');
  const [summary, setSummary] = useState('');

  // Contrôle déontologique RIN en temps réel pendant la saisie !
  const conflictReport = useMemo(() => {
    const terms = [clientName, insuredParty].filter((t) => t.trim().length >= 3);
    const adverseTerms = [adverseName].filter((t) => t.trim().length >= 3);
    const rClient = checkConflictOfInterest(terms, state.dossiers, 'client');
    const rAdverse = checkConflictOfInterest(adverseTerms, state.dossiers, 'adverse');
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
          : 'Aucun conflit d’intérêts détecté dans les 3 bureaux DBM.',
    } as const;
  }, [clientName, insuredParty, adverseName, state.dossiers]);

  if (!isOpen) return null;

  const partners = state.lawyers.filter((l) => l.role === 'associe');
  const collabs = state.lawyers.filter((l) => l.role === 'collaborateur');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !clientName.trim()) return;
    const created = createDossier({
      title: title.trim(),
      practiceArea,
      office,
      status: 'instruction',
      leadPartnerId,
      collaboratorId,
      clientName: clientName.trim(),
      clientAddress: 'Adresse à compléter',
      insuredParty: insuredParty.trim() || undefined,
      coInsurers: [],
      adverseParties: adverseName.trim()
        ? [{ id: `adv_${Date.now()}`, name: adverseName.trim(), roleLabel: 'Partie adverse' }]
        : [],
      experts: [],
      jurisdiction: jurisdiction.trim(),
      proceduralStage: 'Ouverture & analyse pièces initiales',
      feeArrangement: 'temps_passe',
      billingThresholdHT: 3500,
      stakeHT: parseFloat(stakeHT) || 0,
      summary: summary.trim() || 'Nouveau dossier ouvert au cabinet.',
      isPinned: true,
    });
    openDossier(created.id);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02085A]/45 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between bg-[#02085A] px-6 py-4 text-white">
          <div>
            <h3 className="font-serif text-xl font-semibold">Ouverture de Dossier & Contrôle RIN</h3>
            <p className="text-xs text-slate-300">
              Vérification automatique de conflit d’intérêts sur Paris, La Rochelle & Marseille
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-4 text-sm">
          {/* Live RIN Conflict Banner */}
          {(clientName.trim().length >= 3 ||
            insuredParty.trim().length >= 3 ||
            adverseName.trim().length >= 3) && (
            <div
              className={`rounded-xl border p-3.5 text-xs ${
                conflictReport.level === 'conflit_avere'
                  ? 'border-rose-300 bg-rose-50 text-rose-900'
                  : conflictReport.level === 'vigilance'
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-900'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {conflictReport.level === 'conflit_avere' ? (
                  <ShieldAlert className="h-4 w-4 text-rose-600" />
                ) : conflictReport.level === 'vigilance' ? (
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                )}
                <span>
                  Contrôle déontologique RIN :{' '}
                  {conflictReport.level === 'conflit_avere'
                    ? 'CONFLIT AVÉRÉ DÉTECTÉ'
                    : conflictReport.level === 'vigilance'
                      ? 'POINT DE VIGILANCE'
                      : 'VOIE LIBRE'}
                </span>
              </div>
              <p className="mt-1">{conflictReport.recommendation}</p>
              {conflictReport.matches.length > 0 && (
                <ul className="mt-2 space-y-1 border-t border-current/15 pt-1.5">
                  {conflictReport.matches.slice(0, 4).map((m, idx) => (
                    <li key={idx}>
                      • <strong>{m.dossierCode}</strong> — {m.matchedEntity} ({m.roleInDossier})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Intitulé du litige / sinistre *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Collision passage à niveau — Ligne Bordeaux-Saintes"
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Pôle DBM</label>
              <select
                value={practiceArea}
                onChange={(e) => setPracticeArea(e.target.value as PracticeArea)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              >
                {Object.entries(PRACTICE_AREA_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Bureau pilote
              </label>
              <select
                value={office}
                onChange={(e) => setOffice(e.target.value as OfficeId)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              >
                {Object.entries(OFFICE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Associé responsable
              </label>
              <select
                value={leadPartnerId}
                onChange={(e) => setLeadPartnerId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              >
                {partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.hourlyRateHT} €/h)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Collaborateur en binôme
              </label>
              <select
                value={collaboratorId}
                onChange={(e) => setCollaboratorId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              >
                {collabs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.hourlyRateHT} €/h)
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Client / Compagnie *
              </label>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Ex: AXA XL, SMABTP..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Assuré</label>
              <input
                type="text"
                value={insuredParty}
                onChange={(e) => setInsuredParty(e.target.value)}
                placeholder="Ex: FretRail Europe"
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Partie adverse (test RIN)
              </label>
              <input
                type="text"
                value={adverseName}
                onChange={(e) => setAdverseName(e.target.value)}
                placeholder="Ex: SNCF Réseau..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Juridiction</label>
              <input
                type="text"
                value={jurisdiction}
                onChange={(e) => setJurisdiction(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                Enjeu financier estimé (€ HT)
              </label>
              <input
                type="number"
                value={stakeHT}
                onChange={(e) => setStakeHT(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Note de cadrage
            </label>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Faits essentiels, stratégie et garanties en jeu..."
              className="w-full rounded-xl border border-slate-200 px-3 py-2"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#02085A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#015292]"
            >
              Ouvrir le dossier
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
