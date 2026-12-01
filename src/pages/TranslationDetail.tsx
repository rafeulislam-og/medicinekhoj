import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { db } from '@/lib/db';
import { useAuth } from '@/lib/auth';
import { useLang } from '@/lib/i18n';
import { detectMedicalTerms } from '@/lib/leaflet';
import { isValidUserStoragePath } from '@/lib/prescription';
import { removeLeafletDocument, signedLeafletDocumentUrl, signedLeafletDownloadUrl } from '@/lib/storage';
import type { TranslationRecord } from './MediTranslate';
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

export default function TranslationDetail() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const { t } = useLang();
  const nav = useNavigate();

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');

  const d = useAsync(async () => {
    if (!user || !id) return null;
    return db.get<TranslationRecord>('medicine_translations', id);
  }, [user?.id, id]);

  if (!user) {
    return (
      <>
        <PageHeader icon="lang" title={t('Document Details')} subtitle="Private translated medicine leaflet." />
        <SignInPrompt />
      </>
    );
  }
  if (d.loading) return <Spinner />;
  if (d.error) return <ErrorBox message={d.error} onRetry={d.reload} />;
  if (!d.data) {
    return (
      <EmptyState
        title="Translation record not found"
        text="It may have been deleted or belongs to another account."
        action={
          <Link className={btn.primary} to="/app/translate?tab=history">
            Back to {t('Translation History')}
          </Link>
        }
      />
    );
  }

  const doc = d.data;
  const isPdf = doc.document_mime === 'application/pdf' || doc.document_path?.toLowerCase().endsWith('.pdf');
  const glossary = detectMedicalTerms(doc.source_text);

  const ensureOwnPath = () => {
    if (!doc.document_path || !isValidUserStoragePath(doc.document_path, user.id)) {
      throw new Error('Unauthorized storage path.');
    }
    return doc.document_path;
  };

  const openDoc = async () => {
    setErr('');
    try {
      const url = await signedLeafletDocumentUrl(ensureOwnPath());
      if (isPdf) window.open(url, '_blank', 'noopener,noreferrer');
      else setPreviewUrl(url);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const downloadDoc = async () => {
    setErr('');
    try {
      const url = await signedLeafletDownloadUrl(ensureOwnPath());
      const a = document.createElement('a');
      a.href = url;
      a.download = '';
      a.click();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const updateStatus = async (status: string) => {
    setErr('');
    setMsg('');
    try {
      await db.update('medicine_translations', doc.id, { review_status: status });
      setMsg(`Updated review status to ${status}.`);
      d.reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const handleDelete = async () => {
    if (!confirm('Delete this translation and its private leaflet document?')) return;
    if (doc.document_path && isValidUserStoragePath(doc.document_path, user.id)) {
      await removeLeafletDocument(doc.document_path);
    }
    await db.remove('medicine_translations', doc.id);
    nav('/app/translate?tab=history');
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link className={btn.secondary} to="/app/translate?tab=history">
          ← {t('Translation History')}
        </Link>
        <div className="flex flex-wrap gap-2">
          <Pill tone="amber">{t('Machine-generated · Not pharmacist-reviewed')}</Pill>
          <Pill tone="green">Owner-only RLS</Pill>
        </div>
      </div>

      <PageHeader
        icon="lang"
        title={doc.document_title || t('Document Details')}
        subtitle={`${doc.source_lang} → ${doc.target_lang} · Created ${new Date(doc.created_at).toLocaleString()}`}
      />

      <div className="mb-4">
        <Notice tone="warn">
          This document is a <strong>machine-generated translation draft</strong> and has not been verified by a pharmacist. Preserve original English warnings and consult a registered healthcare professional when anything is unclear.
        </Notice>
      </div>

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
        <div className="grid min-w-0 gap-4">
          {doc.sections_json?.length ? (
            doc.sections_json.map((sec, idx) => (
              <Card key={`${sec.key}-${idx}`} className={sec.flagged ? 'border-amber-300 bg-amber-50/40' : ''}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-semibold text-emerald-900">{sec.title}</h2>
                  {sec.flagged && <Pill tone="amber">Flagged for manual review</Pill>}
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-mint-200 bg-mint-50/50 p-3">
                    <p className="mb-1 text-xs font-semibold uppercase text-navy-500">{t('Original')}</p>
                    <p className="whitespace-pre-line break-words text-sm">{sec.original}</p>
                  </div>
                  <div className="rounded-xl border border-mint-200 bg-white p-3">
                    <p className="mb-1 text-xs font-semibold uppercase text-emerald-800">{t('Bangla translation')}</p>
                    <p lang={doc.target_lang} className="whitespace-pre-line break-words text-sm leading-7">
                      {sec.translated}
                    </p>
                  </div>
                </div>
              </Card>
            ))
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <h2 className="mb-2 font-display text-lg font-semibold">{t('Original')}</h2>
                <p className="whitespace-pre-line break-words text-sm">{doc.source_text}</p>
              </Card>
              <Card>
                <h2 className="mb-2 font-display text-lg font-semibold">{t('Bangla translation')}</h2>
                <p lang={doc.target_lang} className="whitespace-pre-line break-words text-sm leading-7">
                  {doc.translated_text}
                </p>
              </Card>
            </div>
          )}

          {glossary.length > 0 && (
            <Card>
              <h2 className="mb-2 font-display text-lg font-semibold">{t('Medical terminology')}</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {glossary.map((g) => (
                  <li key={g.term} className="rounded-xl border border-mint-200 bg-mint-50/60 p-3 text-sm">
                    <p className="font-semibold text-emerald-900">{g.term}</p>
                    <p className="text-xs text-navy-700">{g.en}</p>
                    <p lang="bn" className="mt-1 text-xs text-navy-800">
                      {g.bn}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="grid h-fit gap-4">
          <Card className="grid gap-3">
            <h2 className="font-display text-lg font-semibold">Provenance & review</h2>
            <dl className="grid gap-2 text-sm">
              <div>
                <dt className="text-xs font-semibold uppercase text-navy-500">Engine & version</dt>
                <dd className="font-medium">
                  {doc.engine} {doc.engine_version ? `(${doc.engine_version})` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase text-navy-500">Extraction method</dt>
                <dd className="font-medium">
                  {doc.extraction_method || 'manual'} · {doc.page_count ?? 1} page(s)
                  {doc.ocr_confidence != null ? ` · ${Math.round(doc.ocr_confidence)}% OCR conf.` : ''}
                </dd>
              </div>
            </dl>

            <Field label="Personal review status">
              <select
                className={inputCls}
                value={doc.review_status || 'machine_draft'}
                onChange={(e) => void updateStatus(e.target.value)}
              >
                <option value="machine_draft">Machine draft</option>
                <option value="user_reviewed">User reviewed against leaflet</option>
                <option value="needs_pharmacist_review">Needs pharmacist consultation</option>
              </select>
            </Field>

            {doc.document_path && (
              <>
                <button type="button" className={btn.primary} onClick={() => void openDoc()}>
                  {isPdf ? 'Open source PDF (signed URL)' : 'Preview source image (signed URL)'}
                </button>
                <button type="button" className={btn.secondary} onClick={() => void downloadDoc()}>
                  Download source file
                </button>
              </>
            )}

            <button type="button" className={btn.danger} onClick={() => void handleDelete()}>
              <Icon name="trash" className="h-4 w-4" />
              Delete record
            </button>
          </Card>

          {previewUrl && !isPdf && (
            <Card>
              <p className="mb-2 text-xs font-semibold text-navy-600">Private source document (120s signed link)</p>
              <img
                src={previewUrl}
                alt="Uploaded leaflet source"
                className="max-h-72 w-full rounded-xl border border-mint-200 bg-mint-50 object-contain"
              />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
