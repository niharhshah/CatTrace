import { asc, desc, eq, sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { formatDbError, getReadyDb, isDbConfigured } from '@/db';
import { healthLogs, pets } from '@/db/schema';
import {
  formatDisplayDate,
  parsePetPayload,
  toLocalIsoDate,
  type CareLogEntry,
  type PetProfile,
} from '@/lib/pets';

export const runtime = 'nodejs';

function formatShortDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
  });
}

export async function GET(): Promise<NextResponse> {
  if (!isDbConfigured()) {
    return NextResponse.json(
      { error: 'Database is not configured.' },
      { status: 503 }
    );
  }

  try {
    const db = await getReadyDb();
    if (!db) {
      return NextResponse.json(
        { error: 'Database is not configured.' },
        { status: 503 }
      );
    }

    const petRows = await db.select().from(pets).orderBy(asc(pets.id));
    const now = new Date();
    const startOfWindow = new Date(now);
    startOfWindow.setDate(startOfWindow.getDate() - 30);
    startOfWindow.setHours(0, 0, 0, 0);

    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);

    const profiles: PetProfile[] = await Promise.all(
      petRows.map(async (pet) => {
        const logs = await db
          .select()
          .from(healthLogs)
          .where(eq(healthLogs.petId, pet.id))
          .orderBy(desc(healthLogs.timestamp));

        const weights30d = logs
          .filter(
            (l) =>
              l.logType === 'weight' &&
              l.numericValue !== null &&
              l.timestamp >= startOfWindow &&
              l.timestamp <= endOfToday
          )
          .reverse()
          .map((l) => ({
            isoDate: toLocalIsoDate(l.timestamp),
            date: formatShortDate(l.timestamp),
            weightKg: Number(l.numericValue),
          }));

        const careLogs: CareLogEntry[] = logs
          .filter(
            (l): l is typeof l & { logType: 'symptom' | 'deworming' | 'vaccine' } =>
              l.logType === 'symptom' ||
              l.logType === 'deworming' ||
              l.logType === 'vaccine'
          )
          .slice(0, 15)
          .map((l) => {
            const isoDate = toLocalIsoDate(l.timestamp);
            return {
              id: String(l.id),
              petId: String(pet.id),
              logType: l.logType,
              isoDate,
              timestamp: formatDisplayDate(isoDate),
              summary: l.notes ?? '',
            };
          });

        return {
          id: String(pet.id),
          name: pet.name,
          species: pet.species,
          breed: pet.breed,
          dob: pet.dob,
          vaccinated: pet.vaccinated,
          neutered: pet.neutered,
          deceased: pet.deceased,
          weights30d,
          careLogs,
          labReports: [],
        };
      })
    );

    return NextResponse.json({ pets: profiles }, { status: 200 });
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
      .where(sql`lower(trim(${pets.name})) = lower(${parsed.name})`)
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

    return NextResponse.json({ pet }, { status: 201 });
  } catch (error) {
    console.error('[api/pets] POST failed:', error);
    return NextResponse.json(
      { error: formatDbError('Failed to create pet profile.', error) },
      { status: 500 }
    );
  }
}
