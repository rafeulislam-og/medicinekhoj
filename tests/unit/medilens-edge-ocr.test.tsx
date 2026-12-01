import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import MediLens from '@/pages/MediLens';
import { LangProvider } from '@/lib/i18n';
import * as ocrMod from '@/lib/ocr';
import * as imagePrepMod from '@/lib/imagePrep';
import * as filesMod from '@/lib/files';
import * as medMod from '@/lib/medicines';
import {
  computeCloudOcrConfidence,
  EdgeOcrError,
  invokeEdgeOcr,
  runPackageOcr,
  type MultiPassOcrResult,
} from '@/lib/ocr';
import type { Medicine } from '@/lib/medicines';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const MOCK_ENV = {
  url: 'https://mqcqtycbljbwkiukoswg.supabase.co',
  publishableKey: 'sb_publishable_test_key',
  configured: true,
};

function makeFakeBundle(overrides: Partial<imagePrepMod.PreparedOcrBundle> = {}): imagePrepMod.PreparedOcrBundle {
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const blob = new Blob([pngBytes], { type: 'image/png' });
  return {
    blob,
    colorBlob: blob,
    grayBlob: blob,
    binaryBlob: blob,
    cloudBlob: blob,
    previewUrl: 'blob:mock-preview',
    width: 1200,
    height: 640,
    sharpness: 185,
    isBlurry: false,
    ...overrides,
  };
}

const STARTER_MEDS: Medicine[] = [
  {
    id: 'med-napa',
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
  },
  {
    id: 'med-ace',
    brand_name: 'Ace',
    brand_name_bn: 'এইস',
    generic_name: 'Paracetamol',
    generic_name_bn: 'প্যারাসিটামল',
    normalized_brand: 'ace',
    normalized_generic: 'paracetamol',
    strength: '500 mg',
    dosage_form: 'Tablet',
    manufacturer: 'Square Pharmaceuticals PLC',
    verification: 'source_listed',
  },
  {
    id: 'med-seclo',
    brand_name: 'Seclo',
    brand_name_bn: 'সেকলো',
    generic_name: 'Omeprazole',
    generic_name_bn: 'ওমিপ্রাজল',
    normalized_brand: 'seclo',
    normalized_generic: 'omeprazole',
    strength: '20 mg',
    dosage_form: 'Capsule',
    manufacturer: 'Square Pharmaceuticals PLC',
    verification: 'source_listed',
  },
  {
    id: 'med-alatrol',
    brand_name: 'Alatrol',
    brand_name_bn: 'অ্যালাট্রল',
    generic_name: 'Cetirizine Dihydrochloride',
    generic_name_bn: 'সেটিরিজিন ডাইহাইড্রোক্লোরাইড',
    normalized_brand: 'alatrol',
    normalized_generic: 'cetirizine dihydrochloride',
    strength: '10 mg',
    dosage_form: 'Tablet',
    manufacturer: 'Square Pharmaceuticals PLC',
    verification: 'source_listed',
  },
];

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...collectFiles(full));
    else out.push(full);
  }
  return out;
}

describe('MediLens OCR.space Edge security, error handling & Tesseract fallback', () => {
  it('never references api.ocr.space URLs or OCR_SPACE_API_KEY in frontend src/', () => {
    const files = collectFiles(resolve(process.cwd(), 'src'));
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      expect(content).not.toMatch(/https?:\/\/[^\s'"]*ocr\.space/i);
      expect(content).not.toMatch(/api\.ocr\.space/i);
      expect(content).not.toMatch(/OCR_SPACE_API_KEY/);
    }
  });

  it('calls only Supabase Edge Function medilens-ocr with apikey & image payload for English and Bangla scans', async () => {
    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(url).toBe('https://mqcqtycbljbwkiukoswg.supabase.co/functions/v1/medilens-ocr');
      expect(init?.method).toBe('POST');
      expect((init?.headers as Record<string, string>)?.apikey).toBe('sb_publishable_test_key');
      const body = init?.body as FormData;
      expect(body.get('language')).toBe('eng+ben');
      expect(body.get('file')).toBeTruthy();

      return new Response(
        JSON.stringify({
          ok: true,
          provider: 'ocrspace',
          engine: 'OCR.space Engine 3',
          language: 'eng+ben',
          ocrLanguageParam: 'auto',
          exitCode: 1,
          processingMs: 380,
          text: 'নাপা ৫০০ মি.গ্রা. Napa Paracetamol 500 mg Tablet Beximco',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const bundle = makeFakeBundle();
    const res = await runPackageOcr(bundle, 'eng+ben', undefined, {
      mode: 'auto',
      supabaseEnv: MOCK_ENV,
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(res.engineUsed).toBe('ocrspace-edge');
    expect(res.fallbackUsed).toBe(false);
    expect(res.text).toContain('Napa');
    expect(res.confidence).toBeGreaterThanOrEqual(75);
  });

  it('caps Cloud OCR confidence cleanly on blurry or low-signal images', () => {
    expect(computeCloudOcrConfidence('Napa Paracetamol 500 mg Tablet', true, 1)).toBeLessThanOrEqual(46);
    expect(computeCloudOcrConfidence('???', false, 1)).toBeLessThan(40);
    expect(computeCloudOcrConfidence('Napa 500 mg Tablet', false, 2)).toBeLessThanOrEqual(60);
  });

  it('falls back to browser Tesseract.js on HTTP 429 quota limit, HTTP 504 timeout, AbortError, and 502 API failures', async () => {
    const bundle = makeFakeBundle();
    const scenarios = [
      {
        name: 'quota 429',
        expectedCode: 'OCR_QUOTA_EXCEEDED',
        expectedNotice: /quota limit reached/i,
        fetchFn: async () =>
          new Response(
            JSON.stringify({ ok: false, code: 'OCR_QUOTA_EXCEEDED', error: 'Daily quota reached.' }),
            { status: 429 },
          ),
      },
      {
        name: 'timeout 504',
        expectedCode: 'OCR_TIMEOUT',
        expectedNotice: /timed out/i,
        fetchFn: async () =>
          new Response(
            JSON.stringify({ ok: false, code: 'OCR_TIMEOUT', error: 'Upstream timeout.' }),
            { status: 504 },
          ),
      },
      {
        name: 'client AbortError timeout',
        expectedCode: 'OCR_TIMEOUT',
        expectedNotice: /timed out/i,
        fetchFn: async () => {
          throw new DOMException('Request aborted', 'TimeoutError');
        },
      },
      {
        name: 'upstream 502 error',
        expectedCode: 'OCR_UPSTREAM_ERROR',
        expectedNotice: /switched to browser Tesseract\.js fallback/i,
        fetchFn: async () =>
          new Response(
            JSON.stringify({ ok: false, code: 'OCR_UPSTREAM_ERROR', error: 'Engine error' }),
            { status: 502 },
          ),
      },
    ];

    for (const s of scenarios) {
      const fallbackMock = vi.fn(
        async (): Promise<MultiPassOcrResult> => ({
          text: 'Seclo Omeprazole 20 mg Capsule Square',
          confidence: 86,
          selectedPass: 'color-sparse',
          passesRun: [{ label: 'color-sparse', confidence: 86, charCount: 31 }],
          engineUsed: 'tesseract-browser',
          fallbackUsed: false,
        }),
      );

      const res = await runPackageOcr(bundle, 'eng+ben', undefined, {
        mode: 'auto',
        supabaseEnv: MOCK_ENV,
        fetchImpl: s.fetchFn as unknown as typeof fetch,
        fallbackRunner: fallbackMock,
      });

      expect(fallbackMock, `${s.name} should trigger Tesseract fallback`).toHaveBeenCalledTimes(1);
      expect(res.engineUsed).toBe('tesseract-browser');
      expect(res.fallbackUsed).toBe(true);
      expect(res.failureCode).toBe(s.expectedCode);
      expect(res.fallbackReason).toMatch(s.expectedNotice);
      expect(res.text).toContain('Seclo');
    }

    // Strict cloud mode must throw typed EdgeOcrError instead of silently falling back
    await expect(
      invokeEdgeOcr(bundle.colorBlob, 'eng', {
        supabaseEnv: MOCK_ENV,
        fetchImpl: (async () =>
          new Response(JSON.stringify({ ok: false, code: 'OCR_QUOTA_EXCEEDED', error: 'Quota limit' }), {
            status: 429,
          })) as unknown as typeof fetch,
      }),
    ).rejects.toBeInstanceOf(EdgeOcrError);
  });

  it('supports browser-only offline mode without touching the Edge endpoint', async () => {
    const fetchSpy = vi.fn();
    const fallbackMock = vi.fn(
      async (): Promise<MultiPassOcrResult> => ({
        text: 'Alatrol Cetirizine 10 mg Tablet',
        confidence: 84,
        selectedPass: 'color-sparse',
        passesRun: [],
        engineUsed: 'tesseract-browser',
        fallbackUsed: false,
      }),
    );

    const res = await runPackageOcr(makeFakeBundle(), 'eng', undefined, {
      mode: 'browser',
      supabaseEnv: MOCK_ENV,
      fetchImpl: fetchSpy as unknown as typeof fetch,
      fallbackRunner: fallbackMock,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(fallbackMock).toHaveBeenCalledTimes(1);
    expect(res.engineUsed).toBe('tesseract-browser');
    expect(res.fallbackUsed).toBe(false);
  });

  it('renders MediLens Edge fallback warning, low-confidence handling, manual edit, and catalogue matching', async () => {
    vi.spyOn(filesMod, 'validateFile').mockResolvedValue(null);
    vi.spyOn(imagePrepMod, 'preparePackageOcrBundle').mockResolvedValue(makeFakeBundle({ sharpness: 31, isBlurry: true }));
    vi.spyOn(medMod, 'candidatesFromText').mockResolvedValue(STARTER_MEDS);
    vi.spyOn(ocrMod, 'runPackageOcr').mockResolvedValue({
      text: 'অ্যালাট্রল 10 mg Tablet',
      confidence: 42,
      selectedPass: 'color-sparse',
      passesRun: [{ label: 'color-sparse', confidence: 42, charCount: 16 }],
      engineUsed: 'tesseract-browser',
      fallbackUsed: true,
      fallbackReason: 'Cloud OCR rate/quota limit reached — switched to browser Tesseract.js fallback.',
      failureCode: 'OCR_QUOTA_EXCEEDED',
    });

    render(
      <LangProvider>
        <MemoryRouter>
          <MediLens />
        </MemoryRouter>
      </LangProvider>,
    );

    const uploadInput = document.querySelector('input[type="file"]:not([capture])') as HTMLInputElement;
    const pngFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], 'alatrol.png', {
      type: 'image/png',
    });
    fireEvent.change(uploadInput, { target: { files: [pngFile] } });

    await waitFor(() => expect(screen.getByText(/Offline OCR fallback active/i)).toBeTruthy());
    expect(screen.getByText(/Uncertain \/ low-confidence scan/i)).toBeTruthy();
    expect(screen.getByText(/Alatrol \(অ্যালাট্রল\)/i)).toBeTruthy();

    const textarea = document.querySelector('#medilens-ocr-text') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Ace Paracetamol 500 mg Tablet Square' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search Catalogue' }));

    await waitFor(() => expect(screen.getByText(/Ace \(এইস\)/i)).toBeTruthy());
  });
});
