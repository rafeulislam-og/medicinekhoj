import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LangProvider } from '@/lib/i18n';
import PharmacyDashboard from '@/pages/PharmacyDashboard';
import AdminDashboard from '@/pages/AdminDashboard';

const mockUseAuth = vi.fn();
const mockDbList = vi.fn();
const mockDbAll = vi.fn();
const mockDbInsert = vi.fn();
const mockDbUpdate = vi.fn();
const mockDbRemove = vi.fn();

vi.mock('@/lib/auth', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    list: (...args: unknown[]) => mockDbList(...args),
    all: (...args: unknown[]) => mockDbAll(...args),
    insert: (...args: unknown[]) => mockDbInsert(...args),
    update: (...args: unknown[]) => mockDbUpdate(...args),
    remove: (...args: unknown[]) => mockDbRemove(...args),
  },
}));

const AREAS = [{ id: 'area-1', district: 'Dhaka', locality: 'Dhanmondi' }];

const OWNER_PHARMACY = {
  id: 'ph-1',
  owner_id: 'owner-1',
  name: 'Dhanmondi Care Pharmacy',
  phone: '+8801700000000',
  address: 'House 12, Road 27, Dhanmondi, Dhaka',
  area_id: 'area-1',
  lat: 23.7465,
  lng: 90.376,
  opening_hours: '9:00 AM - 10:00 PM',
  license_no: 'DGDA-DHAKA-4021',
  verification_note: 'Trade & drug license available on premises',
  approved: false,
};

describe('Phase 10 Pharmacy Onboarding & Admin Approval UI Workflows', () => {
  beforeEach(() => {
    localStorage.clear();
    mockDbInsert.mockResolvedValue([{ id: 'ph-new' }]);
    mockDbUpdate.mockResolvedValue(undefined);
    mockDbRemove.mockResolvedValue(undefined);
    mockDbAll.mockImplementation(async (table: string) => {
      if (table === 'service_areas') return AREAS;
      if (table === 'pharmacy_stock') return [];
      return [];
    });
    mockDbList.mockImplementation(async (table: string) => {
      if (table === 'pharmacies') return [OWNER_PHARMACY];
      if (table === 'medicine_sources') return [];
      if (table === 'import_runs') return [];
      return [];
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('blocks regular users from PharmacyDashboard and non-admins from AdminDashboard', () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'u-std', email: 'user@example.com' },
      profile: { id: 'u-std', full_name: 'Standard User', role: 'user' },
    });

    render(
      <MemoryRouter>
        <LangProvider>
          <PharmacyDashboard />
        </LangProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText('Pharmacy account required')).toBeTruthy();
    cleanup();

    mockUseAuth.mockReturnValue({
      user: { id: 'owner-1', email: 'owner@example.com' },
      profile: { id: 'owner-1', full_name: 'Pharmacy Owner', role: 'pharmacy' },
    });
    render(
      <MemoryRouter>
        <LangProvider>
          <AdminDashboard />
        </LangProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText('Administrators only')).toBeTruthy();
  });

  it('allows pharmacy owner to submit new pharmacy with verification evidence (approved=false) and edit permitted fields only', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'owner-1', email: 'owner@example.com' },
      profile: { id: 'owner-1', full_name: 'Owner 1', role: 'pharmacy' },
    });

    render(
      <MemoryRouter>
        <LangProvider>
          <PharmacyDashboard />
        </LangProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getAllByText('Dhanmondi Care Pharmacy').length).toBeGreaterThan(0));
    expect(screen.getByText(/Hours: 9:00 AM - 10:00 PM/)).toBeTruthy();
    expect(screen.getByText(/License ref: DGDA-DHAKA-4021/)).toBeTruthy();

    // Edit existing pharmacy details (approved is never included in owner update payload)
    fireEvent.click(screen.getByRole('button', { name: 'Edit details' }));
    fireEvent.change(screen.getAllByLabelText('Opening hours')[0], {
      target: { value: '8:00 AM - 11:00 PM' },
    });
    fireEvent.change(screen.getByLabelText('Verification evidence note'), {
      target: { value: 'Updated DGDA certificate ref #99' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save pharmacy details' }));

    await waitFor(() =>
      expect(mockDbUpdate).toHaveBeenCalledWith(
        'pharmacies',
        'ph-1',
        expect.objectContaining({
          opening_hours: '8:00 AM - 11:00 PM',
          verification_note: 'Updated DGDA certificate ref #99',
        }),
      ),
    );
    const updatePayload = mockDbUpdate.mock.calls[0][2] as Record<string, unknown>;
    expect('approved' in updatePayload).toBe(false);

    // Register another pharmacy branch -> strictly forces approved: false
    fireEvent.change(screen.getByLabelText('Pharmacy name'), { target: { value: 'Uttara Care Branch' } });
    fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'Sector 7, Uttara, Dhaka' } });
    fireEvent.change(screen.getAllByLabelText('DGDA / Trade License Ref').at(-1)!, { target: { value: 'DGDA-UTT-55' } });
    fireEvent.change(screen.getByLabelText('Verification evidence'), { target: { value: 'Physical shop license verified' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit for approval' }));

    await waitFor(() =>
      expect(mockDbInsert).toHaveBeenCalledWith(
        'pharmacies',
        expect.objectContaining({
          owner_id: 'owner-1',
          name: 'Uttara Care Branch',
          license_no: 'DGDA-UTT-55',
          verification_note: 'Physical shop license verified',
          approved: false,
        }),
      ),
    );
  });

  it('displays pharmacy verification evidence in AdminDashboard and allows admin approval', async () => {
    mockUseAuth.mockReturnValue({
      user: { id: 'admin-1', email: 'admin@example.com' },
      profile: { id: 'admin-1', full_name: 'Admin', role: 'admin' },
    });

    render(
      <MemoryRouter>
        <LangProvider>
          <AdminDashboard />
        </LangProvider>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Pharmacies' }));
    await waitFor(() => expect(screen.getAllByText('Dhanmondi Care Pharmacy').length).toBeGreaterThan(0));
    expect(screen.getByText(/Hours: 9:00 AM - 10:00 PM/)).toBeTruthy();
    expect(screen.getByText(/License: DGDA-DHAKA-4021/)).toBeTruthy();
    expect(screen.getByText(/Evidence: Trade & drug license available on premises/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(mockDbUpdate).toHaveBeenCalledWith('pharmacies', 'ph-1', { approved: true }));
  });
});
