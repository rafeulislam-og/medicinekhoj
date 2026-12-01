import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db } from '@/lib/db';
import { useAuth } from '@/lib/auth';
import { validateFile } from '@/lib/files';
import { runOcr, type OcrLang } from '@/lib/ocr';
import {
  filterPrescriptions,
  isValidUserStoragePath,
  parsePrescriptionDraft,
  type RxItemLike,
  type RxRecordLike,
} from '@/lib/prescription';
import { removeFile, signedDownloadUrl, signedUrl, uploadPrivate } from '@/lib/storage';
import { medicineLabel, type Medicine } from '@/lib/medicines';
import { useLang } from '@/lib/i18n';
import MedicinePicker from '@/components/MedicinePicker';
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

interface DraftItem {
  medicine_text: string;
  medicine_id: string | null;
  note: string;
}

export default function MediScript({ initialView = 'list' }: { initialView?: 'list' | 'upload' }) {
  const { user } = useAuth();
  const { t } = useLang();
  const nav = useNavigate();

  const [view, setView] = useState<'list' | 'upload'>(initialView);
  useEffect(() => {
    setView(initialView);
  }, [initialView]);

  // History search & date filters
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Upload / manual entry draft state
  const [file, setFile] = useState<File | null>(null);
  const [lang, setLang] = useState<OcrLang>('eng+ben');
  const [ocr, setOcr] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [savedRxId, setSavedRxId] = useState<string | null>(null);
  const [form, setForm] = useState({ doctor: '', date: '', notes: '' });
  const [items, setItems] = useState<DraftItem[]>([]);
  const [itemText, setItemText] = useState('');
  const [itemNote, setItemNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const history = useAsync(async () => {
    if (!user) return { rx: [] as RxRecordLike[], items: [] as RxItemLike[] };
    const rx = await db.list<RxRecordLike>('prescriptions', { order: ['created_at', false] });
    const its = rx.length
      ? await db.list<RxItemLike>('prescription_items', { in: { prescription_id: rx.map((r) => r.id) } })
      : [];
    return { rx, items: its };
  }, [user?.id]);

  const filteredRx = useMemo(
    () =>
      filterPrescriptions(history.data?.rx ?? [], history.data?.items ?? [], {
        q: search,
        dateFrom,
        dateTo,
      }),
    [history.data, search, dateFrom, dateTo],
  );

  if (!user) {
    return (
      <>
        <PageHeader icon="file" title="MediScript" subtitle="Private digital prescription manager." />
        <SignInPrompt />
      </>
    );
  }

  const pick = async (f?: File) => {
    if (!f) return;
    setError('');
    setSavedRxId(null);
    const bad = await validateFile(f, true);
    if (bad) {
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      setError(bad);
      return;
    }
    setFile(f);
    setOcr('');
    setConfirmed(false);
  };

  const applyDraftFromOcr = (rawText: string) => {
    const draft = parsePrescriptionDraft(rawText);
    setForm((cur) => ({
      ...cur,
      doctor: cur.doctor.trim() ? cur.doctor : draft.doctorName,
      date: cur.date ? cur.date : draft.prescribedOn,
    }));
    if (draft.items.length > 0 && items.length === 0) {
      setItems(
        draft.items.map((it) => ({
          medicine_text: it.medicine_text,
          medicine_id: null,
          note: it.note,
        })),
      );
    }
    setConfirmed(false);
  };

  const read = async () => {
    if (!file) return;
    setBusy('Reading text…');
    setError('');
    try {
      const r = await runOcr(file, lang, (p, l) => setBusy(`${l} ${p}%`));
      setOcr(r.text);
      if (!r.text.trim()) {
        setError('No readable text found. Enter doctor, date, and medicines manually below.');
      } else {
        applyDraftFromOcr(r.text);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const addItem = (text: string, medicineId: string | null, noteText = '') => {
    if (!text.trim()) return;
    setItems((c) => [...c, { medicine_text: text.trim(), medicine_id: medicineId, note: noteText.trim() }]);
  };

  const save = async () => {
    if (!confirmed) {
      setError('Please confirm that you checked all extracted or entered details against the original prescription.');
      return;
    }
    if (!file && !items.length && !ocr.trim() && !form.doctor.trim()) {
      setError('Attach a prescription file or enter prescription details before saving.');
      return;
    }
    setBusy('Saving securely…');
    setError('');
    setSavedRxId(null);
    try {
      const path = file ? await uploadPrivate(file, user.id) : null;
      const [rx] = await db.insert<RxRecordLike>('prescriptions', {
        doctor_name: form.doctor.trim() || null,
        prescribed_on: form.date || null,
        notes: form.notes.trim() || null,
        ocr_text: ocr.trim() || null,
        file_path: path,
      });
      if (items.length) {
        await db.insert(
          'prescription_items',
          items.map((i) => ({
            prescription_id: rx.id,
            medicine_text: i.medicine_text,
            medicine_id: i.medicine_id,
            note: i.note.trim() || null,
          })),
        );
      }
      setFile(null);
      setOcr('');
      setItems([]);
      setItemText('');
      setItemNote('');
      setForm({ doctor: '', date: '', notes: '' });
      setConfirmed(false);
      if (fileRef.current) fileRef.current.value = '';
      setSavedRxId(rx.id);
      history.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const openSigned = async (p: string) => {
    if (!isValidUserStoragePath(p, user.id)) {
      setError('Invalid storage path for this account.');
      return;
    }
    try {
      const u = await signedUrl(p);
      if (u) window.open(u, '_blank', 'noopener,noreferrer');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const downloadSigned = async (p: string) => {
    if (!isValidUserStoragePath(p, user.id)) {
      setError('Invalid storage path for this account.');
      return;
    }
    try {
      const u = await signedDownloadUrl(p);
      const a = document.createElement('a');
      a.href = u;
      a.download = '';
      a.rel = 'noopener noreferrer';
      a.click();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const del = async (r: RxRecordLike) => {
    if (!confirm('Delete this prescription and its private storage file?')) return;
    setError('');
    try {
      if (r.file_path) {
        if (!isValidUserStoragePath(r.file_path, user.id)) {
          throw new Error('Blocked deletion of path outside your user folder.');
        }
        await removeFile(r.file_path);
      }
      await db.remove('prescriptions', r.id);
      history.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const switchView = (next: 'list' | 'upload') => {
    setView(next);
    nav(next === 'upload' ? '/app/script/upload' : '/app/script', { replace: true });
  };

  return (
    <>
      <PageHeader
        icon="file"
        title="MediScript"
        subtitle="Store prescription images & PDFs in private encrypted storage, review OCR drafts, and manage your prescription history."
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="MediScript views" className="inline-flex rounded-xl bg-mint-100 p-1">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'list'}
            onClick={() => switchView('list')}
            className={`min-h-[44px] rounded-lg px-4 text-sm font-semibold ${
              view === 'list' ? 'bg-white text-emerald-900 shadow-sm' : 'text-navy-700'
            }`}
          >
            {t('My Prescriptions')} ({history.data?.rx.length ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'upload'}
            onClick={() => switchView('upload')}
            className={`min-h-[44px] rounded-lg px-4 text-sm font-semibold ${
              view === 'upload' ? 'bg-white text-emerald-900 shadow-sm' : 'text-navy-700'
            }`}
          >
            {t('Upload Prescription')}
          </button>
        </div>
        <Pill tone="green">Private bucket · Owner-only RLS</Pill>
      </div>

      {error && (
        <div className="mb-4">
          <ErrorBox message={error} />
        </div>
      )}

      {savedRxId && (
        <div className="mb-4">
          <Notice>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Prescription saved securely to your private history.</span>
              <div className="flex flex-wrap gap-2">
                <Link className={btn.primary} to={`/app/script/${savedRxId}`}>
                  View {t('Prescription Details')}
                </Link>
                <button type="button" className={btn.secondary} onClick={() => switchView('list')}>
                  Go to {t('My Prescriptions')}
                </button>
              </div>
            </div>
          </Notice>
        </div>
      )}

      {view === 'upload' ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="h-fit">
            <h2 className="mb-3 font-display text-xl font-semibold">1. Upload file & OCR draft (optional)</h2>
            <div className="grid gap-4">
              <Field
                label="Prescription image or PDF"
                hint="Accepted: JPG, PNG, WebP, PDF (max 10 MB, verified by file header). Stored in your private folder only."
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className={inputCls}
                  onChange={(e) => {
                    void pick(e.target.files?.[0]);
                  }}
                />
              </Field>
              {file && (
                <p className="text-xs font-medium text-emerald-900">
                  Selected: {file.name} ({Math.max(1, Math.round(file.size / 1024))} KB)
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <select
                  className={`${inputCls} w-auto`}
                  value={lang}
                  onChange={(e) => setLang(e.target.value as OcrLang)}
                  aria-label="OCR language"
                >
                  <option value="eng+ben">English + বাংলা</option>
                  <option value="eng">English only</option>
                  <option value="ben">বাংলা only</option>
                </select>
                <button type="button" className={btn.secondary} disabled={!file || !!busy} onClick={() => void read()}>
                  <Icon name="scan" />
                  Read text (OCR)
                </button>
              </div>

              {busy && (
                <p role="status" className="text-sm text-navy-500">
                  {busy}
                </p>
              )}

              <Field label="Extracted OCR draft (editable)">
                <textarea
                  rows={6}
                  className={`${inputCls} font-mono`}
                  value={ocr}
                  onChange={(e) => setOcr(e.target.value)}
                  placeholder="OCR text appears here so you can inspect and correct misread doctor names, dates, or handwriting."
                />
              </Field>
              {ocr.trim() && (
                <button
                  type="button"
                  className={btn.secondary}
                  onClick={() => applyDraftFromOcr(ocr)}
                >
                  Extract doctor, date & medicines from draft
                </button>
              )}

              <Notice tone="warn">
                OCR can misread doctor handwriting, strengths, or frequency notation. Review every item carefully before confirming.
              </Notice>
            </div>
          </Card>

          <Card className="h-fit">
            <h2 className="mb-3 font-display text-xl font-semibold">2. Confirm prescription details</h2>
            <div className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Doctor">
                  <input
                    className={inputCls}
                    value={form.doctor}
                    onChange={(e) => setForm({ ...form, doctor: e.target.value })}
                    placeholder="e.g. Dr. A. Rahman"
                  />
                </Field>
                <Field label="Prescription date">
                  <input
                    type="date"
                    className={inputCls}
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                  />
                </Field>
              </div>

              <Field label="Medicines & doctor-written instructions">
                <div className="grid gap-2">
                  <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <input
                      className={inputCls}
                      value={itemText}
                      onChange={(e) => setItemText(e.target.value)}
                      placeholder="Medicine name & strength"
                      aria-label="Medicine name & strength"
                    />
                    <input
                      className={inputCls}
                      value={itemNote}
                      onChange={(e) => setItemNote(e.target.value)}
                      placeholder="Instructions (e.g. 1+0+1 after meal)"
                      aria-label="Prescription instructions"
                    />
                    <button
                      type="button"
                      className={btn.secondary}
                      aria-label="Add item"
                      onClick={() => {
                        addItem(itemText, null, itemNote);
                        setItemText('');
                        setItemNote('');
                      }}
                    >
                      <Icon name="plus" />
                    </button>
                  </div>
                  <MedicinePicker
                    placeholder="…or pick from verified/source-listed catalogue"
                    onSelect={(m: Medicine) => addItem(medicineLabel(m), m.id, itemNote)}
                  />
                </div>
              </Field>

              {items.length > 0 && (
                <ul className="grid gap-2">
                  {items.map((i, k) => (
                    <li
                      key={k}
                      className="grid gap-2 rounded-xl border border-mint-200 bg-mint-50 p-3 sm:grid-cols-[1fr_1fr_auto]"
                    >
                      <input
                        className={inputCls}
                        value={i.medicine_text}
                        onChange={(e) =>
                          setItems(items.map((x, j) => (j === k ? { ...x, medicine_text: e.target.value } : x)))
                        }
                        aria-label={`Item ${k + 1} medicine`}
                      />
                      <input
                        className={inputCls}
                        value={i.note}
                        onChange={(e) =>
                          setItems(items.map((x, j) => (j === k ? { ...x, note: e.target.value } : x)))
                        }
                        placeholder="Instructions"
                        aria-label={`Item ${k + 1} instructions`}
                      />
                      <button
                        type="button"
                        className={btn.danger}
                        aria-label={`Remove item ${k + 1}`}
                        onClick={() => setItems(items.filter((_, j) => j !== k))}
                      >
                        <Icon name="x" className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <Field label="Notes">
                <textarea
                  className={inputCls}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Optional diagnosis/visit note written on your prescription"
                />
              </Field>

              <label className="flex min-h-[44px] items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-emerald-700"
                />
                <span>
                  I confirm that I verified the extracted/entered medicine names, strengths, and instructions against my physical prescription.
                </span>
              </label>

              <button type="button" className={btn.primary} disabled={!!busy || !confirmed} onClick={() => void save()}>
                Save to private history
              </button>
            </div>
          </Card>
        </div>
      ) : (
        <div className="grid gap-4">
          <Card>
            <div className="grid gap-3 md:grid-cols-[1fr_170px_170px_auto]">
              <Field label="Search prescriptions">
                <input
                  className={inputCls}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Doctor, medicine name, instruction, or note…"
                />
              </Field>
              <Field label="From date">
                <input
                  type="date"
                  className={inputCls}
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </Field>
              <Field label="To date">
                <input
                  type="date"
                  className={inputCls}
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </Field>
              {(search || dateFrom || dateTo) && (
                <div className="flex items-end">
                  <button
                    type="button"
                    className={btn.secondary}
                    onClick={() => {
                      setSearch('');
                      setDateFrom('');
                      setDateTo('');
                    }}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
          </Card>

          {history.loading ? (
            <Spinner />
          ) : history.error ? (
            <ErrorBox message={history.error} onRetry={history.reload} />
          ) : filteredRx.length === 0 ? (
            <EmptyState
              title={(history.data?.rx.length ?? 0) === 0 ? 'No prescriptions saved yet' : 'No matching prescriptions'}
              text={
                (history.data?.rx.length ?? 0) === 0
                  ? 'Upload a prescription photo or PDF, or enter details manually. All files stay private to your account.'
                  : 'Try clearing the doctor/medicine search or expanding your date range.'
              }
              action={
                <button type="button" className={btn.primary} onClick={() => switchView('upload')}>
                  {t('Upload Prescription')}
                </button>
              }
            />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {filteredRx.map((r) => {
                const rxItems = history.data!.items.filter((i) => i.prescription_id === r.id);
                return (
                  <li key={r.id}>
                    <Card className="flex h-full flex-col justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h2 className="font-display text-lg font-semibold text-navy-900">
                              {r.doctor_name || 'Doctor not specified'}
                            </h2>
                            <p className="text-xs text-navy-500">
                              Date: {r.prescribed_on || new Date(r.created_at).toLocaleDateString()}
                            </p>
                          </div>
                          {r.file_path ? <Pill tone="mint">Private file attached</Pill> : <Pill>Manual entry</Pill>}
                        </div>

                        {rxItems.length > 0 && (
                          <ul className="mt-2.5 grid gap-1 text-sm">
                            {rxItems.map((it) => (
                              <li key={it.id} className="break-words text-navy-800">
                                • <strong>{it.medicine_text}</strong>
                                {it.note ? <span className="text-navy-500"> — {it.note}</span> : null}
                              </li>
                            ))}
                          </ul>
                        )}
                        {r.notes && <p className="mt-2 break-words text-xs text-navy-500">{r.notes}</p>}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 border-t border-mint-100 pt-3">
                        <Link className={btn.primary} to={`/app/script/${r.id}`}>
                          Details
                        </Link>
                        {r.file_path && (
                          <>
                            <button type="button" className={btn.secondary} onClick={() => void openSigned(r.file_path!)}>
                              Open
                            </button>
                            <button
                              type="button"
                              className={btn.secondary}
                              onClick={() => void downloadSigned(r.file_path!)}
                            >
                              Download
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className={btn.danger}
                          aria-label="Delete prescription"
                          onClick={() => void del(r)}
                        >
                          <Icon name="trash" className="h-4 w-4" />
                        </button>
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </>
  );
}
