import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { db } from '@/lib/db';
import { useAuth } from '@/lib/auth';
import { validateFile } from '@/lib/files';
import {
  DEFAULT_CROP,
  preparePackageImage,
  type CropInsets,
  type PreparedImage,
  type RotationDeg,
} from '@/lib/imagePrep';
import {
  detectMedicalTerms,
  detectTextLanguage,
  extractLeafletFromPdf,
  extractLeafletSections,
  type ExtractedLeafletSection,
  type ExtractedPage,
} from '@/lib/leaflet';
import { runOcr, type OcrLang } from '@/lib/ocr';
import { isValidUserStoragePath } from '@/lib/prescription';
import { removeLeafletDocument, uploadLeafletDocument } from '@/lib/storage';
import {
  TranslationUnavailableError,
  auditTranslationIntegrity,
  resolveTranslationProvider,
  translateWithProvider,
  type TranslationProviderInfo,
} from '@/lib/translate';
import { useLang } from '@/lib/i18n';
import {
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Icon,
  Notice,
  PageHeader,
  Pill,
  SignInPrompt,
  Spinner,
  btn,
  inputCls,
  useAsync,
} from '@/components/ui';

export interface TranslationRecord {
  id: string;
  document_title?: string | null;
  document_path?: string | null;
  document_mime?: string | null;
  page_count?: number | null;
  extraction_method?: string | null;
  ocr_confidence?: number | null;
  sections_json?: {
    key: string;
    title: string;
    original: string;
    translated: string;
    flagged?: boolean;
    reasons?: string[];
  }[] | null;
  source_text: string;
  translated_text: string;
  source_lang: string;
  target_lang: string;
  engine: string;
  engine_version?: string | null;
  review_status?: string | null;
  created_at: string;
}

type TranslateTab = 'upload' | 'review' | 'translate' | 'history';

export default function MediTranslate({
  initialTab = 'upload',
  providerOverride,
}: {
  initialTab?: TranslateTab;
  providerOverride?: TranslationProviderInfo;
}) {
  const { user } = useAuth();
  const { lang, setLang, t } = useLang();
  const [params, setParams] = useSearchParams();

  const tabParam = (params.get('tab') ?? '') as TranslateTab;
  const activeTab: TranslateTab = ['upload', 'review', 'translate', 'history'].includes(tabParam)
    ? tabParam
    : initialTab;

  const provider = useMemo(
    () => providerOverride ?? resolveTranslationProvider(),
    [providerOverride],
  );

  // Document & image preprocessing state
  const [rawFile, setRawFile] = useState<File | null>(null);
  const [docTitle, setDocTitle] = useState('');
  const [ocrLang, setOcrLang] = useState<OcrLang>('eng+ben');
  const [rotation, setRotation] = useState<RotationDeg>(0);
  const [crop, setCrop] = useState<CropInsets>(DEFAULT_CROP);
  const [enhance, setEnhance] = useState(true);
  const [showImgTools, setShowImgTools] = useState(false);
  const [prepared, setPrepared] = useState<PreparedImage | null>(null);
  const [pdfPages, setPdfPages] = useState<ExtractedPage[]>([]);
  const [extractMethod, setExtractMethod] = useState<string>('manual');
  const [ocrConf, setOcrConf] = useState<number | null>(null);
  const [saveSourceDoc, setSaveSourceDoc] = useState(true);

  // Extracted original (immutable) & editable working draft
  const [originalExtracted, setOriginalExtracted] = useState('');
  const [workingText, setWorkingText] = useState('');
  const [dirFrom, setDirFrom] = useState<'en' | 'bn'>('en');
  const [dirTo, setDirTo] = useState<'en' | 'bn'>('bn');

  // Translation output
  const [sectionOutputs, setSectionOutputs] = useState<
    {
      id: string;
      key: string;
      title: string;
      original: string;
      translated: string;
      uncertain: boolean;
      flagged: boolean;
      reasons: string[];
    }[]
  >([]);
  const [fullTranslation, setFullTranslation] = useState('');
  const [usedEngine, setUsedEngine] = useState<{ engine: string; version: string } | null>(null);
  const [viewMode, setViewMode] = useState<'sections' | 'full'>('sections');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [unavailableMsg, setUnavailableMsg] = useState('');
  const [copyMsg, setCopyMsg] = useState('');
  const [savedId, setSavedId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (prepared?.previewUrl) URL.revokeObjectURL(prepared.previewUrl);
    };
  }, [prepared]);

  const history = useAsync(
    async () =>
      user
        ? db.list<TranslationRecord>('medicine_translations', { order: ['created_at', false], limit: 40 })
        : ([] as TranslationRecord[]),
    [user?.id],
  );

  const switchTab = (next: TranslateTab) => {
    const p = new URLSearchParams(params);
    if (next === 'upload') p.delete('tab');
    else p.set('tab', next);
    setParams(p, { replace: true });
  };

  const applyExtractedText = (txt: string, conf: number | null, method: string) => {
    setOriginalExtracted(txt);
    setWorkingText(txt);
    setOcrConf(conf);
    setExtractMethod(method);
    const detected = detectTextLanguage(txt);
    if (detected === 'bn') {
      setDirFrom('bn');
      setDirTo('en');
    } else {
      setDirFrom('en');
      setDirTo('bn');
    }
  };

  const scanPreparedImage = async (prep: PreparedImage, selectedLang: OcrLang) => {
    setBusy('Reading leaflet image (OCR)…');
    setError('');
    try {
      const r = await runOcr(prep.blob, selectedLang, (pct, lbl) => setBusy(`${lbl} ${pct}%`));
      if (!r.text.trim()) {
        applyExtractedText('', r.confidence, 'image-ocr');
        setError(
          prep.isBlurry
            ? 'OCR found no readable text on this blurry/low-clarity image. Rotate/crop, retake in bright light, or paste leaflet text manually.'
            : 'No readable text was found in this image. Adjust crop/rotation or paste leaflet text manually.',
        );
      } else {
        applyExtractedText(r.text.trim(), r.confidence, 'image-ocr');
        switchTab('review');
      }
    } catch (e) {
      setError(`OCR failed: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (file?: File) => {
    if (!file) return;
    setError('');
    setUnavailableMsg('');
    setSavedId(null);
    setFullTranslation('');
    setSectionOutputs([]);
    setPdfPages([]);

    const bad = await validateFile(file, true);
    if (bad) {
      setRawFile(null);
      setPrepared(null);
      setError(bad);
      return;
    }

    setRawFile(file);
    if (!docTitle.trim()) {
      setDocTitle(file.name.replace(/\.[^.]+$/, ''));
    }

    if (file.type === 'application/pdf') {
      setPrepared(null);
      setBusy('Extracting PDF pages…');
      try {
        const res = await extractLeafletFromPdf(file, ocrLang, (pct, lbl) => setBusy(`${lbl} (${pct}%)`));
        setPdfPages(res.pages);
        if (!res.text.trim()) {
          applyExtractedText('', res.avgConfidence, res.method);
          setError('No readable text could be extracted from this PDF. Enter or paste text manually below.');
        } else {
          applyExtractedText(res.text, res.avgConfidence, res.method);
          switchTab('review');
        }
      } catch (e) {
        setError(`PDF extraction failed: ${(e as Error).message}`);
      } finally {
        setBusy(null);
      }
      return;
    }

    const initRot: RotationDeg = 0;
    const initCrop = DEFAULT_CROP;
    setRotation(initRot);
    setCrop(initCrop);
    try {
      const prep = await preparePackageImage(file, { rotation: initRot, crop: initCrop, enhance });
      setPrepared(prep);
      await scanPreparedImage(prep, ocrLang);
    } catch (e) {
      setRawFile(null);
      setPrepared(null);
      setError((e as Error).message);
    }
  };

  const reprocessImage = async (nextRot = rotation, nextCrop = crop, nextEnh = enhance) => {
    if (!rawFile || rawFile.type === 'application/pdf') return;
    setError('');
    try {
      const prep = await preparePackageImage(rawFile, { rotation: nextRot, crop: nextCrop, enhance: nextEnh });
      setPrepared(prep);
      await scanPreparedImage(prep, ocrLang);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const rotateBy = (delta: -90 | 90) => {
    const next = ((((rotation + delta) % 360) + 360) % 360) as RotationDeg;
    setRotation(next);
    if (rawFile && rawFile.type !== 'application/pdf') {
      void reprocessImage(next, crop, enhance);
    }
  };

  const detectedScript = useMemo(() => detectTextLanguage(workingText), [workingText]);
  const sections: ExtractedLeafletSection[] = useMemo(
    () => extractLeafletSections(workingText, { ocrConfidence: ocrConf, isBlurry: prepared?.isBlurry }),
    [workingText, ocrConf, prepared?.isBlurry],
  );
  const glossary = useMemo(
    () => detectMedicalTerms(`${originalExtracted}\n${workingText}`),
    [originalExtracted, workingText],
  );

  const runTranslation = async () => {
    const text = workingText.trim();
    if (!text) return;
    setBusy('Translating sections…');
    setError('');
    setUnavailableMsg('');
    setSavedId(null);

    try {
      const list = sections.length
        ? sections
        : [
            {
              id: 'other',
              key: 'other' as const,
              title: 'Leaflet text',
              text: text.slice(0, 4000),
              uncertain: false,
            },
          ];

      const results: typeof sectionOutputs = [];
      let engineName = provider.id;
      let engineVer = provider.version;

      for (let i = 0; i < list.length; i++) {
        const sec = list[i];
        setBusy(`Translating section ${i + 1}/${list.length} (${sec.title})…`);
        const res = await translateWithProvider(sec.text.slice(0, 2000), dirFrom, dirTo, {
          providerOverride: provider,
        });
        engineName = res.engine;
        engineVer = res.engineVersion;
        const audit = auditTranslationIntegrity(sec.text, res.translatedText);
        results.push({
          id: sec.id,
          key: sec.key,
          title: sec.title,
          original: sec.text,
          translated: res.translatedText,
          uncertain: sec.uncertain,
          flagged: sec.uncertain || audit.flagged,
          reasons: audit.reasons,
        });
      }

      setSectionOutputs(results);
      setFullTranslation(results.map((r) => `${r.title}:\n${r.translated}`).join('\n\n'));
      setUsedEngine({ engine: engineName, version: engineVer });
      switchTab('translate');
    } catch (e) {
      if (e instanceof TranslationUnavailableError) {
        setUnavailableMsg(e.message);
        switchTab('translate');
      } else {
        setError((e as Error).message);
      }
    } finally {
      setBusy(null);
    }
  };

  const saveRecord = async () => {
    if (!user || !fullTranslation) return;
    setBusy('Saving translation record…');
    setError('');
    try {
      let docPath: string | null = null;
      let docMime: string | null = null;
      if (rawFile && saveSourceDoc) {
        const uploaded = await uploadLeafletDocument(rawFile, user.id);
        docPath = uploaded.path;
        docMime = uploaded.mime;
      }
      const [row] = await db.insert<TranslationRecord>('medicine_translations', {
        document_title: docTitle.trim() || rawFile?.name || 'Leaflet translation',
        document_path: docPath,
        document_mime: docMime,
        page_count: pdfPages.length || 1,
        extraction_method: extractMethod,
        ocr_confidence: ocrConf != null ? Math.round(ocrConf * 100) / 100 : null,
        sections_json: sectionOutputs.map((s) => ({
          key: s.key,
          title: s.title,
          original: s.original,
          translated: s.translated,
          flagged: s.flagged,
          reasons: s.reasons,
        })),
        source_text: originalExtracted.trim() || workingText.trim(),
        translated_text: fullTranslation,
        source_lang: dirFrom,
        target_lang: dirTo,
        engine: usedEngine?.engine ?? provider.id,
        engine_version: usedEngine?.version ?? provider.version,
        review_status: 'machine_draft',
      });
      setSavedId(row.id);
      history.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const copyTranslation = async () => {
    if (!fullTranslation) return;
    try {
      await navigator.clipboard.writeText(fullTranslation);
      setCopyMsg('Copied');
      setTimeout(() => setCopyMsg(''), 2000);
    } catch {
      setError('Clipboard permission unavailable in this browser.');
    }
  };

  const downloadTranslation = () => {
    if (!fullTranslation) return;
    const content = [
      `MedicineKhoj — MediTranslate (${usedEngine?.engine ?? provider.id} / ${usedEngine?.version ?? provider.version})`,
      'NOTICE: Machine-generated translation ONLY. NOT pharmacist-reviewed. Never rely on machine translation for dosing.',
      `Document: ${docTitle || 'Medicine leaflet'}`,
      '',
      '=== ORIGINAL TEXT ===',
      workingText.trim(),
      '',
      '=== MACHINE TRANSLATION ===',
      fullTranslation,
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(docTitle || 'meditranslate').replace(/[^a-z0-9_-]+/gi, '-')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const deleteHist = async (h: TranslationRecord) => {
    if (!user || !confirm('Delete this saved translation and any private source document?')) return;
    try {
      if (h.document_path && isValidUserStoragePath(h.document_path, user.id)) {
        await removeLeafletDocument(h.document_path);
      }
      await db.remove('medicine_translations', h.id);
      history.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Pill tone={provider.configured ? 'mint' : 'amber'}>Engine: {provider.label}</Pill>
        <div role="group" aria-label="Interface language" className="inline-flex rounded-xl border border-mint-200 bg-mint-50 p-1">
          <button
            type="button"
            onClick={() => setLang('en')}
            aria-pressed={lang === 'en'}
            className={`min-h-[44px] rounded-lg px-3.5 text-sm font-semibold ${
              lang === 'en' ? 'bg-white text-emerald-900 shadow-sm' : 'text-navy-700'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => setLang('bn')}
            aria-pressed={lang === 'bn'}
            className={`min-h-[44px] rounded-lg px-3.5 text-sm font-semibold ${
              lang === 'bn' ? 'bg-white text-emerald-900 shadow-sm' : 'text-navy-700'
            }`}
          >
            বাংলা
          </button>
        </div>
      </div>

      <PageHeader
        icon="lang"
        title="MediTranslate"
        subtitle="Extract and translate medicine package leaflets side-by-side while preserving original instructions and safety warnings."
      />

      <div className="mb-4">
        <Notice tone="warn">
          <strong>Medical safety notice:</strong> {t('Machine-generated · Not pharmacist-reviewed')}. Never change dosages or contraindications based on machine translation — always consult a registered pharmacist or doctor.
        </Notice>
      </div>

      <div role="tablist" aria-label="MediTranslate steps" className="mb-4 flex gap-1 overflow-x-auto rounded-xl bg-mint-100 p-1">
        {(
          [
            ['upload', `1. ${t('Upload & Prepare')}`],
            ['review', `2. ${t('OCR Review')}`],
            ['translate', `3. ${t('Side-by-Side Translation')}`],
            ['history', `4. ${t('Translation History')} (${history.data?.length ?? 0})`],
          ] as [TranslateTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeTab === key}
            onClick={() => switchTab(key)}
            className={`min-h-[44px] shrink-0 rounded-lg px-4 text-sm font-semibold ${
              activeTab === key ? 'bg-white text-emerald-900 shadow-sm' : 'text-navy-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {busy && (
        <div role="status" className="mb-4 rounded-xl border border-mint-200 bg-mint-50 px-4 py-3 text-sm text-emerald-900">
          {busy}
        </div>
      )}
      {error && (
        <div className="mb-4">
          <ErrorBox message={error} />
        </div>
      )}

      {activeTab === 'upload' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="h-fit">
            <h2 className="font-display text-xl font-semibold">Upload leaflet photo or PDF</h2>
            <div className="mt-4 grid gap-4">
              <Field label="Document title (optional)">
                <input
                  className={inputCls}
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="e.g. Napa 500 mg Patient Information Leaflet"
                />
              </Field>

              <Field label="OCR language">
                <select
                  className={inputCls}
                  value={ocrLang}
                  onChange={(e) => setOcrLang(e.target.value as OcrLang)}
                >
                  <option value="eng+ben">English + বাংলা (Bilingual)</option>
                  <option value="eng">English only</option>
                  <option value="ben">বাংলা only</option>
                </select>
              </Field>

              <div className="grid gap-2 sm:grid-cols-2">
                <label className={`${btn.primary} cursor-pointer`}>
                  <Icon name="camera" />
                  {t('Take photo')}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    className="sr-only"
                    onChange={(e) => {
                      void onFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
                <label className={`${btn.secondary} cursor-pointer`}>
                  <Icon name="upload" />
                  Upload image / PDF
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    className="sr-only"
                    onChange={(e) => {
                      void onFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              <p className="text-xs text-navy-500">
                Supports JPG, PNG, WebP, and multi-page/scanned PDFs up to 10 MB (magic-byte validated).
              </p>

              {user && rawFile && (
                <label className="flex min-h-[44px] items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={saveSourceDoc}
                    onChange={(e) => setSaveSourceDoc(e.target.checked)}
                    className="h-4 w-4 accent-emerald-700"
                  />
                  Store source document securely in my private Storage folder when saving
                </label>
              )}

              {prepared && (
                <div className="grid gap-3 rounded-2xl border border-mint-200 bg-mint-50/60 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-navy-700">
                      Processed leaflet ({prepared.width}×{prepared.height}px · {rotation}°)
                    </span>
                    <Pill tone={prepared.isBlurry ? 'red' : 'green'}>
                      {prepared.isBlurry ? `Low clarity (${prepared.sharpness})` : `Sharp (${prepared.sharpness})`}
                    </Pill>
                  </div>
                  <img
                    src={prepared.previewUrl}
                    alt="Preprocessed leaflet"
                    className="max-h-64 w-full rounded-xl border border-mint-200 bg-white object-contain"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={btn.secondary} disabled={!!busy} onClick={() => rotateBy(-90)}>
                      Rotate −90°
                    </button>
                    <button type="button" className={btn.secondary} disabled={!!busy} onClick={() => rotateBy(90)}>
                      Rotate +90°
                    </button>
                    <button
                      type="button"
                      className={btn.secondary}
                      onClick={() => setShowImgTools((s) => !s)}
                      aria-expanded={showImgTools}
                    >
                      {showImgTools ? 'Hide crop & contrast' : 'Crop & contrast'}
                    </button>
                  </div>

                  {showImgTools && (
                    <div className="grid gap-3 rounded-xl border border-mint-200 bg-white p-3 text-xs">
                      <label className="flex min-h-[44px] items-center gap-2 text-sm font-medium">
                        <input
                          type="checkbox"
                          checked={enhance}
                          onChange={(e) => setEnhance(e.target.checked)}
                        />
                        High-contrast grayscale preprocessing
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {(['top', 'bottom', 'left', 'right'] as const).map((edge) => (
                          <label key={edge}>
                            <span className="block capitalize">
                              Crop {edge} ({crop[edge]}%)
                            </span>
                            <input
                              type="range"
                              min={0}
                              max={40}
                              step={2}
                              value={crop[edge]}
                              onChange={(e) => setCrop({ ...crop, [edge]: Number(e.target.value) })}
                              className="min-h-[44px] w-full accent-emerald-700"
                            />
                          </label>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={btn.primary}
                          disabled={!!busy}
                          onClick={() => void reprocessImage()}
                        >
                          Apply & re-scan
                        </button>
                        <button
                          type="button"
                          className={btn.secondary}
                          disabled={!!busy}
                          onClick={() => {
                            setRotation(0);
                            setCrop(DEFAULT_CROP);
                            setEnhance(true);
                            void reprocessImage(0, DEFAULT_CROP, true);
                          }}
                        >
                          Reset
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {pdfPages.length > 0 && (
                <div className="rounded-xl border border-mint-200 bg-mint-50 p-3 text-xs">
                  <p className="font-semibold text-navy-900">
                    PDF extracted ({pdfPages.length} page{pdfPages.length === 1 ? '' : 's'} · method: {extractMethod})
                  </p>
                  <ul className="mt-1.5 grid gap-1">
                    {pdfPages.map((pg) => (
                      <li key={pg.pageNumber}>
                        Page {pg.pageNumber}: {pg.method === 'pdf-text' ? 'Native text' : `Scanned OCR (${Math.round(pg.confidence)}%)`}
                        {pg.uncertain && ' · Uncertain'}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </Card>

          <Card className="h-fit">
            <h2 className="font-display text-xl font-semibold">Or paste leaflet text</h2>
            <div className="mt-4 grid gap-4">
              <Field
                label="Leaflet text"
                hint={
                  provider.id === 'mymemory'
                    ? 'External MyMemory API sends pasted text externally — never include personal patient details.'
                    : 'Configured self-hosted/offline translation engine.'
                }
              >
                <textarea
                  className={inputCls}
                  rows={10}
                  value={workingText}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!originalExtracted) setOriginalExtracted(v);
                    setWorkingText(v);
                    const det = detectTextLanguage(v);
                    if (det === 'bn') {
                      setDirFrom('bn');
                      setDirTo('en');
                    } else {
                      setDirFrom('en');
                      setDirTo('bn');
                    }
                  }}
                  placeholder="Paste English or বাংলা leaflet text here, or upload an image/PDF on the left…"
                />
              </Field>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={btn.secondary}
                  disabled={!workingText.trim()}
                  onClick={() => switchTab('review')}
                >
                  Review sections →
                </button>
                <button
                  type="button"
                  className={btn.primary}
                  disabled={!workingText.trim() || !!busy}
                  onClick={() => void runTranslation()}
                >
                  <Icon name="lang" />
                  {t('Translate')}
                </button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {activeTab === 'review' && (
        <div className="grid gap-4">
          {!workingText.trim() ? (
            <EmptyState
              title="No extracted leaflet text yet"
              text="Upload a leaflet image/PDF or paste text in Step 1 first."
              action={
                <button type="button" className={btn.primary} onClick={() => switchTab('upload')}>
                  Go to {t('Upload & Prepare')}
                </button>
              }
            />
          ) : (
            <>
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-xl font-semibold">{t('OCR Review')}</h2>
                    <Pill tone="mint">
                      Detected script: {detectedScript === 'bn' ? 'বাংলা' : detectedScript === 'mixed' ? 'Mixed EN/BN' : 'English'}
                    </Pill>
                    {ocrConf != null && (
                      <Pill tone={ocrConf >= 60 ? 'green' : 'amber'}>Confidence: {Math.round(ocrConf)}%</Pill>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Translation direction"
                      className={`${inputCls} w-auto`}
                      value={`${dirFrom}->${dirTo}`}
                      onChange={(e) => {
                        const [f, toLang] = e.target.value.split('->') as ['en' | 'bn', 'en' | 'bn'];
                        setDirFrom(f);
                        setDirTo(toLang);
                      }}
                    >
                      <option value="en->bn">English → বাংলা</option>
                      <option value="bn->en">বাংলা → English</option>
                    </select>
                    <button type="button" className={btn.primary} disabled={!!busy} onClick={() => void runTranslation()}>
                      <Icon name="lang" />
                      Translate {sections.length} section{sections.length === 1 ? '' : 's'}
                    </button>
                  </div>
                </div>

                {(prepared?.isBlurry || (ocrConf != null && ocrConf < 60)) && (
                  <div className="mt-3">
                    <Notice tone="warn">
                      Low clarity or low OCR confidence was detected. Verify numerical strengths, units, and warnings against the paper leaflet below before translating.
                    </Notice>
                  </div>
                )}

                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <Field label="Preserved original extracted text (read-only)">
                    <textarea
                      readOnly
                      rows={8}
                      className={`${inputCls} bg-mint-50 font-mono text-xs`}
                      value={originalExtracted || workingText}
                    />
                  </Field>
                  <Field label="Working text for translation (fix obvious OCR typos if needed)">
                    <textarea
                      rows={8}
                      className={`${inputCls} font-mono text-xs`}
                      value={workingText}
                      onChange={(e) => setWorkingText(e.target.value)}
                    />
                  </Field>
                </div>
              </Card>

              <Card>
                <h3 className="mb-3 font-display text-lg font-semibold">
                  Structured leaflet sections ({sections.length})
                </h3>
                <ul className="grid gap-3 md:grid-cols-2">
                  {sections.map((sec) => (
                    <li
                      key={sec.id}
                      className={`rounded-xl border p-3 text-sm ${
                        sec.uncertain ? 'border-amber-300 bg-amber-50/70' : 'border-mint-200 bg-white'
                      }`}
                    >
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-emerald-900">{sec.title}</strong>
                        {sec.uncertain && <Pill tone="amber">Uncertain OCR</Pill>}
                      </div>
                      <p className="whitespace-pre-line break-words text-navy-700">{sec.text}</p>
                      {sec.uncertainReason && (
                        <p className="mt-1 text-xs text-amber-900">{sec.uncertainReason}</p>
                      )}
                    </li>
                  ))}
                </ul>
              </Card>
            </>
          )}
        </div>
      )}

      {activeTab === 'translate' && (
        <div className="grid gap-4">
          {unavailableMsg ? (
            <Card>
              <EmptyState
                title="Translation provider unavailable"
                text={`${unavailableMsg} MediTranslate never fabricates translations when a provider is unconfigured or offline. Review the preserved original leaflet text below or consult a pharmacist.`}
                action={
                  <button type="button" className={btn.secondary} onClick={() => switchTab('review')}>
                    View preserved original text
                  </button>
                }
              />
            </Card>
          ) : !fullTranslation ? (
            <EmptyState
              title="No translation generated yet"
              text="Extract or paste leaflet text and click Translate to see section-by-section side-by-side output."
              action={
                <button type="button" className={btn.primary} onClick={() => switchTab('upload')}>
                  Go to {t('Upload & Prepare')}
                </button>
              }
            />
          ) : (
            <>
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-xl font-semibold">{t('Side-by-Side Translation')}</h2>
                    <Pill tone="amber">{t('Machine-generated · Not pharmacist-reviewed')}</Pill>
                    {usedEngine && (
                      <Pill tone="mint">
                        {usedEngine.engine} ({usedEngine.version})
                      </Pill>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={btn.secondary}
                      onClick={() => setViewMode(viewMode === 'sections' ? 'full' : 'sections')}
                    >
                      {viewMode === 'sections' ? 'Show full text' : 'Show section-by-section'}
                    </button>
                    <button type="button" className={btn.secondary} onClick={() => void copyTranslation()}>
                      {copyMsg || t('Copy translation')}
                    </button>
                    <button type="button" className={btn.secondary} onClick={downloadTranslation}>
                      {t('Download translation')}
                    </button>
                    {user && (
                      <button type="button" className={btn.primary} disabled={!!busy} onClick={() => void saveRecord()}>
                        Save to history
                      </button>
                    )}
                  </div>
                </div>
                {savedId && (
                  <div className="mt-3">
                    <Notice>
                      Saved translation privately.{' '}
                      <Link className="font-semibold underline" to={`/app/translate/${savedId}`}>
                        Open {t('Document Details')}
                      </Link>
                    </Notice>
                  </div>
                )}
              </Card>

              {viewMode === 'sections' ? (
                <div className="grid gap-3">
                  {sectionOutputs.map((sec) => (
                    <Card key={sec.id} className={sec.flagged ? 'border-amber-300 bg-amber-50/40' : ''}>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-display text-lg font-semibold text-emerald-900">{sec.title}</h3>
                        {sec.flagged && <Pill tone="amber">Flagged for manual review</Pill>}
                      </div>
                      {sec.reasons.length > 0 && (
                        <p className="mb-2 text-xs font-medium text-amber-900">
                          Integrity check: {sec.reasons.join(' · ')}
                        </p>
                      )}
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="rounded-xl border border-mint-200 bg-mint-50/50 p-3">
                          <p className="mb-1 text-xs font-semibold uppercase text-navy-500">{t('Original')}</p>
                          <p className="whitespace-pre-line break-words text-sm text-navy-800">{sec.original}</p>
                        </div>
                        <div className="rounded-xl border border-mint-200 bg-white p-3">
                          <p className="mb-1 text-xs font-semibold uppercase text-emerald-800">
                            {dirTo === 'bn' ? t('Bangla translation') : 'English translation'}
                          </p>
                          <p lang={dirTo} className="whitespace-pre-line break-words text-sm leading-7 text-navy-900">
                            {sec.translated}
                          </p>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  <Card>
                    <h3 className="mb-2 font-display text-lg font-semibold">{t('Original')}</h3>
                    <p className="whitespace-pre-line break-words text-sm">{workingText}</p>
                  </Card>
                  <Card>
                    <h3 className="mb-2 font-display text-lg font-semibold">{t('Bangla translation')}</h3>
                    <p lang={dirTo} className="whitespace-pre-line break-words text-sm leading-7">
                      {fullTranslation}
                    </p>
                  </Card>
                </div>
              )}

              {glossary.length > 0 && (
                <Card>
                  <h3 className="mb-2 font-display text-lg font-semibold">{t('Medical terminology')}</h3>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {glossary.map((g) => (
                      <li key={g.term} className="rounded-xl border border-mint-200 bg-mint-50/60 p-3 text-sm">
                        <p className="font-semibold text-emerald-900">{g.term}</p>
                        <p className="mt-0.5 text-xs text-navy-700">{g.en}</p>
                        <p lang="bn" className="mt-1 text-xs text-navy-800">
                          {g.bn}
                        </p>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <Card>
          <h2 className="mb-3 font-display text-xl font-semibold">{t('Translation History')}</h2>
          {!user ? (
            <SignInPrompt />
          ) : history.loading ? (
            <Spinner />
          ) : history.error ? (
            <ErrorBox message={history.error} onRetry={history.reload} />
          ) : !history.data?.length ? (
            <EmptyState
              title="No saved leaflet translations"
              text="Translated leaflets saved to your account appear here privately."
            />
          ) : (
            <ul className="grid gap-3">
              {history.data.map((h) => (
                <li key={h.id} className="rounded-xl border border-mint-200 p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-navy-900">{h.document_title || 'Medicine leaflet'}</p>
                      <p className="text-xs text-navy-500">
                        {new Date(h.created_at).toLocaleString()} · {h.source_lang} → {h.target_lang} · Engine: {h.engine}
                        {h.engine_version ? ` (${h.engine_version})` : ''}
                      </p>
                      <p className="mt-1 line-clamp-2 break-words text-sm text-navy-700">{h.source_text}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Pill tone="amber">{h.review_status || 'machine_draft'}</Pill>
                      {h.document_path && <Pill tone="mint">Private file</Pill>}
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-mint-100 pt-2.5">
                    <Link className={btn.primary} to={`/app/translate/${h.id}`}>
                      {t('Document Details')}
                    </Link>
                    <button
                      type="button"
                      className={btn.secondary}
                      onClick={() => {
                        setDocTitle(h.document_title || '');
                        applyExtractedText(h.source_text, h.ocr_confidence ?? null, h.extraction_method || 'saved');
                        setFullTranslation(h.translated_text);
                        setSectionOutputs(
                          h.sections_json?.length
                            ? h.sections_json.map((s, idx) => ({
                                id: `${s.key}-${idx}`,
                                key: s.key,
                                title: s.title,
                                original: s.original,
                                translated: s.translated,
                                uncertain: false,
                                flagged: Boolean(s.flagged),
                                reasons: s.reasons ?? [],
                              }))
                            : [
                                {
                                  id: 'saved-0',
                                  key: 'other',
                                  title: 'Leaflet text',
                                  original: h.source_text,
                                  translated: h.translated_text,
                                  uncertain: false,
                                  flagged: false,
                                  reasons: [],
                                },
                              ],
                        );
                        setUsedEngine({ engine: h.engine, version: h.engine_version ?? 'saved' });
                        switchTab('translate');
                      }}
                    >
                      Open in workspace
                    </button>
                    <button type="button" className={btn.danger} onClick={() => void deleteHist(h)}>
                      <Icon name="trash" className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}
