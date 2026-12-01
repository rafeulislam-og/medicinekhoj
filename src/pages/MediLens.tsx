import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { runPackageOcr, type OcrEngineMode, type OcrEngineUsed, type OcrLang, type OcrPassDetail } from '@/lib/ocr';
import { validateFile } from '@/lib/files';
import {
  DEFAULT_CROP,
  preparePackageOcrBundle,
  type CropInsets,
  type PreparedOcrBundle,
  type RotationDeg,
} from '@/lib/imagePrep';
import { extractPackageSignals, matchMedicines, type Match, type PackageSignals } from '@/lib/parse';
import { candidatesFromText } from '@/lib/medicines';
import { useLang } from '@/lib/i18n';
import MedicinePicker from '@/components/MedicinePicker';
import { Card, EmptyState, ErrorBox, Field, Icon, Notice, PageHeader, Pill, VerifyBadge, btn, inputCls } from '@/components/ui';

export default function MediLens() {
  const { t } = useLang();
  const nav = useNavigate();

  const [lang, setLang] = useState<OcrLang>('eng+ben');
  const [engineMode, setEngineMode] = useState<OcrEngineMode>('auto');
  const [rawFile, setRawFile] = useState<File | null>(null);
  const [rotation, setRotation] = useState<RotationDeg>(0);
  const [tiltDeg, setTiltDeg] = useState<number>(0);
  const [crop, setCrop] = useState<CropInsets>(DEFAULT_CROP);
  const [enhance, setEnhance] = useState(true);
  const [showTools, setShowTools] = useState(false);

  const [prepared, setPrepared] = useState<PreparedOcrBundle | null>(null);
  const [busy, setBusy] = useState<{ pct: number; label: string } | null>(null);
  const [searchingCat, setSearchingCat] = useState(false);
  const [error, setError] = useState('');
  const [fallbackNotice, setFallbackNotice] = useState('');
  const [text, setText] = useState('');
  const [ocrConf, setOcrConf] = useState<number | null>(null);
  const [passInfo, setPassInfo] = useState<{
    selected: string;
    passes: OcrPassDetail[];
    engineUsed: OcrEngineUsed;
    fallbackUsed: boolean;
  } | null>(null);
  const [matches, setMatches] = useState<Match[] | null>(null);
  const [signals, setSignals] = useState<PackageSignals | null>(null);

  const ocrTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pickerInputRef = useRef<HTMLInputElement | null>(null);

  const analyse = async (txt: string, confidenceOverride?: number | null) => {
    setError('');
    setSearchingCat(true);
    try {
      const cands = await candidatesFromText(txt);
      const effConf = confidenceOverride === undefined ? ocrConf : confidenceOverride;
      const m = matchMedicines(txt, cands, 6, effConf != null ? { ocrConfidence: effConf } : undefined);
      setMatches(m);
      setSignals(extractPackageSignals(txt, m));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearchingCat(false);
    }
  };

  const scanPrepared = async (
    prep: PreparedOcrBundle,
    selectedLang: OcrLang,
    selectedMode: OcrEngineMode = engineMode,
  ) => {
    setBusy({ pct: 0, label: selectedMode === 'browser' ? 'Starting browser OCR' : 'Starting MediLens OCR' });
    setError('');
    setFallbackNotice('');
    try {
      const r = await runPackageOcr(
        prep,
        selectedLang,
        (pct, label) => setBusy({ pct, label }),
        { mode: selectedMode },
      );
      setText(r.text);
      setOcrConf(r.confidence);
      setPassInfo({
        selected: r.selectedPass,
        passes: r.passesRun,
        engineUsed: r.engineUsed,
        fallbackUsed: r.fallbackUsed,
      });
      if (r.fallbackUsed && r.fallbackReason) {
        setFallbackNotice(r.fallbackReason);
      }
      if (!r.text.trim()) {
        setMatches([]);
        setSignals({ brandCandidate: null, genericCandidate: null, strengths: [], dosageForm: null, manufacturerCandidate: null });
        setError(
          prep.isBlurry
            ? 'No readable text could be extracted from this blurry/low-contrast photo. Retake a sharper close-up in good light, adjust crop/rotation, or search manually below.'
            : 'No readable medicine label text found in this image. Adjust crop/rotation, click Reprocess, or search manually below.',
        );
      } else {
        await analyse(r.text, r.confidence);
      }
    } catch (e) {
      setError(`Text reading failed: ${(e as Error).message}`);
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    return () => {
      if (prepared?.previewUrl) URL.revokeObjectURL(prepared.previewUrl);
    };
  }, [prepared]);

  const onFile = async (file?: File) => {
    if (!file) return;
    setError('');
    setFallbackNotice('');
    setMatches(null);
    setSignals(null);
    setText('');
    setOcrConf(null);
    setPassInfo(null);

    const bad = await validateFile(file, false);
    if (bad) {
      setRawFile(null);
      setPrepared(null);
      setError(bad);
      return;
    }

    const initialRot: RotationDeg = 0;
    const initialTilt = 0;
    const initialCrop = DEFAULT_CROP;
    setRawFile(file);
    setRotation(initialRot);
    setTiltDeg(initialTilt);
    setCrop(initialCrop);

    try {
      const prep = await preparePackageOcrBundle(file, {
        rotation: initialRot,
        tiltDeg: initialTilt,
        crop: initialCrop,
        enhance,
      });
      setPrepared(prep);
      await scanPrepared(prep, lang);
    } catch (e) {
      setRawFile(null);
      setPrepared(null);
      setError((e as Error).message);
    }
  };

  const applyAdjustmentsAndRescan = async (
    nextRot = rotation,
    nextTilt = tiltDeg,
    nextCrop = crop,
    nextEnh = enhance,
  ) => {
    if (!rawFile) return;
    setError('');
    try {
      const prep = await preparePackageOcrBundle(rawFile, {
        rotation: nextRot,
        tiltDeg: nextTilt,
        crop: nextCrop,
        enhance: nextEnh,
      });
      setPrepared(prep);
      await scanPrepared(prep, lang);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const rotateBy = (delta: -90 | 90) => {
    const next = ((((rotation + delta) % 360) + 360) % 360) as RotationDeg;
    setRotation(next);
    if (rawFile) void applyAdjustmentsAndRescan(next, tiltDeg, crop, enhance);
  };

  const focusExtractedEditor = () => {
    ocrTextareaRef.current?.focus();
    ocrTextareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const focusCatalogueSearch = () => {
    if (text.trim()) {
      void analyse(text, null);
    } else {
      pickerInputRef.current?.focus();
      pickerInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const tone = { high: 'green', medium: 'amber', low: 'red' } as const;
  const lowQualityWarning = Boolean(prepared && (prepared.isBlurry || (ocrConf != null && ocrConf < 55)));
  const uncertainMatchList = Boolean(matches && matches.length > 0 && (lowQualityWarning || matches[0].confidence !== 'high'));

  return (
    <>
      <PageHeader
        icon="scan"
        title="MediLens"
        subtitle="Upload or photograph a medicine package, crop/rotate/straighten in your browser, run multi-pass English + বাংলা OCR, and match against the live catalogue."
      />

      <div className="mb-4">
        <Notice tone="warn">
          <strong>Medical safety notice:</strong> OCR text recognition and similarity matching <strong>never</strong> confirm medicine identity on their own — low-confidence results remain unconfirmed candidates until you verify the physical package, strength, and expiry with a pharmacist or doctor.
        </Notice>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="h-fit">
          <div className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Package language">
                <select className={inputCls} value={lang} onChange={(e) => setLang(e.target.value as OcrLang)}>
                  <option value="eng+ben">English + বাংলা (Bilingual)</option>
                  <option value="eng">English only (Faster)</option>
                  <option value="ben">বাংলা only</option>
                </select>
              </Field>
              <Field label="OCR engine">
                <select
                  className={inputCls}
                  value={engineMode}
                  onChange={(e) => setEngineMode(e.target.value as OcrEngineMode)}
                >
                  <option value="auto">Auto (Cloud Edge OCR + Browser Fallback)</option>
                  <option value="browser">Browser Only (Tesseract.js Offline)</option>
                </select>
              </Field>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className={`${btn.primary} cursor-pointer`}>
                <Icon name="camera" />
                Take Photo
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
                Upload Image
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    void onFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            {prepared && (
              <div className="grid gap-3 rounded-2xl border border-slate-200/80 bg-surface-warm p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-navy-700">
                    Processed label ({prepared.width}×{prepared.height}px · {rotation}°{tiltDeg ? ` · tilt ${tiltDeg > 0 ? `+${tiltDeg}` : tiltDeg}°` : ''})
                  </span>
                  <Pill tone={prepared.isBlurry ? 'red' : 'green'}>
                    {prepared.isBlurry ? `Low clarity (${prepared.sharpness})` : `Sharp (${prepared.sharpness})`}
                  </Pill>
                </div>

                <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <img
                    src={prepared.previewUrl}
                    alt="Prepared medicine package preview"
                    className="max-h-72 w-full object-contain"
                  />
                  {busy && <div className="mk-scanline absolute inset-x-2 top-2 rounded-full" aria-hidden="true" />}
                </div>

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
                    onClick={() => setShowTools((s) => !s)}
                    aria-expanded={showTools}
                  >
                    {showTools ? 'Hide Crop' : 'Crop'}
                  </button>
                  <button
                    type="button"
                    className={btn.primary}
                    disabled={!!busy}
                    onClick={() => void applyAdjustmentsAndRescan()}
                  >
                    Reprocess
                  </button>
                </div>

                {showTools && (
                  <div className="grid gap-3 rounded-xl border border-mint-200 bg-white p-3 text-xs">
                    <label className="flex min-h-[44px] items-center gap-2 text-sm font-medium text-navy-900">
                      <input
                        type="checkbox"
                        checked={enhance}
                        onChange={(e) => setEnhance(e.target.checked)}
                      />
                      Contrast &amp; edge enhancement preprocessing
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-navy-700">
                        Straighten / fine tilt ({tiltDeg > 0 ? `+${tiltDeg}` : tiltDeg}°)
                      </span>
                      <input
                        type="range"
                        min={-15}
                        max={15}
                        step={1}
                        value={tiltDeg}
                        onChange={(e) => setTiltDeg(Number(e.target.value))}
                        className="min-h-[44px] w-full accent-emerald-700"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      {(['top', 'bottom', 'left', 'right'] as const).map((edge) => (
                        <label key={edge} className="block">
                          <span className="mb-1 block capitalize text-navy-700">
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
                        className={btn.secondary}
                        disabled={!!busy}
                        onClick={() => {
                          const focusCrop = { top: 15, bottom: 15, left: 10, right: 10 };
                          setCrop(focusCrop);
                          void applyAdjustmentsAndRescan(rotation, tiltDeg, focusCrop, enhance);
                        }}
                      >
                        Center label crop
                      </button>
                      <button
                        type="button"
                        className={btn.secondary}
                        disabled={!!busy}
                        onClick={() => {
                          setRotation(0);
                          setTiltDeg(0);
                          setCrop(DEFAULT_CROP);
                          setEnhance(true);
                          void applyAdjustmentsAndRescan(0, 0, DEFAULT_CROP, true);
                        }}
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        className={btn.primary}
                        disabled={!!busy}
                        onClick={() => void applyAdjustmentsAndRescan()}
                      >
                        Reprocess
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {fallbackNotice && !busy && (
              <Notice tone="warn">
                <strong>Offline OCR fallback active:</strong> {fallbackNotice}
              </Notice>
            )}

            {lowQualityWarning && !busy && (
              <Notice tone="warn">
                <strong>Uncertain / low-confidence scan:</strong> Curved blister foil, tilt, blur, or lighting glare reduced OCR certainty ({ocrConf != null ? `${Math.round(ocrConf)}%` : 'low clarity'}). No automatic confirmation is made — edit extracted text or pick a candidate manually.
              </Notice>
            )}

            {busy && (
              <div role="status">
                <div className="h-2 overflow-hidden rounded-full bg-mint-200">
                  <div className="h-full bg-emerald-600 transition-all" style={{ width: `${busy.pct}%` }} />
                </div>
                <p className="mt-1 text-xs text-navy-500">
                  {busy.label} {busy.pct}% — {engineMode === 'browser' ? 'running multi-pass OCR privately in your browser.' : 'scanning package via MedicineKhoj Edge OCR with browser fallback.'}
                </p>
              </div>
            )}

            {error && <ErrorBox message={error} />}
          </div>
        </Card>

        <div className="grid min-w-0 gap-4">
          {signals && (
            <Card>
              <h2 className="font-display text-lg font-semibold">Detected package signals</h2>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-navy-500">{t('Brand name')}</dt>
                  <dd className="break-words font-medium">{signals.brandCandidate || 'Not detected'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-navy-500">{t('Generic name')}</dt>
                  <dd className="break-words font-medium">{signals.genericCandidate || 'Not detected'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-navy-500">{t('Strength')}</dt>
                  <dd className="break-words font-medium">{signals.strengths.join(', ') || 'Not detected'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-navy-500">{t('Manufacturer')}</dt>
                  <dd className="break-words font-medium">{signals.manufacturerCandidate || 'Not detected'}</dd>
                </div>
              </dl>
            </Card>
          )}

          {(text || matches !== null) && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-semibold">Extracted OCR text (editable)</h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {passInfo && (
                    <Pill tone={passInfo.engineUsed === 'ocrspace-edge' ? 'green' : 'navy'}>
                      {passInfo.engineUsed === 'ocrspace-edge' ? 'Cloud Edge' : 'Browser Fallback'} · {passInfo.selected}
                    </Pill>
                  )}
                  {ocrConf != null && (
                    <Pill tone={ocrConf >= 75 ? 'green' : ocrConf >= 50 ? 'amber' : 'red'}>
                      OCR confidence {Math.round(ocrConf)}%
                    </Pill>
                  )}
                </div>
              </div>
              <p className="mt-1 text-xs text-navy-500">
                Inspect or fix any misread brand/generic/strength text below, then click <strong>Search Catalogue</strong>.
              </p>
              <textarea
                ref={ocrTextareaRef}
                id="medilens-ocr-text"
                rows={4}
                className={`${inputCls} mt-2 font-mono`}
                value={text}
                onChange={(e) => setText(e.target.value)}
                aria-label="Extracted OCR text"
              />
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button type="button" className={btn.secondary} onClick={focusExtractedEditor}>
                  Edit Extracted Text
                </button>
                <button
                  type="button"
                  className={btn.primary}
                  disabled={searchingCat}
                  onClick={focusCatalogueSearch}
                >
                  {searchingCat ? 'Searching…' : 'Search Catalogue'}
                </button>
              </div>
            </Card>
          )}

          {matches !== null && (
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-semibold">Catalogue candidate matches ({matches.length})</h2>
                {uncertainMatchList && (
                  <Pill tone="amber">Multiple / uncertain candidates — verify label manually</Pill>
                )}
              </div>
              {matches.length === 0 ? (
                <div className="mt-3">
                  <EmptyState
                    title="No confident medicine match"
                    text="The extracted text did not match any live catalogue medicine safely (it may be an unrelated image, blurry text, or a brand not yet imported). Edit the extracted text or search the live catalogue below."
                  />
                </div>
              ) : (
                <ul className="mt-3 grid gap-2.5">
                  {matches.map((m) => (
                    <li
                      key={m.medicine.id}
                      className="flex flex-col gap-3 rounded-xl border border-mint-200 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="break-words font-semibold text-navy-900">
                          {m.medicine.brand_name}
                          {m.medicine.brand_name_bn ? ` (${m.medicine.brand_name_bn})` : ''}{' '}
                          <span className="font-normal text-navy-500">
                            {m.medicine.strength}
                            {m.medicine.dosage_form ? ` · ${m.medicine.dosage_form}` : ''}
                          </span>
                        </p>
                        <p className="break-words text-sm text-navy-700">
                          {m.medicine.generic_name}
                          {m.medicine.manufacturer ? ` — ${m.medicine.manufacturer}` : ''}
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          <Pill tone={tone[m.confidence]}>
                            {m.confidence} match · {Math.round(m.score * 100)}%
                          </Pill>
                          <VerifyBadge status={m.medicine.verification} />
                          {m.reasons.map((r) => (
                            <Pill key={r}>{r} ✓</Pill>
                          ))}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <Link className={btn.primary} to={`/app/guide/${m.medicine.id}`}>
                          View Match
                        </Link>
                        <Link className={btn.secondary} to={`/app/expiry/add?medicine=${m.medicine.id}`}>
                          {t('Add to cabinet')}
                        </Link>
                        <Link className={btn.secondary} to={`/app/find?medicine=${m.medicine.id}`}>
                          Pharmacies
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          <Card>
            <h2 className="mb-1 font-display text-lg font-semibold">Manual catalogue lookup</h2>
            <p className="mb-3 text-xs text-navy-500">
              Type or pick the exact brand, generic, strength, or বাংলা name printed on your package directly from Supabase.
            </p>
            <MedicinePicker
              id="medilens-manual-picker"
              inputRef={pickerInputRef}
              showBrowseOnFocus
              onSelect={(m) => nav(`/app/guide/${m.id}`)}
            />
          </Card>
        </div>
      </div>
    </>
  );
}
