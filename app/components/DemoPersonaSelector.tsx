'use client';

import { useState } from 'react';
import { DEMO_PERSONAS, type DemoPersona } from '../lib/demoPersonas';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (persona: DemoPersona) => void;
  onSelectQuestion: (question: string) => void;
}

export default function DemoPersonaSelector({ isOpen, onClose, onSelect, onSelectQuestion }: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!isOpen) return null;

  return (
    <div className="absolute inset-0 z-50 flex items-end" onClick={onClose}>
      <div
        className="w-full bg-white rounded-t-2xl shadow-2xl max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-amber-50 border-b border-amber-200 rounded-t-2xl flex-shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-amber-900">Demo Profiles</span>
            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-200 text-amber-800 tracking-wide">
              DEMO MODE
            </span>
          </div>
          <button
            onClick={onClose}
            className="text-amber-700 hover:text-amber-900 text-lg leading-none px-1"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {/* Persona cards */}
        <div className="overflow-y-auto flex-1 p-4 space-y-3">
          {DEMO_PERSONAS.map((persona) => {
            const isExpanded = expandedId === persona.id;
            return (
              <div
                key={persona.id}
                className="border border-gray-200 rounded-xl overflow-hidden"
              >
                {/* Card header row */}
                <div className="flex items-center gap-3 p-3">
                  <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-xl flex-shrink-0">
                    {persona.avatar}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-gray-900 text-sm">{persona.name}</div>
                    <div className="text-xs text-gray-500 truncate">{persona.subtitle}</div>
                  </div>
                  <button
                    onClick={() => onSelect(persona)}
                    className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[#8FBC8F] text-white flex-shrink-0"
                  >
                    Load
                  </button>
                </div>

                {/* Suggested questions toggle */}
                <button
                  onClick={() => setExpandedId(isExpanded ? null : persona.id)}
                  className="w-full flex items-center justify-between px-3 py-2 bg-gray-50 border-t border-gray-100 text-xs text-gray-500 hover:bg-gray-100"
                >
                  <span>Suggested questions</span>
                  <span>{isExpanded ? '▲' : '▼'}</span>
                </button>

                {isExpanded && (
                  <div className="px-3 py-2 space-y-1.5 border-t border-gray-100">
                    {persona.suggestedQuestions.map((q, i) => (
                      <button
                        key={i}
                        onClick={() => {
                          onSelectQuestion(q);
                          onClose();
                        }}
                        className="w-full text-left text-xs text-gray-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg px-3 py-2"
                      >
                        &ldquo;{q}&rdquo;
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer note */}
        <div className="px-4 py-2 text-center text-xs text-gray-400 border-t border-gray-100 flex-shrink-0">
          Profiles are fictional — for demonstration purposes only
        </div>
      </div>
    </div>
  );
}
