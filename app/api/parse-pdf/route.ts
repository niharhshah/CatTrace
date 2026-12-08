import { GoogleGenerativeAI } from '@google/generative-ai';
import { NextRequest, NextResponse } from 'next/server';
import { sanitizeLabResult } from '@/lib/pets';

export const runtime = 'nodejs';

const DEFAULT_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3-flash-preview',
] as const;

// Vercel serverless functions enforce a 4.5 MB request body limit.
const MAX_PDF_BYTES = 4.5 * 1024 * 1024;
const MAX_PDF_PAGES = 20;

const LAB_EXTRACTION_PROMPT = `First determine whether this document is a medical or veterinary diagnostic, laboratory, or imaging report (for example: CBC, LFT, KFT, Biochemistry, Urinalysis, Ultrasound/USG, MRI, CT, X-Ray, Echocardiogram, Cytology, or Pathology).

If it is NOT a medical/veterinary lab or diagnostic report (for example: an invoice, receipt, ticket, book, manual, ID card, or unrelated document), immediately return ONLY:
{ "isLabReport": false }

If it IS a lab or diagnostic report, adapt to its format (tabular blood/urine values, narrative imaging findings, or both) and return ONLY a JSON object with this shape:
{
  "isLabReport": true,
  "Date": "YYYY-MM-DD or date string from report, or null",
  "ReportType": "concise report category such as CBC, LFT, KFT, USG Abdomen, MRI, X-Ray, Urinalysis, etc.",
  "Summary": "concise 1-2 sentence clinical summary highlighting which values or findings are High, Low, or Abnormal",
  "AbnormalValues": [
    { "name": "test or organ/finding name", "value": "measured value with unit or short abnormal status", "flag": "High" | "Low" | "Abnormal", "referenceRange": "range string or null" }
  ],
  "Parameters": [
    { "name": "parameter name", "value": "measured value with unit", "flag": "Normal" | "High" | "Low" | "Abnormal" | null, "referenceRange": "range string or null" }
  ],
  "Findings": [
    { "section": "organ or region examined", "detail": "concise finding", "status": "Normal" | "Abnormal" | null }
  ],
  "Impression": "radiologist/clinician impression or conclusion if present, else null"
}`;

function extractJsonPayload(rawText: string): unknown {
  const stripped = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  return JSON.parse(stripped);
}

function getCandidateModels(): string[] {
  const configured = process.env.GEMINI_MODEL?.trim();
  if (!configured) return [...DEFAULT_GEMINI_MODELS];
  return [
    configured,
    ...DEFAULT_GEMINI_MODELS.filter((model) => model !== configured),
  ];
}

function extractUpstreamError(error: unknown): {
  status?: number;
  message: string;
} {
  if (typeof error === 'object' && error !== null) {
    const err = error as { status?: unknown; message?: unknown };
    const status = typeof err.status === 'number' ? err.status : undefined;
    const rawMsg =
      typeof err.message === 'string' ? err.message : 'Unknown Gemini error.';
    return { status, message: rawMsg };
  }
  return { message: String(error) };
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      { error: 'Server configuration error: GEMINI_API_KEY is not set.' },
      { status: 500 }
    );
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { error: 'Expected multipart/form-data payload.' },
      { status: 400 }
    );
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: 'Missing PDF file in "file" form field.' },
      { status: 400 }
    );
  }

  if (file.size === 0) {
    return NextResponse.json({ error: 'Not a lab report' }, { status: 422 });
  }

  if (file.size > MAX_PDF_BYTES) {
    return NextResponse.json(
      { error: 'PDF exceeds the 4.5 MB upload limit.' },
      { status: 413 }
    );
  }

  const isPdfMime = file.type === 'application/pdf';
  const hasPdfExt = file.name.toLowerCase().endsWith('.pdf');
  if (!isPdfMime && !hasPdfExt) {
    return NextResponse.json({ error: 'Not a lab report' }, { status: 422 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (!buffer.subarray(0, 1024).toString('latin1').includes('%PDF-')) {
    return NextResponse.json({ error: 'Not a lab report' }, { status: 422 });
  }

  // Reject abnormally long documents (e.g., books/manuals) before spending LLM tokens.
  const pageMatches = buffer.toString('latin1').match(/\/Type\s*\/Page\b/g);
  if (pageMatches && pageMatches.length > MAX_PDF_PAGES) {
    return NextResponse.json({ error: 'Not a lab report' }, { status: 422 });
  }

  const base64Pdf = buffer.toString('base64');
  const genAI = new GoogleGenerativeAI(apiKey);
  const candidates = getCandidateModels();

  let lastError: { status?: number; message: string } | null = null;

  for (const modelName of candidates) {
    try {
      const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0,
        },
      });

      const result = await model.generateContent([
        {
          inlineData: {
            mimeType: 'application/pdf',
            data: base64Pdf,
          },
        },
        { text: LAB_EXTRACTION_PROMPT },
      ]);

      const responseText = result.response.text();
      let parsed: unknown;
      try {
        parsed = extractJsonPayload(responseText);
      } catch {
        return NextResponse.json(
          { error: 'Model returned invalid JSON output.' },
          { status: 422 }
        );
      }

      const sanitized = sanitizeLabResult(parsed);
      if (!sanitized) {
        return NextResponse.json(
          { error: 'Model returned an unexpected JSON structure.' },
          { status: 422 }
        );
      }

      if (sanitized.kind === 'not_lab') {
        return NextResponse.json(
          { error: 'Not a lab report' },
          { status: 422 }
        );
      }

      return NextResponse.json(sanitized.data, { status: 200 });
    } catch (error) {
      lastError = extractUpstreamError(error);
      console.error(`[parse-pdf] ${modelName} failed:`, lastError);

      const retryable =
        lastError.status === 404 ||
        lastError.status === 503 ||
        lastError.status === 429;
      if (!retryable) {
        break;
      }
    }
  }

  const statusCode = lastError?.status === 429 ? 429 : 502;
  const detail = lastError?.status
    ? `Gemini API error (${lastError.status}).`
    : 'Failed to reach Gemini API.';

  return NextResponse.json(
    { error: `Failed to extract lab results from PDF: ${detail}` },
    { status: statusCode }
  );
}
