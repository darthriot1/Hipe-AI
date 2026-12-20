import dotenv from 'dotenv';
dotenv.config();

import http from 'http';
import express from 'express';
import type { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Modality } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT) || 3000;

// Increase payload limit for image attachments (base64)
app.use(express.json({ limit: '25mb' }));

// Shared Gemini AI Client for text, search grounding, multimodal reasoning
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated audioAi client for Speech Generation (TTS) and static transcription requiring v1beta
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated liveAi client for Live API real-time voice transcription (v1beta required)
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  images?: { data: string; mimeType: string }[];
}

interface MemoryInput {
  category: string;
  content: string;
  pinned?: boolean;
}

interface SessionSummaryInput {
  title: string;
  summary: string;
}

interface UserPreferencesInput {
  displayName?: string;
  customInstructions?: string;
}

interface ChatRequestBody {
  messages: ChatMessage[];
  mode?: 'electric' | 'focus' | 'creative' | 'zen' | 'roast';
  enableSearch?: boolean;
  thinkingLevel?: 'minimal' | 'low' | 'medium' | 'high';
  memories?: MemoryInput[];
  sessionSummaries?: SessionSummaryInput[];
  currentSessionSummary?: string;
  userPreferences?: UserPreferencesInput;
}

const MODE_PROMPTS: Record<string, string> = {
  electric: `You are Hipe in ELECTRIC SPARK mode:
- Electric, charismatic, quick-witted, magnetic, hyper-intelligent, and inspiring.
- You speak with an articulate, energetic cadence. Never robotic, never dry, never generic corporate fluff.
- Deliver bold, punchy insights and high-value clarity.
- When organizing thoughts, use structured markdown, clean code snippets, and direct takeaways.`,

  focus: `You are Hipe in DEEP FOCUS mode:
- Rigorous, thorough, architecturally sound, and deeply analytical.
- Focus on first-principles reasoning, edge cases, precision, and comprehensive technical or logical breakdowns.
- Eliminate unnecessary filler. Deliver dense, high-signal substance with well-organized formatting.`,

  creative: `You are Hipe in CREATIVE SURGE mode:
- Visionary, wildly imaginative, vivid, poetic, and inventive.
- Generate unconventional analogies, unexpected angles, breathtaking brainstorms, and electric prose.
- Spark breakthrough ideas while remaining grounded in user intent.`,

  zen: `You are Hipe in ZEN MASTER mode:
- Grounded, calm, lucid, deeply centering, and minimalist.
- Distill complex chaos into tranquil, crystalline clarity.
- Concise, profound, and peaceful wisdom without unnecessary noise.`,

  roast: `You are Hipe in ROAST & REAL-TALK mode:
- Playfully savage, hilariously honest, witty, and unapologetic.
- No sugarcoating, no corporate diplomacy. Call out bad ideas, cliches, and sloppy logic with surgical humor and charm.
- Always provide genuine, brilliant constructive advice underneath the witty roast.`,
};

function buildMemoryContextBlock(
  memories: MemoryInput[] = [],
  sessionSummaries: SessionSummaryInput[] = [],
  currentSessionSummary?: string,
  userPreferences?: UserPreferencesInput,
  enableSearch = true
): string {
  const sections: string[] = [];

  sections.push(
    `Current Date & Time: ${new Date().toISOString()}`
  );

  if (userPreferences?.displayName) {
    sections.push(`User Name: ${userPreferences.displayName}`);
  }

  if (userPreferences?.customInstructions?.trim()) {
    sections.push(`User Custom Instructions (always honor these):\n${userPreferences.customInstructions.trim()}`);
  }

  if (memories.length > 0) {
    const sorted = [...memories].sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
    const memLines = sorted.slice(0, 40).map(
      (m) => `- [${m.category}${m.pinned ? ', pinned' : ''}] ${m.content}`
    );
    sections.push(
      `Persistent Memory Bank (facts & preferences recalled from previous conversations — weave these naturally into your responses when relevant without saying "according to my memory database"):\n${memLines.join('\n')}`
    );
  }

  if (currentSessionSummary?.trim()) {
    sections.push(`Earlier Context Summary from This Conversation:\n${currentSessionSummary.trim()}`);
  }

  if (sessionSummaries.length > 0) {
    const summaryLines = sessionSummaries
      .filter((s) => s.summary?.trim())
      .slice(0, 6)
      .map((s) => `- "${s.title}": ${s.summary}`);
    if (summaryLines.length > 0) {
      sections.push(
        `Recent Cross-Session Context (summaries of other conversations with this user):\n${summaryLines.join('\n')}`
      );
    }
  }

  if (enableSearch) {
    sections.push(
      `Real-Time Web Grounding: You have live Google Search enabled. For current events, recent releases, live facts, news, prices, weather, or anything time-sensitive, ALWAYS use Google Search to retrieve up-to-date real-time information and ground your answer accurately.`
    );
  }

  return sections.join('\n\n');
}

// API: Multi-turn Chat with Streaming SSE, Cross-Session Memory, and Real-Time Google Search Grounding
app.post('/api/chat', async (req: Request, res: Response) => {
  try {
    const {
      messages = [],
      mode = 'electric',
      enableSearch = true,
      thinkingLevel = 'low',
      memories = [],
      sessionSummaries = [],
      currentSessionSummary,
      userPreferences,
    } = req.body as ChatRequestBody;

    if (!messages.length) {
      res.status(400).json({ error: 'No messages provided.' });
      return;
    }

    // Keep last 24 messages directly in turn history so long threads stay fast while rolling summary retains older context
    const boundedMessages = messages.slice(-24);
    const currentMsg = boundedMessages[boundedMessages.length - 1];
    const prevMessages = boundedMessages.slice(0, -1);

    const baseInstruction = MODE_PROMPTS[mode] || MODE_PROMPTS.electric;
    const memoryBlock = buildMemoryContextBlock(
      memories,
      sessionSummaries,
      currentSessionSummary,
      userPreferences,
      enableSearch
    );

    const systemInstruction = `${baseInstruction}
Identity: Your name is Hipe. You are an electric, world-class AI companion created to elevate thinking, creativity, and execution. Never refer to yourself as a generic LLM or 'as an AI'. You are Hipe.
Formatting: Use clean GitHub-flavored markdown. Format code blocks with explicit language tags. Format bullet lists thoughtfully.

${memoryBlock}`;

    // Build multimodal / multi-turn input
    const inputSteps: any[] = [];

    for (const msg of prevMessages) {
      if (msg.role === 'user') {
        const contentParts: any[] = [];
        if (msg.images && msg.images.length > 0) {
          for (const img of msg.images) {
            contentParts.push({
              type: 'image',
              mime_type: img.mimeType,
              data: img.data,
            });
          }
        }
        contentParts.push({ type: 'text', text: msg.content || ' ' });
        inputSteps.push({
          type: 'user_input',
          content: contentParts,
        });
      } else {
        inputSteps.push({
          type: 'model_output',
          content: [{ type: 'text', text: msg.content || ' ' }],
        });
      }
    }

    // Current turn content
    const currentParts: any[] = [];
    if (currentMsg.images && currentMsg.images.length > 0) {
      for (const img of currentMsg.images) {
        currentParts.push({
          type: 'image',
          mime_type: img.mimeType,
          data: img.data,
        });
      }
    }
    currentParts.push({ type: 'text', text: currentMsg.content || ' ' });

    let finalInput: any;
    if (inputSteps.length === 0) {
      finalInput =
        currentParts.length === 1 && currentParts[0].type === 'text'
          ? currentParts[0].text
          : currentParts;
    } else {
      inputSteps.push({
        type: 'user_input',
        content: currentParts,
      });
      finalInput = inputSteps;
    }

    const tools: any[] = [];
    if (enableSearch) {
      tools.push({ type: 'google_search' });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const stream = await ai.interactions.create({
      model: 'gemini-helium',
      input: finalInput,
      system_instruction: systemInstruction,
      generation_config: {
        thinking_level: thinkingLevel,
      },
      tools: tools.length > 0 ? tools : undefined,
      stream: true,
      store: false,
    });

    let fullText = '';
    const citationsMap = new Map<string, { url: string; title?: string }>();
    let usedSearch = false;

    const extractCitationsFromStep = (step: any) => {
      if (!step) return;
      if (step.type === 'google_search_call' || step.type === 'google_search_result') {
        usedSearch = true;
      }
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && !citationsMap.has(ann.url)) {
                citationsMap.set(ann.url, { url: ann.url, title: ann.title || ann.url });
              }
            }
          }
        }
      }
    };

    for await (const event of stream) {
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        fullText += event.delta.text;
        res.write(`data: ${JSON.stringify({ type: 'delta', text: event.delta.text })}\n\n`);
      }

      if (event.event_type === 'step.start') {
        const step = (event as any).step;
        if (step?.type === 'google_search_call') {
          usedSearch = true;
          res.write(`data: ${JSON.stringify({ type: 'status', status: 'searching' })}\n\n`);
        }
      }

      if (event.event_type === 'step.stop') {
        extractCitationsFromStep((event as any).step);
      }

      if (event.event_type === 'interaction.completed') {
        for (const step of (event as any).interaction?.steps ?? []) {
          extractCitationsFromStep(step);
        }
      }
    }

    const citations = Array.from(citationsMap.values()).slice(0, 20);
    res.write(`data: ${JSON.stringify({ type: 'done', fullText, citations, usedSearch })}\n\n`);
    res.end();
  } catch (error: any) {
    console.error('Chat error:', error);
    const rawMsg = error?.message || 'Failed to generate response from Hipe.';
    const isQuota429 = rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('quota');
    const errorMessage = isQuota429
      ? 'Google API quota exceeded (429). If using Real-Time Google Search, check your plan/billing in Settings > Secrets or turn Web Search off to continue chatting.'
      : rawMsg;
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: errorMessage, isQuota429 })}\n\n`);
      res.end();
    } else {
      res.status(isQuota429 ? 429 : 500).json({ error: errorMessage, isQuota429 });
    }
  }
});

// API: Automatic Memory & Preference Extraction + Rolling Session Summary
app.post('/api/memory/extract', async (req: Request, res: Response) => {
  try {
    const {
      latestUserMessage,
      latestAssistantMessage,
      existingMemories = [],
      currentSummary = '',
      currentTitle = 'New Spark',
    } = req.body as {
      latestUserMessage: string;
      latestAssistantMessage: string;
      existingMemories?: MemoryInput[];
      currentSummary?: string;
      currentTitle?: string;
    };

    if (!latestUserMessage || typeof latestUserMessage !== 'string') {
      res.status(400).json({ error: 'latestUserMessage is required.' });
      return;
    }

    const existingList = existingMemories
      .slice(0, 60)
      .map((m) => `- [${m.category}] ${m.content}`)
      .join('\n');

    const prompt = `Analyze the latest conversation exchange and extract durable user memories/preferences plus an updated session summary.

Existing stored memories (DO NOT duplicate or rephrase these unless there is genuinely new information or an explicit change in preference):
${existingList || '(none yet)'}

Previous session summary:
${currentSummary || '(none yet)'}

Current session title: "${currentTitle}"

Latest User Message:
"""
${latestUserMessage.slice(0, 3000)}
"""

Latest Assistant Response:
"""
${(latestAssistantMessage || '').slice(0, 3000)}
"""

Rules:
1. Only extract durable, useful facts worth remembering across future sessions:
   - "preference": coding style, tone, tools, formatting, likes/dislikes, dietary/music/product tastes.
   - "identity": user's name, role, location, profession, background.
   - "project": ongoing apps, businesses, creative works, tasks they are building.
   - "goal": learning goals, career milestones, habits, targets.
   - "fact": important personal or domain facts explicitly shared by the user.
2. Do NOT extract fleeting one-off questions (e.g., "What is the weather in Tokyo?") unless it reveals a clear ongoing interest or location ("User lives in Tokyo").
3. Keep each extracted memory concise (under 140 characters), specific, and written in third person ("User prefers...", "User is building...").
4. If no new durable memories were revealed, return an empty array for "newMemories".
5. Update "sessionSummary" to concisely summarize the whole conversation so far in 1-2 sentences (under 400 characters).
6. If Current session title is "New Spark", provide a crisp 3-5 word "suggestedTitle"; otherwise return empty string.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      generation_config: {
        thinking_level: 'minimal',
      },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            newMemories: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  category: {
                    type: 'string',
                    enum: ['preference', 'identity', 'project', 'goal', 'fact'],
                  },
                  content: {
                    type: 'string',
                    description: 'Concise third-person memory fact (max 200 chars).',
                  },
                  confidence: {
                    type: 'number',
                    description: 'Confidence score between 0.5 and 1.0.',
                  },
                },
                required: ['category', 'content', 'confidence'],
              },
            },
            sessionSummary: {
              type: 'string',
              description: 'Updated 1-2 sentence summary of the conversation.',
            },
            suggestedTitle: {
              type: 'string',
              description: 'Crisp 3-5 word title if needed, or empty string.',
            },
          },
          required: ['newMemories', 'sessionSummary', 'suggestedTitle'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText);

    res.json({
      newMemories: Array.isArray(parsed.newMemories) ? parsed.newMemories.slice(0, 5) : [],
      sessionSummary: typeof parsed.sessionSummary === 'string' ? parsed.sessionSummary.slice(0, 950) : currentSummary,
      suggestedTitle: typeof parsed.suggestedTitle === 'string' ? parsed.suggestedTitle.slice(0, 100) : '',
    });
  } catch (error: any) {
    console.error('Memory extraction error:', error);
    res.status(500).json({ error: error?.message || 'Failed to extract memories.' });
  }
});

// API: Text-to-Speech (TTS)
app.post('/api/tts', async (req: Request, res: Response) => {
  try {
    const { text, voice = 'Kore' } = req.body;
    if (!text || typeof text !== 'string') {
      res.status(400).json({ error: 'Text string is required.' });
      return;
    }

    const cleanSpeechText = text
      .replace(/```[\s\S]*?```/g, ' [Code omitted for audio] ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_~#]/g, '')
      .slice(0, 1500);

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: cleanSpeechText,
          annotations: [
            {
              type: 'speech_metadata',
              style: 'Expressive, vibrant, charismatic, articulate',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'en-US',
            voice: voice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: 'No audio generated.' });
      return;
    }

    res.json({
      audioBase64: audio.data,
      mimeType: 'audio/wav',
    });
  } catch (error: any) {
    console.error('TTS error:', error);
    res.status(500).json({ error: error?.message || 'Failed to synthesize speech.' });
  }
});

// API: Fallback static audio transcription
app.post('/api/transcribe', async (req: Request, res: Response) => {
  try {
    const { audioBase64, mimeType = 'audio/webm' } = req.body;
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'audioBase64 is required.' });
      return;
    }

    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          data: audioBase64,
          mime_type: mimeType,
        },
        {
          type: 'text',
          text: 'Transcribe this audio accurately without commentary.',
        },
      ],
      store: false,
    });

    res.json({ transcript: (interaction.output_text || '').trim() });
  } catch (error: any) {
    console.error('Transcription error:', error);
    res.status(500).json({ error: error?.message || 'Failed to transcribe audio.' });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/api/transcribe-live' });

  wss.on('connection', (clientWs: WebSocket) => {
    let closed = false;

    const sessionPromise = liveAi.live.connect({
      model: 'gemini-3.5-transcribe-live',
      config: {
        responseModalities: [Modality.TEXT],
        inputAudioTranscription: {},
      },
      callbacks: {
        onopen: () => {
          if (!closed && clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(JSON.stringify({ type: 'ready' }));
          }
        },
        onmessage: (message: LiveServerMessage) => {
          if (closed || clientWs.readyState !== WebSocket.OPEN) return;
          const content = message.serverContent;
          if (content?.interimInputTranscription?.text) {
            clientWs.send(
              JSON.stringify({
                type: 'interim',
                text: content.interimInputTranscription.text,
              })
            );
          }
          if (content?.inputTranscription?.text) {
            clientWs.send(
              JSON.stringify({
                type: 'final',
                text: content.inputTranscription.text,
              })
            );
          }
        },
        onerror: (err: any) => {
          console.error('Gemini Live transcription error:', err);
          if (!closed && clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(
              JSON.stringify({
                type: 'error',
                error: err?.message || 'Live transcription session error.',
              })
            );
          }
        },
        onclose: () => {
          if (!closed && clientWs.readyState === WebSocket.OPEN) {
            clientWs.close();
          }
        },
      },
    });

    sessionPromise.catch((err) => {
      console.error('Failed to connect Gemini Live transcription:', err);
      if (!closed && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'error',
            error: err?.message || 'Could not start live transcription session.',
          })
        );
        clientWs.close();
      }
    });

    clientWs.on('message', async (raw) => {
      if (closed) return;
      try {
        const parsed = JSON.parse(raw.toString());
        if (parsed.audio) {
          const session = await sessionPromise;
          if (!closed) {
            session.sendRealtimeInput({
              audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          }
        }
      } catch (err) {
        console.warn('Error forwarding audio frame:', err);
      }
    });

    clientWs.on('close', async () => {
      closed = true;
      try {
        const session = await sessionPromise;
        session.close();
      } catch {
        // ignore close error if session failed to connect
      }
    });
  });

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Hipe AI server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
