'use client';

import { useState, useRef, type ChangeEvent, type FormEvent } from 'react';

type Message = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
};

export default function CampusCare() {
  // Local chat state and simple handlers (replace with your AI hook/backend later)
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const messagesRef = useRef<HTMLDivElement | null>(null);

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    setInput(e.target.value);
  };

  const handleSubmit = (e?: FormEvent<HTMLFormElement>) => {
    if (e) e.preventDefault();
    if (!input.trim()) return;
    const userMsg: Message = { id: String(Date.now()), role: 'user', content: input.trim() };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    // Placeholder assistant response — replace with real AI call
    const botMsg: Message = { id: String(Date.now() + 1), role: 'assistant', content: "Thanks — I'll help triage that. Can you provide more details?" };
    setTimeout(() => setMessages((prev) => [...prev, botMsg]), 500);
  };

  const [isEmergencyModalOpen, setIsEmergencyModalOpen] = useState(false);

  return (
    <div className="flex flex-col h-screen max-w-md mx-auto bg-[#F4F7F6] shadow-lg relative overflow-hidden">
      
      {/* Top Header Bar */}
      <header className="flex justify-between items-center p-4 bg-[#8FBC8F] text-white shadow-md z-10">
        <div>
          <h1 className="font-semibold text-lg">CampusCare</h1>
          <p className="text-xs opacity-80">Triage & Self-Care Guide</p>
        </div>
        <button
          onClick={() => setIsEmergencyModalOpen(true)}
          className="bg-white text-[#D9534F] border-2 border-[#D9534F] px-3 py-1 rounded-full text-sm font-bold hover:bg-[#D9534F] hover:text-white transition-colors"
        >
          EMERGENCY
        </button>
      </header>

      {/* Chat Interface Area */}
      <main className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Initial Bot Greeting */}
        <div className="bg-[#5D8AA8] text-white p-3 rounded-2xl rounded-tl-sm max-w-[85%] shadow-sm">
          Hi there! I&apos;m CampusCare. I am here to help match you with the right level of care or provide safe home remedies. What symptoms are you dealing with today?
        </div>
        
        {/* Dynamic Messages from Vercel AI SDK */}
        {messages.map((m) => (
          <div
            key={m.id}
            className={`p-3 rounded-2xl max-w-[85%] shadow-sm ${
              m.role === 'user'
                ? 'bg-[#E0E0E0] text-[#333333] self-end rounded-br-sm ml-auto'
                : 'bg-[#5D8AA8] text-white self-start rounded-tl-sm'
            }`}
          >
            {m.content}
          </div>
        ))}
      </main>

      {/* Bottom Input Area */}
      <footer className="p-3 bg-white border-t border-gray-200 flex items-center gap-2">
        {/* Image Upload Button (Wired for LLaVA Vision Model) */}
        <label className="cursor-pointer text-[#5D8AA8] p-2 hover:bg-gray-100 rounded-full transition-colors">
          <input 
            type="file" 
            accept="image/*" 
            className="hidden" 
            onChange={(e) => {
              // Logic to handle image upload to LLaVA goes here
              console.log('Image selected for LLaVA analysis');
            }} 
          />
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        </label>
        
        {/* Text Input */}
        <form onSubmit={handleSubmit} className="flex-1 flex gap-2 items-center">
          <input
            value={input}
            onChange={handleInputChange}
            placeholder="Type your symptoms..."
            className="flex-1 border border-gray-300 rounded-full px-4 py-2 text-sm focus:outline-none focus:border-[#8FBC8F] focus:ring-1 focus:ring-[#8FBC8F]"
          />
          <button type="submit" className="text-white bg-[#5D8AA8] p-2 rounded-full hover:bg-[#4682B4] transition-colors">
            <svg className="w-5 h-5 ml-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
            </svg>
          </button>
        </form>
      </footer>

      {/* Persistent Emergency Triage Modal */}
      {isEmergencyModalOpen && (
        <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white w-[85%] p-6 rounded-2xl text-center shadow-2xl">
            <h2 className="text-[#D9534F] text-xl font-extrabold mb-2">Immediate Help</h2>
            <p className="text-gray-600 text-sm mb-5">
              If you are experiencing life-threatening symptoms like trouble breathing, chest pain, or a fever over 102°F, contact professional help right away.
            </p>
            <div className="space-y-3">
              {/* Note: You can customize these numbers based on your specific university dataset */}
              <a href="tel:911" className="block w-full bg-[#D9534F] hover:bg-red-700 text-white py-3 rounded-xl font-bold transition-colors">
                🚨 Call 911
              </a>
              <a href="tel:6174951212" className="block w-full bg-[#2F4F4F] hover:bg-gray-800 text-white py-3 rounded-xl font-bold transition-colors">
                🚓 Campus Police
              </a>
              <a href="tel:988" className="block w-full bg-[#4682B4] hover:bg-blue-700 text-white py-3 rounded-xl font-bold transition-colors">
                💬 Suicide Prevention Line
              </a>
            </div>
            <button
              onClick={() => setIsEmergencyModalOpen(false)}
              className="mt-5 text-sm text-gray-500 font-medium underline hover:text-gray-700"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}