export type StoryWordCount = 500 | 1000 | 1500;

export interface SpeechResult {
  audio: string;
  mimeType: string;
}

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const data = await response.json();
    if (data && typeof data.error === "string" && data.error.trim().length > 0) {
      return data.error;
    }
  } catch {
    // Ignore JSON parse errors and fall back to default message.
  }
  return fallback;
}

export async function generateStoryFromImage(
  base64Image: string,
  mimeType: string,
  wordCount: StoryWordCount = 500
): Promise<string> {
  const response = await fetch("/api/story", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ base64Image, mimeType, wordCount }),
  });

  if (!response.ok) {
    const message = await parseErrorMessage(response, "生成故事時發生錯誤，請重試。");
    throw new Error(message);
  }

  const data = await response.json();
  return data.story || "無法生成故事，請稍後再試。";
}

export async function generateSpeech(text: string): Promise<SpeechResult> {
  const response = await fetch("/api/speech", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text }),
  });

  if (!response.ok) {
    const message = await parseErrorMessage(response, "語音生成失敗。");
    throw new Error(message);
  }

  const data = await response.json();
  if (!data?.audio) {
    throw new Error("語音生成失敗。");
  }

  return {
    audio: data.audio,
    mimeType: data.mimeType || "audio/wav",
  };
}
