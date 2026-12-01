import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db } from '@/lib/db';
import { useAuth } from '@/lib/auth';
import { useLang } from '@/lib/i18n';
import { isValidUserStoragePath, type RxItemLike, type RxRecordLike } from '@/lib/prescription';
import { removeFile, signedDownloadUrl, signedUrl } from '@/lib/storage';
import {
  Card,
  EmptyState,
  ErrorBox,
  Icon,
  Notice,
  PageHeader,
  Pill,
  SignInPrompt,
  Spinner,
  btn,
  useAsync,
} from '@/components/ui';

export default function PrescriptionDetail() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const { t } = useLang();
  const nav = useNavigate();

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [showOcr, setShowOcr] = useState(false);
  const [actionErr, setActionErr] = useState('');

  const data = useAsync(async () => {
    if (!user || !id) return null;
    const rx = await db.get<RxRecordLike>('prescriptions', id);
    if (!rx) return null;
    const items = await db.list<RxItemLike>('prescription_items', { eq: { prescription_id: rx.id } });
    return { rx, items };
  }, [user?.id, id]);

  if (!user) {
    return (
      <>
        <PageHeader icon="file" title={t('Prescription Details')} subtitle="Private digital prescription." />
        <SignInPrompt />
      </>
    );
  }
  if (data.loading) return <Spinner />;
  if (data.error) return <ErrorBox message={data.error} onRetry={data.reload} />;
  if (!data.data) {
    return (
      <EmptyState
        title="Prescription not found"
        text="This prescription either does not exist or belongs to another account."
        action={
          <Link className={btn.primary} to="/app/script">
            Back to {t('My Prescriptions')}
          </Link>
        }
      />
    );
  }

  const { rx, items } = data.data;
  const isPdf = Boolean(rx.file_path?.toLowerCase().endsWith('.pdf'));

  const ensureOwnPath = () => {
    if (!rx.file_path || !isValidUserStoragePath(rx.file_path, user.id)) {
      throw new Error('Unauthorized storage path.');
    }
    return rx.file_path;
  };

  const handleOpen = async () => {
    setActionErr('');
    try {
      const url = await signedUrl(ensureOwnPath());
      if (isPdf) {
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        setPreviewUrl(url);
      }
    } catch (e) {
      setActionErr((e as Error).message);
    }
  };

  const handleDownload = async () => {
    setActionErr('');
    try {
      const url = await signedDownloadUrl(ensureOwnPath());
      const a = document.createElement('a');
      a.href = url;
      a.download = '';
      a.rel = 'noopener noreferrer';
      a.click();
    } catch (e) {
      setActionErr((e as Error).message);
    }
  };

  const handleDelete = async () => {
    if (!confirm('Permanently delete this prescription and its private file?')) return;
    setActionErr('');
    try {
      if (rx.file_path) {
        await removeFile(ensureOwnPath());
      }
      await db.remove('prescriptions', rx.id);
      nav('/app/script');
    } catch (e) {
      setActionErr((e as Error).message);
    }
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link className={btn.secondary} to="/app/script">
          ← {t('My Prescriptions')}
        </Link>
        <div className="flex flex-wrap gap-2">
          <Pill tone="green">Private · Signed access only</Pill>
        </div>
      </div>

      <PageHeader
        icon="file"
        title={rx.doctor_name || t('Prescription Details')}
        subtitle={`Prescribed on ${rx.prescribed_on || new Date(rx.created_at).toLocaleDateString()}`}
      />

      {actionErr && (
        <div className="mb-4">
          <ErrorBox message={actionErr} />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_330px]">
        <div className="grid min-w-0 gap-4">
          <Card>
            <h2 className="font-display text-xl font-semibold">Medicines on this prescription</h2>
            {items.length === 0 ? (
              <p className="mt-2 text-sm text-navy-500">No structured medicine items saved for this entry.</p>
            ) : (
              <ul className="mt-3 grid gap-2.5">
                {items.map((it) => {
                  const params = new URLSearchParams({
                    draftMed: it.medicine_text,
                    fromRx: rx.id,
                  });
                  if (it.note) params.set('draftNote', it.note);
                  if (it.medicine_id) params.set('draftMedId', it.medicine_id);
                  return (
                    <li
                      key={it.id}
                      className="flex flex-col gap-3 rounded-xl border border-mint-200 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="break-words font-semibold text-navy-900">{it.medicine_text}</p>
                        <p className="mt-0.5 break-words text-sm text-navy-600">
                          {it.note ? `Instructions: ${it.note}` : 'No dosage note recorded'}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-2">
                        {it.medicine_id && (
                          <Link className={btn.secondary} to={`/app/guide/${it.medicine_id}`}>
                            MediGuide
                          </Link>
                        )}
                        <Link className={btn.primary} to={`/app/reminders?${params.toString()}`}>
                          {t('Create reminder draft')}
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {rx.notes && (
              <div className="mt-4 border-t border-mint-100 pt-3">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-navy-500">Notes</h3>
                <p className="mt-1 whitespace-pre-line break-words text-sm text-navy-700">{rx.notes}</p>
              </div>
            )}
          </Card>

          {previewUrl && !isPdf && (
            <Card>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-semibold">Private file preview (120s signed link)</h2>
                <button type="button" className={btn.secondary} onClick={() => setPreviewUrl(null)}>
                  Close preview
                </button>
              </div>
              <img
                src={previewUrl}
                alt="Uploaded prescription document"
                className="max-h-[480px] w-full rounded-xl border border-mint-200 bg-mint-50 object-contain"
              />
            </Card>
          )}

          {rx.ocr_text && (
            <Card>
              <button
                type="button"
                className={`${btn.secondary} w-full justify-between`}
                aria-expanded={showOcr}
                onClick={() => setShowOcr((s) => !s)}
              >
                <span>Raw OCR draft text</span>
                <span>{showOcr ? 'Hide −' : 'Show +'}</span>
              </button>
              {showOcr && (
                <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-mint-50 p-3 font-mono text-xs text-navy-800">
                  {rx.ocr_text}
                </pre>
              )}
            </Card>
          )}
        </div>

        <div className="grid h-fit gap-4">
          <Card className="grid gap-3">
            <h2 className="font-display text-lg font-semibold">Document actions</h2>
            {rx.file_path ? (
              <>
                <button type="button" className={btn.primary} onClick={() => void handleOpen()}>
                  {isPdf ? 'Open PDF (signed URL)' : 'Preview image (signed URL)'}
                </button>
                <button type="button" className={btn.secondary} onClick={() => void handleDownload()}>
                  Download file
                </button>
              </>
            ) : (
              <p className="text-xs text-navy-500">No file uploaded — created from manual entry.</p>
            )}
            <button type="button" className={btn.danger} onClick={() => void handleDelete()}>
              <Icon name="trash" className="h-4 w-4" />
              Delete prescription
            </button>
          </Card>

          <Notice tone="warn">
            Always verify instructions directly against the paper prescription. MedicineKhoj never generates or modifies prescriptions.
          </Notice>
        </div>
      </div>
    </>
  );
}
