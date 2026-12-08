import { and, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { formatDbError, getReadyDb, isDbConfigured } from '@/db';
import { labReports, pets } from '@/db/schema';
import { attachDeviceCookie, resolveDeviceId } from '@/lib/device';
import {
  sanitizeLabResult,
  toLocalIsoDate,
  type StoredLabReport,
} from '@/lib/pets';

export const runtime = 'nodejs';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_REPORT_JSON_BYTES = 200 * 1024;

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!isDbConfigured()) {
    return NextResponse.json(
      { error: 'Database is not configured.' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return NextResponse.json(
      { error: 'Invalid lab report payload.' },
      { status: 400 }
    );
  }

  const record = body as Record<string, unknown>;
  const petId = Number(record.petId);
  if (!Number.isInteger(petId) || petId <= 0) {
    return NextResponse.json({ error: 'Valid petId is required.' }, { status: 400 });
  }

  const sanitized = sanitizeLabResult(record.report ?? record);
  if (!sanitized || sanitized.kind !== 'ok') {
    return NextResponse.json(
      { error: 'Valid extracted lab report payload is required.' },
      { status: 400 }
    );
  }

  const fileName =
    typeof record.fileName === 'string' && record.fileName.trim().length > 0
      ? record.fileName.trim().slice(0, 160)
      : 'lab-report.pdf';
  const uploadedAt =
    typeof record.uploadedAt === 'string' && ISO_DATE_RE.test(record.uploadedAt)
      ? record.uploadedAt
      : toLocalIsoDate();

  const data = sanitized.data;
  const abnormalValuesJson = JSON.stringify(data.AbnormalValues);
  const parametersJson = JSON.stringify(data.Parameters);
  const findingsJson = JSON.stringify(data.Findings);

  const totalBytes =
    abnormalValuesJson.length +
    parametersJson.length +
    findingsJson.length +
    data.Summary.length +
    (data.Impression?.length ?? 0);
  if (totalBytes > MAX_REPORT_JSON_BYTES) {
    return NextResponse.json(
      { error: 'Extracted lab report payload exceeds storage limit.' },
      { status: 413 }
    );
  }

  const { deviceId, isNew } = resolveDeviceId(req);

  try {
    const db = await getReadyDb();
    if (!db) {
      return NextResponse.json(
        { error: 'Database is not configured.' },
        { status: 503 }
      );
    }

    const [pet] = await db
      .select({ id: pets.id, deceased: pets.deceased })
      .from(pets)
      .where(and(eq(pets.id, petId), eq(pets.deviceId, deviceId)))
      .limit(1);

    if (!pet) {
      return NextResponse.json({ error: 'Pet not found.' }, { status: 404 });
    }

    if (pet.deceased) {
      return NextResponse.json(
        { error: 'Cannot add lab reports for a deceased cat.' },
        { status: 400 }
      );
    }

    const existing = await db
      .select({
        id: labReports.id,
        date: labReports.date,
        reportType: labReports.reportType,
        summary: labReports.summary,
      })
      .from(labReports)
      .where(eq(labReports.petId, petId));

    const isDuplicate = existing.some(
      (entry) =>
        (entry.date ?? '') === (data.Date ?? '') &&
        (entry.reportType ?? '') === (data.ReportType ?? '') &&
        entry.summary.toLowerCase() === data.Summary.toLowerCase()
    );

    if (isDuplicate) {
      return NextResponse.json(
        { error: 'This lab report is already saved for this cat.' },
        { status: 409 }
      );
    }

    const [created] = await db
      .insert(labReports)
      .values({
        petId,
        fileName,
        uploadedAt,
        date: data.Date,
        reportType: data.ReportType,
        summary: data.Summary,
        abnormalValuesJson,
        parametersJson,
        findingsJson,
        impression: data.Impression,
        createdAt: new Date(),
      })
      .returning();

    const report: StoredLabReport = {
      ...data,
      id: String(created.id),
      petId: String(petId),
      fileName: created.fileName,
      uploadedAt: created.uploadedAt || uploadedAt,
    };

    const res = NextResponse.json({ report }, { status: 201 });
    return isNew ? attachDeviceCookie(res, deviceId) : res;
  } catch (error) {
    console.error('[api/lab-reports] POST failed:', error);
    return NextResponse.json(
      { error: formatDbError('Failed to save lab report.', error) },
      { status: 500 }
    );
  }
}
