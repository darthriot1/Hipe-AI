import React, { useState } from 'react';
import {
  Volume2,
  VolumeX,
  Copy,
  Check,
  RefreshCw,
  ExternalLink,
  Loader2,
  Globe,
  Brain,
} from 'lucide-react';
import { Message, VoiceOption } from '../types.ts';
import { HipeOrb } from './HipeOrb.tsx';
import { MarkdownView } from './MarkdownView.tsx';
import { VIBE_MODES } from '../utils/vibeModes.ts';

interface MessageItemProps {
  message: Message;
  isLatest: boolean;
  onRegenerate?: () => void;
  voice: VoiceOption;
  isPlaying: boolean;
  onPlayVoice: (messageId: string, text: string) => void;
  onStopVoice: () => void;
  isSynthesizingVoice?: boolean;
}

export const MessageItem: React.FC<MessageItemProps> = React.memo(({
  message,
  isLatest,
  onRegenerate,
  isPlaying,
  onPlayVoice,
  onStopVoice,
  isSynthesizingVoice = false,
}) => {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';
  const vibe = message.mode ? VIBE_MODES[message.mode] : null;

  const handleCopy = () => {
    navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleAudioToggle = () => {
    if (isPlaying) {
      onStopVoice();
    } else {
      onPlayVoice(message.id, message.content);
    }
  };

  const formattedTime = new Date(message.timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (isUser) {
    return (
      <div className="flex justify-end my-4 animate-in fade-in duration-200">
        <div className="max-w-2xl bg-neutral-900 border border-neutral-800 rounded-2xl rounded-tr-sm px-4 py-3 text-neutral-100 text-sm shadow-md">
          {message.images && message.images.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2.5">
              {message.images.map((img, idx) => (
                <img
                  key={idx}
                  src={img.previewUrl || `data:${img.mimeType};base64,${img.data}`}
                  alt={`Attachment ${idx + 1}`}
                  loading="lazy"
                  className="max-h-48 rounded-lg object-contain border border-neutral-700/80 bg-neutral-950"
                />
              ))}
            </div>
          )}

          <div className="whitespace-pre-wrap leading-relaxed">{message.content}</div>

          <div className="mt-1.5 flex items-center justify-end text-[10px] text-neutral-500 font-mono tabular-nums">
            {formattedTime}
          </div>
        </div>
      </div>
    );
  }

  const latencySec = message.meta?.latencyMs ? `${(message.meta.latencyMs / 1000).toFixed(1)}s` : null;

  return (
    <div className="flex items-start gap-3 md:gap-4 my-5 animate-in fade-in duration-200">
      <div className="pt-0.5">
        <HipeOrb
          size="sm"
          state={isPlaying ? 'speaking' : message.isStreaming ? 'thinking' : 'idle'}
          showHalo={isPlaying}
        />
      </div>

      <div className="flex-1 min-w-0 bg-neutral-900/40 border border-neutral-800/80 rounded-2xl rounded-tl-sm px-4 md:px-5 py-3.5 shadow-sm">
        {/* Unboxed Header Metadata */}
        <div className="flex items-center justify-between text-xs text-neutral-500 mb-2 select-none gap-2">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            <span className="font-semibold text-neutral-200">Hipe</span>
            {vibe && (
              <>
                <span aria-hidden="true">·</span>
                <span className={vibe.color}>{vibe.name}</span>
              </>
            )}
            {message.usedFallback && message.modelUsed && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className="text-[11px] text-amber-400/90 font-mono"
                  title={`Answered via ${message.modelUsed}`}
                >
                  via {message.modelUsed}
                </span>
              </>
            )}
            {latencySec && !message.isStreaming && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11px] tabular-nums text-neutral-500">
                  {latencySec}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[11px] tabular-nums">{formattedTime}</span>
          </div>

          <div className="flex items-center gap-1 text-neutral-400">
            {!message.failed && (
              <button
                onClick={handleAudioToggle}
                disabled={isSynthesizingVoice && !isPlaying}
                className={`p-1.5 rounded-lg hover:text-neutral-100 hover:bg-neutral-800 transition-colors ${
                  isPlaying ? 'text-cyan-400 bg-cyan-950/40' : ''
                }`}
                title={isPlaying ? 'Pause voice' : 'Listen with Hipe voice'}
              >
                {isSynthesizingVoice && !isPlaying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                ) : isPlaying ? (
                  <VolumeX className="w-3.5 h-3.5 text-cyan-400" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            <button
              onClick={handleCopy}
              className="p-1.5 rounded-lg hover:text-neutral-100 hover:bg-neutral-800 transition-colors"
              title="Copy answer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>

            {isLatest && onRegenerate && (
              <button
                onClick={onRegenerate}
                className="p-1.5 rounded-lg hover:text-neutral-100 hover:bg-neutral-800 transition-colors"
                title="Regenerate answer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Live Google Search or Retry/Fallback Status Indicator during streaming */}
        {message.isStreaming && !message.content && message.statusNote && (
          <div className="flex items-center gap-2 text-xs text-amber-300/90 py-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>{message.statusNote}</span>
          </div>
        )}

        {message.isStreaming && message.isSearching && !message.content && !message.statusNote && (
          <div className="flex items-center gap-2 text-xs text-cyan-400 py-2">
            <Globe className="w-3.5 h-3.5 animate-spin" />
            <span>Searching real-time Google data...</span>
          </div>
        )}

        {/* Markdown Output */}
        <MarkdownView content={message.content} />

        {message.isStreaming && (
          <span className="inline-block w-2 h-4 bg-violet-400 animate-pulse ml-0.5 rounded-sm align-middle" />
        )}

        {/* Learned Memories Notice (clean unboxed text) */}
        {message.learnedMemories && message.learnedMemories.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-neutral-800/60 flex items-start gap-2 text-xs text-violet-300/90">
            <Brain className="w-3.5 h-3.5 text-violet-400 shrink-0 mt-0.5" />
            <span>
              Remembered: {message.learnedMemories.join(' · ')}
            </span>
          </div>
        )}

        {/* Graceful Web Search Fallback Notice */}
        {message.meta?.searchFallbackReason && (
          <div className="mt-3 pt-2 border-t border-neutral-800/60 flex items-center gap-1.5 text-[11px] text-amber-300/90">
            <Globe className="w-3 h-3 shrink-0" />
            <span>{message.meta.searchFallbackReason}</span>
          </div>
        )}

        {/* Real-Time Google Search Citations */}
        {message.citations && message.citations.length > 0 && (
          <div className="mt-4 pt-3 border-t border-neutral-800/80">
            <div className="text-[11px] font-semibold text-neutral-400 mb-2 flex items-center gap-1.5">
              <Globe className="w-3 h-3 text-cyan-400" />
              <span>Real-Time Google Search Sources</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {message.citations.map((cite, cIdx) => (
                <a
                  key={cIdx}
                  href={cite.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs bg-neutral-950/70 border border-neutral-800 text-neutral-300 hover:text-cyan-300 hover:border-cyan-800/60 transition-colors max-w-xs truncate"
                >
                  <ExternalLink className="w-3 h-3 shrink-0 text-neutral-500" />
                  <span className="truncate">{cite.title || cite.url}</span>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Quiet Token & Routing Metadata Footer */}
        {!message.isStreaming && !message.failed && message.meta?.totalTokens ? (
          <div className="mt-2.5 pt-2 border-t border-neutral-800/40 flex items-center gap-2 text-[10px] font-mono text-neutral-500 tabular-nums flex-wrap">
            {message.meta.taskType && <span className="capitalize">{message.meta.taskType}</span>}
            {message.meta.totalTokens ? (
              <>
                <span aria-hidden="true">·</span>
                <span>~{message.meta.totalTokens.toLocaleString()} tok</span>
              </>
            ) : null}
            {message.meta.memoriesTotal && message.meta.memoriesTotal > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {message.meta.memoriesInjected ?? 0}/{message.meta.memoriesTotal} memories
                </span>
              </>
            ) : null}
            {message.meta.searchSkippedReason ? (
              <>
                <span aria-hidden="true">·</span>
                <span title={message.meta.searchSkippedReason}>search skipped (offline query)</span>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
});
