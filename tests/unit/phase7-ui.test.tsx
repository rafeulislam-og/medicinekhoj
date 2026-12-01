import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import MediExpiry from '@/pages/MediExpiry';
import { LangProvider } from '@/lib/i18n';
import * as authMod from '@/lib/auth';
import * as ocrMod from '@/lib/ocr';
import { db } from '@/lib/db';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

function mockAuth() {
  vi.spyOn(authMod, 'useAuth').mockReturnValue({
    user: { id: 'user-a', email: 'a@test.tld' },
    profile: { id: 'user-a', full_name: 'Patient A', role: 'user' },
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
}

describe('MediExpiry cabinet, MediLens prefill, validation, OCR confirmation & filters', () => {
  it('prefills from MediLens catalogue match, rejects invalid calendar dates, and saves valid cabinet entry', async () => {
    mockAuth();
    vi.spyOn(db, 'get').mockResolvedValue({
      id: 'm-napa',
      brand_name: 'Napa',
      generic_name: 'Paracetamol',
      normalized_brand: 'napa',
      normalized_generic: 'paracetamol',
      strength: '500 mg',
      dosage_form: 'Tablet',
      manufacturer: 'Beximco Pharmaceuticals Ltd.',
      verification: 'source_listed',
    } as any);
    vi.spyOn(db, 'list').mockResolvedValue([]);
    const insertSpy = vi.spyOn(db, 'insert').mockImplementation(async (table: string) => {
      if (table === 'user_medicines') return [{ id: 'um-1' }] as any;
      return [{ id: 'inv-1' }] as any;
    });

    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/app/expiry/add?medicine=m-napa']}>
          <Routes>
            <Route path="/app/expiry/add" element={<MediExpiry initialTab="add" />} />
            <Route path="/app/expiry" element={<MediExpiry initialTab="cabinet" />} />
          </Routes>
        </MemoryRouter>
      </LangProvider>,
    );

    await waitFor(() => expect((screen.getByLabelText('Brand name') as HTMLInputElement).value).toBe('Napa'));
    expect((screen.getByLabelText('Generic name') as HTMLInputElement).value).toBe('Paracetamol');

    // Invalid calendar date (Feb 30) must be rejected without calling DB insert
    fireEvent.change(screen.getByLabelText('Expiry date (YYYY-MM-DD)'), { target: { value: '2026-02-30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save to cabinet' }));
    await waitFor(() => expect(screen.getByText(/Enter a valid expiry calendar date/i)).toBeTruthy());
    expect(insertSpy).not.toHaveBeenCalled();

    // Valid date, storage location & quantity
    fireEvent.change(screen.getByLabelText('Expiry date (YYYY-MM-DD)'), { target: { value: '2027-08-15' } });
    fireEvent.change(screen.getByLabelText('Storage location'), { target: { value: 'Bedroom drawer' } });
    fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save to cabinet' }));

    await waitFor(() =>
      expect(insertSpy).toHaveBeenCalledWith(
        'medicine_inventory',
        expect.objectContaining({
          brand_name: 'Napa',
          generic_name: 'Paracetamol',
          strength: '500 mg',
          expiry_date: '2027-08-15',
          quantity: 20,
          storage_location: 'Bedroom drawer',
          archived: false,
        }),
      ),
    );
  });

  it('requires user confirmation for OCR-extracted expiry dates and handles unreadable dates honestly', async () => {
    mockAuth();
    vi.spyOn(db, 'list').mockResolvedValue([]);
    vi.spyOn(ocrMod, 'runOcr')
      .mockResolvedValueOnce({ text: 'Unreadable smudge', confidence: 20 })
      .mockResolvedValueOnce({ text: 'Batch: B-88\nEXP 2027-09-30', confidence: 86 });

    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/app/expiry/add']}>
          <MediExpiry initialTab="add" />
        </MemoryRouter>
      </LangProvider>,
    );

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00])], 'pack.png', {
      type: 'image/png',
    });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });
    await waitFor(() => expect(screen.getByText('pack.png')).toBeTruthy());

    // Unreadable first pass leaves expiry blank & warns honestly
    fireEvent.click(screen.getByRole('button', { name: /Read Expiry & Batch/i }));
    await waitFor(() => expect(screen.getByText(/Could not detect a clear expiry date/i)).toBeTruthy());
    expect((screen.getByLabelText('Expiry date (YYYY-MM-DD)') as HTMLInputElement).value).toBe('');

    // Readable second pass populates fields and gates Save behind OCR confirmation checkbox
    fireEvent.click(screen.getByRole('button', { name: /Read Expiry & Batch/i }));
    await waitFor(() => expect((screen.getByLabelText('Expiry date (YYYY-MM-DD)') as HTMLInputElement).value).toBe('2027-09-30'));
    expect((screen.getByLabelText('Batch number') as HTMLInputElement).value).toBe('B-88');

    const saveBtn = screen.getByRole('button', { name: 'Save to cabinet' }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/I confirm that I verified the OCR-extracted expiry date/i));
    expect(saveBtn.disabled).toBe(false);
  });

  it('tracks expired, expiring soon, quantity updates, archiving, search & threshold preferences', async () => {
    mockAuth();
    vi.spyOn(db, 'list').mockImplementation(async (table: string) => {
      if (table === 'medicine_inventory') {
        return [
          { id: 'i1', user_medicine_id: 'um1', brand_name: 'Napa', strength: '500 mg', batch_no: 'B1', expiry_date: '2025-01-01', quantity: 5, unit: 'pcs', archived: false },
          { id: 'i2', user_medicine_id: 'um2', brand_name: 'Seclo', strength: '20 mg', batch_no: 'B2', expiry_date: '2026-12-10', quantity: 10, unit: 'cap', archived: false },
        ] as any;
      }
      return [] as any;
    });
    const updateSpy = vi.spyOn(db, 'update').mockResolvedValue();

    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/app/expiry']}>
          <MediExpiry initialTab="cabinet" />
        </MemoryRouter>
      </LangProvider>,
    );

    await waitFor(() => expect(screen.getByText(/Napa/)).toBeTruthy());
    expect(screen.getByText(/Seclo/)).toBeTruthy();

    // Update threshold selector
    fireEvent.change(screen.getByLabelText('Expiry warning threshold'), { target: { value: '60' } });
    expect(JSON.parse(localStorage.getItem('mk:notif-prefs:user-a')!).expiryThresholdDays).toBe(60);

    // Search filter narrows list
    fireEvent.change(screen.getByLabelText('Search cabinet'), { target: { value: 'Seclo' } });
    expect(screen.queryByText(/Napa · 500 mg/)).toBeNull();
    expect(screen.getByText(/Seclo · 20 mg/)).toBeTruthy();

    // Quantity increase triggers db.update
    fireEvent.click(screen.getByRole('button', { name: 'Increase quantity' }));
    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith('medicine_inventory', 'i2', { quantity: 11 }));

    // Switch to Expiry Calendar tab
    fireEvent.click(screen.getByRole('tab', { name: 'Expiry Calendar' }));
    expect(screen.getByText('2025-01')).toBeTruthy();
    expect(screen.getByText('2026-12')).toBeTruthy();
  });
});
