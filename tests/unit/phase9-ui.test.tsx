import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LangProvider } from '@/lib/i18n';
import MediSafe from '@/pages/MediSafe';
import MediCompare from '@/pages/MediCompare';
import type { Guide, Ingredient, Medicine, Source } from '@/lib/medicines';
import type { InteractionRow } from '@/lib/safety';

const mockUseAuth = vi.fn();
const mockDbList = vi.fn();
const mockDbInsert = vi.fn();
const mockDbRemove = vi.fn();

vi.mock('@/lib/auth', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    list: (...args: unknown[]) => mockDbList(...args),
    insert: (...args: unknown[]) => mockDbInsert(...args),
    remove: (...args: unknown[]) => mockDbRemove(...args),
  },
}));

const MEDS: Medicine[] = [
  {
    id: 'm-cipro',
    brand_name: 'Ciprocin 500',
    brand_name_bn: 'সিপ্রোসিন ৫০০',
    generic_name: 'Ciprofloxacin',
    generic_name_bn: 'সিপ্রোফ্লক্সাসিন',
    normalized_brand: 'ciprocin 500',
    normalized_generic: 'ciprofloxacin',
    strength: '500 mg',
    dosage_form: 'Film-coated tablet',
    manufacturer: 'Square Pharmaceuticals',
    price_bdt: null,
    source_id: 'src-nlm',
    source_ref: 'DailyMed SetID cipro-1',
    verification: 'source_listed',
  },
  {
    id: 'm-napa-extra',
    brand_name: 'Napa Extra',
    brand_name_bn: 'নাপা এক্সট্রা',
    generic_name: 'Paracetamol + Caffeine',
    generic_name_bn: 'প্যারাসিটামল + ক্যাফেইন',
    normalized_brand: 'napa extra',
    normalized_generic: 'paracetamol caffeine',
    strength: '500 mg + 65 mg',
    dosage_form: 'Tablet',
    manufacturer: 'Beximco Pharmaceuticals',
    price_bdt: 2.5,
    source_id: 'src-nlm',
    verification: 'source_listed',
  },
  {
    id: 'm-napa',
    brand_name: 'Napa',
    brand_name_bn: 'নাপা',
    generic_name: 'Paracetamol',
    generic_name_bn: 'প্যারাসিটামল',
    normalized_brand: 'napa',
    normalized_generic: 'paracetamol',
    strength: '500 mg',
    dosage_form: 'Tablet',
    manufacturer: 'Beximco Pharmaceuticals',
    price_bdt: null,
    source_id: 'src-nlm',
    verification: 'source_listed',
  },
  {
    id: 'm-napa-xr',
    brand_name: 'Napa Extend',
    generic_name: 'Paracetamol',
    normalized_brand: 'napa extend',
    normalized_generic: 'paracetamol',
    strength: '665 mg',
    dosage_form: 'Extended-release tablet',
    release_mechanism: 'Extended-release',
    manufacturer: 'Beximco Pharmaceuticals',
    price_bdt: null,
    source_id: 'src-dgda',
    verification: 'verified',
  },
];

const INGS: Ingredient[] = [
  { id: 'i1', medicine_id: 'm-cipro', ingredient_name: 'Ciprofloxacin', normalized_name: 'ciprofloxacin', strength: '500 mg' },
  { id: 'i2', medicine_id: 'm-napa-extra', ingredient_name: 'Paracetamol', normalized_name: 'paracetamol', strength: '500 mg' },
  { id: 'i3', medicine_id: 'm-napa-extra', ingredient_name: 'Caffeine', normalized_name: 'caffeine', strength: '65 mg' },
  { id: 'i4', medicine_id: 'm-napa', ingredient_name: 'Paracetamol', normalized_name: 'paracetamol', strength: '500 mg' },
  { id: 'i5', medicine_id: 'm-napa-xr', ingredient_name: 'Paracetamol', normalized_name: 'paracetamol', strength: '665 mg' },
];

const INTERACTIONS: InteractionRow[] = [
  {
    id: 'int-1',
    ingredient_a: 'caffeine',
    ingredient_b: 'ciprofloxacin',
    severity: 'moderate',
    description: 'Ciprofloxacin can increase and prolong caffeine exposure.',
    description_bn: 'সিপ্রোফ্লক্সাসিন শরীরে ক্যাফেইনের প্রভাব বাড়াতে ও দীর্ঘায়িত করতে পারে।',
    evidence_level: 'confirmed',
    source_id: 'src-nlm',
    source_ref: 'NLM DailyMed Label Section 7',
    verified: true,
    reviewed_at: null,
  },
  {
    id: 'int-2',
    ingredient_a: 'caffeine',
    ingredient_b: 'paracetamol',
    severity: 'minor',
    description: 'Potential additive restlessness or tachycardia at high doses.',
    description_bn: 'অতিরিক্ত মাত্রায় অস্থিরতা বাড়তে পারে।',
    evidence_level: 'potential',
    source_id: 'src-nlm',
    source_ref: 'Clinical pharmacology summary',
    verified: true,
    reviewed_at: '2026-04-01',
  },
];

const GUIDES: Guide[] = [
  {
    id: 'g-napa',
    medicine_id: 'm-napa',
    uses: 'Fever and mild-to-moderate pain.',
    side_effects: 'Rare hypersensitivity rash.',
    warnings: '[Precautions]\nAvoid exceeding maximum daily paracetamol.',
    contraindications: 'Severe hepatic failure.',
    source_id: 'src-nlm',
    verification: 'source_listed',
    reviewed_at: null,
  },
  {
    id: 'g-xr',
    medicine_id: 'm-napa-xr',
    uses: 'Extended-release relief of musculoskeletal pain.',
    side_effects: 'Nausea (uncommon).',
    contraindications: 'Severe liver disease.',
    source_id: 'src-dgda',
    verification: 'verified',
    reviewed_at: '2026-04-02',
  },
];

const SOURCES: Source[] = [
  { id: 'src-nlm', name: 'NLM DailyMed' },
  { id: 'src-dgda', name: 'DGDA Public Register' },
];

function setupDbMocks(opts: {
  savedSafetyChecks?: unknown[];
  savedComparisons?: unknown[];
} = {}) {
  mockDbList.mockImplementation(async (table: string, q: { in?: Record<string, string[]> } = {}) => {
    if (table === 'medicine_sources') return SOURCES;
    if (table === 'medicines') {
      const ids = q?.in?.id;
      if (ids) return MEDS.filter((m) => ids.includes(m.id));
      return MEDS;
    }
    if (table === 'medicine_ingredients') {
      const ids = q?.in?.medicine_id ?? [];
      return INGS.filter((i) => ids.includes(i.medicine_id));
    }
    if (table === 'drug_interactions') return INTERACTIONS;
    if (table === 'medicine_guides') {
      const ids = q?.in?.medicine_id ?? [];
      return GUIDES.filter((g) => ids.includes(g.medicine_id));
    }
    if (table === 'safety_checks') return opts.savedSafetyChecks ?? [];
    if (table === 'medicine_comparisons') return opts.savedComparisons ?? [];
    return [];
  });
}

describe('Phase 9 MediSafe & MediCompare UI', () => {
  beforeEach(() => {
    localStorage.clear();
    mockUseAuth.mockReturnValue({ user: null, profile: null, loading: false, configured: true });
    mockDbInsert.mockResolvedValue([{ id: 'saved-1' }]);
    mockDbRemove.mockResolvedValue(undefined);
    setupDbMocks();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('MediSafe handles single medicine, external watch-outs, unlisted medicine warning, and guest history gate', async () => {
    render(
      <MemoryRouter initialEntries={['/app/safe?ids=m-cipro']}>
        <LangProvider>
          <MediSafe />
        </LangProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText(/Reference watch-outs involving other substances/)).toBeTruthy());
    expect(screen.getAllByText(/Ciprocin 500/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Absence of a database hit never establishes safety/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Optional unlisted medicine/), { target: { value: 'Mystery Herbal Mix' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add unlisted' }));
    expect(screen.getByText(/Unlisted medicine warning: Mystery Herbal Mix/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Safety Check History' }));
    expect(screen.getAllByText(/Sign in/i).length).toBeGreaterThan(0);
  });

  it('MediSafe detects duplicate ingredients, confirmed vs potential interactions, Bangla explanations, and private history save', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u1', email: 'u1@example.com' },
      profile: { id: 'u1', role: 'user', full_name: 'User 1' },
      loading: false,
      configured: true,
    });
    setupDbMocks({
      savedSafetyChecks: [
        {
          id: 'chk-1',
          user_id: 'u1',
          title: 'Evening check',
          medicine_ids: ['m-cipro', 'm-napa-extra'],
          unknown_medicines: [],
          summary: { duplicateCount: 0, confirmedCount: 1, potentialCount: 0 },
          created_at: '2026-05-01T10:00:00Z',
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/app/safe?ids=m-cipro,m-napa-extra,m-napa']}>
        <LangProvider>
          <MediSafe />
        </LangProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText(/Duplicate active ingredient: Paracetamol/)).toBeTruthy());
    expect(screen.getByText(/Confirmed interaction/)).toBeTruthy();
    expect(screen.getByText(/Ciprofloxacin can increase and prolong caffeine exposure\./)).toBeTruthy();
    expect(screen.getByText(/সিপ্রোফ্লক্সাসিন শরীরে ক্যাফেইনের প্রভাব বাড়াতে ও দীর্ঘায়িত করতে পারে।/)).toBeTruthy();
    expect(screen.getByText(/Source-listed · Not pharmacist-reviewed/)).toBeTruthy();
    expect(screen.getByText(/Potential \/ incomplete evidence/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Safety check label'), { target: { value: 'Night meds' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save safety check' }));
    await waitFor(() => expect(mockDbInsert).toHaveBeenCalledWith('safety_checks', expect.objectContaining({ title: 'Night meds' })));

    fireEvent.click(screen.getByRole('button', { name: 'Safety Check History' }));
    await waitFor(() => expect(screen.getByText('Evening check')).toBeTruthy());
  });

  it('MediCompare renders all 14 rows, highlights differences, distinguishes verification states, toggles Bangla, and saves/loads', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u1', email: 'u1@example.com' },
      profile: { id: 'u1', role: 'user', full_name: 'User 1' },
      loading: false,
      configured: true,
    });
    setupDbMocks({
      savedComparisons: [
        {
          id: 'cmp-1',
          user_id: 'u1',
          title: 'Napa IR vs XR',
          medicine_ids: ['m-napa', 'm-napa-xr'],
          created_at: '2026-05-01T10:00:00Z',
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/app/compare?ids=m-napa,m-napa-xr']}>
        <LangProvider>
          <MediCompare />
        </LangProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText(/Shared generic does not guarantee interchangeability/)).toBeTruthy());
    await waitFor(() => expect(screen.getAllByText(/Source-listed \(not pharmacist-reviewed\)/).length).toBeGreaterThan(0));
    for (const label of [
      'Brand name',
      'Generic name',
      'Active ingredients',
      'Strength',
      'Dosage form',
      'Release mechanism',
      'Manufacturer',
      'Verified price',
      'Approved uses',
      'Common side effects',
      'Important warnings',
      'Contraindications',
      'Source references',
      'Verification status',
    ]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }

    expect(screen.getAllByText(/Pharmacist-reviewed \(2026-04-02\)/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Not available').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'বাংলা' }));
    expect(screen.getByText(/একই জেনেরিক মানেই সরাসরি বিকল্প নয়/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /তুলনা সংরক্ষণ করুন/ }));
    await waitFor(() => expect(mockDbInsert).toHaveBeenCalledWith('medicine_comparisons', expect.objectContaining({ medicine_ids: ['m-napa', 'm-napa-xr'] })));

    fireEvent.click(screen.getByRole('button', { name: 'সংরক্ষিত তুলনা' }));
    await waitFor(() => expect(screen.getByText('Napa IR vs XR')).toBeTruthy());
  });
});
