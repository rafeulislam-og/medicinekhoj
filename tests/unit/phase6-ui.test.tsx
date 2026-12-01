import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import MediScript from '@/pages/MediScript';
import MediReminder from '@/pages/MediReminder';
import { LangProvider } from '@/lib/i18n';
import * as authMod from '@/lib/auth';
import * as storageMod from '@/lib/storage';
import * as ocrMod from '@/lib/ocr';
import { db } from '@/lib/db';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

function mockUserAuth() {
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

describe('MediScript upload, OCR draft confirmation, search & file validation', () => {
  it('rejects spoofed invalid files and requires explicit confirmation before saving OCR/manual prescription', async () => {
    mockUserAuth();
    vi.spyOn(db, 'list').mockResolvedValue([]);
    const insertSpy = vi.spyOn(db, 'insert').mockImplementation(async (table: string) => {
      if (table === 'prescriptions') return [{ id: 'rx-1', created_at: '2026-12-01T00:00:00Z' }] as any;
      return [] as any;
    });
    const uploadSpy = vi.spyOn(storageMod, 'uploadPrivate').mockResolvedValue('user-a/rx.png');
    vi.spyOn(ocrMod, 'runOcr').mockResolvedValue({
      text: 'Dr. Rahman\n01/12/2026\nTab. Napa 500 mg 1+0+1 after meal',
      confidence: 88,
    });

    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/app/script/upload']}>
          <Routes>
            <Route path="/app/script/upload" element={<MediScript initialView="upload" />} />
            <Route path="/app/script" element={<MediScript initialView="list" />} />
          </Routes>
        </MemoryRouter>
      </LangProvider>,
    );

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;

    // 1. Spoofed EXE-as-JPG rejected by magic-byte check
    const badFile = new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])], 'evil.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    await waitFor(() => expect(screen.getByText(/Unsupported file/i)).toBeTruthy());

    // 2. Valid PNG triggers OCR draft extraction (wait for async magic-byte validation to set `Selected: rx.png`)
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00])], 'rx.png', {
      type: 'image/png',
    });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });
    await waitFor(() => expect(screen.getByText(/Selected: rx\.png/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Read text \(OCR\)/i }));

    await waitFor(() => expect((screen.getByLabelText('Doctor') as HTMLInputElement).value).toBe('Dr. Rahman'));
    expect((screen.getByLabelText('Item 1 medicine') as HTMLInputElement).value).toContain('Napa');

    // Save button remains disabled until user confirms
    const saveBtn = screen.getByRole('button', { name: 'Save to private history' }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    fireEvent.click(screen.getByRole('checkbox'));
    expect(saveBtn.disabled).toBe(false);

    fireEvent.click(saveBtn);
    await waitFor(() => expect(uploadSpy).toHaveBeenCalledWith(pngFile, 'user-a'));
    expect(insertSpy).toHaveBeenCalledWith(
      'prescriptions',
      expect.objectContaining({ doctor_name: 'Dr. Rahman', prescribed_on: '2026-12-01', file_path: 'user-a/rx.png' }),
    );
    expect(insertSpy).toHaveBeenCalledWith(
      'prescription_items',
      [expect.objectContaining({ prescription_id: 'rx-1', note: expect.stringContaining('1+0+1') })],
    );
  });

  it('filters prescription history by doctor and medicine name', async () => {
    mockUserAuth();
    vi.spyOn(db, 'list').mockImplementation(async (table: string) => {
      if (table === 'prescriptions') {
        return [
          { id: 'rx-a', doctor_name: 'Dr. Karim', prescribed_on: '2026-12-01', file_path: null, ocr_text: null, notes: null, created_at: '2026-12-01T00:00:00Z' },
          { id: 'rx-b', doctor_name: 'Dr. Sultana', prescribed_on: '2026-11-15', file_path: null, ocr_text: null, notes: null, created_at: '2026-11-15T00:00:00Z' },
        ] as any;
      }
      if (table === 'prescription_items') {
        return [
          { id: 'i1', prescription_id: 'rx-a', medicine_text: 'Napa 500 mg', medicine_id: null, note: '1+0+1' },
          { id: 'i2', prescription_id: 'rx-b', medicine_text: 'Seclo 20 mg', medicine_id: null, note: 'before breakfast' },
        ] as any;
      }
      return [] as any;
    });

    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/app/script']}>
          <MediScript initialView="list" />
        </MemoryRouter>
      </LangProvider>,
    );

    await waitFor(() => expect(screen.getByText('Dr. Karim')).toBeTruthy());
    expect(screen.getByText('Dr. Sultana')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search prescriptions'), { target: { value: 'Seclo' } });
    expect(screen.queryByText('Dr. Karim')).toBeNull();
    expect(screen.getByText('Dr. Sultana')).toBeTruthy();
  });
});

describe('MediReminder schedule confirmation, dose status, denied/unsupported notifications & timezone settings', () => {
  it('requires confirmation checkbox for draft/manual schedule creation, logs Taken/Skipped, and handles denied notifications', async () => {
    mockUserAuth();
    // Simulate denied browser notification permission cleanly
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: Object.assign(vi.fn(), { permission: 'denied', requestPermission: vi.fn(async () => 'denied') }),
    });

    vi.spyOn(db, 'list').mockImplementation(async (table: string) => {
      if (table === 'medicine_schedules') {
        return [
          {
            id: 'sched-1',
            user_medicine_id: 'um-1',
            label: 'Napa 500 mg',
            dose_note: '1+0+1 after meal',
            times: ['08:00'],
            days_of_week: [0, 1, 2, 3, 4, 5, 6],
            start_date: '2025-01-01',
            end_date: null,
            refill_on: null,
            active: true,
          },
        ] as any;
      }
      return [] as any;
    });

    const insertSpy = vi.spyOn(db, 'insert').mockImplementation(async (table: string) => {
      if (table === 'user_medicines') return [{ id: 'um-new' }] as any;
      return [] as any;
    });

    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/app/reminders?draftMed=Seclo%2020%20mg&draftNote=Before%20breakfast&fromRx=rx-1']}>
          <MediReminder />
        </MemoryRouter>
      </LangProvider>,
    );

    // Denied permission notice shown gracefully without crashing
    expect(screen.getByText(/Browser notification permission is currently blocked\/denied/i)).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText(/Napa 500 mg/).length).toBeGreaterThan(0));

    // Mark scheduled dose Taken
    fireEvent.click(screen.getByRole('button', { name: 'Taken' }));
    await waitFor(() =>
      expect(insertSpy).toHaveBeenCalledWith(
        'reminder_logs',
        expect.objectContaining({ schedule_id: 'sched-1', status: 'taken' }),
        { onConflict: 'schedule_id,scheduled_for' },
      ),
    );

    // Prescription draft pre-filled; Save disabled until confirmation checkbox checked
    expect((screen.getByLabelText('Medicine name') as HTMLInputElement).value).toBe('Seclo 20 mg');
    const saveSchedBtn = screen.getByRole('button', { name: 'Save schedule' }) as HTMLButtonElement;
    expect(saveSchedBtn.disabled).toBe(true);

    fireEvent.click(screen.getByRole('checkbox'));
    expect(saveSchedBtn.disabled).toBe(false);
    fireEvent.click(saveSchedBtn);

    await waitFor(() =>
      expect(insertSpy).toHaveBeenCalledWith(
        'medicine_schedules',
        expect.objectContaining({
          label: 'Seclo 20 mg',
          dose_note: 'Before breakfast',
          active: true,
        }),
      ),
    );
  });

  it('handles unsupported Notification API gracefully and updates timezone setting', async () => {
    mockUserAuth();
    // Temporarily delete window.Notification to test unsupported mobile browsers
    const originalNotif = (window as any).Notification;
    delete (window as any).Notification;

    vi.spyOn(db, 'list').mockResolvedValue([]);

    try {
      render(
        <LangProvider>
          <MemoryRouter initialEntries={['/app/reminders?tab=settings']}>
            <MediReminder />
          </MemoryRouter>
        </LangProvider>,
      );

      expect(screen.getByText(/not supported in this browser environment/i)).toBeTruthy();
      expect(screen.getByText('Permission: unsupported')).toBeTruthy();

      fireEvent.change(screen.getByLabelText('Timezone'), { target: { value: 'UTC' } });
      expect(screen.getByText('Timezone: UTC')).toBeTruthy();
    } finally {
      if (originalNotif !== undefined) {
        Object.defineProperty(window, 'Notification', { configurable: true, value: originalNotif });
      }
    }
  });
});
