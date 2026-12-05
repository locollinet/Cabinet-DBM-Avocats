import React from 'react';
import { ArrowRight, Compass, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useCabinet } from '../app/store';

export const DemoGuideModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onOpenCopilot: () => void;
  onOpenCreateDossier: () => void;
}> = ({ isOpen, onClose, onOpenCopilot, onOpenCreateDossier }) => {
  const { openDossier, setActiveTab } = useCabinet();

  if (!isOpen) return null;

  const steps = [
    {
      num: '01',
      title: 'Pilotage Multi-Bureaux & Pointage Flash',
      desc: 'Filtrez Paris, La Rochelle et Marseille, lancez le chronomètre temps réel ou pointez +30m / +1h en un clic depuis les dossiers épinglés.',
      actionLabel: 'Voir le Cockpit',
      onClick: () => {
        setActiveTab('cockpit');
        onClose();
      },
    },
    {
      num: '02',
      title: 'Dossier Ferroviaire DBM-26-001 (6 Volets + Bordereau Word)',
      desc: 'Co-assurance AXA XL 60% / Allianz 40%, parties adverses, sapiteur VP Expertise, suivi RPVA et génération instantanée du Bordereau de pièces .docx.',
      actionLabel: 'Ouvrir DBM-26-001',
      onClick: () => {
        openDossier('dos_001', 'pieces');
        onClose();
      },
    },
    {
      num: '03',
      title: 'Facturation Co-Assurance & Débours Exonérés TVA',
      desc: 'Ventilez une note d’honoraires au centime entre apériteur et co-assureur, séparez les débours à 0% TVA (art. 267 CGI) et téléchargez le Word.',
      actionLabel: 'Atelier Facturation',
      onClick: () => {
        setActiveTab('billing');
        onClose();
      },
    },
    {
      num: '04',
      title: 'Contrôle Conflit d’Intérêts RIN & Prescriptions L.133-6',
      desc: 'Testez la détection instantanée de conflit d’intérêts (tapez « SNCF Réseau » en client) et le calculateur de prescription transport / CPC art. 642.',
      actionLabel: 'Tester Contrôle RIN',
      onClick: () => {
        onClose();
        onOpenCreateDossier();
      },
    },
    {
      num: '05',
      title: 'DBM Copilot IA (Dictée Multi-Dossiers & Notes Assureur)',
      desc: 'Dictez plusieurs diligences d’un coup (« Pointe 2h dire sur DBM-26-001 et 1h30 assignation sur DBM-26-004 ») ou générez une note de provisionnement Word.',
      actionLabel: 'Ouvrir DBM Copilot',
      onClick: () => {
        onClose();
        onOpenCopilot();
      },
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02085A]/45 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between bg-[#02085A] px-6 py-5 text-white">
          <div className="flex items-center gap-3">
            <Compass className="h-6 w-6 text-[#E5C98B]" />
            <div>
              <h3 className="font-serif text-xl font-semibold">
                Parcours de Démonstration — Me Étienne Boyer
              </h3>
              <p className="text-xs text-slate-300">
                5 scénarios clés conçus pour l’activité du Cabinet DBM Avocats
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-3 max-h-[75vh] overflow-y-auto">
          {steps.map((s) => (
            <div
              key={s.num}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 p-4 hover:border-[#02085A]/40 transition bg-[#F7F8FB]/60"
            >
              <div className="flex items-start gap-3">
                <span className="font-mono text-xs font-bold text-[#B5945B] bg-[#02085A] px-2 py-1 rounded-md">
                  {s.num}
                </span>
                <div>
                  <h4 className="text-sm font-semibold text-[#02085A]">{s.title}</h4>
                  <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">{s.desc}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={s.onClick}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#02085A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#015292] transition"
              >
                <span>{s.actionLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}

          <div className="flex items-center justify-between rounded-xl bg-blue-50/70 border border-blue-200/70 px-4 py-3 text-xs text-[#02085A]">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#015292]" />
              Données de démonstration réalistes modifiables en direct (réinitialisables à tout moment).
            </span>
            <Sparkles className="h-4 w-4 text-[#B5945B]" />
          </div>
        </div>
      </div>
    </div>
  );
};
