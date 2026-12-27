import { ensureEnvLoaded } from "@/lib/llm";

export async function POST(req: Request) {
  ensureEnvLoaded();
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return Response.json({ error: "GROQ_API_KEY is not configured" }, { status: 500 });
  }

  const incoming = await req.formData();
  const audio = incoming.get("file");
  const hinglish = incoming.get("hinglish") === "true";
  if (!(audio instanceof Blob) || audio.size === 0) {
    return Response.json({ error: "Missing or empty audio file" }, { status: 400 });
  }

  const ext = audio.type.includes("mp4") ? "mp4" : audio.type.includes("wav") ? "wav" : "webm";
  const groqForm = new FormData();
  groqForm.append("file", audio, `voice-order.${ext}`);
  groqForm.append("model", "whisper-large-v3-turbo");
  groqForm.append("response_format", "json");
  if (!hinglish) groqForm.append("language", "en");
  groqForm.append(
    "prompt",
    hinglish
      ? "Twiggy food delivery order in Hinglish: bhai kuch spicy veg under 300 bhej do, biryani, paneer, masala dosa, jain, rupees."
      : "Twiggy food delivery order: biryani, paneer, masala dosa, idli sambar, vada pav, pav bhaji, chole bhature, jain, veg, non-veg, spicy, peanuts, shellfish, rupees.",
  );

  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}` },
    body: groqForm,
  });

  if (!res.ok) {
    const errText = await res.text();
    return Response.json({ error: `Transcription failed: ${errText}` }, { status: res.status });
  }

  const data = (await res.json()) as { text?: string };
  return Response.json({ text: (data.text ?? "").trim() });
}
