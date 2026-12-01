import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '@/lib/db';
import { useAuth } from '@/lib/auth';
import { validateFile } from '@/lib/files';
import { runOcr } from '@/lib/ocr';
import { isValidUserStoragePath } from '@/lib/prescription';
import { removeCabinetPhoto, uploadCabinetPhoto } from '@/lib/storage';
import {
  DEFAULT_EXPIRY_TIMEZONE,
  EXPIRY_THRESHOLDS,
  extractExpiryAndBatch,
  filterAndSortInventory,
  groupInventoryByMonth,
  isValidCalendarDate,
  type InventoryItem,
} from '@/lib/expiry';
import { ymdInTimeZone } from '@/lib/schedule';
import {
  dispatchExpiryAlertsOnce,
  getNotificationSupport,
  loadNotificationPrefs,
  requestNotificationPermission,
  saveNotificationPrefs,
  type NotificationPrefs,
} from '@/lib/notifications';
import { ensureUserMedicine, medicineLabel, type Medicine } from '@/lib/medicines';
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
import { useLang } from '@/lib/i18n';

interface UM {
  id: string;
  medicine_id: string | null;
  custom_name: string | null;
}

type ExpiryTab = 'cabinet' | 'expiring' | 'expired' | 'calendar' | 'add';

export default function MediExpiry({ initialTab = 'cabinet' }: { initialTab?: ExpiryTab }) {
  const { user } = useAuth();
  const { t } = useLang();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();

  const tabParam = (params.get('tab') ?? '') as ExpiryTab;
  const activeTab: ExpiryTab =
    initialTab === 'add'
      ? 'add'
      : ['cabinet', 'expiring', 'expired', 'calendar', 'add'].includes(tabParam)
        ? tabParam
        : initialTab;

  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs(user?.id));
  const [support, setSupport] = useState(() => getNotificationSupport());
  const timeZone = prefs.timeZone || DEFAULT_EXPIRY_TIMEZONE;
  const thresholdDays = prefs.expiryThresholdDays || 30;

  useEffect(() => {
    setPrefs(loadNotificationPrefs(user?.id));
  }, [user?.id]);

  // Filter / sort state
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'valid' | 'expiring' | 'expired'>('all');
  const [sortBy, setSortBy] = useState<'nearest' | 'latest' | 'name'>('nearest');
  const [showArchived, setShowArchived] = useState(false);

  // Add Medicine state
  const [error, setError] = useState('');
  const [savedId, setSavedId] = useState<string | null>(null);
  const [pickedMed, setPickedMed] = useState<Medicine | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [ocrBusy, setOcrBusy] = useState<string | null>(null);
  const [ocrMsg, setOcrMsg] = useState('');
  const [ocrDraftUsed, setOcrDraftUsed] = useState(false);
  const [ocrConfirmed, setOcrConfirmed] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);

  const [f, setF] = useState({
    brand: '',
    generic: '',
    strength: '',
    dosageForm: '',
    batch: '',
    expiry: '',
    qty: 1,
    unit: 'pcs',
    location: '',
    purchaseDate: '',
    notes: '',
  });

  // Prefill from MediLens (?medicine=<id>)
  const medParam = params.get('medicine');
  useEffect(() => {
    if (!medParam) return;
    let active = true;
    db.get<Medicine>('medicines', medParam)
      .then((m) => {
        if (!active || !m) return;
        setPickedMed(m);
        setF((cur) => ({
          ...cur,
          brand: m.brand_name,
          generic: m.generic_name,
          strength: m.strength,
          dosageForm: m.dosage_form ?? '',
        }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [medParam]);

  const data = useAsync(async () => {
    if (!user) return { inv: [] as InventoryItem[], umMap: new Map<string, UM>(), medMap: new Map<string, Medicine>() };
    const [inv, ums] = await Promise.all([
      db.list<InventoryItem>('medicine_inventory', { order: ['expiry_date'] }),
      db.list<UM>('user_medicines'),
    ]);
    const medIds = [...new Set(ums.map((u) => u.medicine_id).filter(Boolean) as string[])];
    const meds = medIds.length ? await db.list<Medicine>('medicines', { in: { id: medIds } }) : [];
    return {
      inv,
      umMap: new Map(ums.map((u) => [u.id, u])),
      medMap: new Map(meds.map((m) => [m.id, m])),
    };
  }, [user?.id]);

  const nameResolver = (item: InventoryItem) => {
    if (item.brand_name?.trim()) {
      return [item.brand_name.trim(), item.strength?.trim()].filter(Boolean).join(' · ');
    }
    const um = data.data?.umMap.get(item.user_medicine_id);
    if (um?.medicine_id) {
      const m = data.data?.medMap.get(um.medicine_id);
      if (m) return medicineLabel(m);
    }
    return um?.custom_name || 'Medicine';
  };

  const now = useMemo(() => new Date(), []);
  const todayYmd = ymdInTimeZone(now, timeZone);

  const activeAll = useMemo(
    () =>
      filterAndSortInventory(data.data?.inv ?? [], nameResolver, {
        now,
        thresholdDays,
        timeZone,
        includeArchived: false,
        sort: 'nearest',
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.data, now, thresholdDays, timeZone],
  );

  const nExpired = activeAll.filter((a) => a.state === 'expired').length;
  const nSoon = activeAll.filter((a) => a.state === 'expiring').length;
  const nValid = activeAll.filter((a) => a.state === 'valid').length;

  useEffect(() => {
    if (!user) return;
    void dispatchExpiryAlertsOnce(user.id, todayYmd, nExpired, nSoon, thresholdDays, prefs);
  }, [user, todayYmd, nExpired, nSoon, thresholdDays, prefs]);

  const visibleList = useMemo(() => {
    const tabStatus =
      activeTab === 'expiring'
        ? 'expiring'
        : activeTab === 'expired'
          ? 'expired'
          : statusFilter;
    return filterAndSortInventory(data.data?.inv ?? [], nameResolver, {
      now,
      thresholdDays,
      timeZone,
      query,
      status: tabStatus,
      includeArchived: activeTab === 'cabinet' ? showArchived : false,
      sort: sortBy,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.data, activeTab, statusFilter, query, showArchived, sortBy, now, thresholdDays, timeZone]);

  const calendarGroups = useMemo(() => groupInventoryByMonth(activeAll), [activeAll]);

  if (!user) {
    return (
      <>
        <PageHeader icon="box" title="MediExpiry" subtitle="Your personal home medicine cabinet & expiry manager." />
        <SignInPrompt />
      </>
    );
  }

  const updatePrefs = (patch: Partial<NotificationPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveNotificationPrefs(user.id, next);
  };

  const switchTab = (next: ExpiryTab) => {
    setError('');
    if (next === 'add') {
      nav(medParam ? `/app/expiry/add?medicine=${medParam}` : '/app/expiry/add');
      return;
    }
    if (initialTab === 'add') {
      nav(next === 'cabinet' ? '/app/expiry' : `/app/expiry?tab=${next}`);
      return;
    }
    const p = new URLSearchParams(params);
    if (next === 'cabinet') p.delete('tab');
    else p.set('tab', next);
    setParams(p, { replace: true });
  };

  const pickPhoto = async (file?: File) => {
    if (!file) return;
    setError('');
    setOcrMsg('');
    const bad = await validateFile(file, false);
    if (bad) {
      setPhotoFile(null);
      if (photoRef.current) photoRef.current.value = '';
      setError(bad);
      return;
    }
    setPhotoFile(file);
    setOcrDraftUsed(false);
    setOcrConfirmed(false);
  };

  const readExpiryOcr = async () => {
    if (!photoFile) return;
    setError('');
    setOcrMsg('');
    setOcrBusy('Reading package expiry & batch…');
    try {
      const res = await runOcr(photoFile, 'eng', (pct, lbl) => setOcrBusy(`${lbl} ${pct}%`));
      const extracted = extractExpiryAndBatch(res.text);
      if (!extracted.expiryDate && !extracted.batchNo) {
        setOcrMsg('Could not detect a clear expiry date or batch number from the photo. Enter the printed expiry date manually below.');
      } else {
        setF((cur) => ({
          ...cur,
          batch: extracted.batchNo ?? cur.batch,
          expiry: extracted.expiryDate ?? cur.expiry,
        }));
        setOcrDraftUsed(true);
        setOcrConfirmed(false);
        setOcrMsg(
          extracted.expiryDate
            ? `Extracted candidate${extracted.monthOnly ? ' (month-end inferred from MM/YYYY — verify exact day)' : ''}: ${extracted.expiryDate}${extracted.batchNo ? ` · Batch ${extracted.batchNo}` : ''}. Confirm below against the physical pack.`
            : `Extracted batch "${extracted.batchNo}", but expiry date was unreadable — enter the expiry date manually.`,
        );
      }
    } catch (e) {
      setError(`OCR failed: ${(e as Error).message}`);
    } finally {
      setOcrBusy(null);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSavedId(null);

    const brand = f.brand.trim() || (pickedMed ? pickedMed.brand_name : '');
    if (!pickedMed && !brand) return setError('Select a medicine from the catalogue or enter a brand name.');
    if (!f.expiry.trim() || !isValidCalendarDate(f.expiry)) {
      return setError('Enter a valid expiry calendar date (YYYY-MM-DD).');
    }
    if (f.purchaseDate && !isValidCalendarDate(f.purchaseDate)) {
      return setError('Purchase date must be a valid calendar date (YYYY-MM-DD).');
    }
    if (!Number.isInteger(f.qty) || f.qty < 0) {
      return setError('Quantity must be a whole number (0 or more).');
    }
    if (ocrDraftUsed && !ocrConfirmed) {
      return setError('Confirm the OCR-extracted expiry date and batch number against your physical package before saving.');
    }

    try {
      const imagePath = photoFile ? await uploadCabinetPhoto(photoFile, user.id) : null;
      const um = await ensureUserMedicine({
        medicine_id: pickedMed?.id ?? null,
        custom_name: pickedMed ? undefined : [brand, f.strength.trim()].filter(Boolean).join(' '),
      });

      const [inserted] = await db.insert<InventoryItem>('medicine_inventory', {
        user_medicine_id: um,
        brand_name: brand || pickedMed?.brand_name || null,
        generic_name: (f.generic.trim() || pickedMed?.generic_name || '').trim() || null,
        strength: (f.strength.trim() || pickedMed?.strength || '').trim() || null,
        dosage_form: (f.dosageForm.trim() || pickedMed?.dosage_form || '').trim() || null,
        batch_no: f.batch.trim() || null,
        expiry_date: f.expiry.trim(),
        quantity: f.qty,
        unit: f.unit.trim() || 'pcs',
        storage_location: f.location.trim() || null,
        purchase_date: f.purchaseDate.trim() || null,
        notes: f.notes.trim() || null,
        image_path: imagePath,
        archived: false,
      });

      setSavedId(inserted.id);
      setPickedMed(null);
      setPhotoFile(null);
      setOcrDraftUsed(false);
      setOcrConfirmed(false);
      setOcrMsg('');
      if (photoRef.current) photoRef.current.value = '';
      setF({
        brand: '',
        generic: '',
        strength: '',
        dosageForm: '',
        batch: '',
        expiry: '',
        qty: 1,
        unit: 'pcs',
        location: '',
        purchaseDate: '',
        notes: '',
      });
      if (medParam) {
        nav('/app/expiry', { replace: true });
      }
      data.reload();
    } catch (er) {
      setError((er as Error).message);
    }
  };

  const setQty = async (i: InventoryItem, q: number) => {
    if (q < 0) return;
    try {
      await db.update('medicine_inventory', i.id, { quantity: q });
      data.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const toggleArchive = async (i: InventoryItem) => {
    try {
      const next = !i.archived;
      await db.update('medicine_inventory', i.id, {
        archived: next,
        archived_at: next ? new Date().toISOString() : null,
      });
      data.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const deleteItem = async (i: InventoryItem) => {
    if (!confirm('Permanently delete this cabinet medicine record?')) return;
    setError('');
    try {
      if (i.image_path) {
        if (!isValidUserStoragePath(i.image_path, user.id)) {
          throw new Error('Blocked deletion outside your private folder.');
        }
        await removeCabinetPhoto(i.image_path);
      }
      await db.remove('medicine_inventory', i.id);
      data.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const askPermission = async () => {
    const nextPerm = await requestNotificationPermission();
    setSupport((s) => ({ ...s, permission: nextPerm }));
  };

  const renderItemCard = ({ item, displayName, state, days }: (typeof activeAll)[number]) => (
    <li key={item.id}>
      <Card
        className={
          item.archived
            ? 'border-mint-200 bg-mint-50/50 opacity-85'
            : state === 'expired'
              ? 'border-red-300 bg-red-50'
              : state === 'expiring'
                ? 'border-amber-300 bg-amber-50'
                : ''
        }
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="break-words font-semibold text-navy-900">{displayName}</p>
              {item.archived && <Pill tone="navy">{t('Archived')}</Pill>}
            </div>
            {item.generic_name && <p className="text-xs font-medium text-emerald-900">{item.generic_name}</p>}
            <p className="mt-0.5 text-sm text-navy-600">
              {item.batch_no ? `${t('Batch number')}: ${item.batch_no} · ` : ''}
              Expires {item.expiry_date}
              {item.storage_location ? ` · ${item.storage_location}` : ''}
            </p>
            {item.notes && <p className="mt-1 break-words text-xs text-navy-500">{item.notes}</p>}
          </div>
          <Pill tone={state === 'expired' ? 'red' : state === 'expiring' ? 'amber' : 'green'}>
            {state === 'expired'
              ? `${t('Expired')} ${-days}d ago`
              : state === 'expiring'
                ? `${t('Expiring soon')} · ${days}d`
                : `${t('Valid')} · ${days}d`}
          </Pill>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-mint-100 pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className={btn.secondary}
              aria-label="Decrease quantity"
              onClick={() => void setQty(item, item.quantity - 1)}
            >
              −
            </button>
            <span className="min-w-[4.5rem] text-center text-sm font-semibold">
              {item.quantity} {item.unit}
            </span>
            <button
              type="button"
              className={btn.secondary}
              aria-label="Increase quantity"
              onClick={() => void setQty(item, item.quantity + 1)}
            >
              +
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link className={btn.primary} to={`/app/expiry/${item.id}`}>
              Details
            </Link>
            <button type="button" className={btn.secondary} onClick={() => void toggleArchive(item)}>
              {item.archived ? 'Restore' : 'Archive'}
            </button>
            <button
              type="button"
              className={btn.danger}
              aria-label="Delete item"
              onClick={() => void deleteItem(item)}
            >
              <Icon name="trash" className="h-4 w-4" />
            </button>
          </div>
        </div>
      </Card>
    </li>
  );

  return (
    <>
      <PageHeader
        icon="box"
        title="MediExpiry"
        subtitle="Track your personal home medicine cabinet, batch numbers, quantities, and calendar expiry dates."
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="MediExpiry views" className="flex gap-1 overflow-x-auto rounded-xl bg-mint-100 p-1">
          {(
            [
              ['cabinet', `${t('My Medicine Cabinet')} (${activeAll.length})`],
              ['expiring', `${t('Expiring Soon')} (${nSoon})`],
              ['expired', `${t('Expired Medicines')} (${nExpired})`],
              ['calendar', t('Expiry Calendar')],
              ['add', t('Add Medicine')],
            ] as [ExpiryTab, string][]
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
        <Pill tone="mint">
          {t('Timezone')}: {timeZone}
        </Pill>
      </div>

      {(nExpired > 0 || nSoon > 0) && (
        <div className="mb-4 grid gap-2">
          {nExpired > 0 && (
            <Notice tone="warn">
              <strong>{nExpired} expired medicine{nExpired > 1 ? 's' : ''}.</strong> Do not use expired medicines; consult a pharmacist on safe disposal.
            </Notice>
          )}
          {nSoon > 0 && (
            <Notice>
              {nSoon} medicine{nSoon > 1 ? 's' : ''} expiring within {thresholdDays} days.
            </Notice>
          )}
        </div>
      )}

      {error && (
        <div className="mb-4">
          <ErrorBox message={error} />
        </div>
      )}

      {savedId && (
        <div className="mb-4">
          <Notice>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Saved medicine to your private cabinet.</span>
              <Link className={btn.primary} to={`/app/expiry/${savedId}`}>
                View {t('Medicine Inventory Details')}
              </Link>
            </div>
          </Notice>
        </div>
      )}

      {/* Configurable threshold + notification bar */}
      <Card className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Field label="Warning window">
              <select
                aria-label="Expiry warning threshold"
                className={`${inputCls} w-auto`}
                value={thresholdDays}
                onChange={(e) => updatePrefs({ expiryThresholdDays: Number(e.target.value) })}
              >
                {EXPIRY_THRESHOLDS.map((d) => (
                  <option key={d} value={d}>
                    {d} days before expiry
                  </option>
                ))}
              </select>
            </Field>
            <label className="flex min-h-[44px] items-center gap-2 pt-5 text-sm font-medium">
              <input
                type="checkbox"
                checked={prefs.expiryAlerts}
                onChange={(e) => updatePrefs({ expiryAlerts: e.target.checked })}
                className="h-4 w-4 accent-emerald-700"
              />
              Enable expiry alerts
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-navy-500">
            <Pill tone={support.permission === 'granted' ? 'green' : 'amber'}>
              Notifications: {support.permission}
            </Pill>
            {support.permission === 'default' && (
              <button type="button" className={btn.secondary} onClick={() => void askPermission()}>
                Enable browser alerts
              </button>
            )}
            <span>Active tab or installed PWA required for browser popups.</span>
          </div>
        </div>
      </Card>

      {activeTab === 'add' ? (
        <Card className="max-w-3xl">
          <h2 className="font-display text-xl font-semibold">{t('Add Medicine')} to personal cabinet</h2>
          <p className="mt-1 text-xs text-navy-500">
            Link a MedicineKhoj catalogue record (or MediLens match) or enter details manually. Calendar dates follow {timeZone}.
          </p>

          <form noValidate className="mt-4 grid gap-4" onSubmit={(e) => void add(e)}>
            <Field label="Medicine (catalogue search or MediLens match)">
              {pickedMed ? (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-mint-100 px-3 py-2 text-sm">
                  <span className="min-w-0 truncate font-semibold">
                    {medicineLabel(pickedMed)} ({pickedMed.generic_name})
                  </span>
                  <button
                    type="button"
                    className="min-h-[44px] min-w-[44px]"
                    aria-label="Clear selected medicine"
                    onClick={() => setPickedMed(null)}
                  >
                    <Icon name="x" className="mx-auto h-4 w-4" />
                  </button>
                </div>
              ) : (
                <MedicinePicker
                  onSelect={(m) => {
                    setPickedMed(m);
                    setF((cur) => ({
                      ...cur,
                      brand: m.brand_name,
                      generic: m.generic_name,
                      strength: m.strength,
                      dosageForm: m.dosage_form ?? '',
                    }));
                  }}
                />
              )}
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Brand name">
                <input
                  className={inputCls}
                  value={f.brand}
                  onChange={(e) => setF({ ...f, brand: e.target.value })}
                  placeholder="e.g. Napa"
                />
              </Field>
              <Field label="Generic name">
                <input
                  className={inputCls}
                  value={f.generic}
                  onChange={(e) => setF({ ...f, generic: e.target.value })}
                  placeholder="e.g. Paracetamol"
                />
              </Field>
              <Field label="Strength">
                <input
                  className={inputCls}
                  value={f.strength}
                  onChange={(e) => setF({ ...f, strength: e.target.value })}
                  placeholder="e.g. 500 mg"
                />
              </Field>
              <Field label="Dosage form">
                <input
                  className={inputCls}
                  value={f.dosageForm}
                  onChange={(e) => setF({ ...f, dosageForm: e.target.value })}
                  placeholder="e.g. Tablet"
                />
              </Field>
            </div>

            <div className="grid gap-3 rounded-xl border border-mint-200 bg-mint-50/60 p-3">
              <Field
                label="Package photo (optional — stored privately)"
                hint="Upload JPG, PNG, or WebP (max 10 MB) to attach a package photo or scan Batch & Expiry via OCR."
              >
                <input
                  ref={photoRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className={inputCls}
                  onChange={(e) => void pickPhoto(e.target.files?.[0])}
                />
              </Field>
              {photoFile && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className={btn.secondary}
                    disabled={!!ocrBusy}
                    onClick={() => void readExpiryOcr()}
                  >
                    <Icon name="scan" />
                    Read Expiry & Batch (OCR)
                  </button>
                  <span className="text-xs text-navy-600">{photoFile.name}</span>
                </div>
              )}
              {ocrBusy && (
                <p role="status" className="text-xs text-navy-500">
                  {ocrBusy}
                </p>
              )}
              {ocrMsg && <Notice tone="warn">{ocrMsg}</Notice>}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('Batch number')}>
                <input
                  className={inputCls}
                  value={f.batch}
                  onChange={(e) => setF({ ...f, batch: e.target.value })}
                  placeholder="e.g. BN-2409"
                />
              </Field>
              <Field label="Expiry date (YYYY-MM-DD)">
                <input
                  required
                  type="date"
                  className={inputCls}
                  value={f.expiry}
                  onChange={(e) => setF({ ...f, expiry: e.target.value })}
                />
              </Field>
              <Field label="Quantity">
                <input
                  type="number"
                  min={0}
                  step={1}
                  className={inputCls}
                  value={f.qty}
                  onChange={(e) => setF({ ...f, qty: Number(e.target.value) })}
                />
              </Field>
              <Field label="Unit">
                <input
                  className={inputCls}
                  value={f.unit}
                  onChange={(e) => setF({ ...f, unit: e.target.value })}
                  placeholder="pcs, strip, bottle"
                />
              </Field>
              <Field label={t('Storage location')}>
                <input
                  className={inputCls}
                  value={f.location}
                  onChange={(e) => setF({ ...f, location: e.target.value })}
                  placeholder="e.g. Bedroom cool cabinet"
                />
              </Field>
              <Field label={`${t('Purchase date')} (optional)`}>
                <input
                  type="date"
                  className={inputCls}
                  value={f.purchaseDate}
                  onChange={(e) => setF({ ...f, purchaseDate: e.target.value })}
                />
              </Field>
            </div>

            <Field label="Notes (optional)">
              <textarea
                className={inputCls}
                value={f.notes}
                onChange={(e) => setF({ ...f, notes: e.target.value })}
                placeholder="Keep away from heat/moisture, family member note, etc."
              />
            </Field>

            {ocrDraftUsed && (
              <label className="flex min-h-[44px] items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                <input
                  type="checkbox"
                  checked={ocrConfirmed}
                  onChange={(e) => setOcrConfirmed(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-emerald-700"
                />
                <span>
                  I confirm that I verified the OCR-extracted expiry date and batch number against the physical medicine package.
                </span>
              </label>
            )}

            <div className="flex flex-wrap gap-2">
              <button type="submit" className={btn.primary} disabled={!!ocrBusy || (ocrDraftUsed && !ocrConfirmed)}>
                Save to cabinet
              </button>
              <button type="button" className={btn.secondary} onClick={() => switchTab('cabinet')}>
                {t('Cancel')}
              </button>
            </div>
          </form>
        </Card>
      ) : activeTab === 'calendar' ? (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold">{t('Expiry Calendar')}</h2>
            <span className="text-xs text-navy-500">Grouped by expiry month ({timeZone})</span>
          </div>
          {data.loading ? (
            <Spinner />
          ) : calendarGroups.length === 0 ? (
            <EmptyState
              title="No active medicines in cabinet"
              text="Add medicines with expiry dates to see a chronological monthly expiry calendar."
              action={
                <button type="button" className={btn.primary} onClick={() => switchTab('add')}>
                  {t('Add Medicine')}
                </button>
              }
            />
          ) : (
            <div className="grid gap-4">
              {calendarGroups.map((g) => (
                <section key={g.month} className="rounded-xl border border-mint-200 p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-semibold text-navy-900">{g.month}</h3>
                    <Pill tone="mint">{g.entries.length} item{g.entries.length === 1 ? '' : 's'}</Pill>
                  </div>
                  <ul className="grid gap-2">
                    {g.entries.map((entry) => (
                      <li key={entry.item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-mint-50/70 px-3 py-2 text-sm">
                        <div className="min-w-0">
                          <Link className="font-semibold text-emerald-900 underline" to={`/app/expiry/${entry.item.id}`}>
                            {entry.displayName}
                          </Link>
                          <span className="ml-2 text-xs text-navy-600">
                            {entry.item.expiry_date} · {entry.item.quantity} {entry.item.unit}
                          </span>
                        </div>
                        <Pill tone={entry.state === 'expired' ? 'red' : entry.state === 'expiring' ? 'amber' : 'green'}>
                          {entry.state === 'expired' ? t('Expired') : entry.state === 'expiring' ? t('Expiring soon') : t('Valid')}
                        </Pill>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </Card>
      ) : (
        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Card>
              <p className="text-xs font-semibold uppercase text-navy-500">{t('Expired Medicines')}</p>
              <p className="mt-1 font-display text-2xl font-semibold text-red-700">{nExpired}</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold uppercase text-navy-500">{t('Expiring Soon')} (≤{thresholdDays}d)</p>
              <p className="mt-1 font-display text-2xl font-semibold text-amber-800">{nSoon}</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold uppercase text-navy-500">{t('Valid')}</p>
              <p className="mt-1 font-display text-2xl font-semibold text-emerald-800">{nValid}</p>
            </Card>
          </div>

          <Card>
            <div className="grid gap-3 md:grid-cols-[1fr_180px_180px_auto]">
              <Field label="Search cabinet">
                <input
                  className={inputCls}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Brand, generic, batch, location…"
                />
              </Field>
              {activeTab === 'cabinet' && (
                <Field label="Status">
                  <select
                    className={inputCls}
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                  >
                    <option value="all">All statuses</option>
                    <option value="valid">{t('Valid')}</option>
                    <option value="expiring">{t('Expiring soon')}</option>
                    <option value="expired">{t('Expired')}</option>
                  </select>
                </Field>
              )}
              <Field label="Sort">
                <select
                  className={inputCls}
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                >
                  <option value="nearest">Nearest expiry first</option>
                  <option value="latest">Latest expiry first</option>
                  <option value="name">Medicine name (A–Z)</option>
                </select>
              </Field>
              {activeTab === 'cabinet' && (
                <label className="flex min-h-[44px] items-center gap-2 pt-5 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={showArchived}
                    onChange={(e) => setShowArchived(e.target.checked)}
                    className="h-4 w-4 accent-emerald-700"
                  />
                  Show archived
                </label>
              )}
            </div>
          </Card>

          {data.loading ? (
            <Spinner />
          ) : data.error ? (
            <ErrorBox message={data.error} onRetry={data.reload} />
          ) : visibleList.length === 0 ? (
            <EmptyState
              title="No matching cabinet items"
              text={
                activeAll.length === 0
                  ? 'Add medicines manually, via MediLens package scan, or by photo OCR to track expiry dates.'
                  : 'Try adjusting your search or expiry filter.'
              }
              action={
                <button type="button" className={btn.primary} onClick={() => switchTab('add')}>
                  {t('Add Medicine')}
                </button>
              }
            />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">{visibleList.map(renderItemCard)}</ul>
          )}
        </div>
      )}
    </>
  );
}
