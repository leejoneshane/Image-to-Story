import "dotenv/config";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Modality } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
]);

const ALLOWED_WORD_COUNTS = new Set([500, 1000, 1500]);
const MAX_BASE64_IMAGE_LENGTH = 20 * 1024 * 1024; // ~15MB decoded
const MAX_SPEECH_TEXT_LENGTH = 6000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

function isRetryableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const status = (err as { status?: number; code?: number }).status ??
    (err as { status?: number; code?: number }).code;
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries && isRetryableError(err)) {
        const delayMs = 400 * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

function getHttpStatus(err: unknown): number {
  if (err && typeof err === "object") {
    const status = (err as { status?: number }).status;
    if (typeof status === "number" && status >= 400 && status < 600) {
      return status;
    }
  }
  return 500;
}

function getPublicErrorMessage(err: unknown, fallback: string): string {
  const status = getHttpStatus(err);
  if (status === 400 || status === 403) {
    return "API 金鑰無效或權限不足，請確認設定後再試。";
  }
  if (status === 429) {
    return "目前請求次數過多，請稍後再試。";
  }
  return fallback;
}

function parseSampleRate(mimeType?: string): number {
  if (!mimeType) return 24000;
  const match = mimeType.match(/rate=(\d+)/i);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000) {
      return parsed;
    }
  }
  return 24000;
}

function wrapPcmInWav(pcmBuffer: Buffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // Subchunk1Size for PCM
  header.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: "25mb" }));

  app.post("/api/story", async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: "伺服器尚未設定 GEMINI_API_KEY。" });
      return;
    }

    const { base64Image, mimeType, wordCount } = req.body ?? {};

    if (
      typeof base64Image !== "string" ||
      base64Image.trim().length === 0 ||
      base64Image.length > MAX_BASE64_IMAGE_LENGTH
    ) {
      res.status(400).json({ error: "請提供有效的圖片資料。" });
      return;
    }

    if (typeof mimeType !== "string" || !ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      res.status(400).json({ error: "不支援的圖片格式。" });
      return;
    }

    const targetWordCount = wordCount === undefined ? 500 : Number(wordCount);
    if (!ALLOWED_WORD_COUNTS.has(targetWordCount)) {
      res.status(400).json({ error: "字數設定僅支援 500、1000 或 1500 字。" });
      return;
    }

    const prompt = `
    你是一位擅長營造氣氛的文學作家。
    請分析這張圖片的氛圍、場景、細節與情感。
    根據這張圖片，撰寫一段引人入勝的故事開篇（約 ${targetWordCount} 字）。
    語氣要優美、富有感染力，且必須使用繁體中文。
    可依字數自然分段以利閱讀，直接輸出故事內容，不要包含任何標題、字數說明或前言。
  `;

    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: "gemini-3.1-pro-preview",
          contents: [
            {
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    data: base64Image,
                    mimeType,
                  },
                },
              ],
            },
          ],
        })
      );

      res.json({
        story: response.text || "無法生成故事，請稍後再試。",
      });
    } catch (err) {
      console.error("Failed to generate story:", err);
      const status = getHttpStatus(err);
      res.status(status).json({
        error: getPublicErrorMessage(err, "生成故事時發生錯誤，請重試。"),
      });
    }
  });

  app.post("/api/speech", async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: "伺服器尚未設定 GEMINI_API_KEY。" });
      return;
    }

    const { text } = req.body ?? {};
    if (
      typeof text !== "string" ||
      text.trim().length === 0 ||
      text.length > MAX_SPEECH_TEXT_LENGTH
    ) {
      res.status(400).json({ error: "請提供有效的故事文字。" });
      return;
    }

    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: "gemini-2.5-flash-preview-tts",
          contents: [
            {
              parts: [
                {
                  text: `請用溫柔且富有感情的語氣朗讀以下故事：\n\n${text.trim()}`,
                },
              ],
            },
          ],
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: "Kore" },
              },
            },
          },
        })
      );

      const inlineData =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      const base64Audio = inlineData?.data;

      if (!base64Audio) {
        res.status(502).json({ error: "語音生成失敗。" });
        return;
      }

      const returnedMime = inlineData?.mimeType || "audio/L16;codec=pcm;rate=24000";
      const isRawPcm =
        returnedMime.toLowerCase().includes("pcm") ||
        returnedMime.toLowerCase().startsWith("audio/l16");

      if (isRawPcm) {
        const pcmBuffer = Buffer.from(base64Audio, "base64");
        const sampleRate = parseSampleRate(returnedMime);
        const wavBuffer = wrapPcmInWav(pcmBuffer, sampleRate);
        res.json({
          audio: wavBuffer.toString("base64"),
          mimeType: "audio/wav",
        });
        return;
      }

      res.json({
        audio: base64Audio,
        mimeType: returnedMime,
      });
    } catch (err) {
      console.error("Failed to generate speech:", err);
      const status = getHttpStatus(err);
      res.status(status).json({
        error: getPublicErrorMessage(err, "語音生成失敗。"),
      });
    }
  });

  if (isProduction) {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
