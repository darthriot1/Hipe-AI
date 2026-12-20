import React from 'react';

interface HipeOrbProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  state?: 'idle' | 'thinking' | 'speaking';
  onClick?: () => void;
  className?: string;
  showHalo?: boolean;
}

export const HipeOrb: React.FC<HipeOrbProps> = ({
  size = 'md',
  state = 'idle',
  onClick,
  className = '',
  showHalo = true,
}) => {
  const sizeClasses = {
    sm: 'w-8 h-8',
    md: 'w-12 h-12',
    lg: 'w-24 h-24',
    xl: 'w-36 h-36',
  };

  const haloSizes = {
    sm: 'w-10 h-10',
    md: 'w-16 h-16',
    lg: 'w-32 h-32',
    xl: 'w-48 h-48',
  };

  const getGlowEffect = () => {
    if (state === 'thinking') {
      return 'from-violet-500/40 via-fuchsia-500/30 to-cyan-500/40 animate-spin duration-1000';
    }
    if (state === 'speaking') {
      return 'from-cyan-400/50 via-violet-500/40 to-emerald-400/50 animate-pulse';
    }
    return 'from-violet-600/30 via-indigo-500/20 to-cyan-500/20';
  };

  return (
    <div
      onClick={onClick}
      className={`relative flex items-center justify-center shrink-0 select-none ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {/* Background Animated Halo */}
      {showHalo && (
        <div
          className={`absolute rounded-full bg-gradient-to-tr ${getGlowEffect()} blur-xl transition-all duration-700 pointer-events-none ${haloSizes[size]} ${
            state === 'thinking' ? 'scale-125 opacity-100' : state === 'speaking' ? 'scale-110 opacity-90' : 'scale-95 opacity-50'
          }`}
        />
      )}

      {/* Orbiting Ring in Thinking/Speaking Mode */}
      {state !== 'idle' && (
        <div
          className={`absolute inset-0 rounded-full border border-violet-400/40 pointer-events-none transition-all ${
            state === 'thinking' ? 'animate-spin border-dashed border-cyan-400/60' : 'animate-ping opacity-30 border-violet-400'
          }`}
        />
      )}

      {/* Main Orb Avatar Image Container */}
      <div
        className={`relative rounded-full overflow-hidden border border-violet-500/30 shadow-lg shadow-violet-950/40 bg-neutral-900 transition-transform duration-300 ${
          sizeClasses[size]
        } ${state === 'thinking' ? 'animate-hipe-active' : state === 'speaking' ? 'animate-hipe-idle' : 'hover:scale-105'}`}
      >
        <img
          src="/src/assets/images/hipe_avatar_1797786259698.jpg"
          alt="Hipe AI Sentient Core"
          className="w-full h-full object-cover"
          referrerPolicy="no-referrer"
          onError={(e) => {
            // High quality fallback gradient mesh
            (e.target as HTMLElement).style.display = 'none';
          }}
        />

        {/* Dynamic Light Specular Overlay */}
        <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/10 to-transparent pointer-events-none rounded-full" />
      </div>

      {/* Speaking Equalizer Bars for lg / xl size */}
      {state === 'speaking' && (size === 'lg' || size === 'xl') && (
        <div className="absolute -bottom-2 flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-neutral-950/80 border border-cyan-500/30 shadow-md">
          <div className="w-1 h-3 bg-cyan-400 rounded-full animate-bounce [animation-delay:-0.3s]" />
          <div className="w-1 h-4 bg-violet-400 rounded-full animate-bounce [animation-delay:-0.15s]" />
          <div className="w-1 h-2 bg-fuchsia-400 rounded-full animate-bounce [animation-delay:-0.45s]" />
          <div className="w-1 h-3.5 bg-cyan-400 rounded-full animate-bounce" />
        </div>
      )}
    </div>
  );
};
