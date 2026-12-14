import { createClient } from 'npm:@supabase/supabase-js@2.39.8';
import { GoogleGenAI } from 'npm:@google/genai@^2.4.0';

const GEMINI_MODEL = 'gemini-4-hydrogen';
const MAX_PROMPT_LENGTH = 2000;
const MAX_BODY_BYTES = 16 * 1024;
const DEFAULT_RATE_LIMIT_MAX = 10;
const DEFAULT_RATE_LIMIT_WINDOW_SEC = 60;

// In-memory fallback window per Deno isolate when DB RPC is unavailable
const fallbackRateWindows = new Map<string, number[]>();

function checkFallbackRateLimit(
  userId: string,
  maxRequests: number,
  windowSeconds: number
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  const recent = (fallbackRateWindows.get(userId) || []).filter((ts) => now - ts < windowMs);

  if (recent.length >= maxRequests) {
    fallbackRateWindows.set(userId, recent);
    const oldest = recent[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  recent.push(now);
  fallbackRateWindows.set(userId, recent);
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - recent.length),
    retryAfterSeconds: 0,
  };
}

function resolveCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allowedRaw = (Deno.env.get('ALLOWED_ORIGINS') || '').trim();

  let allowOrigin = origin || '*';
  if (allowedRaw) {
    const allowlist = allowedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowlist.includes('*')) {
      allowOrigin = origin || '*';
    } else if (origin && allowlist.includes(origin)) {
      allowOrigin = origin;
    } else {
      allowOrigin = allowlist[0] || 'null';
    }
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Expose-Headers': 'Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining',
    Vary: 'Origin',
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      ...extraHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  const corsHeaders = resolveCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed. Gunakan POST.' }, 405, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim();
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim();
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')?.trim();
  const geminiApiKey = Deno.env.get('GEMINI_API_KEY')?.trim();

  if (!supabaseUrl || (!serviceRoleKey && !anonKey)) {
    return jsonResponse(
      { error: 'Konfigurasi Supabase Edge Function belum lengkap.' },
      500,
      corsHeaders
    );
  }

  // 1. Verifikasi Bearer JWT
  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const jwt = match?.[1]?.trim();

  if (!jwt) {
    return jsonResponse(
      { error: 'Unauthorized: Bearer JWT wajib disertakan.' },
      401,
      corsHeaders
    );
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey || anonKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const {
    data: { user },
    error: authError,
  } = await supabaseAdmin.auth.getUser(jwt);

  if (authError || !user) {
    return jsonResponse(
      { error: 'Unauthorized: Token JWT tidak valid atau telah kedaluwarsa.' },
      401,
      corsHeaders
    );
  }

  if (!user.email_confirmed_at) {
    return jsonResponse(
      { error: 'Forbidden: Email akun belum terverifikasi.' },
      403,
      corsHeaders
    );
  }

  // Pastikan pengguna aktif di tenant perusahaan
  if (serviceRoleKey) {
    const { data: member, error: memberErr } = await supabaseAdmin
      .from('company_members')
      .select('id, active, role')
      .eq('user_id', user.id)
      .eq('active', true)
      .limit(1)
      .maybeSingle();

    if (memberErr || !member) {
      return jsonResponse(
        { error: 'Forbidden: Keanggotaan perusahaan aktif tidak ditemukan.' },
        403,
        corsHeaders
      );
    }
  }

  // 2. Rate limiting per user (terdistribusi via RPC Postgres, dengan fallback in-memory)
  const maxRequests = Math.max(
    1,
    Number(Deno.env.get('GEMINI_RATE_LIMIT_MAX') || DEFAULT_RATE_LIMIT_MAX) || DEFAULT_RATE_LIMIT_MAX
  );
  const windowSeconds = Math.max(
    1,
    Number(Deno.env.get('GEMINI_RATE_LIMIT_WINDOW_SEC') || DEFAULT_RATE_LIMIT_WINDOW_SEC) ||
      DEFAULT_RATE_LIMIT_WINDOW_SEC
  );

  let allowed = true;
  let remaining = maxRequests - 1;
  let retryAfterSeconds = 0;

  if (serviceRoleKey) {
    const { data: rlData, error: rlErr } = await supabaseAdmin.rpc('rpc_consume_edge_rate_limit', {
      p_user_id: user.id,
      p_endpoint: 'gemini-summary',
      p_max_requests: maxRequests,
      p_window_seconds: windowSeconds,
    });

    if (!rlErr && rlData && typeof rlData === 'object') {
      const parsed = rlData as {
        allowed?: boolean;
        remaining?: number;
        retry_after_seconds?: number;
      };
      allowed = parsed.allowed !== false;
      remaining = Number(parsed.remaining ?? 0);
      retryAfterSeconds = Number(parsed.retry_after_seconds ?? 0);
    } else {
      const fb = checkFallbackRateLimit(user.id, maxRequests, windowSeconds);
      allowed = fb.allowed;
      remaining = fb.remaining;
      retryAfterSeconds = fb.retryAfterSeconds;
    }
  } else {
    const fb = checkFallbackRateLimit(user.id, maxRequests, windowSeconds);
    allowed = fb.allowed;
    remaining = fb.remaining;
    retryAfterSeconds = fb.retryAfterSeconds;
  }

  const rateHeaders: Record<string, string> = {
    'X-RateLimit-Limit': String(maxRequests),
    'X-RateLimit-Remaining': String(Math.max(0, remaining)),
  };

  if (!allowed) {
    return jsonResponse(
      {
        error: `Terlalu banyak permintaan ringkasan AI. Coba lagi dalam ${retryAfterSeconds} detik.`,
        retryAfterSeconds,
      },
      429,
      corsHeaders,
      {
        ...rateHeaders,
        'Retry-After': String(Math.max(1, retryAfterSeconds)),
      }
    );
  }

  // 3. Validasi GEMINI_API_KEY & payload prompt
  if (!geminiApiKey || geminiApiKey === 'MY_GEMINI_API_KEY') {
    return jsonResponse(
      { error: 'GEMINI_API_KEY belum dikonfigurasi pada Supabase Edge Function Secrets.' },
      503,
      corsHeaders,
      rateHeaders
    );
  }

  const contentLength = Number(req.headers.get('content-length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return jsonResponse(
      { error: 'Payload melebihi batas ukuran maksimum (16 KB).' },
      413,
      corsHeaders,
      rateHeaders
    );
  }

  let body: { prompt?: unknown };
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) {
      return jsonResponse(
        { error: 'Payload melebihi batas ukuran maksimum (16 KB).' },
        413,
        corsHeaders,
        rateHeaders
      );
    }
    body = JSON.parse(raw) as { prompt?: unknown };
  } catch {
    return jsonResponse({ error: 'Body JSON tidak valid.' }, 400, corsHeaders, rateHeaders);
  }

  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt || prompt.length > MAX_PROMPT_LENGTH) {
    return jsonResponse(
      { error: `Prompt tidak valid (1-${MAX_PROMPT_LENGTH} karakter).` },
      400,
      corsHeaders,
      rateHeaders
    );
  }

  // 4. Panggil Gemini API (@google/genai dengan model valid gemini-4-hydrogen)
  try {
    const ai = new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        systemInstruction:
          'Anda adalah analis procurement & akuntansi untuk PT Domestiq Hub Indonesia. Berikan ringkasan operasional singkat, faktual, dalam Bahasa Indonesia.',
      },
    });

    return jsonResponse(
      {
        text: response.text ?? '',
        model: GEMINI_MODEL,
      },
      200,
      corsHeaders,
      rateHeaders
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal memproses permintaan Gemini';
    return jsonResponse({ error: message }, 502, corsHeaders, rateHeaders);
  }
});
