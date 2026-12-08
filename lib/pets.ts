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

function toNullableString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeFlag(value: unknown): LabParameter['flag'] {
  if (typeof value !== 'string') return null;
  const lower = value.trim().toLowerCase();
  if (lower === 'high' || lower === 'h') return 'High';
  if (lower === 'low' || lower === 'l') return 'Low';
  if (lower === 'abnormal') return 'Abnormal';
  if (lower === 'normal' || lower === 'n') return 'Normal';
  return null;
}

function normalizeFindingStatus(value: unknown): LabFinding['status'] {
  if (typeof value !== 'string') return null;
  const lower = value.trim().toLowerCase();
  if (lower === 'abnormal') return 'Abnormal';
  if (lower === 'normal') return 'Normal';
  return null;
}

export function sanitizeLabParameterList(value: unknown): LabParameter[] {
  if (!Array.isArray(value)) return [];
  const items: LabParameter[] = [];

  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }
    const rec = entry as Record<string, unknown>;
    const name = toNullableString(rec.name);
    const val =
      typeof rec.value === 'number' && Number.isFinite(rec.value)
        ? String(rec.value)
        : toNullableString(rec.value);
    if (!name || !val) continue;

    items.push({
      name,
      value: val,
      flag: normalizeFlag(rec.flag),
      referenceRange: toNullableString(rec.referenceRange),
    });
  }

  return items;
}

export function sanitizeLabFindingList(value: unknown): LabFinding[] {
  if (!Array.isArray(value)) return [];
  const items: LabFinding[] = [];

  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }
    const rec = entry as Record<string, unknown>;
    const section = toNullableString(rec.section);
    const detail = toNullableString(rec.detail);
    if (!section || !detail) continue;

    items.push({
      section,
      detail,
      status: normalizeFindingStatus(rec.status),
    });
  }

  return items;
}

export function sanitizeLabResult(
  raw: unknown
): { kind: 'not_lab' } | { kind: 'ok'; data: ParsedLabResult } | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }

  const record = raw as Record<string, unknown>;
  if (record.isLabReport === false) {
    return { kind: 'not_lab' };
  }

  const parameters = sanitizeLabParameterList(record.Parameters);
  const findings = sanitizeLabFindingList(record.Findings);
  const impression = toNullableString(record.Impression);

  if (
    record.isLabReport !== true &&
    parameters.length === 0 &&
    findings.length === 0 &&
    !impression
  ) {
    return { kind: 'not_lab' };
  }

  const rawAbnormal = sanitizeLabParameterList(record.AbnormalValues);
  const derivedFromParams = parameters.filter(
    (p) => p.flag === 'High' || p.flag === 'Low' || p.flag === 'Abnormal'
  );
  const derivedFromFindings: LabParameter[] = findings
    .filter((f) => f.status === 'Abnormal')
    .map((f) => ({
      name: f.section,
      value: f.detail,
      flag: 'Abnormal',
      referenceRange: null,
    }));

  const abnormalValues =
    rawAbnormal.length > 0
      ? rawAbnormal
      : [...derivedFromParams, ...derivedFromFindings];

  const fallbackSummary =
    abnormalValues.length > 0
      ? `Flagged findings: ${abnormalValues
          .map((item) => `${item.name} (${item.flag ?? 'Abnormal'})`)
          .join(', ')}.`
      : impression
        ? impression
        : parameters.length > 0
          ? `Extracted ${parameters.length} parameters; all within normal range.`
          : findings.length > 0
            ? `Extracted ${findings.length} diagnostic findings; no abnormalities flagged.`
            : 'Diagnostic report extracted.';

  return {
    kind: 'ok',
    data: {
      isLabReport: true,
      Date: toNullableString(record.Date),
      ReportType: toNullableString(record.ReportType),
      Summary: toNullableString(record.Summary) ?? fallbackSummary,
      AbnormalValues: abnormalValues,
      Parameters: parameters,
      Findings: findings,
      Impression: impression,
    },
  };
}
