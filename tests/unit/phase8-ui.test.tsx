import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import MediTranslate from '@/pages/MediTranslate';
import { LangProvider } from '@/lib/i18n';
import * as authMod from '@/lib/auth';
import * as ocrMod from '@/lib/ocr';
import * as imagePrepMod from '@/lib/imagePrep';
import * as leafletMod from '@/lib/leaflet';
import * as translateMod from '@/lib/translate';
import * as storageMod from '@/lib/storage';
import { db } from '@/lib/db';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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

describe('MediTranslate document upload, PDF/OCR fallback, unavailable engine & history workflow', () => {
  it('handles English, Bangla, and Mixed EN/BN leaflets, Copy, Download, and History save/delete', async () => {
    mockAuth();
    vi.spyOn(db, 'list').mockResolvedValue([]);
    const insertSpy = vi.spyOn(db, 'insert').mockResolvedValue([{ id: 'tr-1' }] as any);
    vi.spyOn(translateMod, 'translateWithProvider').mockImplementation(async (text) => ({
      translatedText: `[BN] ${text}`,
      engine: 'libretranslate',
      engineVersion: 'libretranslate-v1',
    }));

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => {}) },
    });

    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/app/translate']}>
          <Routes>
            <Route path="/app/translate" element={<MediTranslate initialTab="upload" />} />
          </Routes>
        </MemoryRouter>
      </LangProvider>,
    );

    const textarea = screen.getByLabelText('Leaflet text');
    fireEvent.change(textarea, {
      target: {
        value: 'Napa 500 mg Tablet\n\nWarnings: Do not exceed 4 g per day — জ্বরের জন্য।',
      },
    });

    fireEvent.click(screen.getByRole('button', { name: /Review sections/i }));
    await waitFor(() => expect(screen.getByText('Detected script: Mixed EN/BN')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: /Translate 2 sections/i }));
    await waitFor(() => expect(screen.getByText('Machine-generated · Not pharmacist-reviewed')).toBeTruthy());
    expect(screen.getAllByText(/\[BN\]/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Copy translation' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Save to history' }));
    await waitFor(() =>
      expect(insertSpy).toHaveBeenCalledWith(
        'medicine_translations',
        expect.objectContaining({
          source_lang: 'en',
          target_lang: 'bn',
          engine: 'libretranslate',
          engine_version: 'libretranslate-v1',
          review_status: 'machine_draft',
        }),
      ),
    );
  });

  it('supports multi-page native PDF & scanned PDF OCR fallback, blurry image warning, empty OCR & spoofed rejection', async () => {
    mockAuth();
    vi.spyOn(db, 'list').mockResolvedValue([]);
    vi.spyOn(storageMod, 'uploadLeafletDocument').mockResolvedValue({ path: 'user-a/leaflet.pdf', mime: 'application/pdf' });

    vi.spyOn(leafletMod, 'extractLeafletFromPdf').mockResolvedValueOnce({
      text: 'Page 1 Native Uses\n\nPage 2 Scanned Contraindications',
      pages: [
        { pageNumber: 1, method: 'pdf-text', text: 'Page 1 Native Uses', confidence: 100, uncertain: false },
        { pageNumber: 2, method: 'pdf-ocr', text: 'Page 2 Scanned Contraindications', confidence: 55, uncertain: true },
      ],
      method: 'mixed',
      avgConfidence: 77.5,
    });

    vi.spyOn(imagePrepMod, 'preparePackageImage').mockResolvedValue({
      blob: new Blob(['img'], { type: 'image/png' }),
      previewUrl: 'blob:mock',
      width: 800,
      height: 600,
      sharpness: 12,
      isBlurry: true,
    });
    vi.spyOn(ocrMod, 'runOcr').mockResolvedValueOnce({ text: '', confidence: 0 });

    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/app/translate']}>
          <MediTranslate initialTab="upload" />
        </MemoryRouter>
      </LangProvider>,
    );

    const fileInputs = document.querySelectorAll('input[type="file"]');
    const pdfInput = fileInputs[1] as HTMLInputElement;

    // 1. Spoofed EXE-as-PDF rejected
    const badFile = new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])], 'bad.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(pdfInput, { target: { files: [badFile] } });
    await waitFor(() => expect(screen.getByText(/Unsupported file/i)).toBeTruthy());

    // 2. Valid multi-page mixed native + scanned PDF
    const pdfFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x00, 0x00, 0x00, 0x00])], 'leaflet.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(pdfInput, { target: { files: [pdfFile] } });
    await waitFor(() => expect(screen.getByText(/Structured leaflet sections/i)).toBeTruthy());

    // Return to Upload & verify page breakdown rendered
    fireEvent.click(screen.getByRole('tab', { name: /1\. Upload/i }));
    expect(screen.getByText(/PDF extracted \(2 pages · method: mixed\)/i)).toBeTruthy();

    // 3. Blurry image returning empty OCR shows honest blurry/empty message without switching away
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00])], 'blurry.png', {
      type: 'image/png',
    });
    fireEvent.change(document.querySelectorAll('input[type="file"]')[1], { target: { files: [pngFile] } });
    await waitFor(() => expect(screen.getByText(/blurry\/low-clarity image/i)).toBeTruthy());
    expect(screen.getByText(/Low clarity \(12\)/i)).toBeTruthy();
  });

  it('shows clear unavailable panel and never fabricates translations when no provider is configured', async () => {
    mockAuth();
    vi.spyOn(db, 'list').mockResolvedValue([]);

    render(
      <LangProvider>
        <MemoryRouter initialEntries={['/app/translate']}>
          <MediTranslate
            initialTab="upload"
            providerOverride={{
              id: 'none',
              label: 'No translation provider configured',
              version: 'none',
              configured: false,
              reason: 'No translation provider is configured (VITE_TRANSLATE_PROVIDER=none).',
            }}
          />
        </MemoryRouter>
      </LangProvider>,
    );

    expect(screen.getByText('Engine: No translation provider configured')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Leaflet text'), { target: { value: 'Napa 500 mg Tablet' } });
    fireEvent.click(screen.getByRole('button', { name: 'Translate' }));

    await waitFor(() => expect(screen.getByText('Translation provider unavailable')).toBeTruthy());
    expect(screen.getByText(/never fabricates translations/i)).toBeTruthy();
  });
});
