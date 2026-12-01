import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle, ArrowLeft, ArrowRight, Banknote, Calendar, Check, CreditCard, Home, MapPin, Package, Pencil, Receipt, RefreshCw, Wallet,
} from 'lucide-react';
import { useAuth } from '@/shared/auth/useAuth';
import { Checkbox } from '@/shared/ui';
import { principalCacheScope } from '@/shared/api/queryKeys';
import { invalidateAfterBooking } from '@/shared/api/queryInvalidation';
import * as customerApi from '../services/customerApi';
import type { BookingError, FeeEstimateResponse, ParcelBookingResponse, DestinationType, ParcelSize } from '../services/types';
import { formatMoney } from '../services/formatters';
import { deliveryDays, sizeLabel } from '../services/parcelView';
import { useDebounced } from '../services/useDebounced';
import { useCustomerName } from '../services/useCustomerName';
import { CopyRefButton } from '../components/ParcelSummary';
import { FeeRows, SendFeeSummary } from '../components/SendFeeSummary';
import { useToast } from '../components/Toast';
import {
  Badge, Button, ButtonLink, Card, ChoiceCards, ChoiceChips, Field, Input, Segmented, Select, Textarea, WizardSteps, cn, iconProps, describedBy,
} from '../ui';
import {
  DESTINATION_OPTIONS, EMPTY_FORM, STEP_FIELDS, mapServerFieldErrors, parseWeight, validateField, validateFields,
  type FieldErrors, type FieldName, type SendParcelForm,
} from './sendParcelForm';
import {
  CONTENTS, HANDLING, PAYMENTS, SLOTS, availableSlots, bookedParcel, bookingRequest, codePoints, defaultExtras, newIdempotencyKey, noteRoom,
  parseDeclaredValue, pickupDays, validateExtras, type BookingExtras, type PickupDay,
} from './sendBooking';
import type { TrackLocationState } from './TrackPage';

const STEP_LABELS = ['Addresses', 'Parcel details', 'Review & confirm'];
const SIZES: { value: ParcelSize; label: string; sub: string }[] = [
  { value: 'SMALL', label: 'Small', sub: 'up to 1 kg' }, { value: 'MEDIUM', label: 'Medium', sub: '1–5 kg' }, { value: 'LARGE', label: 'Large', sub: '5–20 kg' },
];
const PAYMENT_ICONS = { 'Cash on pickup': <Banknote {...iconProps} />, 'Card on pickup': <CreditCard {...iconProps} /> };
type ExtraErrors = ReturnType<typeof validateExtras>;
/** Error key → the control to focus (the size segments have no single input; the note's id differs). */
const FOCUS_ID: Record<string, string> = { parcelSize: 'weightKg', note: 'courierNote' };

/** Values carried over from the dashboard's quick estimate: ?size=&weight=&destination=. */
function initialForm(params: URLSearchParams, senderName: string): SendParcelForm {
  const size = params.get('size')?.toUpperCase();
  const destination = params.get('destination')?.toUpperCase();
  const weight = params.get('weight') ?? '';
  return {
    ...EMPTY_FORM,
    senderName,
    parcelSize: SIZES.some((entry) => entry.value === size) ? (size as ParcelSize) : EMPTY_FORM.parcelSize,
    destinationType: DESTINATION_OPTIONS.some((entry) => entry.value === destination) ? (destination as DestinationType) : EMPTY_FORM.destinationType,
    weightKg: parseWeight(weight) !== null ? weight : '',
  };
}

const Missing = () => <b className="sw-missing">Not filled</b>;
const shown = (value: string): ReactNode => (value.trim() ? value.trim() : <Missing />);

/**
 * Design "Send parcel": a 3-step wizard (Addresses, Parcel details, Review & confirm) and the booked state.
 * Prices come from S2 (`POST /parcels/estimate`); booking is `POST /parcels` with an Idempotency-Key that is
 * reused when the same booking is retried and replaced when the details change or after a 409.
 */
export function SendParcelPage() {
  const [params] = useSearchParams();
  const { user, login } = useAuth();
  const scope = principalCacheScope(user?.id);
  const client = useQueryClient();
  const { showToast } = useToast();
  const [now] = useState(() => new Date());
  const days = useMemo(() => pickupDays(now), [now]);

  const displayName = useCustomerName();
  const [form, setForm] = useState(() => initialForm(params, displayName));
  const [extras, setExtras] = useState(() => defaultExtras(now));
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [extraErrors, setExtraErrors] = useState<ExtraErrors>({});
  const [agree, setAgree] = useState(false);
  const [agreeError, setAgreeError] = useState(false);
  const [banner, setBanner] = useState('');
  const [bookingError, setBookingError] = useState<BookingError | null>(null);
  const [booking, setBooking] = useState<{ result: ParcelBookingResponse; quote: FeeEstimateResponse; extras: BookingExtras } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const attempt = useRef<{ signature: string; key: string } | null>(null);

  // Focus: after a step change, the first invalid field (when asked for) or the step itself.
  const paneRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const focusField = useRef<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  useEffect(() => {
    if (focusTick === 0 && !booking) return; // nothing asked for focus yet (first render)
    const target = focusField.current ? document.getElementById(focusField.current) : null;
    focusField.current = null;
    if (target) target.focus();
    else if (booking) doneRef.current?.focus();
    else paneRef.current?.focus();
  }, [step, focusTick, booking]);

  // S2 fee estimate, debounced while typing the weight.
  const debouncedWeight = useDebounced(form.weightKg, 350);
  const kg = parseWeight(debouncedWeight);
  const estimate = useQuery({
    queryKey: ['customer-send-estimate', scope, form.parcelSize, form.destinationType, kg],
    queryFn: ({ signal }) => customerApi.estimateFee({ weightKg: kg!, destinationType: form.destinationType, parcelSize: form.parcelSize }, signal),
    enabled: kg !== null,
    placeholderData: keepPreviousData,
    staleTime: 60000,
  });
  const typedKg = parseWeight(form.weightKg);
  const quote = typedKg !== null ? estimate.data : undefined;
  const quoteCurrent = Boolean(quote && kg !== null && debouncedWeight === form.weightKg && !estimate.isPlaceholderData && !estimate.isError);
  const quoteLoading = typedKg !== null && !estimate.isError && (!quote || debouncedWeight !== form.weightKg || estimate.isPlaceholderData) && !quoteCurrent;
  const quoteFailed = typedKg !== null && estimate.isError && !estimate.isFetching;

  const stepErrors = (index: number): FieldErrors & ExtraErrors => (index === 0
    ? validateFields(form, STEP_FIELDS[0]!)
    : index === 1 ? { ...validateFields(form, STEP_FIELDS[1]!), ...validateExtras(extras, days) } : {});
  const stepComplete = (index: number) => Object.keys(stepErrors(index)).length === 0;

  const update = (name: FieldName, value: string) => {
    setForm((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => { const next = { ...previous }; delete next[name]; return next; });
    setBanner(''); setBookingError(null);
  };
  // Blur only flags what was typed; empty required fields are reported by Continue (as in the design). An error
  // appearing on blur for an empty field would shift the buttons under a click that is already on its way.
  const blur = (name: FieldName) => {
    if (form[name] === '') return;
    const message = validateField(name, form);
    if (message) setErrors((previous) => ({ ...previous, [name]: message }));
  };
  const updateExtras = (patch: Partial<BookingExtras>) => {
    setExtras((previous) => ({ ...previous, ...patch }));
    setExtraErrors((previous) => { const next = { ...previous }; for (const key of Object.keys(patch)) delete next[key as keyof ExtraErrors]; return next; });
    setBookingError(null);
  };

  /** Shows a step's errors and moves focus to its first invalid field. Returns true when the step is valid. */
  const check = (index: number) => {
    const found = stepErrors(index);
    const coreNames = (STEP_FIELDS[index] ?? []) as string[];
    setErrors((previous) => {
      const next = { ...previous };
      for (const name of coreNames) delete next[name as FieldName];
      for (const [name, message] of Object.entries(found)) if (coreNames.includes(name)) next[name as FieldName] = message;
      return next;
    });
    if (index === 1) setExtraErrors(validateExtras(extras, days));
    const first = Object.keys(found)[0];
    if (!first) return true;
    focusField.current = FOCUS_ID[first] ?? first;
    return false;
  };
  const goTo = (index: number) => { setStep(index); setFocusTick((tick) => tick + 1); };

  const confirm = async () => {
    for (const index of [0, 1]) {
      if (!check(index)) {
        goTo(index);
        showToast({ title: index === 0 ? 'Some address details are missing' : 'Some parcel details are missing', type: 'error' });
        return;
      }
    }
    if (!agree) {
      setAgreeError(true);
      focusField.current = 'send-agree'; setFocusTick((tick) => tick + 1);
      showToast({ title: 'Please confirm there are no prohibited items', type: 'error' });
      return;
    }
    if (!quoteCurrent || !quote) {
      showToast({ title: quoteFailed ? 'We could not get the price. Retry the fee, then book.' : 'Getting your price. Try again in a moment.', type: 'error' });
      return;
    }
    if (inFlight.current) return;
    const request = bookingRequest(form, extras, days);
    const signature = JSON.stringify(request);
    // One key per booking attempt: a retry of the same details reuses it, changed details get a new one.
    if (!attempt.current || attempt.current.signature !== signature) attempt.current = { signature, key: newIdempotencyKey() };
    inFlight.current = true; setSubmitting(true); setBookingError(null); setBanner('');
    try {
      const result = await customerApi.createDelivery(request, { idempotencyKey: attempt.current.key });
      attempt.current = null;
      setBooking({ result, quote, extras });
      void Promise.all([
        client.invalidateQueries({ queryKey: ['customer-dashboard'] }),
        client.invalidateQueries({ queryKey: ['customer-parcels'] }),
        client.invalidateQueries({ queryKey: ['customer-receipts'] }),
        invalidateAfterBooking(client),
      ]);
    } catch (error) {
      const failure = customerApi.toBookingError(error);
      setBookingError(failure);
      if (failure.kind === 'conflict') attempt.current = null;
      if (failure.kind === 'validation') {
        const { fieldErrors, unmapped } = mapServerFieldErrors(failure.fieldErrors);
        setErrors(fieldErrors);
        const target = STEP_FIELDS.findIndex((names) => names.some((name) => fieldErrors[name]));
        setBanner(unmapped.length || target < 0 ? 'Some booking details are missing or invalid. Please check your details.' : failure.message || 'Please correct the highlighted fields.');
        if (target >= 0) { focusField.current = STEP_FIELDS[target]!.find((name) => fieldErrors[name]) ?? null; goTo(target); }
      }
    } finally {
      inFlight.current = false; setSubmitting(false);
    }
  };

  const next = (event?: FormEvent) => {
    event?.preventDefault();
    if (step < 2) { if (check(step)) goTo(step + 1); else setFocusTick((tick) => tick + 1); return; }
    void confirm();
  };

  const sendAnother = () => {
    setForm((previous) => ({ ...EMPTY_FORM, senderName: previous.senderName, pickupAddress: previous.pickupAddress, pickupPhone: previous.pickupPhone }));
    setExtras(defaultExtras(new Date()));
    setErrors({}); setExtraErrors({}); setAgree(false); setAgreeError(false); setBanner(''); setBookingError(null); setBooking(null);
    attempt.current = null;
    goTo(0);
  };

  // Steps before the current one show ✓ or a red "!"; once booked, all three are done.
  const current = booking ? STEP_LABELS.length : step;
  const steps = STEP_LABELS.map((label, index) => ({ label, state: index < current ? (booking || stepComplete(index) ? 'ok' as const : 'warn' as const) : 'todo' as const }));
  const blocked = bookingError?.kind === 'unauthorized' || bookingError?.kind === 'forbidden';
  const day = days.find((entry) => entry.value === extras.pickupDay);

  return (
    <div className="sw-page">
      <div className="sw-head">
        <div>
          <p className="sw-crumb">Send parcel</p>
          <h1 className="sw-h1">Book a <em className="sw-serif">doorstep pickup</em></h1>
          <p className="sw-sub">Island-wide pickup and delivery. You see the fee before you confirm.</p>
        </div>
      </div>
      <div className="sw-grid">
        <div className="sw-c8">
          <WizardSteps steps={steps} current={current} onSelect={(index) => { if (index !== step) goTo(index); }} disabled={!!booking} />
          <Card>
            <form className="sw-card-b" noValidate onSubmit={next} aria-label="Book a pickup">
              {booking ? (
                <Booked booking={booking} days={days} doneRef={doneRef} onSendAnother={sendAnother} destinationType={form.destinationType} />
              ) : (
                <div ref={paneRef} tabIndex={-1} className="sw-wpane" key={step} role="group" aria-label={`Step ${step + 1} of 3: ${STEP_LABELS[step]}`}>
                  {banner && <div className="sw-alert" role="alert"><AlertCircle {...iconProps} /><div>{banner}</div></div>}
                  {step === 0 && <AddressesStep form={form} errors={errors} update={update} blur={blur} />}
                  {step === 1 && (
                    <ParcelStep form={form} errors={errors} update={update} blur={blur} extras={extras} extraErrors={extraErrors}
                      updateExtras={updateExtras} days={days} now={now} />
                  )}
                  {step === 2 && (
                    <ReviewStep form={form} extras={extras} day={day} quote={quote} quoteLoading={quoteLoading} quoteFailed={quoteFailed}
                      onRetryQuote={() => void estimate.refetch()} onEdit={goTo} onPayment={(payment) => updateExtras({ payment })}
                      agree={agree} agreeError={agreeError} onAgree={(value) => { setAgree(value); if (value) setAgreeError(false); }}
                      bookingError={bookingError} submitting={submitting} onRetry={() => void confirm()} onSignIn={() => void login('/customer/send')} />
                  )}
                </div>
              )}
              {!booking && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 18 }}>
                  <Button variant="ghost" onClick={() => goTo(step - 1)} style={{ visibility: step === 0 ? 'hidden' : 'visible' }} disabled={submitting} aria-hidden={step === 0 || undefined} tabIndex={step === 0 ? -1 : undefined}>
                    <ArrowLeft {...iconProps} />Back
                  </Button>
                  <Button variant="accent" type="submit" disabled={submitting || (step === 2 && blocked)} aria-busy={submitting || undefined}>
                    {step === 0 && <>Continue to parcel details <ArrowRight {...iconProps} /></>}
                    {step === 1 && <>Review booking <ArrowRight {...iconProps} /></>}
                    {step === 2 && (submitting ? <>Booking…</> : <>Confirm &amp; book pickup <Check {...iconProps} /></>)}
                  </Button>
                </div>
              )}
            </form>
          </Card>
        </div>
        <aside className="sw-c4" aria-label="Fee summary">
          <SendFeeSummary quote={quote} loading={quoteLoading} failed={quoteFailed} onRetry={() => void estimate.refetch()} retrying={estimate.isFetching} />
        </aside>
      </div>
    </div>
  );
}

type StepProps = {
  form: SendParcelForm; errors: FieldErrors; update: (name: FieldName, value: string) => void; blur: (name: FieldName) => void;
};

function TextField({ name, label, form, errors, update, blur, ...input }: StepProps & {
  name: FieldName; label: string; placeholder?: string; autoComplete?: string; type?: string; inputMode?: 'tel' | 'decimal';
}) {
  const error = errors[name];
  return (
    <Field id={name} label={label} error={error}>
      <Input id={name} value={form[name]} invalid={!!error} required aria-describedby={describedBy(name, error)}
        onChange={(event) => update(name, event.target.value)} onBlur={() => blur(name)} {...input} />
    </Field>
  );
}

function AddressesStep(props: StepProps) {
  return (
    <>
      <h2 className="sw-sub-h"><MapPin {...iconProps} />Pickup</h2>
      <TextField {...props} name="pickupAddress" label="Pickup address" placeholder="Street address, building, floor…" autoComplete="section-pickup street-address" />
      <div className="sw-row2">
        <TextField {...props} name="senderName" label="Contact name" autoComplete="section-pickup name" />
        <TextField {...props} name="pickupPhone" label="Contact phone" placeholder="077 123 4567" type="tel" inputMode="tel" autoComplete="section-pickup tel" />
      </div>
      <hr className="sw-sep" />
      <h2 className="sw-sub-h"><Home {...iconProps} />Drop-off</h2>
      <TextField {...props} name="dropoffAddress" label="Drop-off address" placeholder="Recipient street address, city…" autoComplete="section-recipient street-address" />
      <div className="sw-row2">
        <TextField {...props} name="recipientName" label="Recipient name" placeholder="Full name" autoComplete="section-recipient name" />
        <TextField {...props} name="recipientPhone" label="Recipient phone" placeholder="071 987 6543" type="tel" inputMode="tel" autoComplete="section-recipient tel" />
      </div>
    </>
  );
}

function ParcelStep({ extras, extraErrors, updateExtras, days, now, ...props }: StepProps & {
  extras: BookingExtras; extraErrors: ExtraErrors; updateExtras: (patch: Partial<BookingExtras>) => void; days: PickupDay[]; now: Date;
}) {
  const { form, errors, update, blur } = props;
  const weightError = errors.weightKg;
  const day = days.find((entry) => entry.value === extras.pickupDay);
  const open = availableSlots(day, now);
  const room = noteRoom(extras, days);
  const used = codePoints(extras.note.trim());
  const changeDay = (value: string) => {
    const slots = availableSlots(days.find((entry) => entry.value === value), now);
    updateExtras({ pickupDay: value, ...(slots.includes(extras.slot) ? {} : { slot: slots[0] ?? extras.slot }) });
  };
  return (
    <>
      <h2 className="sw-sub-h" id="send-size"><Package {...iconProps} />Size &amp; weight</h2>
      <Segmented label="Parcel size" value={form.parcelSize} onChange={(value) => update('parcelSize', value)} options={SIZES} columns={3} />
      <div className="sw-row2" style={{ marginTop: 14 }}>
        <Field id="weightKg" label="Weight (kg)" error={weightError}>
          <Input id="weightKg" type="number" inputMode="decimal" min={0.1} max={20} step={0.1} required value={form.weightKg} invalid={!!weightError}
            aria-describedby={describedBy('weightKg', weightError)} onChange={(event) => update('weightKg', event.target.value)} onBlur={() => blur('weightKg')} />
        </Field>
        <Field id="destinationType" label="Destination">
          <Select id="destinationType" value={form.destinationType} onChange={(event) => update('destinationType', event.target.value)}>
            <option value="OTHER_DISTRICT">Another district</option>
            <option value="SAME_CITY">Same city</option>
          </Select>
        </Field>
      </div>
      <hr className="sw-sep" />
      <h2 className="sw-sub-h" id="send-contents"><Receipt {...iconProps} />What are you sending?</h2>
      <ChoiceChips className="sw-field" type="radio" name="send-contents" labelledBy="send-contents" options={CONTENTS} value={extras.contents}
        onChange={(value) => updateExtras({ contents: value as string })} />
      <div className="sw-row2">
        <Field id="declaredValue" label="Declared value" optional="(optional)" hint="Noted on your booking for reference." error={extraErrors.declaredValue}>
          <div className="sw-money"><span aria-hidden="true">LKR</span>
            <Input id="declaredValue" type="number" inputMode="decimal" min={0} step={100} placeholder="0" value={extras.declaredValue}
              invalid={!!extraErrors.declaredValue} aria-describedby={describedBy('declaredValue', extraErrors.declaredValue, true)}
              onChange={(event) => updateExtras({ declaredValue: event.target.value })} />
          </div>
        </Field>
        <div className="sw-field">
          <span className="sw-label" id="send-handling">Handling</span>
          <ChoiceChips type="checkbox" name="send-handling" labelledBy="send-handling" options={HANDLING} value={extras.handling}
            onChange={(value) => updateExtras({ handling: value as string[] })} />
        </div>
      </div>
      <hr className="sw-sep" />
      <h2 className="sw-sub-h"><Calendar {...iconProps} />Pickup time</h2>
      <div className="sw-row2">
        <Field id="pickupDay" label="Pickup date" hint="Choose an available date" error={extraErrors.pickupDay}>
          <Input id="pickupDay" type="date" value={extras.pickupDay} min={days[0]?.value} max={days.at(-1)?.value}
            onChange={(event) => {
              const value = event.target.value;
              if (days.some((entry) => entry.value === value)) changeDay(value);
            }} />
        </Field>
        <div className="sw-field">
          <span className="sw-label" aria-hidden="true">Time slot</span>
          <Segmented label="Time slot" value={extras.slot} onChange={(slot) => updateExtras({ slot })} columns={3}
            options={SLOTS.map((slot) => ({ value: slot.value, label: slot.label, sub: slot.sub, disabled: !open.includes(slot.value) }))} />
        </div>
      </div>
      <Field id="courierNote" label="Note for the courier" optional="(optional)" error={extraErrors.note}
        hint={<span className="sw-counter">{Math.max(0, room - used)} characters left</span>}>
        <Textarea id="courierNote" style={{ minHeight: 80 }} placeholder="Gate code, landmark, best time to call…" value={extras.note}
          invalid={!!extraErrors.note} aria-describedby={describedBy('courierNote', extraErrors.note, true)}
          onChange={(event) => updateExtras({ note: event.target.value })} />
      </Field>
    </>
  );
}

function ReviewStep({ form, extras, day, quote, quoteLoading, quoteFailed, onRetryQuote, onEdit, onPayment, agree, agreeError, onAgree, bookingError, submitting, onRetry, onSignIn }: {
  form: SendParcelForm; extras: BookingExtras; day?: PickupDay; quote?: FeeEstimateResponse; quoteLoading: boolean; quoteFailed: boolean; onRetryQuote: () => void;
  onEdit: (step: number) => void; onPayment: (payment: BookingExtras['payment']) => void; agree: boolean; agreeError: boolean; onAgree: (value: boolean) => void;
  bookingError: BookingError | null; submitting: boolean; onRetry: () => void; onSignIn: () => void;
}) {
  const value = parseDeclaredValue(extras.declaredValue);
  const destination = DESTINATION_OPTIONS.find((entry) => entry.value === form.destinationType)?.label;
  const edit = (target: number, what: string) => (
    <Button variant="ghost" size="sm" onClick={() => onEdit(target)} aria-label={`Edit ${what}`}><Pencil {...iconProps} />Edit</Button>
  );
  return (
    <>
      <h2 className="sw-card-t">Review &amp; confirm</h2>
      <p className="sw-card-d" style={{ marginBottom: 16 }}>Check the details below. You can edit any section before booking.</p>
      <BookingAlert error={bookingError} submitting={submitting} onRetry={onRetry} onSignIn={onSignIn} />
      <section className="sw-rv" aria-labelledby="rv-route">
        <div className="sw-rv-h"><h3 id="rv-route"><MapPin {...iconProps} />Route</h3>{edit(0, 'route')}</div>
        <div className="sw-rv-route">
          <span className="dotc" aria-hidden="true" />
          <p><small>Pickup</small>{shown(form.pickupAddress)}<span>{shown(form.senderName)} · {shown(form.pickupPhone)}</span></p>
          <span className="vl" aria-hidden="true" /><span />
          <span className="dotc end" aria-hidden="true" />
          <p><small>Drop-off · {destination}</small>{shown(form.dropoffAddress)}<span>{shown(form.recipientName)} · {shown(form.recipientPhone)}</span></p>
        </div>
      </section>
      <section className="sw-rv" aria-labelledby="rv-parcel">
        <div className="sw-rv-h"><h3 id="rv-parcel"><Package {...iconProps} />Parcel</h3>{edit(1, 'parcel')}</div>
        <dl className="sw-kv">
          <div><dt>Size</dt><dd>{sizeLabel(form.parcelSize)}</dd></div>
          <div><dt>Weight</dt><dd>{form.weightKg.trim() ? `${form.weightKg.trim()} kg` : <Missing />}</dd></div>
          <div><dt>Contents</dt><dd>{extras.contents}</dd></div>
          <div><dt>Declared value</dt><dd>{value ? formatMoney(value) : 'Not declared'}</dd></div>
          <div><dt>Handling</dt><dd>{extras.handling.length ? extras.handling.join(', ') : 'Standard'}</dd></div>
          <div><dt>Courier note</dt><dd>{extras.note.trim() || '—'}</dd></div>
        </dl>
      </section>
      <section className="sw-rv" aria-labelledby="rv-time">
        <div className="sw-rv-h"><h3 id="rv-time"><Calendar {...iconProps} />Pickup schedule</h3>{edit(1, 'pickup schedule')}</div>
        <dl className="sw-kv">
          <div><dt>Pickup date</dt><dd>{day?.label ?? <Missing />}</dd></div>
          <div><dt>Time slot</dt><dd>{extras.slot}</dd></div>
          <div><dt>Est. delivery</dt><dd>{deliveryDays(quote?.estimatedDays)}</dd></div>
        </dl>
      </section>
      <section className="sw-rv" aria-labelledby="rv-pay">
        <div className="sw-rv-h"><h3 id="rv-pay"><Wallet {...iconProps} />Payment method</h3></div>
        <ChoiceCards name="send-payment" labelledBy="rv-pay" value={extras.payment} onChange={onPayment}
          options={PAYMENTS.map((payment, index) => ({ ...payment, icon: PAYMENT_ICONS[payment.value], hot: index === 0 }))} />
      </section>
      <section className="sw-rv" aria-labelledby="rv-price">
        <div className="sw-rv-h"><h3 id="rv-price"><Receipt {...iconProps} />Price</h3><Badge tone="ok">Fixed price</Badge></div>
        {quoteFailed ? (
          <div role="alert" className="sw-fee-row" style={{ alignItems: 'center' }}>
            <span>Could not calculate the fee.</span>
            <Button variant="ghost" size="sm" onClick={onRetryQuote}><RefreshCw {...iconProps} />Retry</Button>
          </div>
        ) : (
          <FeeRows quote={quote} loading={quoteLoading} totalLabel="Total to pay"
            labels={{ base: sizeLabel(form.parcelSize), weight: form.weightKg.trim() ? `${form.weightKg.trim()} kg` : undefined }} />
        )}
      </section>
      <label className={cn('sw-agree', agreeError && 'bad')} htmlFor="send-agree">
        <Checkbox id="send-agree" checked={agree} onChange={(event) => onAgree(event.target.checked)}
          aria-invalid={agreeError || undefined} aria-describedby={agreeError ? 'send-agree-error' : undefined} />
        <span>I confirm the parcel has <b>no prohibited items</b> (cash, weapons, flammables, live animals) and the details above are correct.</span>
      </label>
      {agreeError && <div className="sw-err-t" id="send-agree-error" role="alert">Confirm there are no prohibited items to book.</div>}
    </>
  );
}

function BookingAlert({ error, submitting, onRetry, onSignIn }: { error: BookingError | null; submitting: boolean; onRetry: () => void; onSignIn: () => void }) {
  if (!error || error.kind === 'validation') return null;
  if (error.kind === 'unauthorized') {
    return (
      <div className="sw-alert" role="alert"><AlertCircle {...iconProps} />
        <div><b>Session expired</b><p>{error.message}</p></div>
        <Button variant="dark" size="sm" onClick={onSignIn}>Sign in again</Button>
      </div>
    );
  }
  if (error.kind === 'unavailable') {
    return (
      <div className="sw-alert" role="alert"><AlertCircle {...iconProps} />
        <div><b>{error.message}</b><p>Your details are kept. Retry to book again.</p></div>
        <Button variant="outline" size="sm" onClick={onRetry} disabled={submitting}><RefreshCw {...iconProps} />Retry booking</Button>
      </div>
    );
  }
  return <div className="sw-alert" role="alert"><AlertCircle {...iconProps} /><div><b>{error.message}</b></div></div>;
}

function Booked({ booking, days, doneRef, onSendAnother, destinationType }: {
  booking: { result: ParcelBookingResponse; quote: FeeEstimateResponse; extras: BookingExtras }; days: PickupDay[];
  doneRef: RefObject<HTMLHeadingElement>; onSendAnother: () => void; destinationType: string;
}) {
  const { result, quote, extras } = booking;
  const ref = result.trackingRef;
  const day = days.find((entry) => entry.value === extras.pickupDay);
  const when = !day ? 'on the chosen day' : day.offset === 0 ? 'today' : day.offset === 1 ? 'tomorrow' : `on ${day.short}`;
  const fee = formatMoney(result.fee, result.currency);
  const trackState: TrackLocationState = { justBooked: true, parcel: bookedParcel(result, destinationType) };
  return (
    <div className="sw-success">
      <div className="big" aria-hidden="true"><Check {...iconProps} /></div>
      <h2 className="sw-card-t" style={{ fontSize: 20 }} tabIndex={-1} ref={doneRef}>Pickup booked!</h2>
      <p className="sw-dim">A courier will collect it {when} · {extras.slot}. Pay {fee} by {extras.payment.toLowerCase()}.</p>
      {result.fee !== quote.fee && (
        <p className="sw-dim" style={{ marginTop: 6 }}>The confirmed fee ({fee}) differs from the earlier quote ({formatMoney(quote.fee, quote.currency)}).</p>
      )}
      <div className="sw-refbox"><span className="sw-mono" aria-label="Tracking number">{ref}</span><CopyRefButton trackingRef={ref} /></div>
      <div className="sw-actions" style={{ justifyContent: 'center' }}>
        <ButtonLink variant="dark" to={`/customer/track/${encodeURIComponent(ref)}`} state={trackState}>Track this parcel</ButtonLink>
        <ButtonLink variant="outline" to={`/customer/receipts?ref=${encodeURIComponent(ref)}`}>View receipt</ButtonLink>
        <Button variant="ghost" onClick={onSendAnother}>Send another</Button>
      </div>
    </div>
  );
}
