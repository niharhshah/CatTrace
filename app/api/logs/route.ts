import { and, eq } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { formatDbError, getReadyDb, isDbConfigured } from '@/db';
import { healthLogs, LOG_TYPES, pets, type HealthLogType } from '@/db/schema';
import { attachDeviceCookie, resolveDeviceId } from '@/lib/device';
import { toLocalIsoDate } from '@/lib/pets';

export const runtime = 'nodejs';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
    return NextResponse.json({ error: 'Invalid log payload.' }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  const petId = Number(record.petId);
  const logType = record.logType as HealthLogType;
  const numericValue =
    typeof record.numericValue === 'number' &&
    Number.isFinite(record.numericValue)
      ? record.numericValue
      : null;
  const notes =
    typeof record.notes === 'string' && record.notes.trim().length > 0
      ? record.notes.trim()
      : null;

  const isoDate =
    typeof record.isoDate === 'string' && ISO_DATE_RE.test(record.isoDate)
      ? record.isoDate
      : toLocalIsoDate();

  if (!Number.isInteger(petId) || petId <= 0 || !LOG_TYPES.includes(logType)) {
    return NextResponse.json(
      { error: 'Valid petId and logType are required.' },
      { status: 400 }
    );
  }

  const todayIso = toLocalIsoDate();
  if ((logType === 'weight' || logType === 'deworming') && isoDate > todayIso) {
    return NextResponse.json(
      { error: 'Date is in future' },
      { status: 400 }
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
        { error: 'Cannot add health logs for a deceased cat.' },
        { status: 400 }
      );
    }

    const existingLogs = await db
      .select()
      .from(healthLogs)
      .where(
        and(eq(healthLogs.petId, petId), eq(healthLogs.logType, logType))
      );

    const hasDuplicate = existingLogs.some((entry) => {
      const entryDate = toLocalIsoDate(entry.timestamp);
      if (entryDate !== isoDate) return false;

      if (logType === 'weight' || logType === 'deworming') {
        return true;
      }

      return (entry.notes ?? '').toLowerCase() === (notes ?? '').toLowerCase();
    });

    if (hasDuplicate) {
      return NextResponse.json(
        { error: `Duplicate ${logType} entry for this cat on ${isoDate}.` },
        { status: 409 }
      );
    }

    const timestamp = new Date(`${isoDate}T12:00:00`);

    const [created] = await db
      .insert(healthLogs)
      .values({
        petId,
        logType,
        numericValue,
        notes,
        timestamp,
      })
      .returning();

    const res = NextResponse.json({ id: String(created.id) }, { status: 201 });
    return isNew ? attachDeviceCookie(res, deviceId) : res;
  } catch (error) {
    console.error('[api/logs] POST failed:', error);
    return NextResponse.json(
      { error: formatDbError('Failed to save health log.', error) },
      { status: 500 }
    );
  }
}
