import { supabase, supabaseAnonKey, supabaseUrl } from '../lib/supabase';

export async function fetchServerHealth(): Promise<{
  status: string;
  app?: string;
  geminiEndpoint?: string;
}> {
  const res = await fetch('/api/health');
  if (!res.ok) {
    throw new Error('Gagal memeriksa status server');
  }
  return res.json();
}

export async function requestServerGeminiSummary(prompt: string): Promise<string> {
  const trimmedPrompt = prompt.trim();
  if (!trimmedPrompt || trimmedPrompt.length > 2000) {
    throw new Error('Prompt tidak valid (1-2000 karakter).');
  }

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError || !session?.access_token) {
    throw new Error('Sesi Supabase terverifikasi diperlukan untuk menggunakan ringkasan AI.');
  }

  const endpoint = `${supabaseUrl.replace(/\/$/, '')}/functions/v1/gemini-summary`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ prompt: trimmedPrompt }),
  });

  let payload: { text?: string; error?: string; retryAfterSeconds?: number } = {};
  try {
    payload = (await res.json()) as {
      text?: string;
      error?: string;
      retryAfterSeconds?: number;
    };
  } catch {
    payload = {};
  }

  if (!res.ok) {
    if (res.status === 429) {
      const retry = payload.retryAfterSeconds || Number(res.headers.get('Retry-After')) || 60;
      throw new Error(
        payload.error || `Batas permintaan AI tercapai. Silakan coba lagi dalam ${retry} detik.`
      );
    }
    throw new Error(payload.error || `Gagal memanggil Edge Function Gemini (${res.status})`);
  }

  return payload.text || '';
}
