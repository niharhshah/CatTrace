export interface WeightSample {
  isoDate: string; // YYYY-MM-DD
  date: string; // Short display label, e.g. "Dec 03"
  weightKg: number;
}

export interface CareLogEntry {
  id: string;
  petId: string;
  logType: 'symptom' | 'deworming' | 'vaccine';
  isoDate: string; // YYYY-MM-DD
  timestamp: string;
  summary: string;
}

export interface LabParameter {
  name: string;
  value: string;
  flag: 'High' | 'Low' | 'Normal' | 'Abnormal' | null;
  referenceRange: string | null;
}

export interface LabFinding {
  section: string;
  detail: string;
  status: 'Normal' | 'Abnormal' | null;
}

export interface ParsedLabResult {
  isLabReport: boolean;
  Date: string | null;
  ReportType: string | null;
  Summary: string;
  AbnormalValues: LabParameter[];
  Parameters: LabParameter[];
  Findings: LabFinding[];
  Impression: string | null;
}

export interface StoredLabReport extends ParsedLabResult {
  id: string;
  petId: string;
  fileName: string;
  uploadedAt: string; // YYYY-MM-DD
}

export interface PetProfile {
  id: string;
  name: string;
  species: string;
  breed: string;
  dob: string; // YYYY-MM-DD
  vaccinated: boolean;
  neutered: boolean;
  deceased: boolean;
  weights30d: WeightSample[];
  careLogs: CareLogEntry[];
  labReports: StoredLabReport[];
}

export interface PetFormPayload {
  name: string;
  breed: string;
  dob: string;
  vaccinated: boolean;
  neutered: boolean;
  deceased?: boolean;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function generateClientId(): string {
  const cryptoObj = globalThis.crypto;
  if (typeof cryptoObj?.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  if (typeof cryptoObj?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'));
    return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function toLocalIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getThirtyDaysAgoIsoDate(reference: Date = new Date()): string {
  const d = new Date(reference);
  d.setDate(d.getDate() - 30);
  return toLocalIsoDate(d);
}

export function getDefaultPetForm(existingCount: number): PetFormPayload {
  if (existingCount === 0) {
    return {
      name: 'Chitti',
      dob: '2024-09-26',
      breed: 'Indie',
      vaccinated: true,
      neutered: true,
    };
  }
  if (existingCount === 1) {
    return {
      name: 'Atharva',
      dob: '2024-09-26',
      breed: 'Indie',
      vaccinated: true,
      neutered: true,
    };
  }
  return {
    name: 'Mohini',
    dob: '2024-09-26',
    breed: 'Indie',
    vaccinated: false,
    neutered: false,
  };
}

export function formatDisplayDate(isoDate: string): string {
  if (!ISO_DATE_RE.test(isoDate)) return isoDate;
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year}`;
}

export function parsePetPayload(body: unknown): PetFormPayload | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return null;
  }

  const record = body as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name.trim() : '';
  const breedRaw =
    typeof record.breed === 'string' ? record.breed.trim() : '';
  const dob = typeof record.dob === 'string' ? record.dob.trim() : '';

  if (!name || name.length > 80 || !ISO_DATE_RE.test(dob)) {
    return null;
  }

  return {
    name,
    breed: breedRaw || 'Indie',
    dob,
    vaccinated: Boolean(record.vaccinated),
    neutered: Boolean(record.neutered),
    deceased:
      typeof record.deceased === 'boolean' ? record.deceased : undefined,
  };
}
