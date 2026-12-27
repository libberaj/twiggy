"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceState = "idle" | "waiting_for_speech" | "speaking" | "transcribing";

export function useVoiceRecorder(opts: {
  onTranscript: (text: string) => void;
  hinglish?: boolean;
  silenceMs?: number;
  volumeThreshold?: number;
}) {
  const { onTranscript, hinglish = false, silenceMs = 1500, volumeThreshold = 0.025 } = opts;
  const hinglishRef = useRef(hinglish);
  useEffect(() => {
    hinglishRef.current = hinglish;
  }, [hinglish]);

  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);

  const onTranscriptRef = useRef(onTranscript);
  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechDetectedRef = useRef(false);
  const silenceStartRef = useRef<number | null>(null);

  const cleanupAudio = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setLevel(0);
  }, []);

  const stop = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      rec.stop();
    } else {
      cleanupAudio();
      setVoiceState("idle");
    }
  }, [cleanupAudio]);

  const start = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setVoiceError("Microphone requires HTTPS or localhost.");
      return;
    }

    setVoiceError(null);
    chunksRef.current = [];
    speechDetectedRef.current = false;
    silenceStartRef.current = null;

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "audio/mp4";
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        cleanupAudio();
        const hadSpeech = speechDetectedRef.current;
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];

        if (!hadSpeech || blob.size < 1500) {
          setVoiceState("idle");
          setVoiceError("No speech detected. Please speak closer to the mic.");
          return;
        }

        setVoiceState("transcribing");
        try {
          const form = new FormData();
          form.append("file", blob, mimeType.includes("mp4") ? "voice.mp4" : "voice.webm");
          form.append("hinglish", String(hinglishRef.current));
          const res = await fetch("/api/transcribe", { method: "POST", body: form });
          const data = (await res.json()) as { text?: string; error?: string };
          if (!res.ok) throw new Error(data.error || "Transcription error");
          if (data.text) {
            onTranscriptRef.current(data.text);
          } else {
            setVoiceError("Could not catch that. Try again.");
          }
        } catch (err) {
          setVoiceError(err instanceof Error ? err.message : "Voice transcription failed");
        } finally {
          setVoiceState("idle");
        }
      };

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const dataArray = new Float32Array(analyser.fftSize);

      recorder.start(250);
      setVoiceState("waiting_for_speech");
      const startedAt = Date.now();

      const monitor = () => {
        if (!recorderRef.current || recorderRef.current.state === "inactive") return;

        analyser.getFloatTimeDomainData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) sum += dataArray[i] * dataArray[i];
        const rms = Math.sqrt(sum / dataArray.length);
        setLevel(Math.min(1, rms * 10));

        const now = Date.now();
        if (rms >= volumeThreshold) {
          if (!speechDetectedRef.current) {
            speechDetectedRef.current = true;
            setVoiceState("speaking");
          }
          silenceStartRef.current = null;
        } else if (speechDetectedRef.current) {
          if (silenceStartRef.current === null) {
            silenceStartRef.current = now;
          } else if (now - silenceStartRef.current >= silenceMs) {
            stop();
            return;
          }
        } else if (now - startedAt > 10_000) {
          stop();
          return;
        }

        rafRef.current = requestAnimationFrame(monitor);
      };

      rafRef.current = requestAnimationFrame(monitor);
    } catch (err) {
      cleanupAudio();
      setVoiceState("idle");
      setVoiceError(
        err instanceof Error ? err.message : "Microphone permission denied or unavailable.",
      );
    }
  }, [cleanupAudio, silenceMs, stop, volumeThreshold]);

  useEffect(() => cleanupAudio, [cleanupAudio]);

  const toggle = useCallback(() => {
    if (voiceState === "idle") start();
    else if (voiceState !== "transcribing") stop();
  }, [voiceState, start, stop]);

  return { voiceState, voiceError, level, toggle };
}
