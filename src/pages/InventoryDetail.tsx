import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db } from '@/lib/db';
import { useAuth } from '@/lib/auth';
import { useLang } from '@/lib/i18n';
import {
  DEFAULT_EXPIRY_TIMEZONE,
  expiryStatusInTimeZone,
  isValidCalendarDate,
  type InventoryItem,
} from '@/lib/expiry';
import { loadNotificationPrefs } from '@/lib/notifications';
import { isValidUserStoragePath } from '@/lib/prescription';
import { removeCabinetPhoto, signedCabinetPhotoUrl } from '@/lib/storage';
import { medicineLabel, type Medicine } from '@/lib/medicines';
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

export default function InventoryDetail() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const { t } = useLang();
  const nav = useNavigate();

  const prefs = loadNotificationPrefs(user?.id);
  const timeZone = prefs.timeZone || DEFAULT_EXPIRY_TIMEZONE;
  const thresholdDays = prefs.expiryThresholdDays || 30;

  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    batch_no: '',
    expiry_date: '',
    quantity: 0,
    unit: 'pcs',
    storage_location: '',
    purchase_date: '',
    notes: '',
  });
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const d = useAsync(async () => {
    if (!user || !id) return null;
    const item = await db.get<InventoryItem>('medicine_inventory', id);
    if (!item) return null;
    const um = await db.get<{ id: string; medicine_id: string | null; custom_name: string | null }>(
      'user_medicines',
      item.user_medicine_id,
    );
    const med = um?.medicine_id ? await db.get<Medicine>('medicines', um.medicine_id) : null;
    setForm({
      batch_no: item.batch_no ?? '',
      expiry_date: item.expiry_date,
      quantity: item.quantity,
      unit: item.unit,
      storage_location: item.storage_location ?? '',
      purchase_date: item.purchase_date ?? '',
      notes: item.notes ?? '',
    });
    return { item, um, med };
  }, [user?.id, id]);

  if (!user) {
    return (
      <>
        <PageHeader icon="box" title={t('Medicine Inventory Details')} subtitle="Private home cabinet record." />
        <SignInPrompt />
      </>
    );
  }
  if (d.loading) return <Spinner />;
  if (d.error) return <ErrorBox message={d.error} onRetry={d.reload} />;
  if (!d.data) {
    return (
      <EmptyState
        title="Cabinet item not found"
        text="It may have been deleted or belongs to another account."
        action={
          <Link className={btn.primary} to="/app/expiry">
            Back to {t('My Medicine Cabinet')}
          </Link>
        }
      />
    );
  }

  const { item, um, med } = d.data;
  const title =
    [item.brand_name, item.strength].filter(Boolean).join(' · ') ||
    (med ? medicineLabel(med) : um?.custom_name || 'Medicine');
  const status = expiryStatusInTimeZone(item.expiry_date, new Date(), thresholdDays, timeZone);

  const loadPhoto = async () => {
    setErr('');
    if (!item.image_path || !isValidUserStoragePath(item.image_path, user.id)) {
      return setErr('Unauthorized storage path.');
    }
    try {
      setPhotoUrl(await signedCabinetPhotoUrl(item.image_path));
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    if (!isValidCalendarDate(form.expiry_date)) return setErr('Enter a valid expiry calendar date (YYYY-MM-DD).');
    if (form.purchase_date && !isValidCalendarDate(form.purchase_date)) {
      return setErr('Purchase date must be a valid calendar date.');
    }
    if (!Number.isInteger(form.quantity) || form.quantity < 0) {
      return setErr('Quantity must be a whole number (0 or more).');
    }
    try {
      await db.update('medicine_inventory', item.id, {
        batch_no: form.batch_no.trim() || null,
        expiry_date: form.expiry_date.trim(),
        quantity: form.quantity,
        unit: form.unit.trim() || 'pcs',
        storage_location: form.storage_location.trim() || null,
        purchase_date: form.purchase_date.trim() || null,
        notes: form.notes.trim() || null,
      });
      setEditing(false);
      setMsg('Inventory record updated.');
      d.reload();
    } catch (er) {
      setErr((er as Error).message);
    }
  };

  const toggleArchive = async () => {
    const next = !item.archived;
    await db.update('medicine_inventory', item.id, {
      archived: next,
      archived_at: next ? new Date().toISOString() : null,
    });
    d.reload();
  };

  const handleDelete = async () => {
    if (!confirm('Permanently delete this cabinet entry and its private photo?')) return;
    if (item.image_path && isValidUserStoragePath(item.image_path, user.id)) {
      await removeCabinetPhoto(item.image_path);
    }
    await db.remove('medicine_inventory', item.id);
    nav('/app/expiry');
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link className={btn.secondary} to="/app/expiry">
          ← {t('My Medicine Cabinet')}
        </Link>
        <div className="flex flex-wrap gap-2">
          <Pill tone="green">Private cabinet record</Pill>
          {item.archived && <Pill tone="navy">{t('Archived')}</Pill>}
        </div>
      </div>

      <PageHeader
        icon="box"
        title={title}
        subtitle={item.generic_name || med?.generic_name || t('Medicine Inventory Details')}
      />

      {status.state === 'expired' && (
        <div className="mb-4">
          <Notice tone="warn">
            <strong>Expired medicine ({-status.days} days ago).</strong> Do not consume expired medicine; consult a pharmacist on safe disposal.
          </Notice>
        </div>
      )}

      {err && (
        <div className="mb-4">
          <ErrorBox message={err} />
        </div>
      )}
      {msg && (
        <div className="mb-4">
          <Notice>{msg}</Notice>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_330px]">
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold">{t('Medicine Inventory Details')}</h2>
            <Pill tone={status.state === 'expired' ? 'red' : status.state === 'expiring' ? 'amber' : 'green'}>
              {status.state === 'expired'
                ? `${t('Expired')} ${-status.days}d ago`
                : status.state === 'expiring'
                  ? `${t('Expiring soon')} · ${status.days}d`
                  : `${t('Valid')} · ${status.days}d`}
            </Pill>
          </div>

          {!editing ? (
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase text-navy-500">Expiry date</dt>
                <dd className="font-medium text-navy-900">{item.expiry_date}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-navy-500">{t('Batch number')}</dt>
                <dd className="font-medium text-navy-900">{item.batch_no || 'Not recorded'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-navy-500">Quantity</dt>
                <dd className="font-medium text-navy-900">
                  {item.quantity} {item.unit}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-navy-500">{t('Storage location')}</dt>
                <dd className="font-medium text-navy-900">{item.storage_location || 'Not recorded'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-navy-500">{t('Purchase date')}</dt>
                <dd className="font-medium text-navy-900">{item.purchase_date || 'Not recorded'}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-navy-500">Dosage form</dt>
                <dd className="font-medium text-navy-900">{item.dosage_form || med?.dosage_form || 'Not recorded'}</dd>
              </div>
              {item.notes && (
                <div className="sm:col-span-2">
                  <dt className="text-xs font-semibold uppercase text-navy-500">Notes</dt>
                  <dd className="whitespace-pre-line break-words text-navy-700">{item.notes}</dd>
                </div>
              )}
            </dl>
          ) : (
            <form noValidate className="grid gap-4" onSubmit={(e) => void saveEdit(e)}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('Batch number')}>
                  <input
                    className={inputCls}
                    value={form.batch_no}
                    onChange={(e) => setForm({ ...form, batch_no: e.target.value })}
                  />
                </Field>
                <Field label="Expiry date">
                  <input
                    type="date"
                    required
                    className={inputCls}
                    value={form.expiry_date}
                    onChange={(e) => setForm({ ...form, expiry_date: e.target.value })}
                  />
                </Field>
                <Field label="Quantity">
                  <input
                    type="number"
                    min={0}
                    step={1}
                    className={inputCls}
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                  />
                </Field>
                <Field label="Unit">
                  <input
                    className={inputCls}
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  />
                </Field>
                <Field label={t('Storage location')}>
                  <input
                    className={inputCls}
                    value={form.storage_location}
                    onChange={(e) => setForm({ ...form, storage_location: e.target.value })}
                  />
                </Field>
                <Field label={t('Purchase date')}>
                  <input
                    type="date"
                    className={inputCls}
                    value={form.purchase_date}
                    onChange={(e) => setForm({ ...form, purchase_date: e.target.value })}
                  />
                </Field>
              </div>
              <Field label="Notes">
                <textarea
                  className={inputCls}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                />
              </Field>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={btn.primary}>
                  {t('Save')}
                </button>
                <button type="button" className={btn.secondary} onClick={() => setEditing(false)}>
                  {t('Cancel')}
                </button>
              </div>
            </form>
          )}
        </Card>

        <div className="grid h-fit gap-4">
          <Card className="grid gap-2.5">
            <h2 className="font-display text-lg font-semibold">Actions</h2>
            {!editing && (
              <button type="button" className={btn.primary} onClick={() => setEditing(true)}>
                Edit batch, expiry or quantity
              </button>
            )}
            {med && (
              <Link className={btn.secondary} to={`/app/guide/${med.id}`}>
                Open in MediGuide
              </Link>
            )}
            {item.image_path && (
              <button type="button" className={btn.secondary} onClick={() => void loadPhoto()}>
                View package photo (signed URL)
              </button>
            )}
            <button type="button" className={btn.secondary} onClick={() => void toggleArchive()}>
              {item.archived ? 'Restore from archive' : 'Archive entry'}
            </button>
            <button type="button" className={btn.danger} onClick={() => void handleDelete()}>
              <Icon name="trash" className="h-4 w-4" />
              {t('Delete')}
            </button>
          </Card>

          {photoUrl && (
            <Card>
              <p className="mb-2 text-xs font-semibold text-navy-600">Private package photo (120s signed link)</p>
              <img
                src={photoUrl}
                alt={`${title} package`}
                className="max-h-64 w-full rounded-xl border border-mint-200 bg-mint-50 object-contain"
              />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
