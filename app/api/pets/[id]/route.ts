import { and, eq, ne, sql } from 'drizzle-orm';
import { NextRequest, NextResponse } from 'next/server';
import { formatDbError, getReadyDb, isDbConfigured } from '@/db';
import { pets } from '@/db/schema';
import { attachDeviceCookie, resolveDeviceId } from '@/lib/device';
import { parsePetPayload, toLocalIsoDate } from '@/lib/pets';

export const runtime = 'nodejs';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  if (!isDbConfigured()) {
    return NextResponse.json(
      { error: 'Database is not configured.' },
      { status: 503 }
    );
  }

  const { id } = await context.params;
  const petId = Number(id);
  if (!Number.isInteger(petId) || petId <= 0) {
    return NextResponse.json({ error: 'Invalid pet id.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid payload.' }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  const isDeceasedOnly =
    Object.keys(record).length === 1 && typeof record.deceased === 'boolean';

  const { deviceId, isNew } = resolveDeviceId(req);

  try {
    const db = await getReadyDb();
    if (!db) {
      return NextResponse.json(
        { error: 'Database is not configured.' },
        { status: 503 }
      );
    }

    const [existingPet] = await db
      .select()
      .from(pets)
      .where(and(eq(pets.id, petId), eq(pets.deviceId, deviceId)))
      .limit(1);

    if (!existingPet) {
      return NextResponse.json({ error: 'Pet not found.' }, { status: 404 });
    }

    if (existingPet.deceased) {
      return NextResponse.json(
        { error: 'Editing a deceased cat is not allowed.' },
        { status: 403 }
      );
    }

    if (isDeceasedOnly) {
      const [updated] = await db
        .update(pets)
        .set({ deceased: Boolean(record.deceased) })
        .where(and(eq(pets.id, petId), eq(pets.deviceId, deviceId)))
        .returning();

      const res = NextResponse.json(
        {
          pet: {
            id: String(updated.id),
            name: updated.name,
            species: updated.species,
            breed: updated.breed,
            dob: updated.dob,
            vaccinated: updated.vaccinated,
            neutered: updated.neutered,
            deceased: updated.deceased,
          },
        },
        { status: 200 }
      );
      return isNew ? attachDeviceCookie(res, deviceId) : res;
    }

    const parsed = parsePetPayload(body);
    if (!parsed) {
      return NextResponse.json(
        { error: 'Valid name and YYYY-MM-DD date of birth are required.' },
        { status: 400 }
      );
    }

    if (parsed.dob > toLocalIsoDate()) {
      return NextResponse.json(
        { error: 'Date is in future' },
        { status: 400 }
      );
    }

    const duplicate = await db
      .select({ id: pets.id })
      .from(pets)
      .where(
        and(
          eq(pets.deviceId, deviceId),
          ne(pets.id, petId),
          sql`lower(trim(${pets.name})) = lower(${parsed.name})`
        )
      )
      .limit(1);

    if (duplicate.length > 0) {
      return NextResponse.json(
        { error: `Another cat named "${parsed.name}" already exists.` },
        { status: 409 }
      );
    }

    const [updated] = await db
      .update(pets)
      .set({
        name: parsed.name,
        breed: parsed.breed,
        dob: parsed.dob,
        vaccinated: parsed.vaccinated,
        neutered: parsed.neutered,
        ...(parsed.deceased !== undefined ? { deceased: parsed.deceased } : {}),
      })
      .where(and(eq(pets.id, petId), eq(pets.deviceId, deviceId)))
      .returning();

    const res = NextResponse.json(
      {
        pet: {
          id: String(updated.id),
          name: updated.name,
          species: updated.species,
          breed: updated.breed,
          dob: updated.dob,
          vaccinated: updated.vaccinated,
          neutered: updated.neutered,
          deceased: updated.deceased,
        },
      },
      { status: 200 }
    );
    return isNew ? attachDeviceCookie(res, deviceId) : res;
  } catch (error) {
    console.error('[api/pets/[id]] PATCH failed:', error);
    return NextResponse.json(
      { error: formatDbError('Failed to update pet profile.', error) },
      { status: 500 }
    );
  }
}
