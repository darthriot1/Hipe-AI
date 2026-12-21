import { ImageAttachment } from '../types.ts';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'was',
  'one', 'our', 'out', 'get', 'has', 'how', 'new', 'now', 'see', 'way', 'who',
  'that', 'with', 'have', 'this', 'will', 'your', 'from', 'they', 'been', 'good',
  'some', 'time', 'very', 'when', 'here', 'just', 'like', 'make', 'more', 'only',
  'such', 'take', 'than', 'them', 'well', 'what', 'into', 'also', 'user', 'hipe',
]);

export function normalizeMemoryText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text: string): Set<string> {
  return new Set(
    normalizeMemoryText(text)
      .split(' ')
      .filter((t) => t.length >= 2 && !STOPWORDS.has(t))
  );
}

export function isDuplicateMemoryContent(candidate: string, existingContents: string[]): boolean {
  const normCandidate = normalizeMemoryText(candidate);
  if (!normCandidate || normCandidate.length < 4) return true;
  const candTokens = tokenize(candidate);

  for (const existing of existingContents) {
    const normExisting = normalizeMemoryText(existing);
    if (!normExisting) continue;
    if (normCandidate === normExisting) return true;
    if (
      normCandidate.length >= 16 &&
      normExisting.length >= 16 &&
      (normCandidate.includes(normExisting) || normExisting.includes(normCandidate))
    ) {
      return true;
    }
    const existTokens = tokenize(existing);
    if (candTokens.size >= 2 && existTokens.size >= 2) {
      let overlap = 0;
      for (const tok of candTokens) {
        if (existTokens.has(tok)) overlap++;
      }
      const union = candTokens.size + existTokens.size - overlap;
      if (union > 0 && overlap / union >= 0.7) {
        return true;
      }
    }
  }
  return false;
}

const SIMPLE_MESSAGE_RE =
  /^(hi|hey|hello|yo|sup|thanks|thank you|ok|okay|cool|nice|got it|bye|yes|no|sure|what('?s| is) \d+\s*[+\-*/x×÷]\s*\d+\??)[\s!.?]*$/i;

const MEMORY_SIGNAL_RE =
  /\b(i am|i'm|i live|i work|i build|i'm building|i love|i like|i hate|i dislike|i prefer|my name|call me|my job|my role|my stack|my favorite|my goal|i want to|i'm trying|i use|always|never|remember that|don't forget|working on|my startup|my app|my project|my team|my diet|allergic)\b/i;

export function shouldTriggerMemoryExtraction(
  userText: string,
  currentTitle: string,
  messageCount: number
): boolean {
  const text = (userText || '').trim();
  if (!text || text.length < 6) return false;
  if (SIMPLE_MESSAGE_RE.test(text)) return false;
  if (currentTitle === 'New Spark') return true;
  if (MEMORY_SIGNAL_RE.test(text)) return true;
  if (messageCount > 0 && messageCount % 6 === 0) return true;
  if (text.length > 180) return true;
  return false;
}

/**
 * Downscales and compresses attached images client-side before sending base64 payloads,
 * cutting upload latency, memory footprint, and multimodal token usage significantly.
 */
export async function compressImageAttachment(file: File): Promise<ImageAttachment> {
  const maxDimension = 1280;
  const outputMime = file.type === 'image/png' && file.size < 250_000 ? 'image/png' : 'image/jpeg';

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const dataUrl = reader.result as string;
      const img = new Image();
      img.onerror = () => {
        // Fallback to raw data URL if image decoding fails
        resolve({
          data: dataUrl.split(',')[1] || '',
          mimeType: file.type,
          previewUrl: dataUrl,
        });
      };
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          const scale = maxDimension / Math.max(width, height);
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }

        // Skip re-encoding if already small and under dimension limit
        if (file.size < 220_000 && width === img.width && height === img.height) {
          resolve({
            data: dataUrl.split(',')[1] || '',
            mimeType: file.type,
            previewUrl: dataUrl,
          });
          return;
        }

        try {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({
              data: dataUrl.split(',')[1] || '',
              mimeType: file.type,
              previewUrl: dataUrl,
            });
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const compressedUrl = canvas.toDataURL(outputMime, 0.82);
          resolve({
            data: compressedUrl.split(',')[1] || '',
            mimeType: outputMime,
            previewUrl: compressedUrl,
          });
        } catch {
          resolve({
            data: dataUrl.split(',')[1] || '',
            mimeType: file.type,
            previewUrl: dataUrl,
          });
        }
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
