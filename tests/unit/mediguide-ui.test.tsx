import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ProductImagePanel from '@/components/ProductImagePanel';
import AdminDashboard from '@/pages/AdminDashboard';
import { LangProvider } from '@/lib/i18n';
import * as authMod from '@/lib/auth';
import { db } from '@/lib/db';
import type { Medicine } from '@/lib/medicines';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SAMPLE_MED: Medicine = {
  id: 'm-napa',
  brand_name: 'Napa',
  brand_name_bn: 'নাপা',
  generic_name: 'Paracetamol',
  generic_name_bn: 'প্যারাসিটামল',
  normalized_brand: 'napa',
  normalized_generic: 'paracetamol',
  strength: '500 mg',
  dosage_form: 'Tablet',
  manufacturer: 'Beximco Pharmaceuticals Ltd.',
  verification: 'source_listed',
};

describe('ProductImagePanel safety and fallback', () => {
  it('renders a clean neutral placeholder when no official image is on file', () => {
    render(<ProductImagePanel medicine={SAMPLE_MED} lang="en" />);
    expect(screen.getByText(/Official manufacturer packaging image not yet on file/i)).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('falls back to neutral placeholder if an image URL fails to load', () => {
    render(
      <ProductImagePanel
        medicine={{ ...SAMPLE_MED, image_url: 'https://cdn.example/broken-napa.png', image_source: 'Beximco' }}
        lang="en"
      />,
    );
    const img = screen.getByRole('img');
    fireEvent.error(img);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText(/Official manufacturer packaging image not yet on file/i)).toBeTruthy();
  });
});

describe('AdminDashboard Clinical Review permissions and queue workflow', () => {
  it('blocks non-admin user roles from accessing the Clinical Review workflow', () => {
    vi.spyOn(authMod, 'useAuth').mockReturnValue({
      user: { id: 'u1', email: 'user@test.tld' },
      profile: { id: 'u1', full_name: 'Regular User', role: 'user' },
      loading: false,
      configured: true,
      recoveryMode: false,
      authNotice: null,
      authError: null,
      signIn: vi.fn(async () => null),
      signUp: vi.fn(async () => ({ error: null, needsConfirmation: true })),
      resendConfirmation: vi.fn(async () => null),
      requestPasswordReset: vi.fn(async () => null),
      updatePassword: vi.fn(async () => null),
      updateProfile: vi.fn(async () => null),
      signOut: vi.fn(async () => {}),
      clearAuthMessages: vi.fn(),
    });

    render(
      <LangProvider>
        <MemoryRouter>
          <AdminDashboard />
        </MemoryRouter>
      </LangProvider>,
    );

    expect(screen.getByText('Administrators only')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Clinical Review' })).toBeNull();
  });

  it('lets authorized admins review, edit source references, and approve/reject clinical guides', async () => {
    vi.spyOn(authMod, 'useAuth').mockReturnValue({
      user: { id: 'admin-1', email: 'admin@test.tld' },
      profile: { id: 'admin-1', full_name: 'Pharmacist Admin', role: 'admin' },
      loading: false,
      configured: true,
      recoveryMode: false,
      authNotice: null,
      authError: null,
      signIn: vi.fn(async () => null),
      signUp: vi.fn(async () => ({ error: null, needsConfirmation: true })),
      resendConfirmation: vi.fn(async () => null),
      requestPasswordReset: vi.fn(async () => null),
      updatePassword: vi.fn(async () => null),
      updateProfile: vi.fn(async () => null),
      signOut: vi.fn(async () => {}),
      clearAuthMessages: vi.fn(),
    });

    vi.spyOn(db, 'list').mockImplementation(async (table: string) => {
      if (table === 'medicine_sources') return [{ id: 'src-nlm', name: 'WHO & MedlinePlus NLM', url: 'https://medlineplus.gov' }] as any;
      if (table === 'profiles') return [{ id: 'admin-1', full_name: 'Pharmacist Admin' }] as any;
      return [] as any;
    });
    vi.spyOn(db, 'all').mockImplementation(async (table: string) => {
      if (table === 'medicines') return [SAMPLE_MED] as any;
      if (table === 'medicine_guides') {
        return [
          {
            id: 'g-1',
            medicine_id: 'm-napa',
            uses: 'Relief of mild pain and fever.',
            warnings: 'Do not exceed daily paracetamol limit.',
            source_id: 'src-nlm',
            source_ref: 'MedlinePlus NLM: Acetaminophen',
            verification: 'source_listed',
            reviewed_at: null,
            reviewed_by: null,
          },
        ] as any;
      }
      return [] as any;
    });
    const insertSpy = vi.spyOn(db, 'insert').mockResolvedValue([]);

    render(
      <LangProvider>
        <MemoryRouter>
          <AdminDashboard />
        </MemoryRouter>
      </LangProvider>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Clinical Review' }));
    await waitFor(() => expect(screen.getByText('Clinical review queue')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /Napa · 500 mg · Tablet/ }));
    expect(screen.getByRole('button', { name: 'Approve (Pharmacist-Reviewed)' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Approve (Pharmacist-Reviewed)' }));
    await waitFor(() =>
      expect(insertSpy).toHaveBeenCalledWith(
        'medicine_guides',
        expect.objectContaining({
          medicine_id: 'm-napa',
          source_id: 'src-nlm',
          verification: 'verified',
          reviewed_by: 'admin-1',
        }),
        { onConflict: 'medicine_id' },
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reject / Unverified' }));
    await waitFor(() =>
      expect(insertSpy).toHaveBeenCalledWith(
        'medicine_guides',
        expect.objectContaining({
          medicine_id: 'm-napa',
          verification: 'unverified',
          reviewed_at: null,
          reviewed_by: null,
        }),
        { onConflict: 'medicine_id' },
      ),
    );
  });
});
