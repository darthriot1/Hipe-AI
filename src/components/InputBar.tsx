import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  Send,
  Paperclip,
  Mic,
  MicOff,
  Globe,
  Sparkles,
  X,
  Square,
  Loader2,
} from 'lucide-react';
import { ImageAttachment, VibeMode } from '../types.ts';
import { VIBE_MODES } from '../utils/vibeModes.ts';
import { compressImageAttachment } from '../utils/memoryUtils.ts';
import { auth } from '../firebase.ts';

interface InputBarProps {
  onSendMessage: (content: string, images: ImageAttachment[]) => void;
  isLoading: boolean;
  onStopGeneration?: () => void;
  currentMode: VibeMode;
  onCycleMode: () => void;
  enableSearch: boolean;
  onToggleSearch: () => void;
}

// Downsample Float32 PCM from browser hardware sample rate (e.g. 48kHz) to 16kHz Int16 LE base64
function encodeResampledPcm16Base64(input: Float32Array, inputSampleRate: number): string {
  const targetRate = 16000;
  let samples: Float32Array;

  if (inputSampleRate === targetRate) {
    samples = input;
  } else {
    const ratio = inputSampleRate / targetRate;
    const outputLength = Math.max(1, Math.floor(input.length / ratio));
    samples = new Float32Array(outputLength);
    for (let i = 0; i < outputLength; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = input[idx] ?? 0;
      const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
      samples[i] = s0 + (s1 - s0) * frac;
    }
  }

  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export const InputBar: React.FC<InputBarProps> = ({
  onSendMessage,
  isLoading,
  onStopGeneration,
  currentMode,
  onCycleMode,
  enableSearch,
  onToggleSearch,
}) => {
  const [text, setText] = useState('');
  const [interimText, setInterimText] = useState('');
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
  const [micStatus, setMicStatus] = useState<'idle' | 'connecting' | 'listening'>('idle');
  const [micError, setMicError] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Refs for live audio capture & WebSocket (avoid stale closures inside onaudioprocess)
  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const interimRef = useRef<string>('');
  const isRecordingRef = useRef<boolean>(false);
  const lastLevelUpdateRef = useRef<number>(0);

  const displayText = interimText
    ? `${text}${text && !text.endsWith(' ') && !interimText.startsWith(' ') ? ' ' : ''}${interimText}`
    : text;

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`;
    }
  }, [displayText]);

  const stopRecording = useCallback((commitInterim = true) => {
    isRecordingRef.current = false;
    setMicStatus('idle');
    setAudioLevel(0);

    if (commitInterim && interimRef.current.trim()) {
      const trailing = interimRef.current.trim();
      setText((prev) => (prev ? `${prev.trimEnd()} ${trailing}` : trailing));
    }
    interimRef.current = '';
    setInterimText('');

    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }

    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING) {
        wsRef.current.close();
      }
      wsRef.current = null;
    }
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopRecording(false);
    };
  }, [stopRecording]);

  const startRecording = async () => {
    setMicError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone capture is not supported in this browser.');
      return;
    }

    setMicStatus('connecting');
    isRecordingRef.current = true;

    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (!isRecordingRef.current) {
        mediaStream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = mediaStream;

      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      if (!idToken) {
        throw new Error('Please sign in to use live microphone voice transcription.');
      }
      const ws = new WebSocket(
        `${wsProtocol}//${window.location.host}/api/transcribe-live?token=${encodeURIComponent(idToken)}`
      );
      wsRef.current = ws;

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      if (!isRecordingRef.current) {
        audioCtx.close().catch(() => {});
        mediaStream.getTracks().forEach((t) => t.stop());
        return;
      }

      const source = audioCtx.createMediaStreamSource(mediaStream);
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      // Connect through a zero-gain node to destination so Chrome fires onaudioprocess without mic echo
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioCtx.destination);

      ws.onopen = () => {
        if (isRecordingRef.current) {
          setMicStatus('listening');
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ready') {
            if (isRecordingRef.current) {
              setMicStatus('listening');
            }
          } else if (msg.type === 'interim' && typeof msg.text === 'string') {
            interimRef.current = msg.text;
            setInterimText(msg.text);
          } else if (msg.type === 'final' && typeof msg.text === 'string') {
            const finalized = msg.text.trim();
            interimRef.current = '';
            setInterimText('');
            if (finalized) {
              setText((prev) =>
                prev ? `${prev.trimEnd()} ${finalized}` : finalized
              );
            }
          } else if (msg.type === 'error') {
            setMicError(msg.error || 'Live transcription error.');
            stopRecording(true);
          }
        } catch {
          // ignore malformed frame
        }
      };

      ws.onerror = () => {
        setMicError('Could not connect to live transcription stream.');
        stopRecording(true);
      };

      ws.onclose = () => {
        if (isRecordingRef.current) {
          stopRecording(true);
        }
      };

      processor.onaudioprocess = (e) => {
        if (!isRecordingRef.current || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          return;
        }
        const channelData = e.inputBuffer.getChannelData(0);

        // Compute RMS volume for live audio bars (throttled ~15fps)
        const now = performance.now();
        if (now - lastLevelUpdateRef.current > 65) {
          let sum = 0;
          for (let i = 0; i < channelData.length; i += 4) {
            sum += channelData[i] * channelData[i];
          }
          const rms = Math.sqrt(sum / (channelData.length / 4));
          setAudioLevel(Math.min(1, rms * 5));
          lastLevelUpdateRef.current = now;
        }

        const base64Pcm = encodeResampledPcm16Base64(channelData, audioCtx.sampleRate);
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(JSON.stringify({ audio: base64Pcm }));
          } catch {
            // ignore transient send error during socket teardown
          }
        }
      };
    } catch (err: any) {
      console.error('Microphone start error:', err);
      const denied =
        err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      setMicError(
        denied
          ? 'Microphone access was denied. Allow microphone permissions in your browser to talk to Hipe.'
          : err?.message || 'Unable to access microphone.'
      );
      stopRecording(false);
    }
  };

  const toggleRecording = () => {
    if (micStatus !== 'idle') {
      stopRecording(true);
    } else {
      startRecording();
    }
  };

  const handleSubmit = () => {
    const combined = displayText.trim();
    if ((!combined && attachments.length === 0) || isLoading) {
      return;
    }

    if (micStatus !== 'idle') {
      stopRecording(false);
    }

    onSendMessage(combined, attachments);
    setText('');
    setInterimText('');
    interimRef.current = '';
    setAttachments([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const imageFiles = Array.from(files)
      .filter((f) => f.type.startsWith('image/'))
      .slice(0, Math.max(0, 4 - attachments.length));

    e.target.value = '';

    for (const file of imageFiles) {
      try {
        const compressed = await compressImageAttachment(file);
        setAttachments((prev) => (prev.length >= 4 ? prev : [...prev, compressed]));
      } catch (err) {
        console.warn('Could not process attached image:', err);
      }
    }
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const vibe = VIBE_MODES[currentMode];
  const isRecording = micStatus !== 'idle';

  return (
    <div className="w-full max-w-4xl mx-auto px-4 pb-4 select-none">
      {/* Microphone Error Notice */}
      {micError && (
        <div className="mb-2 px-3 py-2 rounded-xl bg-rose-950/40 border border-rose-800/80 text-rose-300 text-xs flex items-center justify-between gap-2">
          <span>{micError}</span>
          <button
            onClick={() => setMicError(null)}
            className="text-rose-400 hover:text-rose-200 underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* File attachments preview */}
      {attachments.length > 0 && (
        <div className="flex items-center gap-2 mb-2 p-2 bg-neutral-900/90 border border-neutral-800 rounded-xl overflow-x-auto">
          {attachments.map((att, idx) => (
            <div key={idx} className="relative group shrink-0">
              <img
                src={att.previewUrl}
                alt="Attachment preview"
                className="w-16 h-16 object-cover rounded-lg border border-neutral-700"
              />
              <button
                onClick={() => removeAttachment(idx)}
                className="absolute -top-1.5 -right-1.5 bg-neutral-950 text-neutral-300 hover:text-white p-0.5 rounded-full border border-neutral-700"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
          <span className="text-xs text-neutral-400 pl-2">
            {attachments.length} image{attachments.length > 1 ? 's' : ''} ready for Hipe to analyze
          </span>
        </div>
      )}

      {/* Input Outer Card */}
      <div
        className={`relative rounded-2xl bg-neutral-900/90 border transition-all duration-200 shadow-xl shadow-black/40 ${
          isRecording
            ? 'border-cyan-500/70 ring-1 ring-cyan-500/30'
            : 'border-neutral-800 focus-within:border-violet-500/70 focus-within:ring-1 focus-within:ring-violet-500/40'
        }`}
      >
        <textarea
          ref={textareaRef}
          rows={1}
          value={displayText}
          onChange={(e) => {
            if (!isRecording) {
              setText(e.target.value);
            }
          }}
          readOnly={isRecording}
          onKeyDown={handleKeyDown}
          placeholder={
            isRecording
              ? 'Speak naturally — your words appear live here...'
              : `Ask Hipe anything in ${vibe.name} mode...`
          }
          className="w-full bg-transparent text-neutral-100 placeholder:text-neutral-500 text-sm px-4 pt-3.5 pb-2 resize-none focus:outline-none min-h-[46px] max-h-[180px]"
        />

        {/* Live Microphone Transcription Strip */}
        {isRecording && (
          <div className="mx-3 mb-2 px-3 py-2 rounded-xl bg-neutral-950/80 border border-cyan-900/60 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {micStatus === 'connecting' ? (
                <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin shrink-0" />
              ) : (
                <div className="flex items-end gap-0.5 h-4 shrink-0" aria-hidden="true">
                  {[0.35, 0.7, 1.0, 0.65, 0.4].map((weight, i) => {
                    const heightPct = Math.max(20, Math.min(100, audioLevel * weight * 140 + 18));
                    return (
                      <span
                        key={i}
                        style={{ height: `${heightPct}%` }}
                        className="w-1 bg-cyan-400 rounded-full transition-all duration-75"
                      />
                    );
                  })}
                </div>
              )}
              <span className="text-xs text-cyan-300 font-medium truncate">
                {micStatus === 'connecting'
                  ? 'Connecting live voice transcription...'
                  : 'Listening live — speak directly to Hipe'}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => stopRecording(true)}
                className="px-2.5 py-1 rounded-md bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] font-medium transition-colors"
              >
                Done
              </button>
              {displayText.trim() && (
                <button
                  onClick={handleSubmit}
                  className="px-2.5 py-1 rounded-md bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-semibold transition-colors"
                >
                  Send Now
                </button>
              )}
            </div>
          </div>
        )}

        {/* Toolbar below textarea */}
        <div className="flex items-center justify-between px-3 pb-2.5 pt-1 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept="image/png,image/jpeg,image/webp"
              multiple
              className="hidden"
            />

            <button
              onClick={() => fileInputRef.current?.click()}
              className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/80 transition-colors"
              title="Attach image for visual inspection"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              onClick={toggleRecording}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-colors ${
                isRecording
                  ? 'text-cyan-300 bg-cyan-950/70 border border-cyan-700/70'
                  : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/80'
              }`}
              title={
                isRecording
                  ? 'Stop live voice transcription'
                  : 'Talk to Hipe (Live voice-to-text)'
              }
            >
              {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span className="text-[11px] font-medium hidden sm:inline">
                {isRecording ? 'Stop Mic' : 'Talk'}
              </span>
            </button>

            <button
              onClick={onToggleSearch}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                enableSearch
                  ? 'bg-cyan-950/70 text-cyan-300 border border-cyan-800'
                  : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/80'
              }`}
              title="Toggle Google Search live grounding"
            >
              <Globe className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Web Search</span>
            </button>

            <button
              onClick={onCycleMode}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors border ${vibe.badgeBg}`}
              title="Click to switch Hipe's vibe mode"
            >
              <Sparkles className="w-3 h-3" />
              <span>{vibe.name}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] text-neutral-500 hidden sm:inline font-mono">
              ↵ Enter
            </span>

            {isLoading ? (
              <button
                onClick={onStopGeneration}
                className="p-2 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-rose-400 transition-colors"
                title="Stop generation"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            ) : (
              <button
                onClick={handleSubmit}
                disabled={!displayText.trim() && attachments.length === 0}
                className={`p-2 rounded-xl transition-all ${
                  displayText.trim() || attachments.length > 0
                    ? 'bg-violet-600 hover:bg-violet-500 text-white shadow-md shadow-violet-950/60 cursor-pointer active:scale-95'
                    : 'bg-neutral-800 text-neutral-600 cursor-not-allowed'
                }`}
                title="Send to Hipe"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
