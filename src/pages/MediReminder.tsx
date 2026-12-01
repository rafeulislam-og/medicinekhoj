import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { db } from '@/lib/db';
import { useAuth } from '@/lib/auth';
import {
  COMMON_TIMEZONES,
  adherenceSummary,
  buildCalendarDays,
  effectiveStatus,
  formatTimeInZone,
  isDueNow,
  isInQuietHours,
  occurrencesOnInTimeZone,
  refillStatus,
  validTime,
  ymdInTimeZone,
  type DoseStatus,
  type ScheduleLike,
} from '@/lib/schedule';
import {
  dispatchReminderNotification,
  getNotificationSupport,
  loadNotificationPrefs,
  requestNotificationPermission,
  saveNotificationPrefs,
  type NotificationPrefs,
} from '@/lib/notifications';
import type { RxItemLike, RxRecordLike } from '@/lib/prescription';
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

interface Schedule extends ScheduleLike {
  label: string;
  dose_note: string | null;
}
interface Log {
  id: string;
  schedule_id: string;
  scheduled_for: string;
  status: DoseStatus;
  acted_at?: string | null;
}

type ReminderTab = 'schedule' | 'calendar' | 'history' | 'settings';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function MediReminder() {
  const { user } = useAuth();
  const { t } = useLang();
  const [params, setParams] = useSearchParams();

  const tabParam = (params.get('tab') ?? 'schedule') as ReminderTab;
  const activeTab: ReminderTab = ['schedule', 'calendar', 'history', 'settings'].includes(tabParam) ? tabParam : 'schedule';

  const [now, setNow] = useState(() => new Date());
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs(user?.id));
  const [support, setSupport] = useState(() => getNotificationSupport());
  const [error, setError] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'taken' | 'skipped' | 'missed'>('all');

  const todayYmd = useMemo(() => ymdInTimeZone(now, prefs.timeZone), [now, prefs.timeZone]);
  const [selectedDay, setSelectedDay] = useState<string>(() => ymdInTimeZone(new Date(), prefs.timeZone));

  useEffect(() => {
    setPrefs(loadNotificationPrefs(user?.id));
  }, [user?.id]);

  const makeBlank = (tz: string) => ({
    label: params.get('draftMed') ?? '',
    medicine: null as Medicine | null,
    draftMedId: params.get('draftMedId') ?? '',
    fromRx: params.get('fromRx') ?? '',
    dose_note: params.get('draftNote') ?? '',
    times: ['08:00'],
    days: [0, 1, 2, 3, 4, 5, 6],
    start: ymdInTimeZone(new Date(), tz),
    end: '',
    refill: '',
    confirmed: false,
  });

  const [f, setF] = useState(() => makeBlank(prefs.timeZone));

  // Sync URL prescription-draft params when navigating from PrescriptionDetail
  useEffect(() => {
    const draftMed = params.get('draftMed');
    const draftNote = params.get('draftNote');
    const draftMedId = params.get('draftMedId');
    const fromRx = params.get('fromRx');
    if (draftMed || fromRx) {
      setF((cur) => ({
        ...cur,
        label: draftMed ?? cur.label,
        dose_note: draftNote ?? cur.dose_note,
        draftMedId: draftMedId ?? '',
        fromRx: fromRx ?? '',
        confirmed: false,
      }));
    }
  }, [params]);

  const data = useAsync(async () => {
    if (!user) return { schedules: [] as Schedule[], logs: [] as Log[], rx: [] as RxRecordLike[], rxItems: [] as RxItemLike[] };
    const [schedules, logs, rx] = await Promise.all([
      db.list<Schedule>('medicine_schedules', { order: ['created_at', false] }),
      db.list<Log>('reminder_logs', { order: ['scheduled_for', false], limit: 300 }),
      db.list<RxRecordLike>('prescriptions', { order: ['created_at', false], limit: 25 }),
    ]);
    const rxItems = rx.length
      ? await db.list<RxItemLike>('prescription_items', { in: { prescription_id: rx.map((r) => r.id) } })
      : [];
    return { schedules, logs, rx, rxItems };
  }, [user?.id]);

  useEffect(() => {
    const h = setInterval(() => setNow(new Date()), 20000);
    return () => clearInterval(h);
  }, []);

  const updatePrefs = (patch: Partial<NotificationPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveNotificationPrefs(user?.id, next);
  };

  const occurrencesForDay = (dayYmd: string) => {
    const out: { s: Schedule; due: Date; status: DoseStatus; log?: Log }[] = [];
    for (const s of data.data?.schedules ?? []) {
      for (const due of occurrencesOnInTimeZone(s, dayYmd, prefs.timeZone)) {
        const log = data.data!.logs.find(
          (l) => l.schedule_id === s.id && Math.abs(new Date(l.scheduled_for).getTime() - due.getTime()) < 60000,
        );
        out.push({ s, due, log, status: effectiveStatus(log?.status, due, now) });
      }
    }
    return out.sort((a, b) => a.due.getTime() - b.due.getTime());
  };

  const today = useMemo(
    () => occurrencesForDay(todayYmd),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.data, todayYmd, prefs.timeZone, now],
  );

  const selectedDayOccurrences = useMemo(
    () => occurrencesForDay(selectedDay),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.data, selectedDay, prefs.timeZone, now],
  );

  const calendarDays = useMemo(() => buildCalendarDays(now, 14, prefs.timeZone), [now, prefs.timeZone]);

  // Browser / PWA notification dispatch while open (respecting permission, user toggle, and quiet hours)
  useEffect(() => {
    if (!prefs.enabled || support.permission !== 'granted') return;
    if (prefs.quietHoursEnabled && isInQuietHours(now, prefs.quietStart, prefs.quietEnd, prefs.timeZone)) return;
    for (const d of today) {
      const key = `mk:notified:${d.s.id}:${d.due.getTime()}`;
      if (d.status === 'pending' && isDueNow(d.due, now, 2) && !sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        void dispatchReminderNotification(
          `Time for ${d.s.label}`,
          d.s.dose_note || 'Follow your confirmed prescription instructions.',
          key,
        );
      }
    }
  }, [today, now, prefs, support.permission]);

  if (!user) {
    return (
      <>
        <PageHeader icon="bell" title="MediReminder" subtitle="Personal medicine schedules based on your confirmed prescription instructions." />
        <SignInPrompt />
      </>
    );
  }

  const switchTab = (next: ReminderTab) => {
    const p = new URLSearchParams(params);
    if (next === 'schedule') p.delete('tab');
    else p.set('tab', next);
    setParams(p, { replace: true });
  };

  const mark = async (d: { s: Schedule; due: Date }, status: 'taken' | 'skipped' | 'missed') => {
    setError('');
    try {
      await db.insert(
        'reminder_logs',
        {
          schedule_id: d.s.id,
          scheduled_for: d.due.toISOString(),
          status,
          acted_at: new Date().toISOString(),
        },
        { onConflict: 'schedule_id,scheduled_for' },
      );
      data.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const applyRxDraftItem = (itemId: string) => {
    const item = data.data?.rxItems.find((i) => i.id === itemId);
    if (!item) return;
    const rx = data.data?.rx.find((r) => r.id === item.prescription_id);
    setF((cur) => ({
      ...cur,
      label: item.medicine_text,
      medicine: null,
      draftMedId: item.medicine_id ?? '',
      fromRx: rx?.id ?? '',
      dose_note: item.note ?? cur.dose_note,
      confirmed: false,
    }));
  };

  const addSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNoticeMsg('');

    const times = f.times.filter(validTime);
    const label = f.label.trim() || (f.medicine ? f.medicine.brand_name : '');
    if (!label) return setError('Enter a medicine name, select from the catalogue, or load a confirmed prescription item.');
    if (!times.length) return setError('Add at least one valid HH:mm reminder time.');
    if (!f.days.length) return setError('Choose at least one weekday.');
    if (f.end && f.end < f.start) return setError('End date must be on or after the start date.');
    if (!f.confirmed) {
      return setError('Confirm that this schedule follows instructions from your prescription, doctor, or pharmacist.');
    }

    try {
      const medId = f.medicine?.id ?? (f.draftMedId || null);
      const um = await ensureUserMedicine({
        medicine_id: medId,
        custom_name: medId ? undefined : label,
      });
      await db.insert('medicine_schedules', {
        user_medicine_id: um,
        label,
        dose_note: f.dose_note.trim() || null,
        times,
        days_of_week: f.days,
        start_date: f.start,
        end_date: f.end || null,
        refill_on: f.refill || null,
        active: true,
      });
      setF({
        label: '',
        medicine: null,
        draftMedId: '',
        fromRx: '',
        dose_note: '',
        times: ['08:00'],
        days: [0, 1, 2, 3, 4, 5, 6],
        start: todayYmd,
        end: '',
        refill: '',
        confirmed: false,
      });
      if (params.has('draftMed') || params.has('fromRx')) {
        const clean = new URLSearchParams(params);
        clean.delete('draftMed');
        clean.delete('draftNote');
        clean.delete('draftMedId');
        clean.delete('fromRx');
        setParams(clean, { replace: true });
      }
      setNoticeMsg(`Saved reminder schedule for "${label}".`);
      data.reload();
    } catch (er) {
      setError((er as Error).message);
    }
  };

  const askPermission = async () => {
    const nextPerm = await requestNotificationPermission();
    setSupport((s) => ({ ...s, permission: nextPerm }));
    if (nextPerm === 'granted') {
      setNoticeMsg('Notifications enabled for open-tab and PWA reminders.');
    }
  };

  const sendTestNotif = async () => {
    const ok = await dispatchReminderNotification(
      'MedicineKhoj Reminder Test',
      'Notifications are ready for your confirmed schedule.',
      'mk-test-notification',
    );
    if (!ok) {
      setError('Unable to show a browser notification. Check permission settings or mobile browser support.');
    } else {
      setNoticeMsg('Test notification dispatched.');
    }
  };

  const statusTone = { pending: 'mint', taken: 'green', skipped: 'amber', missed: 'red' } as const;
  const cap = (s: string) => t(s.charAt(0).toUpperCase() + s.slice(1));

  const refillAlerts = (data.data?.schedules ?? []).filter((s) => s.active && refillStatus(s, now) !== 'none');
  const scheduleById = new Map((data.data?.schedules ?? []).map((s) => [s.id, s]));
  const stats = adherenceSummary(data.data?.logs ?? []);
  const filteredLogs = (data.data?.logs ?? []).filter((l) => historyFilter === 'all' || l.status === historyFilter);
  const tzOptions = COMMON_TIMEZONES.includes(prefs.timeZone as (typeof COMMON_TIMEZONES)[number])
    ? COMMON_TIMEZONES
    : [prefs.timeZone, ...COMMON_TIMEZONES];

  return (
    <>
      <PageHeader
        icon="bell"
        title="MediReminder"
        subtitle="Manage your personal medicine schedule based strictly on user-confirmed prescription or clinician instructions."
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="MediReminder views" className="flex gap-1 overflow-x-auto rounded-xl bg-mint-100 p-1">
          {(
            [
              ['schedule', t('My Medicine Schedule')],
              ['calendar', t('Reminder Calendar')],
              ['history', t('Reminder History')],
              ['settings', t('Notification Settings')],
            ] as [ReminderTab, string][]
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
          {t('Timezone')}: {prefs.timeZone}
        </Pill>
      </div>

      {support.permission === 'unsupported' && (
        <div className="mb-4">
          <Notice tone="warn">
            Browser push/desktop notifications are not supported in this browser environment. All scheduled doses, missed alerts, and refill dates still appear live in MedicineKhoj.
          </Notice>
        </div>
      )}
      {support.permission === 'denied' && (
        <div className="mb-4">
          <Notice tone="warn">
            Browser notification permission is currently blocked/denied. You can still log Taken/Skipped/Missed doses here, or allow notifications in browser site settings under Notification Settings.
          </Notice>
        </div>
      )}
      {support.permission === 'default' && (
        <div className="mb-4">
          <Notice>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Enable browser or PWA notifications to receive alerts while MedicineKhoj is open or installed.</span>
              <button type="button" className={btn.primary} onClick={() => void askPermission()}>
                Enable notifications
              </button>
            </div>
          </Notice>
        </div>
      )}

      {prefs.refillAlerts && refillAlerts.length > 0 && (
        <div className="mb-4">
          <Notice tone="warn">
            <strong>Refill alerts:</strong>{' '}
            {refillAlerts
              .map((s) => `${s.label} (${refillStatus(s, now) === 'due' ? t('Refill due') : t('Refill soon')}: ${s.refill_on})`)
              .join(' · ')}
          </Notice>
        </div>
      )}

      {error && (
        <div className="mb-4">
          <ErrorBox message={error} />
        </div>
      )}
      {noticeMsg && (
        <div className="mb-4">
          <Notice>{noticeMsg}</Notice>
        </div>
      )}

      {activeTab === 'schedule' && (
        <div className="grid gap-4 lg:grid-cols-[1fr_400px]">
          <div className="grid min-w-0 gap-4">
            <Card>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-xl font-semibold">Today ({todayYmd})</h2>
                <span className="text-xs text-navy-500">{today.length} scheduled</span>
              </div>
              {data.loading ? (
                <Spinner />
              ) : data.error ? (
                <ErrorBox message={data.error} onRetry={data.reload} />
              ) : today.length === 0 ? (
                <div className="mt-3">
                  <EmptyState
                    title="Nothing scheduled today"
                    text="Add a confirmed schedule manually or load an item from your saved prescriptions."
                  />
                </div>
              ) : (
                <ul className="mt-3 grid gap-2.5">
                  {today.map((d) => (
                    <li
                      key={`${d.s.id}-${d.due.getTime()}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-mint-200 p-3"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-navy-900">
                          {formatTimeInZone(d.due, prefs.timeZone)} · {d.s.label}
                        </p>
                        {d.s.dose_note && <p className="break-words text-sm text-navy-500">{d.s.dose_note}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Pill tone={statusTone[d.status]}>{cap(d.status)}</Pill>
                        {(d.status === 'pending' || d.status === 'missed') && (
                          <>
                            <button type="button" className={btn.primary} onClick={() => void mark(d, 'taken')}>
                              {t('Taken')}
                            </button>
                            <button type="button" className={btn.secondary} onClick={() => void mark(d, 'skipped')}>
                              {t('Skipped')}
                            </button>
                            {d.status === 'pending' && (
                              <button type="button" className={btn.danger} onClick={() => void mark(d, 'missed')}>
                                {t('Missed')}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <h2 className="font-display text-xl font-semibold">Saved schedules</h2>
              {!data.data?.schedules.length ? (
                <p className="mt-2 text-sm text-navy-500">No schedules saved yet.</p>
              ) : (
                <ul className="mt-3 grid gap-2.5">
                  {data.data.schedules.map((s) => {
                    const r = refillStatus(s, now);
                    return (
                      <li
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-mint-200 p-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-navy-900">{s.label}</p>
                            {!s.active && <Pill tone="amber">Paused</Pill>}
                            {r !== 'none' && (
                              <Pill tone={r === 'due' ? 'red' : 'amber'}>
                                {r === 'due' ? t('Refill due') : t('Refill soon')} · {s.refill_on}
                              </Pill>
                            )}
                          </div>
                          <p className="text-sm text-navy-500">
                            {s.times.join(', ')} · {s.days_of_week.length === 7 ? t('Daily') : s.days_of_week.map((d) => DAYS[d]).join(' ')} · {s.start_date}
                            {s.end_date ? ` to ${s.end_date}` : ''}
                          </p>
                          {s.dose_note && <p className="break-words text-xs text-navy-600">Instructions: {s.dose_note}</p>}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className={btn.secondary}
                            onClick={async () => {
                              await db.update('medicine_schedules', s.id, { active: !s.active });
                              data.reload();
                            }}
                          >
                            {s.active ? 'Pause' : 'Resume'}
                          </button>
                          <button
                            type="button"
                            className={btn.danger}
                            aria-label="Delete schedule"
                            onClick={async () => {
                              if (confirm('Delete this schedule?')) {
                                await db.remove('medicine_schedules', s.id);
                                data.reload();
                              }
                            }}
                          >
                            <Icon name="trash" className="h-4 w-4" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>

          <Card className="h-fit">
            <h2 className="font-display text-xl font-semibold">New schedule draft</h2>
            <p className="mt-1 text-xs text-navy-500">
              MedicineKhoj never suggests doses or durations. Enter only user-confirmed instructions from your prescription or clinician.
            </p>

            {(data.data?.rxItems.length ?? 0) > 0 && (
              <div className="mt-3">
                <Field label="Load draft from confirmed prescription">
                  <select
                    className={inputCls}
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) applyRxDraftItem(e.target.value);
                    }}
                  >
                    <option value="">Select prescription item…</option>
                    {data.data!.rxItems.map((it) => {
                      const rx = data.data!.rx.find((r) => r.id === it.prescription_id);
                      return (
                        <option key={it.id} value={it.id}>
                          {it.medicine_text} {rx?.doctor_name ? `(${rx.doctor_name})` : ''}
                        </option>
                      );
                    })}
                  </select>
                </Field>
              </div>
            )}

            <form className="mt-4 grid gap-4" onSubmit={(e) => void addSchedule(e)}>
              <Field label="Medicine">
                {f.medicine ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-mint-100 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate font-semibold">{medicineLabel(f.medicine)}</span>
                    <button
                      type="button"
                      className="min-h-[44px] min-w-[44px]"
                      aria-label="Clear selected medicine"
                      onClick={() => setF({ ...f, medicine: null })}
                    >
                      <Icon name="x" className="mx-auto h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <div className="grid gap-2">
                    <MedicinePicker onSelect={(m) => setF({ ...f, medicine: m, label: m.brand_name })} />
                    <input
                      className={inputCls}
                      placeholder="…or type medicine name from prescription"
                      aria-label="Medicine name"
                      value={f.label}
                      onChange={(e) => setF({ ...f, label: e.target.value })}
                    />
                  </div>
                )}
              </Field>

              <Field label="User-confirmed instructions (from prescription)">
                <input
                  className={inputCls}
                  value={f.dose_note}
                  onChange={(e) => setF({ ...f, dose_note: e.target.value })}
                  placeholder="e.g. 1 tablet after breakfast as prescribed"
                />
              </Field>

              <Field label="Reminder times">
                <div className="grid gap-2">
                  {f.times.map((tm, i) => (
                    <div key={i} className="flex gap-2">
                      <input
                        type="time"
                        required
                        className={inputCls}
                        value={tm}
                        aria-label={`Time ${i + 1}`}
                        onChange={(e) =>
                          setF({ ...f, times: f.times.map((x, j) => (j === i ? e.target.value : x)) })
                        }
                      />
                      {f.times.length > 1 && (
                        <button
                          type="button"
                          className={btn.secondary}
                          aria-label="Remove time"
                          onClick={() => setF({ ...f, times: f.times.filter((_, j) => j !== i) })}
                        >
                          <Icon name="x" className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                  {f.times.length < 6 && (
                    <button
                      type="button"
                      className={btn.secondary}
                      onClick={() => setF({ ...f, times: [...f.times, '20:00'] })}
                    >
                      <Icon name="plus" className="h-4 w-4" />
                      Add time
                    </button>
                  )}
                </div>
              </Field>

              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-navy-700">Days & presets</legend>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    className={btn.secondary}
                    onClick={() => setF({ ...f, days: [0, 1, 2, 3, 4, 5, 6] })}
                  >
                    {t('Daily')}
                  </button>
                  <button
                    type="button"
                    className={btn.secondary}
                    onClick={() => setF({ ...f, days: [0, 1, 2, 3, 4] })}
                  >
                    Sun–Thu
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS.map((d, i) => {
                    const on = f.days.includes(i);
                    return (
                      <button
                        type="button"
                        key={d}
                        aria-pressed={on}
                        onClick={() =>
                          setF({
                            ...f,
                            days: on ? f.days.filter((x) => x !== i) : [...f.days, i].sort(),
                          })
                        }
                        className={`min-h-[44px] min-w-[44px] rounded-xl border px-2 text-sm font-semibold ${
                          on ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-navy-300/60 bg-white'
                        }`}
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Start date">
                  <input
                    type="date"
                    required
                    className={inputCls}
                    value={f.start}
                    onChange={(e) => setF({ ...f, start: e.target.value })}
                  />
                </Field>
                <Field label="End date (optional)">
                  <input
                    type="date"
                    className={inputCls}
                    value={f.end}
                    onChange={(e) => setF({ ...f, end: e.target.value })}
                  />
                </Field>
              </div>

              <Field label="Refill reminder date (optional)">
                <input
                  type="date"
                  className={inputCls}
                  value={f.refill}
                  onChange={(e) => setF({ ...f, refill: e.target.value })}
                />
              </Field>

              <label className="flex min-h-[44px] items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                <input
                  type="checkbox"
                  checked={f.confirmed}
                  onChange={(e) => setF({ ...f, confirmed: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-emerald-700"
                />
                <span>
                  I confirm these times, instructions, and dates follow my healthcare professional’s prescription (not generated by MedicineKhoj).
                </span>
              </label>

              <button type="submit" className={btn.primary} disabled={!f.confirmed}>
                Save schedule
              </button>
            </form>
          </Card>
        </div>
      )}

      {activeTab === 'calendar' && (
        <div className="grid gap-4">
          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">{t('Reminder Calendar')} (14-day view)</h2>
              <span className="text-xs text-navy-500">All dates & times aligned to {prefs.timeZone}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-7">
              {calendarDays.map((dayStr) => {
                const count = (data.data?.schedules ?? []).reduce(
                  (acc, s) => acc + occurrencesOnInTimeZone(s, dayStr, prefs.timeZone).length,
                  0,
                );
                const refillHit = (data.data?.schedules ?? []).some((s) => s.active && s.refill_on === dayStr);
                const isSel = selectedDay === dayStr;
                const isTod = todayYmd === dayStr;
                return (
                  <button
                    key={dayStr}
                    type="button"
                    onClick={() => setSelectedDay(dayStr)}
                    aria-pressed={isSel}
                    className={`min-h-[64px] rounded-xl border p-2 text-left transition ${
                      isSel
                        ? 'border-emerald-700 bg-emerald-50 ring-2 ring-emerald-600/30'
                        : 'border-mint-200 bg-white hover:bg-mint-50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-semibold text-navy-900">
                      <span>{dayStr.slice(5)}</span>
                      {isTod && <Pill tone="green">Today</Pill>}
                    </div>
                    <p className="mt-1 text-xs text-navy-600">{count} dose{count === 1 ? '' : 's'}</p>
                    {refillHit && <p className="text-[11px] font-semibold text-amber-800">Refill</p>}
                  </button>
                );
              })}
            </div>
          </Card>

          <Card>
            <h3 className="font-display text-lg font-semibold">Scheduled doses for {selectedDay}</h3>
            {selectedDayOccurrences.length === 0 ? (
              <p className="mt-2 text-sm text-navy-500">No active schedules fall on {selectedDay}.</p>
            ) : (
              <ul className="mt-3 grid gap-2">
                {selectedDayOccurrences.map((d) => (
                  <li
                    key={`${d.s.id}-${d.due.getTime()}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-mint-200 p-3"
                  >
                    <div>
                      <p className="font-semibold text-navy-900">
                        {formatTimeInZone(d.due, prefs.timeZone)} · {d.s.label}
                      </p>
                      {d.s.dose_note && <p className="text-sm text-navy-500">{d.s.dose_note}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Pill tone={statusTone[d.status]}>{cap(d.status)}</Pill>
                      {selectedDay <= todayYmd && (d.status === 'pending' || d.status === 'missed') && (
                        <>
                          <button type="button" className={btn.primary} onClick={() => void mark(d, 'taken')}>
                            {t('Taken')}
                          </button>
                          <button type="button" className={btn.secondary} onClick={() => void mark(d, 'skipped')}>
                            {t('Skipped')}
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {activeTab === 'history' && (
        <div className="grid gap-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <Card>
              <p className="text-xs font-semibold uppercase text-navy-500">{t('Taken')}</p>
              <p className="mt-1 font-display text-2xl font-semibold text-emerald-800">{stats.taken}</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold uppercase text-navy-500">{t('Skipped')}</p>
              <p className="mt-1 font-display text-2xl font-semibold text-amber-800">{stats.skipped}</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold uppercase text-navy-500">{t('Missed')}</p>
              <p className="mt-1 font-display text-2xl font-semibold text-red-700">{stats.missed}</p>
            </Card>
            <Card>
              <p className="text-xs font-semibold uppercase text-navy-500">Logged adherence</p>
              <p className="mt-1 font-display text-2xl font-semibold text-navy-900">
                {stats.ratePct != null ? `${stats.ratePct}%` : '—'}
              </p>
            </Card>
          </div>

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">{t('Reminder History')}</h2>
              <select
                aria-label="Filter history status"
                className={`${inputCls} w-auto`}
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value as typeof historyFilter)}
              >
                <option value="all">All statuses</option>
                <option value="taken">{t('Taken')}</option>
                <option value="skipped">{t('Skipped')}</option>
                <option value="missed">{t('Missed')}</option>
              </select>
            </div>
            {filteredLogs.length === 0 ? (
              <p className="text-sm text-navy-500">No reminder logs recorded yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="w-full min-w-[480px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-mint-200 text-xs uppercase text-navy-500">
                      <th className="p-2">Medicine</th>
                      <th className="p-2">Scheduled ({prefs.timeZone})</th>
                      <th className="p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLogs.map((l) => {
                      const sched = scheduleById.get(l.schedule_id);
                      const dt = new Date(l.scheduled_for);
                      return (
                        <tr key={l.id} className="border-t border-mint-100">
                          <td className="p-2 font-medium">{sched?.label || 'Schedule removed'}</td>
                          <td className="p-2 text-navy-600">
                            {ymdInTimeZone(dt, prefs.timeZone)} {formatTimeInZone(dt, prefs.timeZone)}
                          </td>
                          <td className="p-2">
                            <Pill tone={statusTone[l.status]}>{cap(l.status)}</Pill>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {activeTab === 'settings' && (
        <Card className="max-w-2xl">
          <h2 className="font-display text-xl font-semibold">{t('Notification Settings')}</h2>
          <p className="mt-1 text-sm text-navy-500">
            Configure browser/PWA notification behavior, timezone alignment, and quiet hours.
          </p>

          <div className="mt-4 grid gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={support.permission === 'granted' ? 'green' : support.permission === 'denied' ? 'red' : 'amber'}>
                Permission: {support.permission}
              </Pill>
              <Pill tone={support.hasServiceWorker ? 'mint' : 'amber'}>
                {support.hasServiceWorker ? 'Service Worker supported (PWA ready)' : 'No Service Worker'}
              </Pill>
              {support.isStandalonePwa && <Pill tone="green">Installed PWA mode</Pill>}
            </div>

            {support.permission === 'default' && (
              <button type="button" className={btn.primary} onClick={() => void askPermission()}>
                Request notification permission
              </button>
            )}
            {support.permission === 'granted' && (
              <div>
                <button type="button" className={btn.secondary} onClick={() => void sendTestNotif()}>
                  Send test notification
                </button>
              </div>
            )}

            <label className="flex min-h-[44px] items-center gap-2.5 text-sm font-medium">
              <input
                type="checkbox"
                checked={prefs.enabled}
                onChange={(e) => updatePrefs({ enabled: e.target.checked })}
                className="h-4 w-4 accent-emerald-700"
              />
              Enable in-app & PWA due-dose notifications
            </label>

            <label className="flex min-h-[44px] items-center gap-2.5 text-sm font-medium">
              <input
                type="checkbox"
                checked={prefs.refillAlerts}
                onChange={(e) => updatePrefs({ refillAlerts: e.target.checked })}
                className="h-4 w-4 accent-emerald-700"
              />
              Show refill reminder banners (3 days before refill date)
            </label>

            <Field label={t('Timezone')} hint="Used for Today, Reminder Calendar, History, and Quiet Hours.">
              <select
                className={inputCls}
                value={prefs.timeZone}
                onChange={(e) => {
                  updatePrefs({ timeZone: e.target.value });
                  setSelectedDay(ymdInTimeZone(now, e.target.value));
                }}
              >
                {tzOptions.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </Field>

            <div className="grid gap-3 rounded-xl border border-mint-200 bg-mint-50/50 p-3">
              <label className="flex min-h-[44px] items-center gap-2.5 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={prefs.quietHoursEnabled}
                  onChange={(e) => updatePrefs({ quietHoursEnabled: e.target.checked })}
                  className="h-4 w-4 accent-emerald-700"
                />
                Silence browser popups during {t('Quiet hours')}
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Quiet start">
                  <input
                    type="time"
                    className={inputCls}
                    value={prefs.quietStart}
                    onChange={(e) => updatePrefs({ quietStart: e.target.value })}
                  />
                </Field>
                <Field label="Quiet end">
                  <input
                    type="time"
                    className={inputCls}
                    value={prefs.quietEnd}
                    onChange={(e) => updatePrefs({ quietEnd: e.target.value })}
                  />
                </Field>
              </div>
            </div>

            <Notice>
              <strong>Mobile & browser limitation:</strong> Web Notifications and Service Worker <code>showNotification</code> fire while MedicineKhoj is open in your browser or running as an installed PWA; background delivery while an app is force-closed requires a server Web Push (VAPID) worker, which is not enabled in this client-only deployment.
            </Notice>
          </div>
        </Card>
      )}
    </>
  );
}
