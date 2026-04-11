'use client';

import { useState, useRef, useEffect, type ChangeEvent } from 'react';

type TriageLevel = 0 | 1 | 2 | 3 | 4;
type MessageRole = 'user' | 'assistant' | 'system';

type Message = {
  id: string;
  role: MessageRole;
  content: string;
  triageLevel?: TriageLevel;
  questionScript?: string[];
};

type SessionContext = {
  age: string;
  knownAllergies: string;
  currentMedications: string;
  relevantHistory: string;
};

type ChatResponse = {
  message: string;
  triage_level: TriageLevel;
  question_script: string[];
  show_emergency_modal: boolean;
};

const TRIAGE_COLORS: Record<TriageLevel, string> = {
  0: '', // For "gathering" state, no badge
  1: 'bg-green-100 border-green-400 text-green-900',
  2: 'bg-blue-100 border-blue-400 text-blue-900',
  3: 'bg-yellow-100 border-yellow-500 text-yellow-900',
  4: 'bg-red-100 border-red-500 text-red-900',
};

const TRIAGE_LABELS: Record<TriageLevel, string> = {
  0: 'Gathering info...', // For "gathering" state no badge
  1: 'Self-Care',
  2: 'Mental Health / Counseling',
  3: 'Urgent Care (48–72 hrs)',
  4: '🚨 Emergency',
};

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isEmergencyModalOpen, setIsEmergencyModalOpen] = useState(false);
  const [isContextModalOpen, setIsContextModalOpen] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [pendingImage, setPendingImage] = useState<File | null>(null);

  const [sessionContext, setSessionContext] = useState<SessionContext>({
    age: '',
    knownAllergies: '',
    currentMedications: '',
    relevantHistory: '',
  });

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const buildSessionContextString = (): string => {
    const parts: string[] = [];
    if (sessionContext.age) parts.push(`Age: ${sessionContext.age}`);
    if (sessionContext.knownAllergies) parts.push(`Known allergies: ${sessionContext.knownAllergies}`);
    if (sessionContext.currentMedications) parts.push(`Current medications: ${sessionContext.currentMedications}`);
    if (sessionContext.relevantHistory) parts.push(`Relevant health history: ${sessionContext.relevantHistory}`);
    return parts.join(' | ');
  };

  const buildHistory = () =>
    messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));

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
      const res = await fetch('http://localhost:8000/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_input: trimmed,
          conversation_history: buildHistory(),
          session_context: buildSessionContextString(),
        }),
      });

      if (!res.ok) throw new Error(`Server error: ${res.status}`);

      const assistantMsgId = (Date.now() + 1).toString();
      let accumulatedMessage = '';
      let responseData: ChatResponse | null = null;

      // Read stream line by line
      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      if (!reader) throw new Error('No response body');

      let buffer = '';
      let updateTimer: NodeJS.Timeout | null = null;
      const BATCH_UPDATE_INTERVAL = 100; // ms - batch updates to reduce re-renders

      const flushUpdate = () => {
        if (updateTimer) clearTimeout(updateTimer);
        if (!accumulatedMessage) return; // don't render empty bubble
        setMessages((prev) => {
          const exists = prev.find((msg) => msg.id === assistantMsgId);
          if (exists) {
            return prev.map((msg) =>
              msg.id === assistantMsgId
                ? { ...msg, content: accumulatedMessage }
                : msg
            );
          } else {
            // First chunk — create the message now
            return [
              ...prev,
              {
                id: assistantMsgId,
                role: 'assistant' as MessageRole,
                content: accumulatedMessage,
                triageLevel: 0 as TriageLevel,
              },
            ];
          }
        });
      };

      const scheduleUpdate = () => {
        if (updateTimer) clearTimeout(updateTimer);
        updateTimer = setTimeout(flushUpdate, BATCH_UPDATE_INTERVAL);
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');

        // Process all complete lines
        for (let i = 0; i < lines.length - 1; i++) {
          const line = lines[i].trim();
          if (!line) continue;

          try {
            const event = JSON.parse(line);

            if (event.type === 'chunk') {
              // Accumulate message chunks
              accumulatedMessage += event.content;
              // Batch updates instead of updating on every chunk
              scheduleUpdate();
            } else if (event.type === 'complete') {
              // Store final response data
              responseData = event.data;
            } else if (event.type === 'error') {
              throw new Error(event.message);
            }
          } catch (e) {
            // Skip lines that aren't valid JSON
            console.warn('Failed to parse stream line:', line, e);
          }
        }

        // Keep incomplete line in buffer
        buffer = lines[lines.length - 1];
      }

      // After the while loop, strip prefix from accumulated message
      accumulatedMessage = accumulatedMessage
        .replace(/^(TRIAGE:\s*Level\s*[1-4]|GATHERING:)\s*\n?/i, '')
        .trim();
      flushUpdate();

      // Flush any pending updates
      if (updateTimer) clearTimeout(updateTimer);
      flushUpdate();

      // Process any remaining buffer
      if (buffer.trim()) {
        try {
          const event = JSON.parse(buffer);
          if (event.type === 'complete') {
            responseData = event.data;
          }
        } catch (e) {
          console.warn('Failed to parse final buffer:', buffer, e);
        }
      }

      // Update message with final data
      if (responseData) {
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMsgId
              ? {
                  ...msg,
                  content: responseData!.message || accumulatedMessage,
                  triageLevel: responseData!.triage_level ?? 0,
                  questionScript: responseData!.question_script,
                }
              : msg
          )
        );
        if (responseData.show_emergency_modal) {
          setIsEmergencyModalOpen(true);
        }
      } else {
        // complete event never arrived — show whatever we accumulated
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantMsgId
              ? {
                  ...msg,
                  // Strip the TRIAGE:/GATHERING: prefix if it leaked into the stream
                  content: accumulatedMessage
                    .replace(/^(TRIAGE:\s*Level\s*[1-4]|GATHERING:)\s*\n?/i, '')
                    .trim(),
                  triageLevel: 0,
                }
              : msg
          )
        );
      }
    } catch (err) {
      console.error('Chat error:', err);
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      console.error('Error details:', errorMessage);
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: `Connection error: ${errorMessage}. Check browser console for details.`,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleImageSubmit = async (file: File, description: string) => {
    const userMsg: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: description ? `[Image uploaded] ${description}` : '[Image uploaded for visual triage]',
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setImagePreview(null);
    setPendingImage(null);
    setIsLoading(true);

    try {
      const formData = new FormData();
      formData.append('image', file);
      formData.append('symptom_description', description);
      formData.append('session_context', buildSessionContextString()); 


      const res = await fetch('http://localhost:8000/api/triage-image', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) throw new Error(`Server error: ${res.status}`);
      const data = await res.json();

      if (data.show_emergency_modal) setIsEmergencyModalOpen(true);

      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: data.message,
          triageLevel: data.triage_level,
        },
      ]);
    } catch (err) {
      console.error('Image error:', err);
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: "I couldn't analyze the image. Please describe what you're seeing in text.",
        },
      ]);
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

  const hasSessionContext = Object.values(sessionContext).some((v) => v.trim());

  return (
    <div className="flex flex-col h-screen max-w-md mx-auto bg-[#F4F7F6] shadow-lg relative overflow-hidden">

      {/* Header */}
      <header className="flex justify-between items-center p-4 bg-[#8FBC8F] text-white shadow-md z-10">
        <div className="flex items-center gap-2">
          <div>
            <h1 className="font-semibold text-lg">CampusCare</h1>
            <p className="text-xs opacity-80">Triage & Self-Care Guide</p>
          </div>
          <button
            onClick={() => setIsContextModalOpen(true)}
            className={`ml-2 px-2 py-1 rounded-full text-xs font-medium border transition-colors ${
              hasSessionContext
                ? 'bg-white text-[#5D8AA8] border-white'
                : 'bg-transparent text-white border-white/60 hover:border-white'
            }`}
          >
            {hasSessionContext ? '✓ My Info' : '+ My Info'}
          </button>
        </div>
        <button
          onClick={() => setIsEmergencyModalOpen(true)}
          className="bg-white text-[#D9534F] border-2 border-[#D9534F] px-3 py-1 rounded-full text-sm font-bold hover:bg-[#D9534F] hover:text-white transition-colors"
        >
          EMERGENCY
        </button>
      </header>

      {/* Chat Area */}
      <main className="flex-1 overflow-y-auto p-4 space-y-4">
        <div className="bg-[#5D8AA8] text-white p-3 rounded-2xl rounded-tl-sm max-w-[85%] shadow-sm">
          Hi! I&apos;m CampusCare. I can help figure out the right level of care for what you&apos;re feeling,
          suggest home remedies, or help you prep questions for a clinic visit. What&apos;s going on today?
        </div>

        {!hasSessionContext && (
          <div className="text-center">
            <button
              onClick={() => setIsContextModalOpen(true)}
              className="text-xs text-[#5D8AA8] underline hover:text-[#4682B4]"
            >
              Optionally add health info (allergies, meds) for better triage →
            </button>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            {m.content && (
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
            {m.triageLevel !== undefined && m.triageLevel > 0 && m.role === 'assistant' && (
              <div className={`mt-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${TRIAGE_COLORS[m.triageLevel]}`}>
                {TRIAGE_LABELS[m.triageLevel]}
              </div>
            )}

            {m.questionScript && m.questionScript.length > 0 && (
              <div className="mt-2 max-w-[85%] bg-white border border-[#8FBC8F] rounded-xl p-3 shadow-sm">
                <p className="text-xs font-semibold text-[#2F4F4F] mb-2">📋 Questions to bring to your visit:</p>
                <ol className="text-xs text-gray-700 space-y-1 list-decimal list-inside">
                  {m.questionScript.map((q, i) => (
                    <li key={i}>{q}</li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        ))}

        {isLoading && (
          <div className="bg-[#5D8AA8] text-white p-3 rounded-2xl rounded-tl-sm max-w-[85%] shadow-sm">
            <span className="animate-pulse">Thinking...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </main>

      {/* Image Preview Bar */}
      {imagePreview && (
        <div className="px-3 py-2 bg-white border-t border-gray-200 flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imagePreview} alt="Preview" className="w-12 h-12 object-cover rounded-lg border" />
          <p className="text-xs text-gray-500 flex-1">Image ready — add a description or send now</p>
          <button
            onClick={() => { setImagePreview(null); setPendingImage(null); }}
            className="text-gray-400 hover:text-gray-600 text-lg leading-none"
          >
            ×
          </button>
        </div>
      )}

      {/* Input Footer — NO <form> tag, button uses onClick */}
      <footer className="p-3 bg-white border-t border-gray-200 flex items-center gap-2">
        <label className="cursor-pointer text-[#5D8AA8] p-2 hover:bg-gray-100 rounded-full transition-colors">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleImageSelect}
          />
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2"
              d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        </label>

        <div className="flex-1 flex gap-2 items-center">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={pendingImage ? 'Describe the image (optional)...' : 'Type your symptoms...'}
            className="flex-1 border border-gray-300 rounded-full px-4 py-2 text-sm focus:outline-none focus:border-[#8FBC8F] focus:ring-1 focus:ring-[#8FBC8F]"
          />
          <button
            onClick={handleSubmit}
            disabled={isLoading || (!input.trim() && !pendingImage)}
            className="text-white bg-[#5D8AA8] p-2 rounded-full hover:bg-[#4682B4] disabled:opacity-40 transition-colors"
          >
            <svg className="w-5 h-5 ml-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
            </svg>
          </button>
        </div>
      </footer>

      {/* Session Context Modal */}
      {isContextModalOpen && (
        <div className="absolute inset-0 bg-black/60 flex items-end justify-center z-50 backdrop-blur-sm">
          <div className="bg-white w-full rounded-t-2xl p-6 shadow-2xl max-h-[80vh] overflow-y-auto">
            <h2 className="text-[#2F4F4F] text-lg font-bold mb-1">Your Health Info</h2>
            <p className="text-xs text-gray-500 mb-4">
              This info is only used during this chat session and is never saved or stored.
            </p>
            <div className="space-y-3">
              {(
                [
                  { key: 'age', label: 'Age', placeholder: 'e.g. 20' },
                  { key: 'knownAllergies', label: 'Known allergies', placeholder: 'e.g. penicillin, peanuts' },
                  { key: 'currentMedications', label: 'Current medications', placeholder: 'e.g. birth control, Adderall' },
                  { key: 'relevantHistory', label: 'Relevant health history', placeholder: 'e.g. asthma, diabetes' },
                ] as { key: keyof SessionContext; label: string; placeholder: string }[]
              ).map(({ key, label, placeholder }) => (
                <div key={key}>
                  <label className="text-xs font-medium text-gray-600 block mb-1">{label}</label>
                  <input
                    value={sessionContext[key]}
                    onChange={(e) => setSessionContext((prev) => ({ ...prev, [key]: e.target.value }))}
                    placeholder={placeholder}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#8FBC8F]"
                  />
                </div>
              ))}
            </div>
            <div className="flex gap-2 mt-5">
              <button
                onClick={() => setIsContextModalOpen(false)}
                className="flex-1 bg-[#8FBC8F] text-white py-2 rounded-xl font-semibold text-sm"
              >
                Save for this session
              </button>
              <button
                onClick={() => {
                  setSessionContext({ age: '', knownAllergies: '', currentMedications: '', relevantHistory: '' });
                  setIsContextModalOpen(false);
                }}
                className="px-4 py-2 text-sm text-gray-500 underline"
              >
                Clear
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Emergency Modal */}
      {isEmergencyModalOpen && (
        <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white w-[85%] p-6 rounded-2xl text-center shadow-2xl">
            <h2 className="text-[#D9534F] text-xl font-extrabold mb-2">Immediate Help</h2>
            <p className="text-gray-600 text-sm mb-5">
              If you&apos;re experiencing life-threatening symptoms — trouble breathing, chest pain,
              thoughts of self-harm, or a fever over 103°F — please contact help right now.
            </p>
            <div className="space-y-3">
              <a href="tel:911" className="block w-full bg-[#D9534F] hover:bg-red-700 text-white py-3 rounded-xl font-bold transition-colors">
                🚨 Call 911
              </a>
              <a href="tel:9199628100" className="block w-full bg-[#2F4F4F] hover:bg-gray-800 text-white py-3 rounded-xl font-bold transition-colors">
                🚓 Campus Police (UNC: 919-962-8100)
              </a>
              <a href="tel:988" className="block w-full bg-[#4682B4] hover:bg-blue-700 text-white py-3 rounded-xl font-bold transition-colors">
                💬 988 Crisis & Suicide Lifeline
              </a>
            </div>
            <button
              onClick={() => setIsEmergencyModalOpen(false)}
              className="mt-5 text-sm text-gray-500 font-medium underline hover:text-gray-700"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}