'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import {
  Calendar,
  Cat,
  Check,
  ChevronDown,
  ChevronUp,
  FileText,
  FileUp,
  Flower2,
  Loader2,
  Menu,
  Minus,
  Pencil,
  Pill,
  Plus,
  Scale,
  Skull,
  Stethoscope,
  Syringe,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  formatDisplayDate,
  generateClientId,
  getDefaultPetForm,
  getThirtyDaysAgoIsoDate,
  toLocalIsoDate,
  type CareLogEntry,
  type LabParameter,
  type ParsedLabResult,
  type PetFormPayload,
  type PetProfile,
  type StoredLabReport,
  type WeightSample,
} from '@/lib/pets';

interface WeightChartPoint extends WeightSample {
  deltaKg: number;
}

type ActionDrawer =
  | null
  | 'weight'
  | 'deworming'
  | 'vaccine'
  | 'symptom';

const COMMON_SYMPTOMS = ['Vomit', 'Diarrhea', 'Hairball'] as const;
const STORAGE_PETS_KEY = 'cat-telemetry:pets:v1';
const STORAGE_SELECTED_PET_KEY = 'cat-telemetry:selected-pet:v1';

function normalizeLabReport(
  report: Partial<StoredLabReport>
): StoredLabReport {
  return {
    id: String(report.id ?? generateClientId()),
    petId: String(report.petId ?? ''),
    fileName: report.fileName ?? 'lab-report.pdf',
    uploadedAt: report.uploadedAt ?? toLocalIsoDate(),
    isLabReport: true,
    Date: report.Date ?? null,
    ReportType: report.ReportType ?? null,
    Summary: report.Summary ?? 'Diagnostic report extracted.',
    AbnormalValues: Array.isArray(report.AbnormalValues)
      ? report.AbnormalValues
      : [],
    Parameters: Array.isArray(report.Parameters) ? report.Parameters : [],
    Findings: Array.isArray(report.Findings) ? report.Findings : [],
    Impression: report.Impression ?? null,
  };
}

function normalizePetProfile(pet: Partial<PetProfile>): PetProfile {
  return {
    id: String(pet.id ?? generateClientId()),
    name: pet.name ?? 'Cat',
    species: pet.species ?? 'Felis catus',
    breed: pet.breed ?? 'Indie',
    dob: pet.dob ?? '2024-09-26',
    vaccinated: Boolean(pet.vaccinated),
    neutered: Boolean(pet.neutered),
    deceased: Boolean(pet.deceased),
    weights30d: Array.isArray(pet.weights30d) ? pet.weights30d : [],
    careLogs: Array.isArray(pet.careLogs) ? pet.careLogs : [],
    labReports: Array.isArray(pet.labReports)
      ? pet.labReports.map(normalizeLabReport)
      : [],
  };
}

function getFlagBadgeClass(flag: LabParameter['flag']): string {
  if (flag === 'High' || flag === 'Abnormal') {
    return 'bg-rose-500/10 text-rose-700 dark:text-rose-400';
  }
  if (flag === 'Low') {
    return 'bg-amber-500/10 text-amber-700 dark:text-amber-400';
  }
  return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400';
}

interface UploadJob {
  petId: string;
  petName: string;
  fileName: string;
  status: 'uploading' | 'error';
  error?: string;
}

function formatShortDateFromIso(isoDate: string): string {
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
  });
}

function formatSignedDelta(delta: number): string {
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toFixed(2)} kg`;
}

interface WeightTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: WeightChartPoint }>;
}

function WeightTooltip({ active, payload }: WeightTooltipProps) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;

  return (
    <div className="rounded-xl border border-zinc-200 bg-white/95 px-3 py-2 text-xs shadow-md backdrop-blur-sm dark:border-zinc-800 dark:bg-zinc-900/95">
      <p className="font-medium text-zinc-500">{point.date}</p>
      <p className="mt-0.5 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
        {point.weightKg.toFixed(2)} kg
      </p>
      <p className="text-zinc-600 dark:text-zinc-400">
        30d delta: {formatSignedDelta(point.deltaKg)}
      </p>
    </div>
  );
}

export default function MobileDashboardPage() {
  const todayIso = toLocalIsoDate();
  const thirtyDaysAgoIso = getThirtyDaysAgoIsoDate();

  const [pets, setPets] = useState<PetProfile[]>([]);
  const [selectedPetId, setSelectedPetId] = useState<string>('');

  // Top-left hamburger menu ("Manage Cats")
  const [menuOpen, setMenuOpen] = useState(false);
  const [managingPetId, setManagingPetId] = useState<string | null>(null);
  const [confirmDeceasedPetId, setConfirmDeceasedPetId] = useState<
    string | null
  >(null);
  const [flowerMemorialName, setFlowerMemorialName] = useState<string | null>(
    null
  );

  // Add / Edit Cat sheet
  const [petSheetMode, setPetSheetMode] = useState<'add' | 'edit' | null>(null);
  const [editingPetId, setEditingPetId] = useState<string | null>(null);
  const [petForm, setPetForm] = useState<PetFormPayload>(() =>
    getDefaultPetForm(0)
  );
  const [petFormError, setPetFormError] = useState<string | null>(null);
  const [isSavingPet, setIsSavingPet] = useState(false);

  // Lower-right FAB & action drawers
  const [fabOpen, setFabOpen] = useState(false);
  const [activeDrawer, setActiveDrawer] = useState<ActionDrawer>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  // Weight drawer state
  const [weightValue, setWeightValue] = useState('');
  const [weightDate, setWeightDate] = useState(todayIso);

  // Deworming drawer state
  const [dewormingDate, setDewormingDate] = useState(todayIso);
  const [dewormingNote, setDewormingNote] = useState('');

  // Vaccine drawer state
  const [vaccineDate, setVaccineDate] = useState(todayIso);
  const [vaccineNextDueDate, setVaccineNextDueDate] = useState('');
  const [vaccineNote, setVaccineNote] = useState('');

  // Symptoms drawer state
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [symptomDraft, setSymptomDraft] = useState('');

  // PDF OCR & Past Lab Reports state (scoped per cat)
  const [uploadJobsByPetId, setUploadJobsByPetId] = useState<
    Record<string, UploadJob>
  >({});
  const [uploadNotice, setUploadNotice] = useState<{
    text: string;
    tone: 'success' | 'error';
  } | null>(null);
  const [latestLabByPetId, setLatestLabByPetId] = useState<
    Record<string, StoredLabReport>
  >({});
  const [pastReportsOpen, setPastReportsOpen] = useState(false);
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const petsRef = useRef<PetProfile[]>([]);
  const selectedPetIdRef = useRef<string>('');
  const [hasHydrated, setHasHydrated] = useState(false);

  useEffect(() => {
    let active = true;

    try {
      const savedPetsRaw = window.localStorage.getItem(STORAGE_PETS_KEY);
      const savedSelectedId = window.localStorage.getItem(
        STORAGE_SELECTED_PET_KEY
      );
      if (savedPetsRaw) {
        const parsed = JSON.parse(savedPetsRaw) as unknown;
        if (Array.isArray(parsed)) {
          const validPets = (parsed as Partial<PetProfile>[]).map(
            normalizePetProfile
          );
          setPets(validPets);
          if (
            savedSelectedId &&
            validPets.some((pet) => pet.id === savedSelectedId)
          ) {
            setSelectedPetId(savedSelectedId);
          } else if (validPets.length > 0) {
            setSelectedPetId(validPets[0].id);
          }
        }
      }
    } catch {
      // Ignore malformed or restricted localStorage.
    } finally {
      setHasHydrated(true);
    }

    async function loadPets() {
      try {
        const res = await fetch('/api/pets');
        if (!res.ok) return;
        const data = (await res.json()) as { pets?: Partial<PetProfile>[] };
        if (active && Array.isArray(data.pets)) {
          const normalized = data.pets.map(normalizePetProfile);
          setPets(normalized);
          setSelectedPetId((prev) =>
            normalized.some((p) => p.id === prev)
              ? prev
              : (normalized[0]?.id ?? '')
          );
        }
      } catch {
        // Keep localStorage state when offline or DB is not configured.
      }
    }

    void loadPets();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hasHydrated) return;
    try {
      window.localStorage.setItem(STORAGE_PETS_KEY, JSON.stringify(pets));
      window.localStorage.setItem(STORAGE_SELECTED_PET_KEY, selectedPetId);
    } catch {
      // Ignore storage quota or private browsing errors.
    }
  }, [hasHydrated, pets, selectedPetId]);

  useEffect(() => {
    if (!flowerMemorialName) return;
    const timer = window.setTimeout(() => {
      setFlowerMemorialName(null);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [flowerMemorialName]);

  const activePet = useMemo(
    () => pets.find((pet) => pet.id === selectedPetId) ?? pets[0] ?? null,
    [pets, selectedPetId]
  );

  useEffect(() => {
    petsRef.current = pets;
  }, [pets]);

  useEffect(() => {
    selectedPetIdRef.current = activePet?.id ?? '';
  }, [activePet?.id]);

  useEffect(() => {
    if (!uploadNotice) return;
    const timer = window.setTimeout(() => {
      setUploadNotice(null);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [uploadNotice]);

  // Close FAB & log drawers automatically when switching cats or on deceased cat.
  useEffect(() => {
    setExpandedReportId(null);
    setPastReportsOpen(false);
    if (activePet?.deceased) {
      setFabOpen(false);
      setActiveDrawer(null);
      setDrawerError(null);
    }
  }, [activePet?.deceased, activePet?.id]);

  // Strict 30-day window: datapoints from (today - 30 days) through today.
  const { chartData, baselineWeight, currentWeight, netDelta } = useMemo(() => {
    const samples = (activePet?.weights30d ?? [])
      .filter(
        (sample) =>
          sample.isoDate >= thirtyDaysAgoIso && sample.isoDate <= todayIso
      )
      .slice()
      .sort((a, b) => a.isoDate.localeCompare(b.isoDate));

    const baseline = samples[0]?.weightKg ?? 0;
    const latest = samples[samples.length - 1]?.weightKg ?? 0;

    const points: WeightChartPoint[] = samples.map((sample) => ({
      ...sample,
      deltaKg: Number((sample.weightKg - baseline).toFixed(2)),
    }));

    return {
      chartData: points,
      baselineWeight: baseline,
      currentWeight: latest,
      netDelta: Number((latest - baseline).toFixed(2)),
    };
  }, [activePet, thirtyDaysAgoIso, todayIso]);

  function openAddPetSheet() {
    setMenuOpen(false);
    setFabOpen(false);
    setActiveDrawer(null);
    setDrawerError(null);
    setPetFormError(null);
    setEditingPetId(null);
    setPetForm(getDefaultPetForm(pets.length));
    setPetSheetMode('add');
  }

  function openEditPetSheet(pet: PetProfile) {
    if (pet.deceased) return;
    setMenuOpen(false);
    setManagingPetId(null);
    setConfirmDeceasedPetId(null);
    setFabOpen(false);
    setActiveDrawer(null);
    setDrawerError(null);
    setPetFormError(null);
    setEditingPetId(pet.id);
    setPetForm({
      name: pet.name,
      dob: pet.dob,
      breed: pet.breed,
      vaccinated: pet.vaccinated,
      neutered: pet.neutered,
      deceased: pet.deceased,
    });
    setPetSheetMode('edit');
  }

  async function handlePetSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload: PetFormPayload = {
      name: petForm.name.trim(),
      dob: petForm.dob.trim(),
      breed: petForm.breed.trim() || 'Indie',
      vaccinated: petForm.vaccinated,
      neutered: petForm.neutered,
    };

    if (!payload.name || !payload.dob) {
      setPetFormError('Name and Date of Birth are required.');
      return;
    }

    if (payload.dob > todayIso) {
      setPetFormError('Date is in future');
      return;
    }

    const hasDuplicateName = pets.some(
      (pet) =>
        pet.id !== editingPetId &&
        pet.name.trim().toLowerCase() === payload.name.toLowerCase()
    );
    if (hasDuplicateName) {
      setPetFormError(`A cat named "${payload.name}" already exists.`);
      return;
    }

    setPetFormError(null);
    setIsSavingPet(true);

    try {
      if (petSheetMode === 'add') {
        const res = await fetch('/api/pets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (res.status === 503) {
          const localPet: PetProfile = {
            id: generateClientId(),
            name: payload.name,
            species: 'Felis catus',
            breed: payload.breed,
            dob: payload.dob,
            vaccinated: payload.vaccinated,
            neutered: payload.neutered,
            deceased: false,
            weights30d: [],
            careLogs: [],
            labReports: [],
          };
          setPets((prev) => [...prev, localPet]);
          setSelectedPetId(localPet.id);
          setPetSheetMode(null);
          return;
        }

        const data = (await res.json()) as { pet?: PetProfile; error?: string };
        if (!res.ok || !data.pet) {
          throw new Error(data.error ?? 'Failed to add cat.');
        }

        setPets((prev) => [...prev, data.pet!]);
        setSelectedPetId(data.pet.id);
        setPetSheetMode(null);
        return;
      }

      if (petSheetMode === 'edit' && editingPetId) {
        const targetPet = pets.find((pet) => pet.id === editingPetId);
        if (targetPet?.deceased) {
          setPetFormError('Editing a deceased cat is not allowed.');
          return;
        }

        const res = await fetch(
          `/api/pets/${encodeURIComponent(editingPetId)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }
        );

        if (res.status === 503) {
          setPets((prev) =>
            prev.map((pet) =>
              pet.id === editingPetId ? { ...pet, ...payload } : pet
            )
          );
          setPetSheetMode(null);
          return;
        }

        const data = (await res.json()) as {
          pet?: Omit<PetProfile, 'weights30d' | 'careLogs' | 'labReports'>;
          error?: string;
        };
        if (!res.ok || !data.pet) {
          throw new Error(data.error ?? 'Failed to update cat.');
        }

        setPets((prev) =>
          prev.map((pet) =>
            pet.id === editingPetId ? { ...pet, ...data.pet! } : pet
          )
        );
        setPetSheetMode(null);
      }
    } catch (error) {
      setPetFormError(
        error instanceof Error ? error.message : 'Unable to save cat profile.'
      );
    } finally {
      setIsSavingPet(false);
    }
  }

  async function handleConfirmDeceased(pet: PetProfile) {
    try {
      const res = await fetch(`/api/pets/${encodeURIComponent(pet.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deceased: true }),
      });

      if (res.ok || res.status === 503) {
        setPets((prev) =>
          prev.map((item) =>
            item.id === pet.id ? { ...item, deceased: true } : item
          )
        );
        setConfirmDeceasedPetId(null);
        setManagingPetId(null);
        setMenuOpen(false);
        setFlowerMemorialName(pet.name);
      }
    } catch {
      setPets((prev) =>
        prev.map((item) =>
          item.id === pet.id ? { ...item, deceased: true } : item
        )
      );
      setConfirmDeceasedPetId(null);
      setManagingPetId(null);
      setMenuOpen(false);
      setFlowerMemorialName(pet.name);
    }
  }

  async function persistHealthLog(payload: {
    petId: string;
    logType: 'weight' | 'deworming' | 'vaccine' | 'symptom';
    numericValue?: number;
    notes?: string;
    isoDate: string;
  }) {
    try {
      const res = await fetch('/api/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok && res.status !== 503) {
        const errBody = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setUploadNotice({
          text: errBody?.error ?? 'Failed to sync health log to server.',
          tone: 'error',
        });
      }
    } catch {
      // Local state still reflects the entry if offline or DB is unconfigured.
    }
  }

  function appendCareLog(petId: string, entry: CareLogEntry) {
    setPets((prev) =>
      prev.map((pet) =>
        pet.id === petId
          ? { ...pet, careLogs: [entry, ...pet.careLogs] }
          : pet
      )
    );
  }

  function handleWeightSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activePet || activePet.deceased) return;

    if (!weightDate || weightDate > todayIso) {
      setDrawerError('Date is in future');
      return;
    }

    const numeric = Number(weightValue);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setDrawerError('Enter a valid positive weight in kg.');
      return;
    }

    const hasDuplicateWeight = activePet.weights30d.some(
      (sample) => sample.isoDate === weightDate
    );
    if (hasDuplicateWeight) {
      setDrawerError(
        `Weight already logged for ${activePet.name} on ${formatDisplayDate(weightDate)}.`
      );
      return;
    }

    const sample: WeightSample = {
      isoDate: weightDate,
      date: formatShortDateFromIso(weightDate),
      weightKg: Number(numeric.toFixed(2)),
    };

    setPets((prev) =>
      prev.map((pet) =>
        pet.id === activePet.id
          ? { ...pet, weights30d: [...pet.weights30d, sample] }
          : pet
      )
    );

    void persistHealthLog({
      petId: activePet.id,
      logType: 'weight',
      numericValue: sample.weightKg,
      isoDate: weightDate,
    });

    setDrawerError(null);
    setWeightValue('');
    setWeightDate(todayIso);
    setActiveDrawer(null);
  }

  function handleDewormingSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activePet || activePet.deceased || !dewormingDate) return;

    if (dewormingDate > todayIso) {
      setDrawerError('Date is in future');
      return;
    }

    const hasDuplicateDeworming = activePet.careLogs.some(
      (entry) =>
        entry.logType === 'deworming' && entry.isoDate === dewormingDate
    );
    if (hasDuplicateDeworming) {
      setDrawerError(
        `Deworming already logged for ${activePet.name} on ${formatDisplayDate(dewormingDate)}.`
      );
      return;
    }

    const noteSuffix = dewormingNote.trim() ? ` · ${dewormingNote.trim()}` : '';
    const summary = `Dewormed on ${formatDisplayDate(dewormingDate)}${noteSuffix}`;

    appendCareLog(activePet.id, {
      id: generateClientId(),
      petId: activePet.id,
      logType: 'deworming',
      isoDate: dewormingDate,
      timestamp: formatDisplayDate(dewormingDate),
      summary,
    });

    void persistHealthLog({
      petId: activePet.id,
      logType: 'deworming',
      notes: summary,
      isoDate: dewormingDate,
    });

    setDrawerError(null);
    setDewormingDate(todayIso);
    setDewormingNote('');
    setActiveDrawer(null);
  }

  function handleVaccineSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activePet || activePet.deceased || !vaccineDate || !vaccineNextDueDate)
      return;

    if (vaccineDate > todayIso) {
      setDrawerError('Date is in future');
      return;
    }

    const label = vaccineNote.trim() ? `${vaccineNote.trim()} · ` : '';
    const summary = `${label}Given ${formatDisplayDate(vaccineDate)} · Next due ${formatDisplayDate(vaccineNextDueDate)}`;

    const hasDuplicateVaccine = activePet.careLogs.some(
      (entry) =>
        entry.logType === 'vaccine' &&
        entry.isoDate === vaccineDate &&
        entry.summary.toLowerCase() === summary.toLowerCase()
    );
    if (hasDuplicateVaccine) {
      setDrawerError(
        `Duplicate vaccine record for ${activePet.name} on ${formatDisplayDate(vaccineDate)}.`
      );
      return;
    }

    appendCareLog(activePet.id, {
      id: generateClientId(),
      petId: activePet.id,
      logType: 'vaccine',
      isoDate: vaccineDate,
      timestamp: formatDisplayDate(vaccineDate),
      summary,
    });

    void persistHealthLog({
      petId: activePet.id,
      logType: 'vaccine',
      notes: summary,
      isoDate: vaccineDate,
    });

    setDrawerError(null);
    setVaccineDate(todayIso);
    setVaccineNextDueDate('');
    setVaccineNote('');
    setActiveDrawer(null);
  }

  function toggleSymptomChip(label: string) {
    setDrawerError(null);
    setSelectedSymptoms((prev) =>
      prev.includes(label)
        ? prev.filter((item) => item !== label)
        : [...prev, label]
    );
  }

  function handleSymptomSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activePet || activePet.deceased) return;

    const parts = [...selectedSymptoms];
    if (symptomDraft.trim()) parts.push(symptomDraft.trim());
    if (parts.length === 0) {
      setDrawerError('Select a symptom or enter a note.');
      return;
    }

    const summary = parts.join(', ');
    const hasDuplicateSymptom = activePet.careLogs.some(
      (entry) =>
        entry.logType === 'symptom' &&
        entry.isoDate === todayIso &&
        entry.summary.toLowerCase() === summary.toLowerCase()
    );
    if (hasDuplicateSymptom) {
      setDrawerError(
        `"${summary}" is already logged for ${activePet.name} today.`
      );
      return;
    }

    const timeLabel = new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    appendCareLog(activePet.id, {
      id: generateClientId(),
      petId: activePet.id,
      logType: 'symptom',
      isoDate: todayIso,
      timestamp: timeLabel,
      summary,
    });

    void persistHealthLog({
      petId: activePet.id,
      logType: 'symptom',
      notes: summary,
      isoDate: todayIso,
    });

    setDrawerError(null);
    setSelectedSymptoms([]);
    setSymptomDraft('');
    setActiveDrawer(null);
  }

  async function handlePdfChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !activePet || activePet.deceased) return;

    const targetPetId = activePet.id;
    const targetPetName = activePet.name;
    if (uploadJobsByPetId[targetPetId]?.status === 'uploading') return;

    setFabOpen(false);
    setUploadNotice(null);
    setUploadJobsByPetId((prev) => ({
      ...prev,
      [targetPetId]: {
        petId: targetPetId,
        petName: targetPetName,
        fileName: file.name,
        status: 'uploading',
      },
    }));

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch('/api/parse-pdf', {
        method: 'POST',
        body: formData,
      });

      const body = (await response.json()) as ParsedLabResult & {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(body.error ?? 'Unable to parse lab report.');
      }

      const latestTargetPet = petsRef.current.find(
        (pet) => pet.id === targetPetId
      );
      if (!latestTargetPet || latestTargetPet.deceased) {
        setUploadJobsByPetId((prev) => {
          const next = { ...prev };
          delete next[targetPetId];
          return next;
        });
        return;
      }

      const isDuplicateReport = latestTargetPet.labReports.some(
        (existing) =>
          (existing.Date ?? '') === (body.Date ?? '') &&
          (existing.ReportType ?? '') === (body.ReportType ?? '') &&
          existing.Summary.toLowerCase() === body.Summary.toLowerCase()
      );

      if (isDuplicateReport) {
        throw new Error(
          `This lab report is already saved for ${latestTargetPet.name}.`
        );
      }

      let storedReport: StoredLabReport = {
        ...body,
        id: generateClientId(),
        petId: targetPetId,
        fileName: file.name,
        uploadedAt: todayIso,
      };

      const saveResponse = await fetch('/api/lab-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          petId: targetPetId,
          fileName: file.name,
          uploadedAt: todayIso,
          report: body,
        }),
      });

      if (saveResponse.status !== 503) {
        const saveBody = (await saveResponse.json()) as {
          report?: StoredLabReport;
          error?: string;
        };
        if (!saveResponse.ok || !saveBody.report) {
          throw new Error(saveBody.error ?? 'Failed to save lab report.');
        }
        storedReport = saveBody.report;
      }

      setPets((prev) =>
        prev.map((pet) =>
          pet.id === targetPetId
            ? { ...pet, labReports: [storedReport, ...pet.labReports] }
            : pet
        )
      );
      setLatestLabByPetId((prev) => ({
        ...prev,
        [targetPetId]: storedReport,
      }));
      setUploadJobsByPetId((prev) => {
        const next = { ...prev };
        delete next[targetPetId];
        return next;
      });

      if (selectedPetIdRef.current !== targetPetId) {
        setUploadNotice({
          text: `Saved lab report for ${latestTargetPet.name}.`,
          tone: 'success',
        });
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unexpected upload error.';

      setUploadJobsByPetId((prev) => ({
        ...prev,
        [targetPetId]: {
          petId: targetPetId,
          petName: targetPetName,
          fileName: file.name,
          status: 'error',
          error: message,
        },
      }));

      if (selectedPetIdRef.current !== targetPetId) {
        setUploadNotice({
          text: `${targetPetName}: ${message}`,
          tone: 'error',
        });
      }
    }
  }

  function openFabDrawer(drawer: Exclude<ActionDrawer, null>) {
    if (!activePet || activePet.deceased) return;
    setFabOpen(false);
    setMenuOpen(false);
    setPetSheetMode(null);
    setDrawerError(null);
    setActiveDrawer(drawer);
  }

  const isActiveDeceased = Boolean(activePet?.deceased);
  const latestLab = activePet ? (latestLabByPetId[activePet.id] ?? null) : null;
  const activeUploadJob = activePet
    ? (uploadJobsByPetId[activePet.id] ?? null)
    : null;
  const otherUploadingJobs = Object.values(uploadJobsByPetId).filter(
    (job) => job.status === 'uploading' && job.petId !== activePet?.id
  );

  const DeltaIcon =
    netDelta > 0 ? TrendingUp : netDelta < 0 ? TrendingDown : Minus;

  const deltaTone =
    netDelta > 0
      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
      : netDelta < 0
        ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
        : 'bg-zinc-500/10 text-zinc-600 dark:text-zinc-400';

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-4 bg-zinc-50 px-4 pt-5 pb-28 dark:bg-zinc-950">
      {/* Transient Flower Memorial Popup */}
      {flowerMemorialName && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 top-16 z-50 mx-auto flex w-fit max-w-xs items-center gap-2.5 rounded-2xl border border-pink-200 bg-white/95 px-4 py-3 text-sm shadow-xl backdrop-blur-sm dark:border-pink-900/50 dark:bg-zinc-900/95"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-pink-50 text-pink-500 dark:bg-pink-950/60 dark:text-pink-300">
            <Flower2 className="h-5 w-5" />
          </span>
          <div>
            <p className="font-medium text-zinc-900 dark:text-zinc-50">
              In loving memory of {flowerMemorialName}
            </p>
            <p className="text-xs text-zinc-500">Marked as deceased</p>
          </div>
        </div>
      )}

      {/* Top Header: Clickable Cat Logo (Hamburger Popup) + Profile Switcher */}
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setManagingPetId(null);
            setConfirmDeceasedPetId(null);
            setMenuOpen((prev) => !prev);
          }}
          aria-label="Open Manage Cats menu"
          aria-expanded={menuOpen}
          className="flex items-center gap-2.5 rounded-xl pr-2 text-left transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
        >
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-zinc-50 dark:bg-zinc-100 dark:text-zinc-900">
            <Cat className="h-5 w-5" />
            <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-700 shadow-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
              <Menu className="h-2.5 w-2.5" />
            </span>
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
              Cat Telemetry
            </h1>
            <p className="text-xs text-zinc-500">
              {pets.length === 0
                ? 'Tap logo to manage'
                : `${pets.length} cat${pets.length === 1 ? '' : 's'} · Tap to manage`}
            </p>
          </div>
        </button>

        {pets.length > 0 ? (
          <div className="w-36 shrink-0">
            <Select value={activePet?.id ?? ''} onValueChange={setSelectedPetId}>
              <SelectTrigger aria-label="Select pet profile">
                <SelectValue placeholder="Select cat" />
              </SelectTrigger>
              <SelectContent>
                {pets.map((pet) => (
                  <SelectItem key={pet.id} value={pet.id}>
                    <span
                      className={
                        pet.deceased
                          ? 'text-zinc-400 dark:text-zinc-500'
                          : undefined
                      }
                    >
                      {pet.name}
                      {pet.deceased ? ' ✿' : ''}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <Button size="sm" onClick={openAddPetSheet}>
            <Plus className="h-4 w-4" />
            Add Cat
          </Button>
        )}
      </header>

      {/* Background Upload Status / Notices when switching cats mid-upload */}
      {(otherUploadingJobs.length > 0 || uploadNotice) && (
        <div className="flex flex-col gap-1.5">
          {otherUploadingJobs.map((job) => (
            <div
              key={`bg-${job.petId}`}
              className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-600 shadow-xs dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
            >
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span className="truncate">
                Processing <strong>{job.fileName}</strong> for{' '}
                <strong>{job.petName}</strong>...
              </span>
            </div>
          ))}
          {uploadNotice && (
            <div
              role="status"
              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium shadow-xs ${
                uploadNotice.tone === 'error'
                  ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300'
              }`}
            >
              <span className="truncate">{uploadNotice.text}</span>
              <button
                type="button"
                aria-label="Dismiss notice"
                onClick={() => setUploadNotice(null)}
                className="shrink-0 opacity-70 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Hamburger Popup: Manage Cats */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 px-4 pt-16 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                Manage Cats
              </h2>
              <div className="flex items-center gap-1.5">
                <Button size="sm" variant="outline" onClick={openAddPetSheet}>
                  <Plus className="h-3.5 w-3.5" />
                  Add Cat
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close Manage Cats menu"
                  onClick={() => setMenuOpen(false)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {pets.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-200 p-6 text-center text-xs text-zinc-500 dark:border-zinc-800">
                No cats added yet. Tap <strong>Add Cat</strong> to create your
                first profile.
              </div>
            ) : (
              <ul className="space-y-2">
                {pets.map((pet) => {
                  const isExpanded = managingPetId === pet.id;
                  const isConfirming = confirmDeceasedPetId === pet.id;

                  return (
                    <li
                      key={pet.id}
                      className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-950/60"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeceasedPetId(null);
                          setManagingPetId((prev) =>
                            prev === pet.id ? null : pet.id
                          );
                        }}
                        className="flex w-full items-center justify-between text-left"
                      >
                        <div>
                          <p
                            className={`text-sm font-semibold ${
                              pet.deceased
                                ? 'text-zinc-400 dark:text-zinc-500'
                                : 'text-zinc-900 dark:text-zinc-50'
                            }`}
                          >
                            {pet.name}
                            {pet.deceased && (
                              <span className="ml-1.5 inline-flex items-center gap-0.5 text-xs font-normal text-zinc-400">
                                <Flower2 className="h-3 w-3" />
                                Deceased
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-zinc-500">
                            {pet.breed} · DOB {formatDisplayDate(pet.dob)}
                          </p>
                        </div>
                        <span className="text-xs font-medium text-zinc-500">
                          {isExpanded ? 'Close' : 'Options'}
                        </span>
                      </button>

                      {isExpanded && !isConfirming && (
                        <div className="mt-3 flex flex-wrap gap-2 border-t border-zinc-200 pt-2.5 dark:border-zinc-800">
                          {pet.deceased ? (
                            <p className="text-xs text-zinc-400 dark:text-zinc-500">
                              Editing a deceased cat is not allowed.
                            </p>
                          ) : (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openEditPetSheet(pet)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-zinc-700 hover:border-pink-200 hover:bg-pink-50 hover:text-pink-700 dark:text-zinc-300"
                                onClick={() => setConfirmDeceasedPetId(pet.id)}
                              >
                                <Skull className="h-3.5 w-3.5" />
                                Mark as deceased
                              </Button>
                            </>
                          )}
                        </div>
                      )}

                      {isExpanded && isConfirming && (
                        <div className="mt-3 rounded-lg border border-pink-200 bg-pink-50/70 p-2.5 text-xs dark:border-pink-900/50 dark:bg-pink-950/30">
                          <p className="font-medium text-zinc-800 dark:text-zinc-200">
                            Mark {pet.name} as deceased?
                          </p>
                          <div className="mt-2 flex gap-2">
                            <Button
                              size="sm"
                              onClick={() => void handleConfirmDeceased(pet)}
                            >
                              Confirm
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setConfirmDeceasedPetId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Top Cat Profile Details (or Empty Startup State) */}
      {!activePet ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
              <Cat className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                No cats added yet
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                Add your first cat to start tracking weight, vaccines, deworming,
                symptoms, and lab reports.
              </p>
            </div>
            <Button onClick={openAddPetSheet}>
              <Plus className="h-4 w-4" />
              Add First Cat
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Top Summary Card: Name, DOB, Breed, Vaccination, Neutered/Spayed */}
          <Card>
            <CardContent className="pt-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <h2
                      className={`text-lg font-bold tracking-tight ${
                        activePet.deceased
                          ? 'text-zinc-400 dark:text-zinc-500'
                          : 'text-zinc-900 dark:text-zinc-50'
                      }`}
                    >
                      {activePet.name}
                    </h2>
                    {activePet.deceased && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                        <Flower2 className="h-3 w-3 text-pink-400" />
                        Deceased
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-500">
                    DOB {formatDisplayDate(activePet.dob)} · {activePet.breed}
                  </p>
                </div>

                {!activePet.deceased && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => openEditPetSheet(activePet)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </Button>
                )}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="flex items-center justify-between rounded-xl bg-zinc-50 px-3 py-2 dark:bg-zinc-900">
                  <span className="text-zinc-500">Vaccination</span>
                  <span className="inline-flex items-center gap-1 font-medium text-zinc-900 dark:text-zinc-100">
                    {activePet.vaccinated && (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    )}
                    {activePet.vaccinated ? 'Yes' : 'No'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-zinc-50 px-3 py-2 dark:bg-zinc-900">
                  <span className="text-zinc-500">Neutered / Spayed</span>
                  <span className="inline-flex items-center gap-1 font-medium text-zinc-900 dark:text-zinc-100">
                    {activePet.neutered && (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    )}
                    {activePet.neutered ? 'Yes' : 'No'}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 30-Day Weight Delta Chart (Today - 30 days through Today) */}
          <Card>
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="text-sm font-medium text-zinc-500">
                  30-Day Weight Delta
                </CardTitle>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  {formatDisplayDate(thirtyDaysAgoIso)} –{' '}
                  {formatDisplayDate(todayIso)}
                </p>
                <p className="mt-1 text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                  {chartData.length > 0 ? `${currentWeight.toFixed(2)} kg` : '—'}
                </p>
              </div>
              {chartData.length > 0 && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${deltaTone}`}
                >
                  <DeltaIcon className="h-3.5 w-3.5" />
                  {formatSignedDelta(netDelta)}
                </span>
              )}
            </CardHeader>

            <CardContent>
              {chartData.length > 0 ? (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={chartData}
                      margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#e4e4e7"
                      />
                      <XAxis
                        dataKey="date"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fill: '#71717a' }}
                      />
                      <YAxis
                        domain={['dataMin - 0.1', 'dataMax + 0.1']}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fill: '#71717a' }}
                        tickFormatter={(value: number) => value.toFixed(1)}
                      />
                      <Tooltip content={<WeightTooltip />} />
                      <ReferenceLine
                        y={baselineWeight}
                        stroke="#a1a1aa"
                        strokeDasharray="4 4"
                      />
                      <Line
                        type="monotone"
                        dataKey="weightKg"
                        stroke="#18181b"
                        strokeWidth={2.5}
                        dot={{ r: 3.5, fill: '#18181b', strokeWidth: 0 }}
                        activeDot={{ r: 5 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="flex h-36 items-center justify-center rounded-xl border border-dashed border-zinc-200 px-4 text-center text-xs text-zinc-500 dark:border-zinc-800">
                  {isActiveDeceased
                    ? `No weight readings in the last 30 days for ${activePet.name}.`
                    : `No weight readings in the last 30 days for ${activePet.name}. Tap + below to add a weight.`}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Past Lab Reports Button & Collapsible List */}
          <div className="flex flex-col gap-2">
            <Button
              variant="outline"
              aria-expanded={pastReportsOpen}
              className="h-11 w-full justify-between rounded-2xl border-zinc-200/80 bg-white px-4 text-sm font-medium shadow-xs dark:border-zinc-800 dark:bg-zinc-950"
              onClick={() => setPastReportsOpen((prev) => !prev)}
            >
              <span className="inline-flex items-center gap-2">
                <FileText className="h-4 w-4 text-zinc-500" />
                Past Lab reports
                <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                  {activePet.labReports.length}
                </span>
              </span>
              {pastReportsOpen ? (
                <ChevronUp className="h-4 w-4 text-zinc-500" />
              ) : (
                <ChevronDown className="h-4 w-4 text-zinc-500" />
              )}
            </Button>

            {pastReportsOpen && (
              <Card>
                <CardContent className="space-y-3 pt-4">
                  {activePet.labReports.length === 0 ? (
                    <p className="py-3 text-center text-xs text-zinc-500">
                      No lab reports saved for {activePet.name} yet.
                    </p>
                  ) : (
                    activePet.labReports.map((report) => {
                      const isExpanded = expandedReportId === report.id;
                      const displayDate = formatDisplayDate(
                        report.Date ?? report.uploadedAt
                      );

                      return (
                        <div
                          key={report.id}
                          className="rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/60"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {displayDate}
                              {report.ReportType
                                ? ` · ${report.ReportType}`
                                : ''}
                            </span>
                            <span className="text-[11px] text-zinc-500">
                              {report.AbnormalValues.length > 0
                                ? `${report.AbnormalValues.length} flagged`
                                : 'Normal'}
                            </span>
                          </div>

                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedReportId((prev) =>
                                prev === report.id ? null : report.id
                              )
                            }
                            className="mt-2 flex w-full flex-col gap-1.5 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                          >
                            {report.AbnormalValues.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {report.AbnormalValues.slice(0, 4).map(
                                  (item) => (
                                    <span
                                      key={`${report.id}-${item.name}`}
                                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${getFlagBadgeClass(item.flag)}`}
                                    >
                                      {item.name} {item.flag}
                                    </span>
                                  )
                                )}
                                {report.AbnormalValues.length > 4 && (
                                  <span className="rounded-md bg-zinc-200/70 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                                    +{report.AbnormalValues.length - 4} more
                                  </span>
                                )}
                              </div>
                            )}

                            <p className="line-clamp-2 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
                              {report.Summary}
                            </p>
                            <span className="text-[11px] font-medium text-zinc-500">
                              {isExpanded
                                ? 'Tap summary to collapse'
                                : 'Tap summary for full report'}
                            </span>
                          </button>

                          {isExpanded && (
                            <div className="mt-3 space-y-2 border-t border-zinc-200 pt-2.5 dark:border-zinc-800">
                              {report.Parameters.length > 0 && (
                                <div className="divide-y divide-zinc-200/70 rounded-lg bg-white px-2.5 dark:divide-zinc-800 dark:bg-zinc-950">
                                  {report.Parameters.map((param) => (
                                    <div
                                      key={`${report.id}-full-${param.name}`}
                                      className="flex items-center justify-between gap-2 py-1.5 text-xs"
                                    >
                                      <div className="min-w-0">
                                        <p className="font-medium text-zinc-900 dark:text-zinc-100">
                                          {param.name}
                                        </p>
                                        {param.referenceRange && (
                                          <p className="text-[10px] text-zinc-400">
                                            Ref: {param.referenceRange}
                                          </p>
                                        )}
                                      </div>
                                      <div className="flex shrink-0 items-center gap-1.5">
                                        <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                                          {param.value}
                                        </span>
                                        {param.flag && (
                                          <span
                                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${getFlagBadgeClass(param.flag)}`}
                                          >
                                            {param.flag}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {report.Findings.length > 0 && (
                                <div className="divide-y divide-zinc-200/70 rounded-lg bg-white px-2.5 dark:divide-zinc-800 dark:bg-zinc-950">
                                  {report.Findings.map((finding, idx) => (
                                    <div
                                      key={`${report.id}-finding-${idx}`}
                                      className="space-y-0.5 py-2 text-xs"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                          {finding.section}
                                        </span>
                                        {finding.status && (
                                          <span
                                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${getFlagBadgeClass(finding.status)}`}
                                          >
                                            {finding.status}
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-zinc-600 dark:text-zinc-300">
                                        {finding.detail}
                                      </p>
                                    </div>
                                  ))}
                                </div>
                              )}

                              {report.Impression && (
                                <div className="rounded-lg bg-white p-2.5 text-xs dark:bg-zinc-950">
                                  <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                                    Impression
                                  </p>
                                  <p className="mt-0.5 text-zinc-800 dark:text-zinc-200">
                                    {report.Impression}
                                  </p>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>
            )}
          </div>

          {/* Lab OCR Status & Results (scoped to active cat) */}
          {(activeUploadJob || latestLab) && (
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">
                  Latest Lab Extraction · {activePet.name}
                </CardTitle>
                {activeUploadJob?.status === 'error' && (
                  <button
                    type="button"
                    aria-label="Dismiss upload error"
                    onClick={() =>
                      setUploadJobsByPetId((prev) => {
                        const next = { ...prev };
                        delete next[activePet.id];
                        return next;
                      })
                    }
                    className="text-zinc-400 hover:text-zinc-600"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </CardHeader>
              <CardContent>
                {activeUploadJob?.status === 'uploading' && (
                  <div className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Checking &amp; extracting {activeUploadJob.fileName}...
                  </div>
                )}
                {activeUploadJob?.status === 'error' && (
                  <p className="text-sm font-medium text-red-600 dark:text-red-400">
                    {activeUploadJob.error}
                  </p>
                )}
                {latestLab && activeUploadJob?.status !== 'uploading' && (
                  <div className="space-y-2.5 text-xs">
                    <div className="flex items-center justify-between text-zinc-500">
                      <span>
                        {latestLab.ReportType ?? 'Lab Report'} ·{' '}
                        {formatDisplayDate(
                          latestLab.Date ?? latestLab.uploadedAt
                        )}
                      </span>
                      <span>
                        {latestLab.Parameters.length > 0
                          ? `${latestLab.Parameters.length} parameters`
                          : `${latestLab.Findings.length} findings`}
                      </span>
                    </div>

                    {latestLab.AbnormalValues.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {latestLab.AbnormalValues.map((item) => (
                          <span
                            key={`latest-${item.name}`}
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${getFlagBadgeClass(item.flag)}`}
                          >
                            {item.name}: {item.value} ({item.flag})
                          </span>
                        ))}
                      </div>
                    )}

                    <p className="line-clamp-2 text-xs text-zinc-700 dark:text-zinc-300">
                      {latestLab.Summary}
                    </p>

                    {latestLab.Impression && (
                      <p className="text-xs text-zinc-600 dark:text-zinc-400">
                        <strong>Impression:</strong> {latestLab.Impression}
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Care & Symptom Logs */}
          {activePet.careLogs.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">
                  Care &amp; Symptom History
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {activePet.careLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-baseline justify-between gap-2 rounded-lg bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-900"
                  >
                    <div className="min-w-0">
                      <span className="mr-1.5 rounded bg-zinc-200/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                        {entry.logType}
                      </span>
                      <span className="text-sm text-zinc-800 dark:text-zinc-200">
                        {entry.summary}
                      </span>
                    </div>
                    <span className="shrink-0 text-zinc-400">
                      {entry.timestamp}
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* Hidden PDF Upload Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={handlePdfChange}
      />

      {/* Add / Edit Cat Bottom Sheet */}
      {petSheetMode && (
        <div className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-md rounded-t-2xl border border-zinc-200 bg-white p-4 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              {petSheetMode === 'add' ? 'Add Cat' : `Edit ${petForm.name}`}
            </h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close cat form"
              onClick={() => setPetSheetMode(null)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          <form onSubmit={handlePetSubmit} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Name
              <input
                type="text"
                required
                maxLength={80}
                value={petForm.name}
                onChange={(e) => {
                  setPetFormError(null);
                  setPetForm((prev) => ({ ...prev, name: e.target.value }));
                }}
                className="h-10 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Date of Birth
                <input
                  type="date"
                  required
                  value={petForm.dob}
                  onChange={(e) =>
                    setPetForm((prev) => ({ ...prev, dob: e.target.value }))
                  }
                  className="h-10 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Breed
                <input
                  type="text"
                  value={petForm.breed}
                  onChange={(e) =>
                    setPetForm((prev) => ({ ...prev, breed: e.target.value }))
                  }
                  placeholder="Indie"
                  className="h-10 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200">
                <input
                  type="checkbox"
                  checked={petForm.vaccinated}
                  onChange={(e) =>
                    setPetForm((prev) => ({
                      ...prev,
                      vaccinated: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-zinc-900 dark:accent-zinc-100"
                />
                <span>Vaccination (Optional)</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-xs font-medium text-zinc-800 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200">
                <input
                  type="checkbox"
                  checked={petForm.neutered}
                  onChange={(e) =>
                    setPetForm((prev) => ({
                      ...prev,
                      neutered: e.target.checked,
                    }))
                  }
                  className="h-4 w-4 accent-zinc-900 dark:accent-zinc-100"
                />
                <span>Neutered / Spayed? (Optional)</span>
              </label>
            </div>

            {petFormError && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {petFormError}
              </p>
            )}

            <Button type="submit" disabled={isSavingPet} className="w-full">
              {isSavingPet ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : petSheetMode === 'add' ? (
                'Add Cat'
              ) : (
                'Save Changes'
              )}
            </Button>
          </form>
        </div>
      )}

      {/* Drawer: Add Weight Manually */}
      {activeDrawer === 'weight' && activePet && !isActiveDeceased && (
        <div className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-md rounded-t-2xl border border-zinc-200 bg-white p-4 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Add Weight for {activePet.name}
            </h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close weight drawer"
              onClick={() => setActiveDrawer(null)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <form onSubmit={handleWeightSubmit} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Weight (kg)
                <input
                  type="number"
                  step="0.01"
                  min="0.1"
                  max="30"
                  required
                  value={weightValue}
                  onChange={(e) => {
                    setDrawerError(null);
                    setWeightValue(e.target.value);
                  }}
                  placeholder="e.g., 4.25"
                  className="h-10 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Date
                <input
                  type="date"
                  required
                  value={weightDate}
                  onChange={(e) => {
                    setDrawerError(null);
                    setWeightDate(e.target.value);
                  }}
                  className="h-10 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50"
                />
              </label>
            </div>
            {drawerError && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {drawerError}
              </p>
            )}
            <Button type="submit" className="w-full">
              Save Weight
            </Button>
          </form>
        </div>
      )}

      {/* Drawer: Add Deworming Date */}
      {activeDrawer === 'deworming' && activePet && !isActiveDeceased && (
        <div className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-md rounded-t-2xl border border-zinc-200 bg-white p-4 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Add Deworming Date for {activePet.name}
            </h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close deworming drawer"
              onClick={() => setActiveDrawer(null)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <form
            onSubmit={handleDewormingSubmit}
            className="flex flex-col gap-3"
          >
            <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Deworming Date
              <input
                type="date"
                required
                value={dewormingDate}
                onChange={(e) => {
                  setDrawerError(null);
                  setDewormingDate(e.target.value);
                }}
                className="h-10 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Notes (optional)
              <input
                type="text"
                value={dewormingNote}
                onChange={(e) => {
                  setDrawerError(null);
                  setDewormingNote(e.target.value);
                }}
                placeholder="e.g., Drontal 1/2 tablet"
                className="h-10 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50"
              />
            </label>
            {drawerError && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {drawerError}
              </p>
            )}
            <Button type="submit" className="w-full">
              Save Deworming Date
            </Button>
          </form>
        </div>
      )}

      {/* Drawer: Add Vaccine Record */}
      {activeDrawer === 'vaccine' && activePet && !isActiveDeceased && (
        <div className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-md rounded-t-2xl border border-zinc-200 bg-white p-4 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Add Vaccine Record for {activePet.name}
            </h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close vaccine drawer"
              onClick={() => setActiveDrawer(null)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <form onSubmit={handleVaccineSubmit} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Vaccine Date
                <input
                  type="date"
                  required
                  value={vaccineDate}
                  onChange={(e) => {
                    setDrawerError(null);
                    setVaccineDate(e.target.value);
                  }}
                  className="h-10 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Next Due Date
                <input
                  type="date"
                  required
                  value={vaccineNextDueDate}
                  onChange={(e) => {
                    setDrawerError(null);
                    setVaccineNextDueDate(e.target.value);
                  }}
                  className="h-10 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50"
                />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Vaccine Name / Notes (optional)
              <input
                type="text"
                value={vaccineNote}
                onChange={(e) => {
                  setDrawerError(null);
                  setVaccineNote(e.target.value);
                }}
                placeholder="e.g., Tricat Trio / Rabies"
                className="h-10 rounded-xl border border-zinc-200 bg-zinc-50 px-3 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-50"
              />
            </label>
            {drawerError && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {drawerError}
              </p>
            )}
            <Button type="submit" className="w-full">
              Save Vaccine Record
            </Button>
          </form>
        </div>
      )}

      {/* Drawer: Add Common Symptoms */}
      {activeDrawer === 'symptom' && activePet && !isActiveDeceased && (
        <div className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-md rounded-t-2xl border border-zinc-200 bg-white p-4 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Add Symptom for {activePet.name}
            </h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close symptom drawer"
              onClick={() => setActiveDrawer(null)}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <form onSubmit={handleSymptomSubmit} className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              {COMMON_SYMPTOMS.map((symptom) => {
                const selected = selectedSymptoms.includes(symptom);
                return (
                  <button
                    key={symptom}
                    type="button"
                    onClick={() => toggleSymptomChip(symptom)}
                    className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                      selected
                        ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300'
                    }`}
                  >
                    {selected && <Check className="h-3 w-3" />}
                    {symptom}
                  </button>
                );
              })}
            </div>
            <textarea
              rows={2}
              value={symptomDraft}
              onChange={(e) => {
                setDrawerError(null);
                setSymptomDraft(e.target.value);
              }}
              placeholder="Optional extra notes..."
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm outline-none focus:ring-2 focus:ring-zinc-400 dark:border-zinc-800 dark:bg-zinc-950"
            />
            {drawerError && (
              <p className="text-xs text-red-600 dark:text-red-400">
                {drawerError}
              </p>
            )}
            <Button type="submit" className="w-full">
              Save Symptom
            </Button>
          </form>
        </div>
      )}

      {/* Prominent Bottom Floating Action Button (FAB) */}
      <div className="fixed bottom-6 right-5 z-40 flex flex-col items-end gap-2">
        {fabOpen && !isActiveDeceased && (
          <div className="flex flex-col items-end gap-2">
            {activePet ? (
              <>
                <Button
                  variant="outline"
                  className="h-10 rounded-full border-zinc-200 bg-white px-4 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
                  onClick={() => openFabDrawer('weight')}
                >
                  <Scale className="h-4 w-4" />
                  Add Weight
                </Button>
                <Button
                  variant="outline"
                  className="h-10 rounded-full border-zinc-200 bg-white px-4 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
                  onClick={() => openFabDrawer('deworming')}
                >
                  <Pill className="h-4 w-4" />
                  Add Deworming Date
                </Button>
                <Button
                  variant="outline"
                  className="h-10 rounded-full border-zinc-200 bg-white px-4 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
                  onClick={() => openFabDrawer('vaccine')}
                >
                  <Syringe className="h-4 w-4" />
                  Add Vaccine Record
                </Button>
                <Button
                  variant="outline"
                  className="h-10 rounded-full border-zinc-200 bg-white px-4 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
                  onClick={() => openFabDrawer('symptom')}
                >
                  <Stethoscope className="h-4 w-4" />
                  Add Common Symptoms
                </Button>
                <Button
                  variant="outline"
                  className="h-10 rounded-full border-zinc-200 bg-white px-4 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <FileUp className="h-4 w-4" />
                  Upload Lab Report
                </Button>
              </>
            ) : (
              <Button
                variant="outline"
                className="h-10 rounded-full border-zinc-200 bg-white px-4 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
                onClick={openAddPetSheet}
              >
                <Calendar className="h-4 w-4" />
                Add First Cat
              </Button>
            )}
          </div>
        )}

        <Button
          size="icon"
          disabled={isActiveDeceased}
          aria-disabled={isActiveDeceased}
          title={
            isActiveDeceased
              ? 'Cannot add logs for a deceased cat'
              : 'Quick actions'
          }
          aria-label={
            isActiveDeceased
              ? 'Quick actions disabled for deceased cat'
              : fabOpen
                ? 'Close quick actions'
                : 'Open quick actions'
          }
          aria-expanded={!isActiveDeceased && fabOpen}
          className={`h-14 w-14 rounded-full shadow-xl ${
            isActiveDeceased
              ? 'bg-zinc-200 text-zinc-400 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-600 dark:hover:bg-zinc-800'
              : ''
          }`}
          onClick={() => {
            if (isActiveDeceased) return;
            setFabOpen((prev) => !prev);
          }}
        >
          {fabOpen && !isActiveDeceased ? (
            <X className="h-6 w-6" />
          ) : (
            <Plus className="h-6 w-6" />
          )}
        </Button>
      </div>
    </main>
  );
}
