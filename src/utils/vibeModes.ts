import { VibeConfig, VibeMode } from '../types.ts';

export const VIBE_MODES: Record<VibeMode, VibeConfig> = {
  electric: {
    id: 'electric',
    name: 'Electric Spark',
    tagline: 'Charismatic, quick-witted, punchy & high-energy',
    color: 'text-violet-400',
    borderAccent: 'border-violet-500/40',
    badgeBg: 'bg-violet-500/10 text-violet-300 border-violet-500/20',
    iconName: 'Zap',
    description: 'Dynamic intelligence packed with vibrant enthusiasm, clever solutions, and magnetic prose.',
  },
  focus: {
    id: 'focus',
    name: 'Deep Focus',
    tagline: 'Architectural, rigorous, thorough & precise',
    color: 'text-cyan-400',
    borderAccent: 'border-cyan-500/40',
    badgeBg: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/20',
    iconName: 'Target',
    description: 'First-principles logic, exhaustive edge-case inspection, and deep analytical reasoning.',
  },
  creative: {
    id: 'creative',
    name: 'Creative Surge',
    tagline: 'Visionary, metaphorical, poetic & inventive',
    color: 'text-fuchsia-400',
    borderAccent: 'border-fuchsia-500/40',
    badgeBg: 'bg-fuchsia-500/10 text-fuchsia-300 border-fuchsia-500/20',
    iconName: 'Sparkles',
    description: 'Sparks unconventional ideas, world-building, high-concept analogies, and imaginative leaps.',
  },
  zen: {
    id: 'zen',
    name: 'Zen Master',
    tagline: 'Minimalist, tranquil, centered & lucid',
    color: 'text-emerald-400',
    borderAccent: 'border-emerald-500/40',
    badgeBg: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
    iconName: 'Feather',
    description: 'Distills complex cognitive overload into calm, serene, essential wisdom.',
  },
  roast: {
    id: 'roast',
    name: 'Roast & Real-Talk',
    tagline: 'Playfully savage, honest & humorously raw',
    color: 'text-amber-400',
    borderAccent: 'border-amber-500/40',
    badgeBg: 'bg-amber-500/10 text-amber-300 border-amber-500/20',
    iconName: 'Flame',
    description: 'Cuts through buzzwords and clichés with wicked comedic wit while offering brilliant fixes.',
  },
};

export const STARTER_PROMPTS = [
  {
    category: 'Brainstorm',
    title: 'Disruptive Concept',
    prompt: 'Brainstorm 3 radical, counter-intuitive consumer tech product concepts that could realistically take off next year.',
    mode: 'creative' as VibeMode,
  },
  {
    category: 'Code & Build',
    title: 'Architecture Review',
    prompt: 'How do you design a scalable event-driven distributed pipeline with zero-data-loss guarantees? Give me an architectural blueprint.',
    mode: 'focus' as VibeMode,
  },
  {
    category: 'Vibe Check',
    title: 'Roast My Routine',
    prompt: 'Roast my daily routine: I wake up at 11am, scroll social media for 45 minutes, drink cold brew, write two lines of code, and call it a day.',
    mode: 'roast' as VibeMode,
  },
  {
    category: 'Wisdom',
    title: 'Mental Clarity',
    prompt: 'I feel overwhelmed by too many competing priorities. Give me a 3-step mental model to regain absolute stillness and focus.',
    mode: 'zen' as VibeMode,
  },
  {
    category: 'Electric Pitch',
    title: 'High-Stakes Hook',
    prompt: 'Write an electric, magnetic 30-second elevator pitch for an ambitious AI startup that will hook seasoned investors immediately.',
    mode: 'electric' as VibeMode,
  },
];
