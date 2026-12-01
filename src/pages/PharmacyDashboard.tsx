import { useState } from 'react';
import { db } from '@/lib/db';
import { useAuth } from '@/lib/auth';
import { normalize } from '@/lib/parse';
import { parseCsv } from '@/lib/csvImport';
import { medicineLabel, type Medicine } from '@/lib/medicines';
import MedicinePicker from '@/components/MedicinePicker';
import { Card, EmptyState, ErrorBox, Field, Icon, Notice, PageHeader, Pill, SignInPrompt, Spinner, btn, inputCls, useAsync } from '@/components/ui';

interface Area { id: string; district: string; locality: string }
interface Pharmacy {
  id: string;
  name: string;
  phone: string | null;
  address: string;
  area_id: string | null;
  lat: number | null;
  lng: number | null;
  opening_hours?: string | null;
  license_no?: string | null;
  verification_note?: string | null;
  approved: boolean;
}
interface Stock { id: string; pharmacy_id: string; medicine_id: string; status: string; price_bdt: number | null; updated_at: string }
const STATUS = [['in_stock', 'In stock'], ['low_stock', 'Low stock'], ['out_of_stock', 'Out of stock']] as const;

function isMissingPharmacyOnboardingColumn(msg: string) {
  const lower = msg.toLowerCase();
  return lower.includes('opening_hours') || lower.includes('license_no') || lower.includes('verification_note');
}

export default function PharmacyDashboard() {
  const { user, profile } = useAuth();
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const blank = { name: '', phone: '', address: '', area_id: '', lat: '', lng: '', opening_hours: '', license_no: '', verification_note: '' };
  const [f, setF] = useState(blank);
  const [sel, setSel] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({ phone: '', opening_hours: '', license_no: '', verification_note: '' });
  const [add, setAdd] = useState<{ m: Medicine | null; status: string; price: string }>({ m: null, status: 'in_stock', price: '' });

  const data = useAsync(async () => {
    if (!user) return null;
    const [areas, pharmacies] = await Promise.all([
      db.all<Area>('service_areas', { order: ['district'] }),
      db.list<Pharmacy>('pharmacies', { eq: { owner_id: user.id } }),
    ]);
    const stock = pharmacies.length ? await db.all<Stock>('pharmacy_stock', { in: { pharmacy_id: pharmacies.map((p) => p.id) } }) : [];
    const ids = [...new Set(stock.map((s) => s.medicine_id))];
    const meds = ids.length ? await db.list<Medicine>('medicines', { in: { id: ids } }) : [];
    return { areas, pharmacies, stock, meds: new Map(meds.map((m) => [m.id, m])) };
  }, [user?.id]);

  if (!user) return <><PageHeader icon="store" title="Pharmacy dashboard" subtitle="Manage your listing and stock." /><SignInPrompt /></>;
  if (profile && profile.role === 'user') return <><PageHeader icon="store" title="Pharmacy dashboard" subtitle="For pharmacy owners." /><EmptyState title="Pharmacy account required" text="Register a new account with the type “Pharmacy owner” to list a pharmacy." /></>;

  const num = (s: string) => (s.trim() === '' ? null : Number(s));
  const create = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); setMsg('');
    const lat = num(f.lat), lng = num(f.lng);
    if ((lat != null && (isNaN(lat) || lat < -90 || lat > 90)) || (lng != null && (isNaN(lng) || lng < -180 || lng > 180))) return setError('Latitude/longitude out of range.');
    const basePayload = {
      owner_id: user.id,
      name: f.name.trim(),
      phone: f.phone.trim() || null,
      address: f.address.trim(),
      area_id: f.area_id || null,
      lat,
      lng,
      approved: false,
    };
    const extendedPayload = {
      ...basePayload,
      opening_hours: f.opening_hours.trim() || null,
      license_no: f.license_no.trim() || null,
      verification_note: f.verification_note.trim() || null,
    };
    try {
      await db.insert('pharmacies', extendedPayload);
      setF(blank);
      setMsg('Submitted. Your pharmacy becomes visible to the public after admin review and approval.');
      data.reload();
    } catch (er) {
      const m = (er as Error).message;
      if (isMissingPharmacyOnboardingColumn(m)) {
        try {
          await db.insert('pharmacies', basePayload);
          setF(blank);
          setMsg('Submitted (core fields saved; run migration 0009 to enable license & hours storage).');
          data.reload();
          return;
        } catch (inner) {
          return setError((inner as Error).message);
        }
      }
      setError(m);
    }
  };

  const startEdit = (p: Pharmacy) => {
    setEditingId(p.id);
    setEditDraft({
      phone: p.phone ?? '',
      opening_hours: p.opening_hours ?? '',
      license_no: p.license_no ?? '',
      verification_note: p.verification_note ?? '',
    });
  };

  const saveEdit = async (p: Pharmacy) => {
    setError(''); setMsg('');
    const basePatch = { phone: editDraft.phone.trim() || null };
    const fullPatch = {
      ...basePatch,
      opening_hours: editDraft.opening_hours.trim() || null,
      license_no: editDraft.license_no.trim() || null,
      verification_note: editDraft.verification_note.trim() || null,
    };
    try {
      await db.update('pharmacies', p.id, fullPatch);
      setEditingId(null);
      setMsg('Pharmacy details updated.');
      data.reload();
    } catch (er) {
      const m = (er as Error).message;
      if (isMissingPharmacyOnboardingColumn(m)) {
        try {
          await db.update('pharmacies', p.id, basePatch);
          setEditingId(null);
          setMsg('Phone updated. Run migration 0009 to save opening hours and license metadata.');
          data.reload();
          return;
        } catch (inner) {
          return setError((inner as Error).message);
        }
      }
      setError(m);
    }
  };

  const here = () => navigator.geolocation?.getCurrentPosition((p) => setF((c) => ({ ...c, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })), () => setError('Could not read location.'));
  const upsertStock = async (pharmacy_id: string, medicine_id: string, status: string, price: number | null) => {
    await db.insert('pharmacy_stock', { pharmacy_id, medicine_id, status, price_bdt: price, updated_at: new Date().toISOString() }, { onConflict: 'pharmacy_id,medicine_id' });
  };
  const addStock = async () => {
    if (!sel || !add.m) return setError('Choose a pharmacy and a medicine.');
    const price = num(add.price); if (price != null && (isNaN(price) || price < 0)) return setError('Invalid price.');
    try { await upsertStock(sel, add.m.id, add.status, price); setAdd({ m: null, status: 'in_stock', price: '' }); setError(''); data.reload(); } catch (er) { setError((er as Error).message); }
  };
  const importStock = async (file?: File) => {
    if (!file || !sel) return setError('Choose a pharmacy first.');
    setError(''); setMsg('');
    const rows = parseCsv(await file.text()); const h = rows[0]?.map((x) => x.trim().toLowerCase()) ?? [];
    if (!h.includes('brand_name')) return setError('CSV needs a brand_name column (see public/templates/pharmacy_stock_template.csv).');
    const col = (r: string[], n: string) => (h.includes(n) ? (r[h.indexOf(n)] ?? '').trim() : '');
    let ok = 0; const bad: string[] = [];
    for (const [i, r] of rows.slice(1).entries()) {
      const cands = await db.list<Medicine>('medicines', { eq: { normalized_brand: normalize(col(r, 'brand_name')) } });
      const strength = col(r, 'strength').replace(/\s+/g, '').toLowerCase();
      const m = cands.find((c) => !strength || c.strength.replace(/\s+/g, '').toLowerCase() === strength) ?? (cands.length === 1 ? cands[0] : undefined);
      const status = col(r, 'status') || 'in_stock';
      if (!m) { bad.push(`line ${i + 2}: "${col(r, 'brand_name')}" not found in catalogue`); continue; }
      if (!STATUS.some(([s]) => s === status)) { bad.push(`line ${i + 2}: invalid status "${status}"`); continue; }
      const p = col(r, 'price_bdt') ? Number(col(r, 'price_bdt')) : null;
      if (p != null && (isNaN(p) || p < 0)) { bad.push(`line ${i + 2}: invalid price`); continue; }
      await upsertStock(sel, m.id, status, p); ok++;
    }
    setMsg(`Imported ${ok} row(s).${bad.length ? ` ${bad.length} skipped: ${bad.slice(0, 5).join('; ')}` : ''}`); data.reload();
  };

  return (
    <>
      <PageHeader icon="store" title="Pharmacy dashboard" subtitle="Register your pharmacy with verification evidence, opening hours, and live medicine stock." />
      {error && <div className="mb-4"><ErrorBox message={error} /></div>}
      {msg && <div className="mb-4"><Notice>{msg}</Notice></div>}
      {data.loading ? <Spinner /> : data.error ? <ErrorBox message={data.error} onRetry={data.reload} /> : (
        <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <div className="grid min-w-0 gap-4">
            {!data.data?.pharmacies.length ? <EmptyState title="No pharmacy registered" text="Use the form to submit your pharmacy and verification evidence for approval." /> : data.data.pharmacies.map((p) => (
              <Card key={p.id}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-display text-xl font-semibold">{p.name}</h2>
                    <p className="break-words text-sm text-navy-500">{p.address}</p>
                    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-navy-600">
                      {p.phone && <span>Phone: {p.phone}</span>}
                      {p.opening_hours && <span>Hours: {p.opening_hours}</span>}
                      {p.license_no && <span>License ref: {p.license_no}</span>}
                    </div>
                    {p.verification_note && <p className="mt-1 text-xs text-navy-500">Verification evidence: {p.verification_note}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone={p.approved ? 'green' : 'amber'}>{p.approved ? 'Approved · public' : 'Awaiting approval'}</Pill>
                    <button type="button" className={`${btn.secondary} px-3 py-1.5 text-xs`} onClick={() => (editingId === p.id ? setEditingId(null) : startEdit(p))}>
                      {editingId === p.id ? 'Cancel' : 'Edit details'}
                    </button>
                  </div>
                </div>

                {editingId === p.id && (
                  <div className="mt-4 grid gap-3 rounded-xl border border-mint-200 bg-mint-50/70 p-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Phone"><input className={inputCls} value={editDraft.phone} onChange={(e) => setEditDraft({ ...editDraft, phone: e.target.value })} /></Field>
                      <Field label="Opening hours"><input className={inputCls} placeholder="e.g., Daily 9:00 AM – 10:30 PM" value={editDraft.opening_hours} onChange={(e) => setEditDraft({ ...editDraft, opening_hours: e.target.value })} /></Field>
                    </div>
                    <Field label="DGDA / Trade License Ref"><input className={inputCls} placeholder="e.g., DGDA Drug License #..." value={editDraft.license_no} onChange={(e) => setEditDraft({ ...editDraft, license_no: e.target.value })} /></Field>
                    <Field label="Verification evidence note"><textarea className={inputCls} placeholder="Provide license issuing office or verification details for admin review" value={editDraft.verification_note} onChange={(e) => setEditDraft({ ...editDraft, verification_note: e.target.value })} /></Field>
                    <div><button type="button" className={btn.primary} onClick={() => void saveEdit(p)}>Save pharmacy details</button></div>
                  </div>
                )}

                <h3 className="mt-4 text-sm font-semibold text-emerald-800">Stock</h3>
                <ul className="mt-2 grid gap-2">
                  {data.data!.stock.filter((s) => s.pharmacy_id === p.id).map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-mint-200 p-2.5">
                      <span className="min-w-0 break-words text-sm font-medium">{data.data!.meds.get(s.medicine_id) ? medicineLabel(data.data!.meds.get(s.medicine_id)!) : s.medicine_id}</span>
                      <span className="flex items-center gap-2">
                        <select className={`${inputCls} w-auto`} aria-label="Stock status" value={s.status} onChange={async (e) => { await upsertStock(p.id, s.medicine_id, e.target.value, s.price_bdt); data.reload(); }}>{STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                        <button className={btn.danger} aria-label="Remove stock item" onClick={async () => { await db.remove('pharmacy_stock', s.id); data.reload(); }}><Icon name="trash" className="h-4 w-4" /></button>
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
            {!!data.data?.pharmacies.length && (
              <Card>
                <h2 className="font-display text-lg font-semibold">Update stock</h2>
                <div className="mt-3 grid gap-3">
                  <Field label="Pharmacy"><select className={inputCls} value={sel} onChange={(e) => setSel(e.target.value)}><option value="">Select…</option>{data.data.pharmacies.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
                  <Field label="Medicine">{add.m ? <div className="flex items-center justify-between rounded-xl bg-mint-100 px-3 py-2 text-sm"><span className="truncate font-semibold">{medicineLabel(add.m)}</span><button className="min-h-[44px] min-w-[44px]" aria-label="Clear" onClick={() => setAdd({ ...add, m: null })}><Icon name="x" className="mx-auto h-4 w-4" /></button></div> : <MedicinePicker onSelect={(m) => setAdd({ ...add, m })} />}</Field>
                  <div className="grid gap-3 sm:grid-cols-2"><Field label="Status"><select className={inputCls} value={add.status} onChange={(e) => setAdd({ ...add, status: e.target.value })}>{STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field><Field label="Price (BDT, optional)"><input type="number" min={0} step="0.01" className={inputCls} value={add.price} onChange={(e) => setAdd({ ...add, price: e.target.value })} /></Field></div>
                  <button className={btn.primary} onClick={addStock}>Save stock</button>
                  <Field label="Or import stock CSV" hint="Columns: brand_name, strength, status, price_bdt"><input type="file" accept=".csv,text/csv" className={inputCls} onChange={(e) => { void importStock(e.target.files?.[0]); e.target.value = ''; }} /></Field>
                </div>
              </Card>
            )}
          </div>
          <Card className="h-fit">
            <h2 className="font-display text-xl font-semibold">Register pharmacy</h2>
            <form className="mt-4 grid gap-3.5" onSubmit={create}>
              <Field label="Pharmacy name"><input required className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
              <Field label="Phone"><input type="tel" className={inputCls} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
              <Field label="Address"><input required className={inputCls} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
              <Field label="Area"><select className={inputCls} value={f.area_id} onChange={(e) => setF({ ...f, area_id: e.target.value })}><option value="">Select…</option>{data.data?.areas.map((a) => <option key={a.id} value={a.id}>{a.locality}, {a.district}</option>)}</select></Field>
              <Field label="Opening hours"><input className={inputCls} placeholder="e.g., Daily 9:00 AM – 10:30 PM" value={f.opening_hours} onChange={(e) => setF({ ...f, opening_hours: e.target.value })} /></Field>
              <Field label="DGDA / Trade License Ref"><input className={inputCls} placeholder="Optional drug license number" value={f.license_no} onChange={(e) => setF({ ...f, license_no: e.target.value })} /></Field>
              <Field label="Verification evidence"><textarea className={inputCls} placeholder="Reference notes or verification contact for admin review" value={f.verification_note} onChange={(e) => setF({ ...f, verification_note: e.target.value })} /></Field>
              <div className="grid grid-cols-2 gap-3"><Field label="Latitude"><input inputMode="decimal" className={inputCls} value={f.lat} onChange={(e) => setF({ ...f, lat: e.target.value })} /></Field><Field label="Longitude"><input inputMode="decimal" className={inputCls} value={f.lng} onChange={(e) => setF({ ...f, lng: e.target.value })} /></Field></div>
              <button type="button" className={btn.secondary} onClick={here}><Icon name="nav" />Use my current location</button>
              <button className={btn.primary}>Submit for approval</button>
            </form>
          </Card>
        </div>
      )}
    </>
  );
}
