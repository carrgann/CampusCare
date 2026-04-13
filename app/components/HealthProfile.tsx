'use client';

import React, { useState } from 'react';

// ─────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────

export type FamilyHistory = {
  heart_disease: boolean;
  diabetes: boolean;
  hypertension: boolean;
  stroke: boolean;
  cancer: boolean;
  mental_illness: boolean;
  autoimmune: boolean;
  asthma_or_allergies: boolean;
  custom: string[];
};

export type Vitals = {
  age: string;
  sex: 'male' | 'female' | 'other' | '';
  sex_custom: string;
  height_in: string;
  weight_lbs: string;
};

export type CampusLoad = {
  credit_hours: string;
  stem_credit_hours: string;
  work_hours_per_week: string;
  extracurricular_hours_per_week: string;
  living_situation: 'dorm' | 'greek_house' | 'off_campus' | 'with_family' | '';
};

export type ClinicalHistory = {
  chronic_conditions: string[];
  custom_conditions: string[];
  current_medications: string;
  allergies: string[];
  custom_allergies: string[];
  recent_vaccines: string[];
  custom_vaccines: string[];
  vaccine_dates: Record<string, string>; // vaccine name → date received
};

export type SubstanceFrequency = 'never' | 'rarely' | 'monthly' | 'weekly' | 'daily' | '';

export type SubstanceUse = {
  alcohol_frequency: SubstanceFrequency;
  alcohol_amount: string;     // e.g. "2–3 drinks"
  alcohol_last_use: string;   // e.g. "last weekend"
  marijuana_frequency: SubstanceFrequency;
  marijuana_last_use: string;
  tobacco_frequency: SubstanceFrequency;
  tobacco_last_use: string;
  other_substances: string[];
  custom_substances: string[];
};

export type SexualHealth = {
  sexually_active: 'yes' | 'no' | 'prefer_not_to_say' | '';
  last_sti_test: string;
  contraception: string[];
  custom_contraception: string[];
  sti_history: string[];
  custom_sti_history: string[];
  sexuality: string[];
  sexuality_custom: string;   // filled when 'Other / not listed' is selected
  on_prep: boolean | null;
};

export type HealthProfile = {
  vitals: Vitals;
  campus_load: CampusLoad;
  clinical_history: ClinicalHistory;
  family_history: FamilyHistory;
  substance_use: SubstanceUse;
  sexual_health: SexualHealth;
};

export const DEFAULT_HEALTH_PROFILE: HealthProfile = {
  vitals: { age: '', sex: '', sex_custom: '', height_in: '', weight_lbs: '' },
  campus_load: {
    credit_hours: '',
    stem_credit_hours: '',
    work_hours_per_week: '',
    extracurricular_hours_per_week: '',
    living_situation: '',
  },
  clinical_history: {
    chronic_conditions: [],
    custom_conditions: [],
    current_medications: '',
    allergies: [],
    custom_allergies: [],
    recent_vaccines: [],
    custom_vaccines: [],
    vaccine_dates: {},
  },
  family_history: {
    heart_disease: false,
    diabetes: false,
    hypertension: false,
    stroke: false,
    cancer: false,
    mental_illness: false,
    autoimmune: false,
    asthma_or_allergies: false,
    custom: [],
  },
  substance_use: {
    alcohol_frequency: '',
    alcohol_amount: '',
    alcohol_last_use: '',
    marijuana_frequency: '',
    marijuana_last_use: '',
    tobacco_frequency: '',
    tobacco_last_use: '',
    other_substances: [],
    custom_substances: [],
  },
  sexual_health: {
    sexually_active: '',
    last_sti_test: '',
    contraception: [],
    custom_contraception: [],
    sti_history: [],
    custom_sti_history: [],
    sexuality: [],
    sexuality_custom: '',
    on_prep: null,
  },
};

// ─────────────────────────────────────────────
// SUGGESTION DATASETS
// ─────────────────────────────────────────────

const CONDITION_SUGGESTIONS = [
  'Asthma', 'ADHD', 'Anxiety', 'Depression', 'Diabetes (Type 1)',
  'Diabetes (Type 2)', 'Eczema', 'Epilepsy', 'GERD / Acid reflux',
  'Hypertension', 'Hypothyroidism', 'IBS', 'Lupus', 'Migraine',
  'PCOS', 'Sickle cell trait', 'Sleep apnea',
];

const ALLERGY_SUGGESTIONS = [
  'Penicillin', 'Amoxicillin', 'Sulfa drugs', 'NSAIDs / Ibuprofen',
  'Aspirin', 'Latex', 'Peanuts', 'Tree nuts', 'Shellfish', 'Fish',
  'Milk / Dairy', 'Eggs', 'Wheat / Gluten', 'Soy', 'Bee stings',
  'Dust mites', 'Mold', 'Pet dander', 'Pollen',
];

const VACCINE_SUGGESTIONS = [
  'Flu (this season)', 'COVID-19 (up to date)', 'Meningococcal (MenACWY)',
  'Meningococcal B (MenB)', 'HPV series complete', 'Tdap / Tetanus booster',
  'Hepatitis B series', 'MMR (measles, mumps, rubella)', 'Varicella (chickenpox)',
  'Pneumococcal', 'Hepatitis A',
];

const OTHER_SUBSTANCE_SUGGESTIONS = [
  'Cocaine / crack', 'MDMA / Ecstasy', 'Opioids (heroin, fentanyl)',
  'Stimulants (non-prescribed)', 'Prescription opioids (non-prescribed)',
  'Benzodiazepines (non-prescribed)', 'Hallucinogens (LSD, mushrooms)',
  'Ketamine', 'Steroids / performance-enhancing',
];

const CONTRACEPTION_SUGGESTIONS = [
  'Male condoms', 'Female condoms', 'Oral contraceptives (pill)',
  'Hormonal IUD', 'Copper IUD (non-hormonal)', 'Implant (Nexplanon)',
  'Patch', 'Vaginal ring (NuvaRing)', 'Shot (Depo-Provera)',
  'Emergency contraception (Plan B)', 'Abstinence',
];

const STI_HISTORY_SUGGESTIONS = [
  'Chlamydia', 'Gonorrhea', 'HPV', 'Herpes (HSV-1)', 'Herpes (HSV-2)',
  'Syphilis', 'HIV', 'Hepatitis B', 'Hepatitis C', 'Trichomoniasis',
];

const SEXUALITY_PRESETS = [
  'Heterosexual / straight', 'Gay / lesbian', 'Bisexual',
  'Pansexual', 'Asexual', 'Questioning',
];

// ─────────────────────────────────────────────
// SERIALIZER (mirrors schemas.py)
// ─────────────────────────────────────────────

export function serializeProfileForPrompt(profile: HealthProfile): string {
  const parts: string[] = [];

  // ── Vitals ──
  const v = profile.vitals;
  if (v.age) parts.push(`Age: ${v.age}`);
  if (v.sex) {
    const sexLabel = v.sex === 'other' && v.sex_custom ? v.sex_custom : v.sex;
    parts.push(`Sex: ${sexLabel}`);
  }
  if (v.height_in && v.weight_lbs) {
    const bmi = ((703 * parseFloat(v.weight_lbs)) / (parseFloat(v.height_in) ** 2)).toFixed(1);
    parts.push(`BMI: ${bmi}`);
  }

  // ── Campus load ──
  const c = profile.campus_load;
  if (c.credit_hours) parts.push(`Credits: ${c.credit_hours}`);
  if (c.stem_credit_hours) parts.push(`STEM credits: ${c.stem_credit_hours}`);
  if (c.work_hours_per_week) parts.push(`Work hrs/wk: ${c.work_hours_per_week}`);
  if (c.extracurricular_hours_per_week) parts.push(`Extracurricular hrs/wk: ${c.extracurricular_hours_per_week}`);
  if (c.living_situation) parts.push(`Living: ${c.living_situation}`);

  // ── Clinical history ──
  const h = profile.clinical_history;
  const allConditions = [...h.chronic_conditions, ...h.custom_conditions].filter(Boolean);
  if (allConditions.length) parts.push(`Conditions: ${allConditions.join(', ')}`);
  if (h.current_medications.trim()) parts.push(`Meds: ${h.current_medications.trim()}`);
  const allAllergies = [...h.allergies, ...h.custom_allergies].filter(Boolean);
  if (allAllergies.length) parts.push(`Allergies: ${allAllergies.join(', ')}`);
  // Vaccines — include date if recorded
  const allVaccines = [...h.recent_vaccines, ...h.custom_vaccines].filter(Boolean);
  if (allVaccines.length) {
    const vaccineParts = allVaccines.map((v) => {
      const date = h.vaccine_dates[v];
      return date ? `${v} (${date})` : v;
    });
    parts.push(`Vaccines: ${vaccineParts.join(', ')}`);
  }

  // ── Family history ──
  const famFlags = (
    Object.keys(profile.family_history).filter(
      (k) => k !== 'custom' && profile.family_history[k as keyof FamilyHistory] === true
    ) as string[]
  ).map((k) => k.replace(/_/g, ' '));
  const allFam = [...famFlags, ...profile.family_history.custom].filter(Boolean);
  if (allFam.length) parts.push(`Family Hx: ${allFam.join(', ')}`);

  // ── Substance use ──
  const su = profile.substance_use;
  const subParts: string[] = [];
  if (su.alcohol_frequency === 'never') {
    subParts.push('Alcohol: never');
  } else if (su.alcohol_frequency) {
    let alc = `Alcohol: ${su.alcohol_frequency}`;
    if (su.alcohol_amount) alc += ` (${su.alcohol_amount}/occasion)`;
    if (su.alcohol_last_use) alc += `, last: ${su.alcohol_last_use}`;
    subParts.push(alc);
  }
  if (su.marijuana_frequency === 'never') {
    subParts.push('Marijuana: never');
  } else if (su.marijuana_frequency) {
    let mj = `Marijuana: ${su.marijuana_frequency}`;
    if (su.marijuana_last_use) mj += `, last: ${su.marijuana_last_use}`;
    subParts.push(mj);
  }
  if (su.tobacco_frequency === 'never') {
    subParts.push('Tobacco/vaping: never');
  } else if (su.tobacco_frequency) {
    let tb = `Tobacco/vaping: ${su.tobacco_frequency}`;
    if (su.tobacco_last_use) tb += `, last: ${su.tobacco_last_use}`;
    subParts.push(tb);
  }
  const allOtherSub = [...su.other_substances, ...su.custom_substances].filter(Boolean);
  if (allOtherSub.length) subParts.push(`Other: ${allOtherSub.join(', ')}`);
  if (subParts.length) parts.push(`Substance use — ${subParts.join('; ')}`);

  // ── Sexual health ──
  const sh = profile.sexual_health;
  const shParts: string[] = [];
  if (sh.sexually_active === 'yes') shParts.push('Sexually active');
  else if (sh.sexually_active === 'no') shParts.push('Not sexually active');
  if (sh.last_sti_test) shParts.push(`Last STI test: ${sh.last_sti_test}`);
  const allContraception = [...sh.contraception, ...sh.custom_contraception].filter(Boolean);
  if (allContraception.length) shParts.push(`Contraception: ${allContraception.join(', ')}`);
  const allStiHx = [...sh.sti_history, ...sh.custom_sti_history].filter(Boolean);
  if (allStiHx.length) shParts.push(`STI history: ${allStiHx.join(', ')}`);
  const sexualityDisplay = sh.sexuality
    .map((s) => (s === 'Other / not listed' && sh.sexuality_custom ? sh.sexuality_custom : s))
    .filter(Boolean);
  if (sexualityDisplay.length) shParts.push(`Sexuality: ${sexualityDisplay.join(', ')}`);
  if (sh.on_prep) shParts.push('On PrEP');
  if (shParts.length) parts.push(`Sexual health — ${shParts.join('; ')}`);

  return parts.join(' | ');
}

// ─────────────────────────────────────────────
// STRESS PREVIEW (UI only — LLM does real inference)
// ─────────────────────────────────────────────

function computeStressPreview(load: CampusLoad): { score: number; label: string; color: string } {
  const credits = parseInt(load.credit_hours) || 0;
  const work = parseInt(load.work_hours_per_week) || 0;
  const stem = parseInt(load.stem_credit_hours) || 0;
  const extra = parseInt(load.extracurricular_hours_per_week) || 0;
  if (!credits && !work && !stem && !extra) return { score: 0, label: '', color: '' };

  let score = 0;
  score += Math.min(credits / 18, 1) * 30;
  score += Math.min(work / 20, 1) * 25;
  score += credits > 0 ? Math.min(stem / credits, 1) * 20 : 0;
  score += Math.min(extra / 15, 1) * 15;
  if (load.living_situation === 'dorm' || load.living_situation === 'greek_house') score += 10;
  score = Math.min(Math.round(score), 100);

  if (score < 35) return { score, label: 'Low load', color: '#1D9E75' };
  if (score < 65) return { score, label: 'Moderate load', color: '#BA7517' };
  return { score, label: 'High load', color: '#E24B4A' };
}

// ─────────────────────────────────────────────
// VAULT WRAPPER
// ─────────────────────────────────────────────

function Vault({
  icon, iconBg, iconColor, title, badge, defaultOpen = false, children,
}: {
  icon: string; iconBg: string; iconColor: string;
  title: string; badge: string; defaultOpen?: boolean; children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-gray-100">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md flex items-center justify-center text-xs"
            style={{ background: iconBg, color: iconColor }}>
            {icon}
          </div>
          <span className="text-sm font-medium text-gray-800">{title}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-400 bg-gray-100 rounded-full px-2 py-0.5">{badge}</span>
          <span
            className="text-xs text-gray-300 transition-transform duration-200"
            style={{ transform: open ? 'rotate(90deg)' : 'rotate(0deg)', display: 'inline-block' }}
          >
            ▶
          </span>
        </div>
      </button>
      {open && <div className="px-4 pb-4 pt-1 bg-gray-50 space-y-3">{children}</div>}
    </div>
  );
}

// ─────────────────────────────────────────────
// CHIP GROUP
// ─────────────────────────────────────────────

function ChipGroup({
  suggestions,
  selected,
  custom,
  onToggle,
  onAddCustom,
  onRemoveCustom,
  placeholder,
}: {
  suggestions: string[];
  selected: string[];
  custom: string[];
  onToggle: (item: string) => void;
  onAddCustom: (item: string) => void;
  onRemoveCustom: (item: string) => void;
  placeholder: string;
}) {
  const [inputVal, setInputVal] = useState('');

  const commit = () => {
    const trimmed = inputVal.trim();
    if (!trimmed) return;
    const lowerSuggestions = suggestions.map((s) => s.toLowerCase());
    const lowerCustom = custom.map((c) => c.toLowerCase());
    if (!lowerSuggestions.includes(trimmed.toLowerCase()) &&
        !lowerCustom.includes(trimmed.toLowerCase())) {
      onAddCustom(trimmed);
    }
    setInputVal('');
  };

  return (
    <div className="flex flex-wrap gap-1.5">
      {suggestions.map((item) => (
        <button
          key={item}
          onClick={() => onToggle(item)}
          className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
            selected.includes(item)
              ? 'bg-[#5D8AA8] border-[#5D8AA8] text-white'
              : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
          }`}
        >
          {item}
        </button>
      ))}

      {custom.map((item) => (
        <span
          key={item}
          className="inline-flex items-center gap-0.5 text-xs px-3 py-1.5 rounded-full border bg-[#5D8AA8] border-[#5D8AA8] text-white"
        >
          {item}
          <button
            onClick={() => onRemoveCustom(item)}
            className="ml-0.5 leading-none opacity-70 hover:opacity-100"
            aria-label={`Remove ${item}`}
          >
            ×
          </button>
        </span>
      ))}

      <div className="flex items-center gap-1 w-full mt-0.5">
        <input
          value={inputVal}
          onChange={(e) => setInputVal(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }}
          placeholder={placeholder}
          className="flex-1 text-xs border border-dashed border-gray-300 rounded-full px-3 py-1.5 bg-white focus:outline-none focus:border-[#5D8AA8] text-gray-600 placeholder-gray-300"
        />
        {inputVal.trim() && (
          <button
            onClick={commit}
            className="text-xs px-3 py-1.5 rounded-full bg-gray-100 border border-gray-200 text-gray-600 hover:bg-gray-200 transition-colors shrink-0"
          >
            Add
          </button>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// FIELD LABEL
// ─────────────────────────────────────────────

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label className="block text-xs text-gray-400 mb-1">{children}</label>;
}

const inputClass =
  'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#5D8AA8]';
const textareaClass =
  'w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:border-[#5D8AA8] resize-none';

// ─────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────

interface Props {
  profile: HealthProfile;
  setProfile: React.Dispatch<React.SetStateAction<HealthProfile>>;
  isOpen: boolean;
  onClose: () => void;
}

export default function HealthProfileSidebar({ profile, setProfile, isOpen, onClose }: Props) {
  if (!isOpen) return null;

  // ── Vitals ──
  const setVitals = (key: keyof Vitals, value: string) =>
    setProfile((p) => ({ ...p, vitals: { ...p.vitals, [key]: value } }));

  // ── Campus load ──
  const setLoad = (key: keyof CampusLoad, value: string) =>
    setProfile((p) => ({ ...p, campus_load: { ...p.campus_load, [key]: value } }));

  // ── Clinical history: preset chip toggle (conditions + allergies) ──
  const toggleClinicalChip = (
    field: 'chronic_conditions' | 'allergies',
    item: string
  ) =>
    setProfile((p) => {
      const arr = p.clinical_history[field] as string[];
      return {
        ...p,
        clinical_history: {
          ...p.clinical_history,
          [field]: arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item],
        },
      };
    });

  // ── Clinical history: custom chip add/remove (conditions + allergies) ──
  const addCustomClinical = (
    field: 'custom_conditions' | 'custom_allergies',
    item: string
  ) =>
    setProfile((p) => ({
      ...p,
      clinical_history: {
        ...p.clinical_history,
        [field]: [...(p.clinical_history[field] as string[]), item],
      },
    }));

  const removeCustomClinical = (
    field: 'custom_conditions' | 'custom_allergies',
    item: string
  ) =>
    setProfile((p) => ({
      ...p,
      clinical_history: {
        ...p.clinical_history,
        [field]: (p.clinical_history[field] as string[]).filter((x) => x !== item),
      },
    }));

  // ── Vaccine-specific handlers (also manage vaccine_dates) ──
  const toggleVaccineChip = (item: string) =>
    setProfile((p) => {
      const arr = p.clinical_history.recent_vaccines;
      const isRemoving = arr.includes(item);
      const newDates = { ...p.clinical_history.vaccine_dates };
      if (isRemoving) delete newDates[item];
      return {
        ...p,
        clinical_history: {
          ...p.clinical_history,
          recent_vaccines: isRemoving ? arr.filter((x) => x !== item) : [...arr, item],
          vaccine_dates: newDates,
        },
      };
    });

  const addCustomVaccine = (item: string) =>
    setProfile((p) => ({
      ...p,
      clinical_history: {
        ...p.clinical_history,
        custom_vaccines: [...p.clinical_history.custom_vaccines, item],
      },
    }));

  const removeCustomVaccine = (item: string) =>
    setProfile((p) => {
      const newDates = { ...p.clinical_history.vaccine_dates };
      delete newDates[item];
      return {
        ...p,
        clinical_history: {
          ...p.clinical_history,
          custom_vaccines: p.clinical_history.custom_vaccines.filter((x) => x !== item),
          vaccine_dates: newDates,
        },
      };
    });

  const setVaccineDate = (vaccine: string, date: string) =>
    setProfile((p) => ({
      ...p,
      clinical_history: {
        ...p.clinical_history,
        vaccine_dates: { ...p.clinical_history.vaccine_dates, [vaccine]: date },
      },
    }));

  // ── Family history ──
  const toggleFam = (key: keyof Omit<FamilyHistory, 'custom'>) =>
    setProfile((p) => ({
      ...p,
      family_history: { ...p.family_history, [key]: !p.family_history[key] },
    }));

  const addCustomFam = (item: string) =>
    setProfile((p) => ({
      ...p,
      family_history: { ...p.family_history, custom: [...p.family_history.custom, item] },
    }));

  const removeCustomFam = (item: string) =>
    setProfile((p) => ({
      ...p,
      family_history: {
        ...p.family_history,
        custom: p.family_history.custom.filter((x) => x !== item),
      },
    }));

  // ── Substance use ──
  const setSubstance = (key: keyof SubstanceUse, value: string | string[]) =>
    setProfile((p) => ({ ...p, substance_use: { ...p.substance_use, [key]: value } }));

  const toggleSubstanceChip = (item: string) =>
    setProfile((p) => {
      const arr = p.substance_use.other_substances;
      return {
        ...p,
        substance_use: {
          ...p.substance_use,
          other_substances: arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item],
        },
      };
    });

  const addCustomSubstance = (item: string) =>
    setProfile((p) => ({
      ...p,
      substance_use: {
        ...p.substance_use,
        custom_substances: [...p.substance_use.custom_substances, item],
      },
    }));

  const removeCustomSubstance = (item: string) =>
    setProfile((p) => ({
      ...p,
      substance_use: {
        ...p.substance_use,
        custom_substances: p.substance_use.custom_substances.filter((x) => x !== item),
      },
    }));

  // ── Sexual health ──
  const setSexualHealth = (key: keyof SexualHealth, value: string | string[] | boolean | null) =>
    setProfile((p) => ({ ...p, sexual_health: { ...p.sexual_health, [key]: value } }));

  const toggleSexualHealthChip = (
    field: 'contraception' | 'sti_history' | 'sexuality',
    item: string
  ) =>
    setProfile((p) => {
      const arr = p.sexual_health[field] as string[];
      return {
        ...p,
        sexual_health: {
          ...p.sexual_health,
          [field]: arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item],
        },
      };
    });

  const addCustomSexualHealth = (
    field: 'custom_contraception' | 'custom_sti_history',
    item: string
  ) =>
    setProfile((p) => ({
      ...p,
      sexual_health: {
        ...p.sexual_health,
        [field]: [...(p.sexual_health[field] as string[]), item],
      },
    }));

  const removeCustomSexualHealth = (
    field: 'custom_contraception' | 'custom_sti_history',
    item: string
  ) =>
    setProfile((p) => ({
      ...p,
      sexual_health: {
        ...p.sexual_health,
        [field]: (p.sexual_health[field] as string[]).filter((x) => x !== item),
      },
    }));

  // ── Computed badge text ──

  const vitalsBadge = profile.vitals.age
    ? [
        `${profile.vitals.age} yrs`,
        profile.vitals.sex
          ? profile.vitals.sex === 'other' && profile.vitals.sex_custom
            ? profile.vitals.sex_custom
            : profile.vitals.sex
          : null,
      ]
        .filter(Boolean)
        .join(', ')
    : 'not filled';

  const stress = computeStressPreview(profile.campus_load);
  const loadBadge = stress.score > 0 ? `${stress.score}% load` : 'not filled';

  const totalClinical =
    profile.clinical_history.chronic_conditions.length +
    profile.clinical_history.custom_conditions.length +
    profile.clinical_history.allergies.length +
    profile.clinical_history.custom_allergies.length +
    profile.clinical_history.recent_vaccines.length +
    profile.clinical_history.custom_vaccines.length +
    (profile.clinical_history.current_medications.trim() ? 1 : 0);
  const clinicalBadge = totalClinical > 0 ? `${totalClinical} item(s)` : 'not filled';

  const famPresetCount = Object.keys(profile.family_history).filter(
    (k) => k !== 'custom' && profile.family_history[k as keyof FamilyHistory] === true
  ).length;
  const famTotal = famPresetCount + profile.family_history.custom.length;
  const famBadge = famTotal > 0 ? `${famTotal} selected` : 'not filled';

  const suFrequenciesSet = [
    profile.substance_use.alcohol_frequency,
    profile.substance_use.marijuana_frequency,
    profile.substance_use.tobacco_frequency,
  ].filter(Boolean).length;
  const suOtherCount =
    profile.substance_use.other_substances.length +
    profile.substance_use.custom_substances.length;
  const substanceBadge =
    suFrequenciesSet + suOtherCount > 0
      ? `${suFrequenciesSet + suOtherCount} item(s)`
      : 'not filled';

  const shFilledCount = [
    profile.sexual_health.sexually_active,
    profile.sexual_health.last_sti_test,
    ...profile.sexual_health.contraception,
    ...profile.sexual_health.sti_history,
    ...profile.sexual_health.sexuality,
  ].filter(Boolean).length;
  const sexualHealthBadge = shFilledCount > 0 ? `${shFilledCount} item(s)` : 'not filled';

  // ── All selected vaccines (preset + custom) ──
  const allSelectedVaccines = [
    ...profile.clinical_history.recent_vaccines,
    ...profile.clinical_history.custom_vaccines,
  ];

  const FAM_PRESETS: { key: keyof Omit<FamilyHistory, 'custom'>; label: string }[] = [
    { key: 'heart_disease', label: 'Heart disease' },
    { key: 'diabetes', label: 'Diabetes' },
    { key: 'hypertension', label: 'Hypertension' },
    { key: 'stroke', label: 'Stroke' },
    { key: 'cancer', label: 'Cancer' },
    { key: 'mental_illness', label: 'Mental illness' },
    { key: 'autoimmune', label: 'Autoimmune' },
    { key: 'asthma_or_allergies', label: 'Asthma / allergies' },
  ];

  const FREQ_OPTIONS: { value: SubstanceFrequency; label: string }[] = [
    { value: '', label: 'Select frequency' },
    { value: 'never', label: 'Never' },
    { value: 'rarely', label: 'Rarely (few times / year)' },
    { value: 'monthly', label: 'Monthly' },
    { value: 'weekly', label: 'Weekly' },
    { value: 'daily', label: 'Daily' },
  ];

  return (
    <div className="absolute inset-0 bg-black/40 z-50 flex justify-end">
      <div className="w-full max-w-xs bg-white h-full shadow-2xl flex flex-col">

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-[#5D8AA8] text-white shrink-0">
          <div>
            <h2 className="font-semibold text-base">Student health profile</h2>
            <p className="text-xs opacity-70">Helps CampusCare give better triage</p>
          </div>
          <button onClick={onClose} className="text-2xl leading-none opacity-80 hover:opacity-100">
            &times;
          </button>
        </div>

        {/* Vaults */}
        <div className="flex-1 overflow-y-auto">

          {/* ── Vault 1: Vitals ── */}
          <Vault icon="♥" iconBg="#E6F1FB" iconColor="#185FA5"
            title="Vitals" badge={vitalsBadge} defaultOpen>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <FieldLabel>Age</FieldLabel>
                <input
                  type="number" placeholder="20"
                  value={profile.vitals.age}
                  onChange={(e) => setVitals('age', e.target.value)}
                  className={inputClass} min={14} max={35}
                />
              </div>
              <div>
                <FieldLabel>Sex</FieldLabel>
                <select
                  value={profile.vitals.sex}
                  onChange={(e) => setVitals('sex', e.target.value as Vitals['sex'])}
                  className={inputClass}
                >
                  <option value="">Select</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </div>

              {profile.vitals.sex === 'other' && (
                <div className="col-span-2">
                  <FieldLabel>Please specify</FieldLabel>
                  <input
                    type="text"
                    placeholder="e.g. Non-binary, intersex..."
                    value={profile.vitals.sex_custom}
                    onChange={(e) => setVitals('sex_custom', e.target.value)}
                    className={inputClass}
                    autoFocus
                  />
                </div>
              )}

              <div>
                <FieldLabel>Height (inches)</FieldLabel>
                <input
                  type="number" placeholder="68"
                  value={profile.vitals.height_in}
                  onChange={(e) => setVitals('height_in', e.target.value)}
                  className={inputClass} min={55} max={84}
                />
              </div>
              <div>
                <FieldLabel>Weight (lbs)</FieldLabel>
                <input
                  type="number" placeholder="150"
                  value={profile.vitals.weight_lbs}
                  onChange={(e) => setVitals('weight_lbs', e.target.value)}
                  className={inputClass} min={80} max={500}
                />
              </div>
            </div>
          </Vault>

          {/* ── Vault 2: Campus Life & Stress ── */}
          <Vault icon="⚡" iconBg="#EAF3DE" iconColor="#3B6D11"
            title="Campus life & stress load" badge={loadBadge}>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <FieldLabel>Credit hours</FieldLabel>
                <input type="number" placeholder="15"
                  value={profile.campus_load.credit_hours}
                  onChange={(e) => setLoad('credit_hours', e.target.value)}
                  className={inputClass} min={0} max={24} />
              </div>
              <div>
                <FieldLabel>STEM credit hours</FieldLabel>
                <input type="number" placeholder="9"
                  value={profile.campus_load.stem_credit_hours}
                  onChange={(e) => setLoad('stem_credit_hours', e.target.value)}
                  className={inputClass} min={0} max={24} />
              </div>
              <div>
                <FieldLabel>Work hrs / week</FieldLabel>
                <input type="number" placeholder="10"
                  value={profile.campus_load.work_hours_per_week}
                  onChange={(e) => setLoad('work_hours_per_week', e.target.value)}
                  className={inputClass} min={0} max={80} />
              </div>
              <div>
                <FieldLabel>Extracurricular hrs</FieldLabel>
                <input type="number" placeholder="5"
                  value={profile.campus_load.extracurricular_hours_per_week}
                  onChange={(e) => setLoad('extracurricular_hours_per_week', e.target.value)}
                  className={inputClass} min={0} max={40} />
              </div>
            </div>
            <div>
              <FieldLabel>Living situation</FieldLabel>
              <select
                value={profile.campus_load.living_situation}
                onChange={(e) => setLoad('living_situation', e.target.value as CampusLoad['living_situation'])}
                className={inputClass}
              >
                <option value="">Select</option>
                <option value="dorm">Dorm (high density)</option>
                <option value="greek_house">Greek house</option>
                <option value="off_campus">Off-campus apartment</option>
                <option value="with_family">With family</option>
              </select>
            </div>
            {stress.score > 0 && (
              <div className="mt-1 bg-white rounded-lg p-3 border border-gray-100">
                <p className="text-xs text-gray-400 mb-1.5">
                  Load preview — LLM infers stress from this data
                </p>
                <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden mb-1">
                  <div className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${stress.score}%`, background: stress.color }} />
                </div>
                <p className="text-xs font-medium" style={{ color: stress.color }}>
                  {stress.label} ({stress.score}%)
                </p>
              </div>
            )}
          </Vault>

          {/* ── Vault 3: Clinical History ── */}
          <Vault icon="✚" iconBg="#FAEEDA" iconColor="#854F0B"
            title="Clinical history" badge={clinicalBadge}>

            {/* Conditions */}
            <div>
              <FieldLabel>Chronic / existing conditions</FieldLabel>
              <p className="text-xs text-gray-400 mb-2">Tap all that apply, or add your own</p>
              <ChipGroup
                suggestions={CONDITION_SUGGESTIONS}
                selected={profile.clinical_history.chronic_conditions}
                custom={profile.clinical_history.custom_conditions}
                onToggle={(item) => toggleClinicalChip('chronic_conditions', item)}
                onAddCustom={(item) => addCustomClinical('custom_conditions', item)}
                onRemoveCustom={(item) => removeCustomClinical('custom_conditions', item)}
                placeholder="Add condition..."
              />
            </div>

            {/* Medications */}
            <div className="pt-2 border-t border-gray-100">
              <FieldLabel>Current medications (include dosage)</FieldLabel>
              <textarea
                value={profile.clinical_history.current_medications}
                onChange={(e) =>
                  setProfile((p) => ({
                    ...p,
                    clinical_history: { ...p.clinical_history, current_medications: e.target.value },
                  }))
                }
                placeholder="e.g. Adderall 10mg daily, Albuterol 90mcg PRN, Sertraline 50mg"
                className={textareaClass + ' h-16'}
              />
            </div>

            {/* Allergies */}
            <div className="pt-2 border-t border-gray-100">
              <FieldLabel>Allergies</FieldLabel>
              <p className="text-xs text-gray-400 mb-2">Tap all that apply, or add your own</p>
              <ChipGroup
                suggestions={ALLERGY_SUGGESTIONS}
                selected={profile.clinical_history.allergies}
                custom={profile.clinical_history.custom_allergies}
                onToggle={(item) => toggleClinicalChip('allergies', item)}
                onAddCustom={(item) => addCustomClinical('custom_allergies', item)}
                onRemoveCustom={(item) => removeCustomClinical('custom_allergies', item)}
                placeholder="Add allergy..."
              />
            </div>

            {/* Vaccines */}
            <div className="pt-2 border-t border-gray-100">
              <FieldLabel>Vaccines received</FieldLabel>
              <p className="text-xs text-gray-400 mb-2">Tap all that apply, or add your own</p>
              <ChipGroup
                suggestions={VACCINE_SUGGESTIONS}
                selected={profile.clinical_history.recent_vaccines}
                custom={profile.clinical_history.custom_vaccines}
                onToggle={toggleVaccineChip}
                onAddCustom={addCustomVaccine}
                onRemoveCustom={removeCustomVaccine}
                placeholder="Add vaccine..."
              />

              {/* Date inputs for selected vaccines */}
              {allSelectedVaccines.length > 0 && (
                <div className="mt-3 space-y-2">
                  <p className="text-xs text-gray-400">Date received (optional)</p>
                  {allSelectedVaccines.map((v) => (
                    <div key={v} className="flex items-center gap-2">
                      <span className="text-xs text-gray-600 flex-1 min-w-0 truncate">{v}</span>
                      <input
                        type="text"
                        placeholder="e.g. Oct 2024"
                        value={profile.clinical_history.vaccine_dates[v] || ''}
                        onChange={(e) => setVaccineDate(v, e.target.value)}
                        className="w-28 shrink-0 text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white focus:outline-none focus:border-[#5D8AA8]"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Vault>

          {/* ── Vault 4: Family History ── */}
          <Vault icon="♦" iconBg="#FBEAF0" iconColor="#993556"
            title="Family history" badge={famBadge}>
            <p className="text-xs text-gray-400 mb-2">
              Tap all that apply in your immediate family, or add your own
            </p>
            <div className="flex flex-wrap gap-1.5">
              {FAM_PRESETS.map(({ key, label }) => (
                <button
                  key={key}
                  onClick={() => toggleFam(key)}
                  className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                    profile.family_history[key]
                      ? 'bg-[#5D8AA8] border-[#5D8AA8] text-white'
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {label}
                </button>
              ))}

              {profile.family_history.custom.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-0.5 text-xs px-3 py-1.5 rounded-full border bg-[#5D8AA8] border-[#5D8AA8] text-white"
                >
                  {item}
                  <button
                    onClick={() => removeCustomFam(item)}
                    className="ml-0.5 leading-none opacity-70 hover:opacity-100"
                    aria-label={`Remove ${item}`}
                  >
                    ×
                  </button>
                </span>
              ))}

              <button
                onClick={() =>
                  setProfile((p) => ({
                    ...p,
                    family_history: { ...DEFAULT_HEALTH_PROFILE.family_history },
                  }))
                }
                className="text-xs px-3 py-1.5 rounded-full border border-gray-200 bg-white text-gray-400 hover:bg-gray-50"
              >
                None known
              </button>
            </div>

            <FamilyCustomInput onAdd={addCustomFam} existing={profile.family_history.custom} />
          </Vault>

          {/* ── Vault 5: Substance Use ── */}
          <Vault icon="⚗" iconBg="#F3EEF8" iconColor="#5B2D8E"
            title="Substance use" badge={substanceBadge}>
            <p className="text-xs text-gray-400 mb-1">
              Answered confidentially — helps contextualize your health concerns
            </p>

            {/* Alcohol */}
            <div>
              <FieldLabel>Alcohol</FieldLabel>
              <select
                value={profile.substance_use.alcohol_frequency}
                onChange={(e) => setSubstance('alcohol_frequency', e.target.value as SubstanceFrequency)}
                className={inputClass}
              >
                {FREQ_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              {profile.substance_use.alcohol_frequency &&
               profile.substance_use.alcohol_frequency !== 'never' && (
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <div>
                    <FieldLabel>Amount per occasion</FieldLabel>
                    <input
                      type="text"
                      placeholder="e.g. 3–4 drinks"
                      value={profile.substance_use.alcohol_amount}
                      onChange={(e) => setSubstance('alcohol_amount', e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <FieldLabel>Last used</FieldLabel>
                    <input
                      type="text"
                      placeholder="e.g. last weekend"
                      value={profile.substance_use.alcohol_last_use}
                      onChange={(e) => setSubstance('alcohol_last_use', e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Marijuana */}
            <div className="pt-2 border-t border-gray-100">
              <FieldLabel>Marijuana / cannabis</FieldLabel>
              <select
                value={profile.substance_use.marijuana_frequency}
                onChange={(e) => setSubstance('marijuana_frequency', e.target.value as SubstanceFrequency)}
                className={inputClass}
              >
                {FREQ_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              {profile.substance_use.marijuana_frequency &&
               profile.substance_use.marijuana_frequency !== 'never' && (
                <div className="mt-2">
                  <FieldLabel>Last used</FieldLabel>
                  <input
                    type="text"
                    placeholder="e.g. 2 weeks ago"
                    value={profile.substance_use.marijuana_last_use}
                    onChange={(e) => setSubstance('marijuana_last_use', e.target.value)}
                    className={inputClass}
                  />
                </div>
              )}
            </div>

            {/* Tobacco / Vaping */}
            <div className="pt-2 border-t border-gray-100">
              <FieldLabel>Tobacco / vaping / nicotine</FieldLabel>
              <select
                value={profile.substance_use.tobacco_frequency}
                onChange={(e) => setSubstance('tobacco_frequency', e.target.value as SubstanceFrequency)}
                className={inputClass}
              >
                {FREQ_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              {profile.substance_use.tobacco_frequency &&
               profile.substance_use.tobacco_frequency !== 'never' && (
                <div className="mt-2">
                  <FieldLabel>Last used</FieldLabel>
                  <input
                    type="text"
                    placeholder="e.g. this morning"
                    value={profile.substance_use.tobacco_last_use}
                    onChange={(e) => setSubstance('tobacco_last_use', e.target.value)}
                    className={inputClass}
                  />
                </div>
              )}
            </div>

            {/* Other substances */}
            <div className="pt-2 border-t border-gray-100">
              <FieldLabel>Other substances (tap all that apply)</FieldLabel>
              <ChipGroup
                suggestions={OTHER_SUBSTANCE_SUGGESTIONS}
                selected={profile.substance_use.other_substances}
                custom={profile.substance_use.custom_substances}
                onToggle={toggleSubstanceChip}
                onAddCustom={addCustomSubstance}
                onRemoveCustom={removeCustomSubstance}
                placeholder="Add other substance..."
              />
            </div>
          </Vault>

          {/* ── Vault 6: Sexual Health ── */}
          <Vault icon="❤" iconBg="#FEE8EC" iconColor="#C72D4A"
            title="Sexual health" badge={sexualHealthBadge}>
            <p className="text-xs text-gray-400 mb-1">
              Answered confidentially — helps advise on relevant concerns
            </p>

            {/* Sexually active */}
            <div>
              <FieldLabel>Sexually active?</FieldLabel>
              <select
                value={profile.sexual_health.sexually_active}
                onChange={(e) => setSexualHealth('sexually_active', e.target.value as SexualHealth['sexually_active'])}
                className={inputClass}
              >
                <option value="">Select</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </div>

            {/* Last STI test — show unless explicitly "no" */}
            {profile.sexual_health.sexually_active !== 'no' && (
              <div className="pt-2 border-t border-gray-100">
                <FieldLabel>Last STI / STD test</FieldLabel>
                <input
                  type="text"
                  placeholder="e.g. Jan 2024, never, unsure"
                  value={profile.sexual_health.last_sti_test}
                  onChange={(e) => setSexualHealth('last_sti_test', e.target.value)}
                  className={inputClass}
                />
              </div>
            )}

            {/* Contraception + STI history + PrEP — only if sexually active */}
            {profile.sexual_health.sexually_active === 'yes' && (
              <>
                <div className="pt-2 border-t border-gray-100">
                  <FieldLabel>Contraception / protection used</FieldLabel>
                  <p className="text-xs text-gray-400 mb-2">Tap all that apply</p>
                  <ChipGroup
                    suggestions={CONTRACEPTION_SUGGESTIONS}
                    selected={profile.sexual_health.contraception}
                    custom={profile.sexual_health.custom_contraception}
                    onToggle={(item) => toggleSexualHealthChip('contraception', item)}
                    onAddCustom={(item) => addCustomSexualHealth('custom_contraception', item)}
                    onRemoveCustom={(item) => removeCustomSexualHealth('custom_contraception', item)}
                    placeholder="Add method..."
                  />
                </div>

                <div className="pt-2 border-t border-gray-100">
                  <FieldLabel>STI / STD history (tap all that apply)</FieldLabel>
                  <ChipGroup
                    suggestions={STI_HISTORY_SUGGESTIONS}
                    selected={profile.sexual_health.sti_history}
                    custom={profile.sexual_health.custom_sti_history}
                    onToggle={(item) => toggleSexualHealthChip('sti_history', item)}
                    onAddCustom={(item) => addCustomSexualHealth('custom_sti_history', item)}
                    onRemoveCustom={(item) => removeCustomSexualHealth('custom_sti_history', item)}
                    placeholder="Add other..."
                  />
                </div>

                <div className="pt-2 border-t border-gray-100">
                  <FieldLabel>Currently on PrEP (HIV prevention)?</FieldLabel>
                  <div className="flex gap-2 mt-1">
                    {[{ val: true, label: 'Yes' }, { val: false, label: 'No' }].map(({ val, label }) => (
                      <button
                        key={label}
                        onClick={() => setSexualHealth('on_prep', profile.sexual_health.on_prep === val ? null : val)}
                        className={`text-xs px-4 py-1.5 rounded-full border transition-colors ${
                          profile.sexual_health.on_prep === val
                            ? 'bg-[#5D8AA8] border-[#5D8AA8] text-white'
                            : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* Sexuality — always shown */}
            <div className="pt-2 border-t border-gray-100">
              <FieldLabel>Sexuality (optional)</FieldLabel>
              <p className="text-xs text-gray-400 mb-2">Select all that apply</p>
              <div className="flex flex-wrap gap-1.5">
                {SEXUALITY_PRESETS.map((option) => (
                  <button
                    key={option}
                    onClick={() => toggleSexualHealthChip('sexuality', option)}
                    className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                      profile.sexual_health.sexuality.includes(option)
                        ? 'bg-[#5D8AA8] border-[#5D8AA8] text-white'
                        : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    {option}
                  </button>
                ))}
                <button
                  onClick={() => toggleSexualHealthChip('sexuality', 'Other / not listed')}
                  className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                    profile.sexual_health.sexuality.includes('Other / not listed')
                      ? 'bg-[#5D8AA8] border-[#5D8AA8] text-white'
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  Other / not listed
                </button>
              </div>
              {profile.sexual_health.sexuality.includes('Other / not listed') && (
                <div className="mt-2">
                  <input
                    type="text"
                    placeholder="Please specify..."
                    value={profile.sexual_health.sexuality_custom}
                    onChange={(e) => setSexualHealth('sexuality_custom', e.target.value)}
                    className={inputClass}
                    autoFocus
                  />
                </div>
              )}
            </div>
          </Vault>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-gray-100 bg-gray-50 shrink-0">
          <button
            onClick={onClose}
            className="w-full bg-[#5D8AA8] text-white py-2.5 rounded-xl font-semibold text-sm hover:opacity-90 transition-opacity"
          >
            Update triage context
          </button>
          <p className="text-xs text-gray-400 text-center mt-2">
            Data stays on your device — never stored
          </p>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// FAMILY CUSTOM INPUT
// Isolated so its keystroke state doesn't re-render the full sidebar.
// ─────────────────────────────────────────────

function FamilyCustomInput({
  onAdd,
  existing,
}: {
  onAdd: (item: string) => void;
  existing: string[];
}) {
  const [val, setVal] = useState('');

  const commit = () => {
    const trimmed = val.trim();
    if (!trimmed) return;
    if (!existing.map((e) => e.toLowerCase()).includes(trimmed.toLowerCase())) {
      onAdd(trimmed);
    }
    setVal('');
  };

  return (
    <div className="flex items-center gap-1 mt-1">
      <input
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }}
        placeholder="Add other condition..."
        className="flex-1 text-xs border border-dashed border-gray-300 rounded-full px-3 py-1.5 bg-white focus:outline-none focus:border-[#5D8AA8] text-gray-600 placeholder-gray-300"
      />
      {val.trim() && (
        <button
          onClick={commit}
          className="text-xs px-3 py-1.5 rounded-full bg-gray-100 border border-gray-200 text-gray-600 hover:bg-gray-200 transition-colors shrink-0"
        >
          Add
        </button>
      )}
    </div>
  );
}
