import React from 'react';
import { VibeMode } from '../types.ts';
import { VIBE_MODES } from '../utils/vibeModes.ts';
import { Zap, Target, Sparkles, Feather, Flame, ArrowRight, Check } from 'lucide-react';

interface ModesViewProps {
  currentMode: VibeMode;
  onSelectMode: (mode: VibeMode) => void;
  onBackToChat: () => void;
}

export const ModesView: React.FC<ModesViewProps> = ({
  currentMode,
  onSelectMode,
  onBackToChat,
}) => {
  const getIcon = (id: VibeMode) => {
    switch (id) {
      case 'electric':
        return <Zap className="w-5 h-5 text-violet-400" />;
      case 'focus':
        return <Target className="w-5 h-5 text-cyan-400" />;
      case 'creative':
        return <Sparkles className="w-5 h-5 text-fuchsia-400" />;
      case 'zen':
        return <Feather className="w-5 h-5 text-emerald-400" />;
      case 'roast':
        return <Flame className="w-5 h-5 text-amber-400" />;
    }
  };

  const modeSamples: Record<VibeMode, { question: string; answer: string }> = {
    electric: {
      question: "Should I build a mobile app or a web app first?",
      answer: "Go responsive web first, full stop! Ship fast, test your core value loop in hours, iterate without waiting 48 hours for App Store approval, and let real user usage pull you into native apps when retention demands push notifications.",
    },
    focus: {
      question: "How should we handle distributed cache invalidation?",
      answer: "Use event-driven invalidation via change-data-capture (CDC) over a message broker (e.g. Kafka/Redis Pub/Sub) paired with bounded TTLs (time-to-live) as an invariant fallback to guarantee eventual consistency while eliminating cache stampedes.",
    },
    creative: {
      question: "Describe what silence feels like at 3 AM.",
      answer: "Silence at 3 AM isn't the absence of sound; it's a cathedral of frozen breath. The refrigerator hums like a distant submarine, and the shadows against the ceiling expand like ink blooming through dark linen.",
    },
    zen: {
      question: "I have 50 urgent tasks and zero energy.",
      answer: "Put down the list. Close your eyes for three slow breaths. Pick one single stone to move today—just one. The remaining forty-nine will wait, and your clarity will return.",
    },
    roast: {
      question: "Rate my startup pitch: 'Uber for artisanal sourdough bread'.",
      answer: "Congratulations, you managed to synthesize high unit economics failure with gluten intolerance in a single slide deck. Who is clamoring for a $28 half-loaf delivered lukewarm by a gig worker in a Honda Civic?",
    },
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 md:p-8 max-w-5xl mx-auto space-y-8 animate-in fade-in duration-300">
      <div className="text-center space-y-3">
        <h1 className="text-3xl font-extrabold tracking-tight text-neutral-100">
          Hipe Vibe Architecture
        </h1>
        <p className="text-sm text-neutral-400 max-w-xl mx-auto">
          Hipe isn&apos;t a one-dimensional chatbot. Shift between five distinctive cognitive wavelengths tailored to your exact creative, analytical, or candid needs.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(Object.keys(VIBE_MODES) as VibeMode[]).map((modeKey) => {
          const vibe = VIBE_MODES[modeKey];
          const isSelected = currentMode === modeKey;
          const sample = modeSamples[modeKey];

          return (
            <div
              key={modeKey}
              onClick={() => onSelectMode(modeKey)}
              className={`p-5 rounded-xl border transition-all cursor-pointer relative flex flex-col justify-between ${
                isSelected
                  ? 'bg-neutral-900/90 border-violet-500/80 shadow-lg shadow-violet-950/40 ring-1 ring-violet-500/50'
                  : 'bg-neutral-900/40 border-neutral-800/80 hover:border-neutral-700 hover:bg-neutral-900/60'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-neutral-950 border border-neutral-800">
                      {getIcon(modeKey)}
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-neutral-100">{vibe.name}</h3>
                      <p className="text-xs text-neutral-400">{vibe.tagline}</p>
                    </div>
                  </div>

                  {isSelected && (
                    <div className="flex items-center gap-1 text-xs font-semibold text-violet-400 bg-violet-950/60 border border-violet-800 px-2 py-0.5 rounded-full">
                      <Check className="w-3 h-3" />
                      Active
                    </div>
                  )}
                </div>

                <p className="text-xs text-neutral-300 leading-relaxed mb-4">
                  {vibe.description}
                </p>

                {/* Sample Dialogue Box */}
                <div className="p-3 rounded-lg bg-neutral-950/70 border border-neutral-800/70 text-xs space-y-2">
                  <div className="text-neutral-400 font-medium">
                    <span className="text-neutral-500">Q:</span> &ldquo;{sample.question}&rdquo;
                  </div>
                  <div className="text-neutral-200 pl-3 border-l border-neutral-800 leading-relaxed italic">
                    &ldquo;{sample.answer}&rdquo;
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-neutral-800/60 flex items-center justify-between">
                <span className="text-[11px] text-neutral-500">
                  {isSelected ? 'Currently tuned to Hipe' : 'Click to activate vibe'}
                </span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectMode(modeKey);
                    onBackToChat();
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    isSelected
                      ? 'bg-violet-600 text-white'
                      : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white'
                  }`}
                >
                  <span>Select & Chat</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="text-center pt-2">
        <button
          onClick={onBackToChat}
          className="px-5 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-sm font-medium text-neutral-200 transition-colors"
        >
          Return to Conversation
        </button>
      </div>
    </div>
  );
};
