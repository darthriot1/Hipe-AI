// Audio player singleton for managing Hipe's voice responses
class VoiceManager {
  private currentAudio: HTMLAudioElement | null = null;
  private currentMessageId: string | null = null;
  private onEndCallbacks: Map<string, () => void> = new Map();

  public playBase64Wav(base64Data: string, messageId: string, onEnd?: () => void) {
    this.stop();

    try {
      const audioUrl = `data:audio/wav;base64,${base64Data}`;
      const audio = new Audio(audioUrl);
      this.currentAudio = audio;
      this.currentMessageId = messageId;

      if (onEnd) {
        this.onEndCallbacks.set(messageId, onEnd);
      }

      audio.onended = () => {
        if (this.currentMessageId === messageId) {
          this.currentAudio = null;
          this.currentMessageId = null;
        }
        onEnd?.();
      };

      audio.onerror = (e) => {
        console.error('Audio playback error:', e);
        if (this.currentMessageId === messageId) {
          this.currentAudio = null;
          this.currentMessageId = null;
        }
        onEnd?.();
      };

      audio.play().catch((err) => {
        console.warn('Audio play was prevented by browser policy:', err);
        onEnd?.();
      });
    } catch (e) {
      console.error('Failed to create audio element:', e);
      onEnd?.();
    }
  }

  public stop() {
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.currentTime = 0;
      this.currentAudio = null;
    }
    if (this.currentMessageId) {
      const cb = this.onEndCallbacks.get(this.currentMessageId);
      cb?.();
      this.currentMessageId = null;
    }
  }

  public isPlaying(messageId?: string): boolean {
    if (!this.currentAudio || this.currentAudio.paused) {
      return false;
    }
    if (messageId) {
      return this.currentMessageId === messageId;
    }
    return true;
  }

  public getActiveMessageId(): string | null {
    return this.currentMessageId;
  }
}

export const voiceManager = new VoiceManager();
