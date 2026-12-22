import { createHash } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { SECTORS, UNITS, type Sector, type UnitType } from '@/lib/domain';
import firebaseConfig from '../../../firebase-applet-config.json';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_BASE64_LENGTH = 4_000_000; // ~3 MB decoded image max (safely under Vercel's 4.5 MB serverless body limit)
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_PER_MIN = 20;
const RATE_HOUR_MS = 3_600_000;
const RATE_MAX_PER_HOUR = 120;

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const MODES = ['packaging', 'scale_label'] as const;

const requestSchema = z.object({
  mode: z.enum(MODES),
  mimeType: z.enum(ALLOWED_MIME_TYPES),
  imageBase64: z
    .string()
    .min(100, 'Imagem vazia ou inválida.')
    .max(MAX_BASE64_LENGTH, 'Imagem muito grande. Tente aproximar ou tirar outra foto.')
    .regex(/^[A-Za-z0-9+/=\s]+$/, 'Formato de imagem inválido.'),
  barcode: z
    .string()
    .trim()
    .regex(/^[0-9]{4,20}$/)
    .optional(),
});

const modelOutputSchema = z.object({
  readable: z.boolean(),
  name: z.string().trim().max(100).optional(),
  brand: z.string().trim().max(50).optional(),
  netQuantity: z.string().trim().max(40).optional(),
  sector: z.enum(SECTORS).optional(),
  unit: z.enum(UNITS).optional(),
  isWeighed: z.boolean().optional(),
  weightKg: z.number().finite().positive().max(100).optional(),
  pricePerKg: z.number().finite().positive().max(10_000).optional(),
  totalPrice: z.number().finite().positive().max(50_000).optional(),
  pluCode: z.string().trim().regex(/^[0-9]{2,13}$/).optional(),
  confidence: z.enum(['high', 'medium', 'low']).optional(),
  notes: z.string().trim().max(220).optional(),
});

// Simple per-instance sliding-window rate limiter keyed by verified Firebase UID.
const userRateLog = new Map<string, number[]>();

function checkRateLimit(uid: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const prev = (userRateLog.get(uid) ?? []).filter((ts) => now - ts < RATE_HOUR_MS);
  const lastMinute = prev.filter((ts) => now - ts < RATE_WINDOW_MS);

  if (lastMinute.length >= RATE_MAX_PER_MIN) {
    const oldest = lastMinute[0] ?? now;
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - oldest)) / 1000)),
    };
  }
  if (prev.length >= RATE_MAX_PER_HOUR) {
    const oldest = prev[0] ?? now;
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((RATE_HOUR_MS - (now - oldest)) / 1000)),
    };
  }

  prev.push(now);
  userRateLog.set(uid, prev);

  // Light pruning so memory stays bounded.
  if (userRateLog.size > 500) {
    for (const [k, list] of userRateLog.entries()) {
      if (list.length === 0 || now - list[list.length - 1] > RATE_HOUR_MS) {
        userRateLog.delete(k);
      }
    }
  }
  return { allowed: true };
}

const TOKEN_CACHE_TTL_MS = 4 * 60_000;
const verifiedTokenCache = new Map<
  string,
  { uid: string; emailVerified: boolean; expiresAt: number }
>();

async function verifyFirebaseIdToken(
  req: NextRequest
): Promise<{ uid: string; emailVerified: boolean } | null> {
  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;

  const tokenHash = createHash('sha256').update(idToken).digest('hex');
  const now = Date.now();
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && cached.expiresAt > now) {
    return { uid: cached.uid, emailVerified: cached.emailVerified };
  }
  if (cached) {
    verifiedTokenCache.delete(tokenHash);
  }

  const apiKey = firebaseConfig.apiKey;
  if (!apiKey) return null;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        cache: 'no-store',
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      users?: { localId?: string; emailVerified?: boolean; disabled?: boolean }[];
    };
    const user = data.users?.[0];
    if (!user?.localId || user.disabled) return null;

    if (verifiedTokenCache.size > 500) {
      for (const [k, v] of verifiedTokenCache.entries()) {
        if (v.expiresAt <= now) verifiedTokenCache.delete(k);
      }
    }
    verifiedTokenCache.set(tokenHash, {
      uid: user.localId,
      emailVerified: Boolean(user.emailVerified),
      expiresAt: now + TOKEN_CACHE_TTL_MS,
    });
    return { uid: user.localId, emailVerified: Boolean(user.emailVerified) };
  } catch {
    return null;
  }
}

const GEMINI_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    readable: {
      type: 'boolean',
      description: 'True if the photo clearly shows a supermarket product packaging or scale/shelf label.',
    },
    name: {
      type: 'string',
      description:
        'Concise standardized Brazilian Portuguese product name. For packaging include product + brand + size/volume (e.g., "Leite UHT Integral Piracanjuba 1L"). For scale labels return only the product name (e.g., "Patinho Bovino Moído").',
    },
    brand: {
      type: 'string',
      description: 'Brand name if clearly visible on packaging.',
    },
    netQuantity: {
      type: 'string',
      description: 'Net weight or volume shown on packaging (e.g., "1L", "500g", "5kg", "200ml").',
    },
    sector: {
      type: 'string',
      enum: [...SECTORS],
      description: 'Closest matching supermarket sector from the exact allowed list.',
    },
    unit: {
      type: 'string',
      enum: [...UNITS],
      description: 'Use "Kg" for weighed items/scale labels priced per kg, otherwise "Unidade".',
    },
    isWeighed: {
      type: 'boolean',
      description: 'True when the item is sold by variable weight (scale label, butcher, produce, deli).',
    },
    weightKg: {
      type: 'number',
      description: 'Weight in kilograms (decimal, e.g. 0.485 for 485 g). Only fill for scale labels when explicitly printed.',
    },
    pricePerKg: {
      type: 'number',
      description: 'Price per kg in BRL (e.g. 42.9). Only fill when explicitly printed on a scale/shelf label.',
    },
    totalPrice: {
      type: 'number',
      description: 'Total label price in BRL (e.g. 20.81). Only fill when explicitly printed on a scale/shelf label.',
    },
    pluCode: {
      type: 'string',
      description: 'Numeric barcode or PLU printed on the label (digits only), if clearly readable.',
    },
    confidence: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: 'Confidence level in the extracted information.',
    },
    notes: {
      type: 'string',
      description: 'Short Brazilian Portuguese tip when something is blurry or needs confirmation.',
    },
  },
  required: ['readable'],
} as const;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function buildPrompts(mode: 'packaging' | 'scale_label', barcode?: string): {
  systemInstruction: string;
  userPrompt: string;
} {
  const sectorList = SECTORS.join(', ');
  if (mode === 'scale_label') {
    return {
      systemInstruction: [
        'Você é um extrator rigoroso de etiquetas de balança e gôndola de supermercados brasileiros.',
        'Leia APENAS o que estiver claramente visível na foto. Nunca invente peso, preço ou código.',
        'Converta pesos em gramas para quilogramas decimais (ex.: 450 g -> 0.45).',
        'Use ponto como separador decimal nos números (ex.: 39.9).',
        `Classifique sector exatamente como um dos valores: ${sectorList}.`,
        'Se a etiqueta estiver ilegível ou não for etiqueta de produto/balança, retorne readable: false com uma nota curta em português explicando o motivo.',
        'Não devolva markdown; retorne apenas o JSON conforme o schema.',
      ].join(' '),
      userPrompt: barcode
        ? `Leia esta etiqueta de balança/gôndola (código/PLU já escaneado: ${barcode}). Extraia nome do produto, peso em kg, preço por kg e preço total apenas se impressos claramente.`
        : 'Leia esta etiqueta de balança/gôndola de supermercado brasileiro. Extraia nome do produto, setor, peso em kg, preço por kg, preço total e código/PLU se visível.',
    };
  }

  return {
    systemInstruction: [
      'Você é um catalogador de produtos de supermercado brasileiro.',
      'Identifique o produto na embalagem pela foto e devolva um nome padronizado e curto em português do Brasil no formato "<Produto e variação> <Marca> <Conteúdo líquido>" (ex.: "Arroz Branco Tipo 1 Camil 5kg", "Leite UHT Integral Piracanjuba 1L").',
      'Não invente marca, tamanho ou preço se não estiverem visíveis. NÃO preencha pricePerKg, totalPrice ou weightKg a menos que estejam explicitamente impressos como etiqueta de balança.',
      `Classifique sector exatamente como um dos valores: ${sectorList}.`,
      'Defina unit como "Kg" apenas para itens vendidos por peso variável (açougue, frios fatiados, hortifrúti); itens de embalagem fechada com peso fixo (ex.: arroz 5kg, café 500g) são "Unidade".',
      'Se a imagem estiver muito borrada, escura ou não for um produto identificável, retorne readable: false com uma nota curta em português.',
    ].join(' '),
    userPrompt: barcode
      ? `Identifique este produto de supermercado (código de barras já lido: ${barcode}). Devolva nome padronizado, marca, conteúdo líquido, setor e unidade de cobrança.`
      : 'Identifique este produto de supermercado pela foto da embalagem. Devolva nome padronizado, marca, conteúdo líquido, setor e unidade de cobrança.',
  };
}

function parseModelJson(rawText: string | undefined): unknown {
  if (!rawText) return null;
  const trimmed = rawText.trim();
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    return JSON.parse(withoutFence);
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const user = await verifyFirebaseIdToken(req);
  if (!user) {
    return NextResponse.json(
      { error: 'Sessão inválida ou expirada. Faça login novamente para usar a identificação por foto.' },
      { status: 401 }
    );
  }
  if (!user.emailVerified) {
    return NextResponse.json(
      { error: 'Verifique seu e-mail para usar a identificação por foto.' },
      { status: 403 }
    );
  }

  const rate = checkRateLimit(user.uid);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Limite temporário de consultas atingido. Aguarde ${rate.retryAfterSec ?? 30}s e tente novamente.`,
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rate.retryAfterSec ?? 30) },
      }
    );
  }

  const ai = getAiClient();
  if (!ai) {
    return NextResponse.json(
      {
        error: 'Serviço de identificação por foto não está configurado no servidor.',
      },
      { status: 503 }
    );
  }

  let bodyRaw: unknown;
  try {
    bodyRaw = await req.json();
  } catch {
    return NextResponse.json({ error: 'Corpo da requisição inválido.' }, { status: 400 });
  }

  const parsedReq = requestSchema.safeParse(bodyRaw);
  if (!parsedReq.success) {
    return NextResponse.json(
      { error: parsedReq.error.issues[0]?.message ?? 'Dados inválidos para análise da imagem.' },
      { status: 400 }
    );
  }

  const { mode, mimeType, imageBase64, barcode } = parsedReq.data;
  const cleanBase64 = imageBase64.replace(/\s+/g, '');
  const { systemInstruction, userPrompt } = buildPrompts(mode, barcode);

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      system_instruction: systemInstruction,
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: userPrompt,
        },
      ],
      generation_config: {
        thinking_level: 'minimal',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: GEMINI_RESPONSE_SCHEMA,
      },
      store: false,
    });

    const rawJson = parseModelJson(interaction.output_text);
    const validated = modelOutputSchema.safeParse(rawJson);

    if (!validated.success) {
      return NextResponse.json(
        {
          error: 'Não foi possível interpretar a resposta da imagem. Tente outra foto com mais luz e foco.',
        },
        { status: 502 }
      );
    }

    const data = validated.data;
    if (!data.readable || (!data.name && !data.weightKg && !data.pricePerKg && !data.totalPrice)) {
      return NextResponse.json({
        readable: false,
        notes:
          data.notes ??
          (mode === 'scale_label'
            ? 'Não foi possível ler a etiqueta. Enquadre bem o nome, peso e preço com boa iluminação.'
            : 'Não foi possível identificar a embalagem. Tente fotografar a frente do produto com mais luz.'),
      });
    }

    // Coerce safe defaults aligned with domain types.
    const sector: Sector = data.sector ?? (mode === 'scale_label' ? 'Açougue e Aves' : 'Mercearia Básica');
    const unit: UnitType = mode === 'scale_label' ? 'Kg' : data.unit ?? (data.isWeighed ? 'Kg' : 'Unidade');
    const isWeighed = mode === 'scale_label' ? true : Boolean(data.isWeighed || unit === 'Kg');

    // Compute missing pricePerKg only when both totalPrice and weightKg are explicitly present on a scale label.
    let computedPricePerKg = data.pricePerKg;
    let derivedFromTotal = false;
    if (
      mode === 'scale_label' &&
      !computedPricePerKg &&
      typeof data.totalPrice === 'number' &&
      typeof data.weightKg === 'number' &&
      data.weightKg > 0.005
    ) {
      computedPricePerKg = Math.round((data.totalPrice / data.weightKg) * 100) / 100;
      derivedFromTotal = true;
    }

    return NextResponse.json({
      readable: true,
      mode,
      name: data.name ?? '',
      brand: data.brand,
      netQuantity: data.netQuantity,
      sector,
      unit,
      isWeighed,
      weightKg: mode === 'scale_label' ? data.weightKg : undefined,
      pricePerKg: mode === 'scale_label' ? computedPricePerKg : undefined,
      totalPrice: mode === 'scale_label' ? data.totalPrice : undefined,
      derivedFromTotal,
      pluCode: data.pluCode,
      confidence: data.confidence ?? 'medium',
      notes: data.notes,
    });
  } catch (err) {
    const statusCandidate =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: unknown }).status)
        : 0;
    const message = err instanceof Error ? err.message : '';
    const lower = message.toLowerCase();

    if (statusCandidate === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
      return NextResponse.json(
        { error: 'Cota temporária da análise por foto atingida. Tente novamente em alguns instantes.' },
        { status: 429 }
      );
    }
    if (
      statusCandidate === 401 ||
      statusCandidate === 403 ||
      lower.includes('api_key_invalid') ||
      lower.includes('permission_denied')
    ) {
      return NextResponse.json(
        { error: 'Falha de autorização no serviço de análise por foto. Verifique a chave configurada.' },
        { status: 502 }
      );
    }
    return NextResponse.json(
      { error: 'Não foi possível analisar a foto agora. Tente novamente ou digite os dados manualmente.' },
      { status: 502 }
    );
  }
}
