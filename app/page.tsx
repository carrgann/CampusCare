'use client';

import { useState, useRef, useEffect, type ChangeEvent } from 'react';
import Image from 'next/image';
import HealthProfileSidebar, {
  HealthProfile,
  DEFAULT_HEALTH_PROFILE,
  serializeProfileForPrompt,
} from './components/HealthProfile';
import DemoPersonaSelector from './components/DemoPersonaSelector';
import type { DemoPersona } from './lib/demoPersonas';

// ─────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────

export type TriageLevel = 0 | 1 | 2 | 3 | 4;
type MessageRole = 'user' | 'assistant' | 'system';

type Message = {
  id: string;
  role: MessageRole;
  content: string;
  triageLevel?: TriageLevel;
  questionScript?: string[];
  finalized?: boolean;
};

type ChatResponse = {
  message: string;
  triage_level: TriageLevel;
  question_script: string[];
  show_emergency_modal: boolean;
};

// ─────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000';

const TRIAGE_COLORS: Record<TriageLevel, string> = {
  0: '',
  1: 'bg-green-100 border-green-400 text-green-900',
  2: 'bg-blue-100 border-blue-400 text-blue-900',
  3: 'bg-yellow-100 border-yellow-500 text-yellow-900',
  4: 'bg-red-100 border-red-500 text-red-900',
};

const TRIAGE_LABELS: Record<TriageLevel, string> = {
  0: 'Gathering info...',
  1: 'Self-Care',
  2: 'Mental Health / Counseling',
  3: 'Urgent Care (48–72 hrs)',
  4: '🚨 Emergency',
};

// ─────────────────────────────────────────────
// COMPONENT
// ─────────────────────────────────────────────

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isEmergencyModalOpen, setIsEmergencyModalOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [pendingImage, setPendingImage] = useState<File | null>(null);

  const [profile, setProfile] = useState<HealthProfile>(DEFAULT_HEALTH_PROFILE);
  const [isDemoOpen, setIsDemoOpen] = useState(false);

  const handleDemoSelect = (persona: DemoPersona) => {
    setProfile(persona.profile);
    setIsDemoOpen(false);
    setIsProfileOpen(true);
  };

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // ─────────────────────────────────────────────
  // HELPERS
  // ─────────────────────────────────────────────

  const buildHistory = () =>
    messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));

  // FIX: updated to use array fields from the new ClinicalHistory + FamilyHistory types.
  // chronic_conditions, allergies, vaccines are now string[] not strings.
  // family_history now has a `custom` array in addition to boolean flags.
  const hasProfileData =
    !!profile.vitals.age ||
    !!profile.campus_load.credit_hours ||
    profile.clinical_history.chronic_conditions.length > 0 ||
    profile.clinical_history.custom_conditions.length > 0 ||
    profile.clinical_history.allergies.length > 0 ||
    profile.clinical_history.custom_allergies.length > 0 ||
    profile.clinical_history.recent_vaccines.length > 0 ||
    profile.clinical_history.custom_vaccines.length > 0 ||
    !!profile.clinical_history.current_medications.trim() ||
    Object.entries(profile.family_history)
      .some(([key, val]) => key !== 'custom' && val === true) ||
    profile.family_history.custom.length > 0 ||
    !!profile.substance_use.alcohol_frequency ||
    !!profile.substance_use.marijuana_frequency ||
    !!profile.substance_use.tobacco_frequency ||
    profile.substance_use.other_substances.length > 0 ||
    !!profile.sexual_health.sexually_active ||
    profile.sexual_health.sexuality.length > 0 ||
    profile.sexual_health.sti_history.length > 0 ||
    !!profile.sexual_health.last_sti_test;

  // ─────────────────────────────────────────────
  // TEXT CHAT SUBMIT
  // ─────────────────────────────────────────────

  const handleSubmit = async () => {
    const trimmed = input.trim();
    if (!trimmed && !pendingImage) return;

    if (pendingImage) {
      await handleImageSubmit(pendingImage, trimmed);
      return;
    }

    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setIsLoading(true);

    try {
      const res = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_input: trimmed,
          conversation_history: buildHistory(),
          health_profile: {
            vitals: {
              age: profile.vitals.age ? parseInt(profile.vitals.age) : null,
              sex: profile.vitals.sex || null,
              // FIX: pass sex_custom so backend can use it when sex === 'other'
              sex_custom: profile.vitals.sex === 'other' ? (profile.vitals.sex_custom || null) : null,
              height_in: profile.vitals.height_in ? parseFloat(profile.vitals.height_in) : null,
              weight_lbs: profile.vitals.weight_lbs ? parseFloat(profile.vitals.weight_lbs) : null,
            },
            campus_load: {
              credit_hours: profile.campus_load.credit_hours
                ? parseInt(profile.campus_load.credit_hours)
                : null,
              stem_credit_hours: profile.campus_load.stem_credit_hours
                ? parseInt(profile.campus_load.stem_credit_hours)
                : null,
              work_hours_per_week: profile.campus_load.work_hours_per_week
                ? parseInt(profile.campus_load.work_hours_per_week)
                : null,
              extracurricular_hours_per_week: profile.campus_load.extracurricular_hours_per_week
                ? parseInt(profile.campus_load.extracurricular_hours_per_week)
                : null,
              living_situation: profile.campus_load.living_situation || null,
            },
            clinical_history: {
              chronic_conditions: profile.clinical_history.chronic_conditions,
              custom_conditions: profile.clinical_history.custom_conditions,
              current_medications: profile.clinical_history.current_medications.trim(),
              allergies: profile.clinical_history.allergies,
              custom_allergies: profile.clinical_history.custom_allergies,
              recent_vaccines: profile.clinical_history.recent_vaccines,
              custom_vaccines: profile.clinical_history.custom_vaccines,
              vaccine_dates: profile.clinical_history.vaccine_dates,
            },
            family_history: {
              heart_disease: profile.family_history.heart_disease,
              diabetes: profile.family_history.diabetes,
              hypertension: profile.family_history.hypertension,
              stroke: profile.family_history.stroke,
              cancer: profile.family_history.cancer,
              mental_illness: profile.family_history.mental_illness,
              autoimmune: profile.family_history.autoimmune,
              asthma_or_allergies: profile.family_history.asthma_or_allergies,
              custom: profile.family_history.custom,
            },
            substance_use: {
              alcohol_frequency: profile.substance_use.alcohol_frequency || null,
              alcohol_amount: profile.substance_use.alcohol_amount.trim() || null,
              alcohol_last_use: profile.substance_use.alcohol_last_use.trim() || null,
              marijuana_frequency: profile.substance_use.marijuana_frequency || null,
              marijuana_last_use: profile.substance_use.marijuana_last_use.trim() || null,
              tobacco_frequency: profile.substance_use.tobacco_frequency || null,
              tobacco_last_use: profile.substance_use.tobacco_last_use.trim() || null,
              other_substances: profile.substance_use.other_substances,
              custom_substances: profile.substance_use.custom_substances,
            },
            sexual_health: {
              sexually_active: profile.sexual_health.sexually_active || null,
              last_sti_test: profile.sexual_health.last_sti_test.trim() || null,
              contraception: profile.sexual_health.contraception,
              custom_contraception: profile.sexual_health.custom_contraception,
              sti_history: profile.sexual_health.sti_history,
              custom_sti_history: profile.sexual_health.custom_sti_history,
              sexuality: profile.sexual_health.sexuality,
              sexuality_custom: profile.sexual_health.sexuality_custom.trim() || null,
              on_prep: profile.sexual_health.on_prep,
            },
          },
        }),
      });

      if (!res.ok) throw new Error(`Server error: ${res.status}`);

      const assistantMsgId = (Date.now() + 1).toString();
      let accumulatedMessage = '';
      let responseData: ChatResponse | null = null;

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      if (!reader) throw new Error('No response body');

      let buffer = '';
      let updateTimer: ReturnType<typeof setTimeout> | null = null;

      const flushUpdate = (isFinal = false) => {
        if (updateTimer) clearTimeout(updateTimer);
        const contentToRender = accumulatedMessage
          .replace(/^(TRIAGE:\s*Level\s*[1-4]|GATHERING:)\s*\n?/i, '')
          .trim();

        if (!contentToRender && !isFinal) return;

        setMessages((prev) => {
          const exists = prev.find((msg) => msg.id === assistantMsgId);
          if (exists) {
            return prev.map((msg) =>
              msg.id === assistantMsgId ? { ...msg, content: contentToRender } : msg
            );
          } else {
            return [
              ...prev,
              {
                id: assistantMsgId,
                role: 'assistant' as MessageRole,
                content: contentToRender,
                finalized: false,
              },
            ];
          }
        });
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        for (let i = 0; i < lines.length - 1; i++) {
          const line = lines[i].trim();
          if (!line) continue;
          try {
            const event = JSON.parse(line);
            if (event.type === 'chunk') {
              accumulatedMessage += event.content;
              if (updateTimer) clearTimeout(updateTimer);
              updateTimer = setTimeout(() => flushUpdate(false), 80);
            } else if (event.type === 'complete') {
              responseData = event.data;
            }
          } catch (e) {
            console.warn(e);
          }
        }
        buffer = lines[lines.length - 1];
      }

      flushUpdate(true);

      if (responseData) {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMsgId
              ? {
                  ...msg,
                  content: responseData!.message || msg.content,
                  triageLevel: (responseData!.triage_level ?? 0) as TriageLevel,
                  questionScript: responseData!.question_script,
                  finalized: true,
                }
              : msg
          )
        );
        if (responseData.show_emergency_modal) setIsEmergencyModalOpen(true);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  // ─────────────────────────────────────────────
  // IMAGE SUBMIT
  // ─────────────────────────────────────────────

  const handleImageSubmit = async (file: File, description: string) => {
    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: description ? `[Image uploaded] ${description}` : '[Image uploaded for visual triage]',
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsLoading(true);
    setPendingImage(null);
    setImagePreview(null);

    try {
      const formData = new FormData();
      formData.append('image', file);
      formData.append('symptom_description', description);
      // Image endpoint uses the serialized string — serializeProfileForPrompt handles
      // merging preset + custom arrays from the updated ClinicalHistory/FamilyHistory types
      formData.append('session_context', serializeProfileForPrompt(profile));

      const res = await fetch(`${API_BASE}/api/triage-image`, {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString(),
          role: 'assistant',
          content: data.message,
          triageLevel: data.triage_level as TriageLevel,
          finalized: true,
        },
      ]);
      if (data.show_emergency_modal) setIsEmergencyModalOpen(true);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleImageSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPendingImage(file);
    const reader = new FileReader();
    reader.onload = (ev) => setImagePreview(ev.target?.result as string);
    reader.readAsDataURL(file);
  };

  // ─────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────

  return (
    <div className="flex flex-col h-screen max-w-md mx-auto bg-[#F4F7F6] shadow-lg relative overflow-hidden">

      {/* Health Profile Sidebar */}
      <HealthProfileSidebar
        profile={profile}
        setProfile={setProfile}
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
      />

      <DemoPersonaSelector
        isOpen={isDemoOpen}
        onClose={() => setIsDemoOpen(false)}
        onSelect={handleDemoSelect}
        onSelectQuestion={(q) => setInput(q)}
      />

      {/* Header */}
      <header className="flex justify-between items-center px-4 py-3 bg-[#8FBC8F] text-white shadow-md z-10">
        <div>
          <h1 className="font-semibold text-lg leading-tight">CampusCare</h1>
          <p className="text-xs opacity-80">UNC Student Health Guide</p>
        </div>
        <div className="flex items-center gap-3">
          {/* Utility buttons */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setIsProfileOpen(true)}
              className={`whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                hasProfileData
                  ? 'bg-white text-[#5D8AA8] border-white'
                  : 'bg-white/20 border-white/50 text-white hover:bg-white/30'
              }`}
            >
              {hasProfileData ? '✓ My Health' : '+ My Health'}
            </button>
            <button
              onClick={() => setIsDemoOpen(true)}
              className="whitespace-nowrap px-3 py-1.5 rounded-full text-xs font-medium bg-amber-400/90 text-amber-900 hover:bg-amber-400"
            >
              Demo
            </button>
          </div>
          {/* Divider */}
          <div className="w-px h-6 bg-white/40" />
          {/* Emergency */}
          <button
            onClick={() => setIsEmergencyModalOpen(true)}
            className="whitespace-nowrap bg-white text-[#D9534F] border-2 border-[#D9534F] px-3 py-1.5 rounded-full text-xs font-bold"
          >
            EMERGENCY
          </button>
        </div>
      </header>

      {/* Chat Area */}
      <main className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="bg-[#5D8AA8] text-white p-3 rounded-2xl rounded-tl-sm max-w-[85%] shadow-sm text-sm">
          Hi! I&apos;m CampusCare. Tell me what&apos;s going on. If you haven&apos;t yet, tap{' '}
          <strong>+ My Health</strong> to fill out your health profile — it helps me give more
          accurate triage.
        </div>

        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            {m.content && m.content.trim().length > 0 && (
              <div
                className={`p-3 rounded-2xl max-w-[85%] shadow-sm text-sm ${
                  m.role === 'user'
                    ? 'bg-[#E0E0E0] text-[#333333] rounded-br-sm'
                    : 'bg-[#5D8AA8] text-white rounded-tl-sm'
                }`}
              >
                {m.content}
              </div>
            )}
            {m.role === 'assistant' && m.finalized && (m.triageLevel ?? 0) > 0 && (
              <div
                className={`mt-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${
                  TRIAGE_COLORS[m.triageLevel!]
                }`}
              >
                {TRIAGE_LABELS[m.triageLevel!]}
              </div>
            )}
            {m.finalized && m.questionScript && m.questionScript.length > 0 && (
              <div className="mt-2 max-w-[85%] bg-white border border-[#8FBC8F] rounded-xl p-3 shadow-sm text-xs">
                <p className="font-semibold text-[#2F4F4F] mb-1">📋 Questions for your provider:</p>
                <ul className="list-disc list-inside space-y-1 text-gray-700">
                  {m.questionScript.map((q, i) => (
                    <li key={i}>{q}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ))}

        {isLoading && (
          <div className="bg-[#5D8AA8] text-white p-3 rounded-2xl rounded-tl-sm max-w-[85%] shadow-sm animate-pulse text-sm">
            Thinking...
          </div>
        )}
        <div ref={messagesEndRef} />
      </main>

      {/* Footer */}
      <footer className="p-3 bg-white border-t border-gray-200 flex flex-col gap-2">
        {imagePreview && (
          <div className="flex items-center gap-2 mb-2 p-1 bg-gray-50 rounded-lg">
            <Image
              src={imagePreview}
              alt="Preview"
              width={40}
              height={40}
              className="object-cover rounded border"
            />
            <button
              onClick={() => {
                setImagePreview(null);
                setPendingImage(null);
              }}
              className="text-xs text-red-500"
            >
              Remove
            </button>
          </div>
        )}
        <div className="flex items-center gap-2">
          <label className="cursor-pointer text-[#5D8AA8] p-2 hover:bg-gray-100 rounded-full">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImageSelect}
            />
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"
              />
            </svg>
          </label>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
            placeholder="Type symptoms..."
            className="flex-1 border rounded-full px-4 py-2 text-sm focus:outline-none focus:border-[#8FBC8F]"
          />
          <button
            onClick={handleSubmit}
            disabled={isLoading}
            className="text-white bg-[#5D8AA8] p-2 rounded-full disabled:opacity-50"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
              />
            </svg>
          </button>
        </div>
      </footer>

      {/* Emergency Modal */}
      {isEmergencyModalOpen && (
        <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-50 backdrop-blur-sm p-6">
          <div className="bg-white w-full rounded-2xl p-6 text-center shadow-2xl">
            <h2 className="text-[#D9534F] text-xl font-bold mb-4">Immediate Help</h2>
            <div className="space-y-3">
              <a
                href="tel:911"
                className="block w-full bg-[#D9534F] text-white py-3 rounded-xl font-bold"
              >
                🚨 Call 911
              </a>
              <a
                href="tel:9199628100"
                className="block w-full bg-[#2F4F4F] text-white py-3 rounded-xl font-bold"
              >
                🚓 UNC Police (919-962-8100)
              </a>
              <a
                href="tel:988"
                className="block w-full bg-[#4682B4] text-white py-3 rounded-xl font-bold"
              >
                💬 988 Crisis Line
              </a>
            </div>
            <button
              onClick={() => setIsEmergencyModalOpen(false)}
              className="mt-4 text-sm text-gray-500 underline"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}