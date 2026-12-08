import { and, asc, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { formatDbError, getReadyDb, isDbConfigured } from '@/db';
import { healthLogs, labReports, pets } from '@/db/schema';
import { attachDeviceCookie, resolveDeviceId } from '@/lib/device';
import {
  formatDisplayDate,
  parsePetPayload,
  sanitizeLabFindingList,
  sanitizeLabParameterList,
  toLocalIsoDate,
  type CareLogEntry,
  type PetProfile,
  type StoredLabReport,
  type WeightSample,
} from '@/lib/pets';

export const runtime = 'nodejs';

const MAX_CARE_LOGS_PER_PET = 15;
const MAX_LAB_REPORTS_PER_PET = 50;

function formatShortDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
  });
}

function parseJsonArray(raw: string): unknown[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  if (!isDbConfigured()) {
    return NextResponse.json(
      { error: 'Database is not configured.' },
      { status: 503 }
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

    const petRows = await db
      .select()
      .from(pets)
      .where(eq(pets.deviceId, deviceId))
      .orderBy(asc(pets.id));

    if (petRows.length === 0) {
      const res = NextResponse.json({ pets: [] }, { status: 200 });
      return isNew ? attachDeviceCookie(res, deviceId) : res;
    }

    const petIds = petRows.map((p) => p.id);
    const now = new Date();
    const startOfWindow = new Date(now);
    startOfWindow.setDate(startOfWindow.getDate() - 30);
    startOfWindow.setHours(0, 0, 0, 0);

    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);

    const [weightRows, careRows, reportRows] = await Promise.all([
      db
        .select({
          petId: healthLogs.petId,
          timestamp: healthLogs.timestamp,
          numericValue: healthLogs.numericValue,
        })
        .from(healthLogs)
        .where(
          and(
            inArray(healthLogs.petId, petIds),
            eq(healthLogs.logType, 'weight'),
            gte(healthLogs.timestamp, startOfWindow),
            lte(healthLogs.timestamp, endOfToday)
          )
        )
        .orderBy(asc(healthLogs.timestamp)),
      db
        .select({
          id: healthLogs.id,
          petId: healthLogs.petId,
          logType: healthLogs.logType,
          timestamp: healthLogs.timestamp,
          notes: healthLogs.notes,
        })
        .from(healthLogs)
        .where(
          and(
            inArray(healthLogs.petId, petIds),
            inArray(healthLogs.logType, ['symptom', 'deworming', 'vaccine'])
          )
        )
        .orderBy(desc(healthLogs.timestamp), desc(healthLogs.id)),
      db
        .select()
        .from(labReports)
        .where(inArray(labReports.petId, petIds))
        .orderBy(desc(labReports.createdAt), desc(labReports.id)),
    ]);

    const weightsByPetId = new Map<number, WeightSample[]>();
    for (const row of weightRows) {
      if (row.numericValue === null) continue;
      const list = weightsByPetId.get(row.petId) ?? [];
      list.push({
        isoDate: toLocalIsoDate(row.timestamp),
        date: formatShortDate(row.timestamp),
        weightKg: Number(row.numericValue),
      });
      weightsByPetId.set(row.petId, list);
    }

    const careByPetId = new Map<number, CareLogEntry[]>();
    for (const row of careRows) {
      if (
        row.logType !== 'symptom' &&
        row.logType !== 'deworming' &&
        row.logType !== 'vaccine'
      ) {
        continue;
      }
      const list = careByPetId.get(row.petId) ?? [];
      if (list.length >= MAX_CARE_LOGS_PER_PET) continue;
      const isoDate = toLocalIsoDate(row.timestamp);
      list.push({
        id: String(row.id),
        petId: String(row.petId),
        logType: row.logType,
        isoDate,
        timestamp: formatDisplayDate(isoDate),
        summary: row.notes ?? '',
      });
      careByPetId.set(row.petId, list);
    }

    const reportsByPetId = new Map<number, StoredLabReport[]>();
    for (const row of reportRows) {
      const list = reportsByPetId.get(row.petId) ?? [];
      if (list.length >= MAX_LAB_REPORTS_PER_PET) continue;
      const parameters = sanitizeLabParameterList(
        parseJsonArray(row.parametersJson)
      );
      const findings = sanitizeLabFindingList(parseJsonArray(row.findingsJson));
      const abnormalValues = sanitizeLabParameterList(
        parseJsonArray(row.abnormalValuesJson)
      );
      const uploadedAt =
        row.uploadedAt ||
        (row.createdAt ? toLocalIsoDate(row.createdAt) : toLocalIsoDate());

      list.push({
        id: String(row.id),
        petId: String(row.petId),
        fileName: row.fileName || 'lab-report.pdf',
        uploadedAt,
        isLabReport: true,
        Date: row.date ?? null,
        ReportType: row.reportType ?? null,
        Summary: row.summary || 'Diagnostic report extracted.',
        AbnormalValues: abnormalValues,
        Parameters: parameters,
        Findings: findings,
        Impression: row.impression ?? null,
      });
      reportsByPetId.set(row.petId, list);
    }

    const profiles: PetProfile[] = petRows.map((pet) => ({
      id: String(pet.id),
      name: pet.name,
      species: pet.species,
      breed: pet.breed,
      dob: pet.dob,
      vaccinated: pet.vaccinated,
      neutered: pet.neutered,
      deceased: pet.deceased,
      weights30d: weightsByPetId.get(pet.id) ?? [],
      careLogs: careByPetId.get(pet.id) ?? [],
      labReports: reportsByPetId.get(pet.id) ?? [],
    }));

    const res = NextResponse.json({ pets: profiles }, { status: 200 });
    return isNew ? attachDeviceCookie(res, deviceId) : res;
  } catch (error) {
    console.error('[api/pets] GET failed:', error);
    return NextResponse.json(
      { error: formatDbError('Failed to load pet profiles.', error) },
      { status: 500 }
    );
  }
}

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

  const parsed = parsePetPayload(body);
  if (!parsed) {
    return NextResponse.json(
      { error: 'Valid name and YYYY-MM-DD date of birth are required.' },
      { status: 400 }
    );
  }

  if (parsed.dob > toLocalIsoDate()) {
    return NextResponse.json({ error: 'Date is in future' }, { status: 400 });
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

    const existing = await db
      .select({ id: pets.id })
      .from(pets)
      .where(
        and(
          eq(pets.deviceId, deviceId),
          sql`lower(trim(${pets.name})) = lower(${parsed.name})`
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json(
        { error: `A cat named "${parsed.name}" already exists.` },
        { status: 409 }
      );
    }

    const [created] = await db
      .insert(pets)
      .values({
        deviceId,
        name: parsed.name,
        species: 'Felis catus',
        breed: parsed.breed,
        dob: parsed.dob,
        vaccinated: parsed.vaccinated,
        neutered: parsed.neutered,
        deceased: Boolean(parsed.deceased),
      })
      .returning();

    const pet: PetProfile = {
      id: String(created.id),
      name: created.name,
      species: created.species,
      breed: created.breed,
      dob: created.dob,
      vaccinated: created.vaccinated,
      neutered: created.neutered,
      deceased: created.deceased,
      weights30d: [],
      careLogs: [],
      labReports: [],
    };

    const res = NextResponse.json({ pet }, { status: 201 });
    return isNew ? attachDeviceCookie(res, deviceId) : res;
  } catch (error) {
    console.error('[api/pets] POST failed:', error);
    return NextResponse.json(
      { error: formatDbError('Failed to create pet profile.', error) },
      { status: 500 }
    );
  }
}
