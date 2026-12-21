import React, { useState } from 'react';
import {
  ArrowRight,
  Brain,
  Globe,
  MessageSquare,
  Sliders,
  Sparkles,
  UserCheck,
  Volume2,
  Shield,
  Lock,
} from 'lucide-react';
import { HipeOrb } from './HipeOrb.tsx';

interface LandingPageProps {
  onOpenSignUp: () => void;
  onOpenSignIn: () => void;
  onOpenLegal: (doc: 'terms' | 'privacy') => void;
}

type PreviewTab = 'chat' | 'memory' | 'modes';

const FEATURES = [
  {
    title: 'Intelligent AI Conversations',
    description:
      'Stream fast, context-aware answers across coding, research, and multi-step planning with automatic model routing and recovery.',
    icon: MessageSquare,
    span: 'lg:col-span-2',
    accent: 'text-violet-400',
  },
  {
    title: 'Memory Vault',
    description:
      'Your assistant retains key preferences, ongoing projects, and goals across sessions—editable and deletable at any time.',
    icon: Brain,
    span: 'lg:col-span-1',
    accent: 'text-blue-400',
  },
  {
    title: 'Creative Surge',
    description:
      'Brainstorm sharper angles, product concepts, and original drafts without falling into repetitive templates.',
    icon: Sparkles,
    span: 'lg:col-span-1',
    accent: 'text-violet-300',
  },
  {
    title: 'Multiple Vibe Modes',
    description:
      'Switch instantly between Electric, Focus, Creative, Zen, and Roast so tone and reasoning depth match your current task.',
    icon: Sliders,
    span: 'lg:col-span-1',
    accent: 'text-indigo-400',
  },
  {
    title: 'Custom Voice Tones',
    description:
      'Listen to replies in Kore, Puck, Fenrir, or Zephyr voices and dictate directly with live microphone transcription.',
    icon: Volume2,
    span: 'lg:col-span-1',
    accent: 'text-blue-300',
  },
  {
    title: 'Web Search',
    description:
      'Pull current facts and cited sources when timely information matters, with graceful continuity when search limits apply.',
    icon: Globe,
    span: 'lg:col-span-2',
    accent: 'text-cyan-400',
  },
  {
    title: 'Personalized AI Experience',
    description:
      'Configure custom instructions, default vibe, reasoning depth, and voice inside a private workspace owned solely by your account.',
    icon: UserCheck,
    span: 'lg:col-span-1',
    accent: 'text-violet-400',
  },
];

const STEPS = [
  {
    number: '01.',
    title: 'Create your personal Hipe account',
    detail: 'Sign up with your email and password or Google account to receive your own isolated workspace.',
  },
  {
    number: '02.',
    title: 'Customize your AI experience',
    detail: 'Choose your preferred vibe mode, voice tone, reasoning depth, and custom instructions.',
  },
  {
    number: '03.',
    title: 'Start conversations and build your personal AI memory',
    detail: 'Ask questions, talk by voice, and let your private Memory Vault retain what matters to you.',
  },
  {
    number: '04.',
    title: 'Access your assistant whenever you sign in',
    detail: 'Pick up right where you left off across devices with your history and settings securely synced.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  onOpenSignUp,
  onOpenSignIn,
  onOpenLegal,
}) => {
  const [previewTab, setPreviewTab] = useState<PreviewTab>('chat');

  return (
    <div className="min-h-screen bg-[#060609] text-neutral-100 flex flex-col overflow-x-hidden">
      {/* Top Bar Contract: [Brand wordmark] — [Nav links] — [Primary action] */}
      <header className="sticky top-0 z-40 h-16 border-b border-neutral-900/90 bg-[#060609]/85 backdrop-blur-md">
        <div className="max-w-6xl mx-auto h-full px-5 md:px-8 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 group"
            aria-label="Hipe AI Home"
          >
            <HipeOrb size="sm" state="idle" showHalo={false} />
            <span className="text-lg font-bold tracking-tight text-neutral-100 group-hover:text-violet-300 transition-colors whitespace-nowrap shrink-0">
              Hipe
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-neutral-400">
            <a
              href="#features"
              className="hover:text-neutral-100 transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              className="hover:text-neutral-100 transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#privacy"
              className="hover:text-neutral-100 transition-colors whitespace-nowrap shrink-0"
            >
              Privacy
            </a>
            <button
              type="button"
              onClick={onOpenSignIn}
              className="hover:text-neutral-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenSignUp}
              className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 active:scale-[0.98] text-xs md:text-sm font-semibold text-white transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              Create Account
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-neutral-900">
          {/* Generated Atmospheric Artwork Backdrop */}
          <div className="absolute inset-0 pointer-events-none">
            <img
              src="/src/assets/images/hipe_hero_backdrop_1797867856094.jpg"
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-right opacity-65"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#060609] via-[#060609]/85 to-[#060609]/35" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#060609] via-transparent to-[#060609]/40" />
          </div>

          <div className="relative max-w-6xl mx-auto px-5 md:px-8 pt-16 pb-20 md:pt-24 md:pb-28 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
            {/* Hero Copy */}
            <div className="lg:col-span-6 space-y-6">
              <div className="text-xs font-medium text-violet-400 tracking-wide">
                Personal AI Companion · Private Workspaces
              </div>

              <h1
                className="font-bold tracking-tight text-neutral-50 text-balance leading-[1.06]"
                style={{ fontSize: 'clamp(2.4rem, 4.5vw, 3.85rem)' }}
              >
                Meet Hipe. Your Intelligence, Unleashed.
              </h1>

              <p className="text-base md:text-lg text-neutral-300 leading-relaxed max-w-xl">
                An intelligent AI companion designed to think, create, remember, and help you accomplish more.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onOpenSignUp}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-violet-600 hover:bg-violet-500 active:scale-[0.98] text-sm font-semibold text-white transition-all shadow-lg shadow-violet-950/60 whitespace-nowrap cursor-pointer"
                >
                  <span>Create Your Free Account</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onOpenSignIn}
                  className="inline-flex items-center justify-center px-6 py-3 rounded-xl bg-neutral-900/90 hover:bg-neutral-800 border border-neutral-800 hover:border-neutral-700 text-sm font-medium text-neutral-100 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Sign In
                </button>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-400">
                <span>Free plan included</span>
                <span aria-hidden="true">·</span>
                <span>Private Memory Vault</span>
                <span aria-hidden="true">·</span>
                <span>No credit card required</span>
              </div>
            </div>

            {/* Interactive Interface Preview */}
            <div className="lg:col-span-6">
              <div className="rounded-2xl bg-[#0c0c12]/95 border border-neutral-800/90 shadow-2xl shadow-black/70 overflow-hidden backdrop-blur-sm">
                {/* Preview Window Header */}
                <div className="px-4 py-3 border-b border-neutral-800/80 flex items-center justify-between gap-4 bg-[#0a0a0f]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <HipeOrb size="sm" state="idle" showHalo={false} />
                    <span className="text-sm font-semibold text-neutral-100 whitespace-nowrap">
                      Hipe Workspace
                    </span>
                  </div>

                  <div className="flex items-center gap-1 p-1 rounded-lg bg-neutral-900 border border-neutral-800/80">
                    {(
                      [
                        { id: 'chat', label: 'Chat' },
                        { id: 'memory', label: 'Memory' },
                        { id: 'modes', label: 'Vibes' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPreviewTab(tab.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          previewTab === tab.id
                            ? 'bg-neutral-800 text-neutral-100'
                            : 'text-neutral-400 hover:text-neutral-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Preview Body */}
                <div className="p-5 min-h-[296px] flex flex-col justify-between gap-4">
                  {previewTab === 'chat' && (
                    <div className="space-y-4">
                      <div className="flex justify-end">
                        <div className="max-w-[85%] px-4 py-2.5 rounded-2xl rounded-tr-sm bg-violet-600/20 border border-violet-500/30 text-sm text-neutral-100">
                          Help me outline my Q1 product launch and keep it aligned with my design preferences.
                        </div>
                      </div>

                      <div className="space-y-2.5 text-sm text-neutral-300 leading-relaxed">
                        <div className="text-xs text-blue-400 font-medium">
                          Focus Mode · Recalled 2 relevant memories
                        </div>
                        <p>
                          Here is a lean 3-week launch plan structured around your preference for minimalist dark interfaces and crisp copy:
                        </p>
                        <ul className="space-y-1.5 text-neutral-300 pl-4 list-disc marker:text-violet-400">
                          <li>Week 1: Finalize onboarding flow and empty-state guidance.</li>
                          <li>Week 2: Open early access with daily usage feedback checkpoints.</li>
                          <li>Week 3: Publish landing walkthrough and invite general signups.</li>
                        </ul>
                      </div>
                    </div>
                  )}

                  {previewTab === 'memory' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs text-neutral-400">
                        <span>Private Memory Vault</span>
                        <span className="font-mono tabular-nums">3 saved entries</span>
                      </div>
                      <div className="divide-y divide-neutral-800/80 border border-neutral-800/80 rounded-xl overflow-hidden bg-neutral-950/60">
                        {[
                          { cat: 'Preference', text: 'Prefers concise, direct feedback with clear next steps.', pinned: true },
                          { cat: 'Project', text: 'Launching a personal productivity app in Q1.', pinned: false },
                          { cat: 'Identity', text: 'Builds full-stack TypeScript web applications.', pinned: false },
                        ].map((m, i) => (
                          <div key={i} className="p-3.5 space-y-1">
                            <div className="text-xs text-neutral-400 flex items-center gap-2">
                              <span className="text-violet-400 font-medium">{m.cat}</span>
                              {m.pinned && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-blue-400">Pinned</span>
                                </>
                              )}
                            </div>
                            <p className="text-sm text-neutral-200">{m.text}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {previewTab === 'modes' && (
                    <div className="space-y-3">
                      <div className="text-xs text-neutral-400">
                        Choose how Hipe thinks and responds
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {[
                          { name: 'Electric', desc: 'Bold, energetic clarity and rapid ideation.' },
                          { name: 'Focus', desc: 'Zero fluff. Direct answers and tight execution.' },
                          { name: 'Creative Surge', desc: 'Original concepts and lateral thinking.' },
                          { name: 'Zen', desc: 'Calm, reflective perspective for complex choices.' },
                        ].map((mode, idx) => (
                          <div
                            key={mode.name}
                            className={`p-3 rounded-xl border ${
                              idx === 0
                                ? 'bg-violet-950/30 border-violet-500/40'
                                : 'bg-neutral-950/60 border-neutral-800/80'
                            }`}
                          >
                            <div className="text-sm font-semibold text-neutral-100">{mode.name}</div>
                            <p className="text-xs text-neutral-400 mt-1">{mode.desc}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="pt-3 border-t border-neutral-800/70 flex items-center justify-between text-xs text-neutral-500">
                    <span>Isolated per account</span>
                    <button
                      type="button"
                      onClick={onOpenSignUp}
                      className="text-violet-400 hover:text-violet-300 font-medium transition-colors cursor-pointer"
                    >
                      Open your own workspace
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features Section — Asymmetric Bento Grid */}
        <section id="features" className="max-w-6xl mx-auto px-5 md:px-8 py-20 md:py-24 space-y-12">
          <div className="max-w-2xl space-y-3">
            <div className="text-xs font-medium text-blue-400 tracking-wide">Capabilities</div>
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-neutral-100 text-balance">
              Everything you need from a personal AI companion.
            </h2>
            <p className="text-sm md:text-base text-neutral-400 leading-relaxed">
              Built for deep thinking, faster execution, and lasting context that stays private to your account.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <article
                  key={feature.title}
                  className={`${feature.span} p-6 rounded-2xl bg-[#0c0c12] border border-neutral-800/80 hover:border-neutral-700/90 transition-colors flex flex-col justify-between gap-4`}
                >
                  <div className="space-y-3">
                    <div className="w-10 h-10 rounded-xl bg-neutral-900 border border-neutral-800 flex items-center justify-center">
                      <Icon className={`w-5 h-5 ${feature.accent}`} />
                    </div>
                    <h3 className="text-lg font-semibold text-neutral-100">{feature.title}</h3>
                    <p className="text-sm text-neutral-400 leading-relaxed">{feature.description}</p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* How It Works */}
        <section
          id="how-it-works"
          className="border-y border-neutral-900 bg-[#08080c]"
        >
          <div className="max-w-6xl mx-auto px-5 md:px-8 py-20 md:py-24 space-y-12">
            <div className="max-w-2xl space-y-3">
              <div className="text-xs font-medium text-violet-400 tracking-wide">How It Works</div>
              <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-neutral-100 text-balance">
                Ready in minutes. Built to grow with you.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {STEPS.map((step) => (
                <div
                  key={step.number}
                  className="pt-5 border-t border-neutral-800 space-y-2.5"
                >
                  <div className="text-sm font-mono font-semibold text-violet-400 tabular-nums">
                    {step.number}
                  </div>
                  <h3 className="text-base font-semibold text-neutral-100 leading-snug">
                    {step.title}
                  </h3>
                  <p className="text-sm text-neutral-400 leading-relaxed">{step.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Privacy & Account Isolation Assurance */}
        <section id="privacy" className="max-w-6xl mx-auto px-5 md:px-8 py-20 space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-3">
              <div className="text-xs font-medium text-blue-400 tracking-wide">Privacy by Design</div>
              <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-neutral-100 text-balance">
                Your conversations and memories stay strictly yours.
              </h2>
            </div>
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
                  <Lock className="w-4 h-4 text-violet-400" />
                  <span>Verified Account Isolation</span>
                </div>
                <p className="text-sm text-neutral-400 leading-relaxed">
                  Every API call and database record is scoped to your authenticated user ID. Other accounts can never access your history or Memory Vault.
                </p>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-neutral-100">
                  <Shield className="w-4 h-4 text-blue-400" />
                  <span>Full Control Over Data</span>
                </div>
                <p className="text-sm text-neutral-400 leading-relaxed">
                  Edit or forget individual memories, export any conversation as Markdown, or permanently delete your account whenever you choose.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="max-w-6xl mx-auto px-5 md:px-8 pb-24">
          <div className="rounded-3xl bg-gradient-to-br from-[#12101f] via-[#0c0d16] to-[#0a1020] border border-neutral-800/90 px-6 py-16 md:px-14 md:py-20 text-center space-y-6">
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-neutral-50 text-balance max-w-2xl mx-auto">
              Your AI. Your Workspace. Your Intelligence.
            </h2>
            <p className="text-sm md:text-base text-neutral-300 max-w-xl mx-auto">
              Create your free account to start private conversations, customize your vibe modes, and build your personal Memory Vault.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenSignUp}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-violet-600 hover:bg-violet-500 active:scale-[0.98] text-sm font-semibold text-white transition-all shadow-lg shadow-violet-950/60 cursor-pointer"
              >
                <span>Get Started with Hipe</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenSignIn}
                className="px-6 py-3 rounded-xl bg-neutral-900/90 hover:bg-neutral-800 border border-neutral-700/80 text-sm font-medium text-neutral-100 transition-colors cursor-pointer"
              >
                Sign In
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-neutral-900 bg-[#050507]">
        <div className="max-w-6xl mx-auto px-5 md:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-neutral-500">
          <div className="flex items-center gap-2.5">
            <span className="font-semibold text-neutral-200">Hipe AI</span>
            <span aria-hidden="true">·</span>
            <span>Personal AI Workspace</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => onOpenLegal('terms')}
              className="hover:text-neutral-200 transition-colors cursor-pointer"
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal('privacy')}
              className="hover:text-neutral-200 transition-colors cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={onOpenSignIn}
              className="hover:text-neutral-200 transition-colors cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
