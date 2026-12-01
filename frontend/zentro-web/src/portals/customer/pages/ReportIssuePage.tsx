import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Check, CircleCheck, Headset, MessageSquare, Receipt, Send, Truck, UserRound } from 'lucide-react';
import { Input as BaseInput } from '@/shared/ui';
import { ApiClientError } from '@/shared/api/apiClient';
import { useAuth } from '@/shared/auth/useAuth';
import { principalCacheScope } from '@/shared/api/queryKeys';
import * as customerApi from '../services/customerApi';
import { packReportMessage, rememberTicket, useStoredTickets } from '../services/supportTickets';
import type { SupportMessagePayload, SupportTicket } from '../services/types';
import { TRACKING_REF_INPUT, formatShortDate } from '../services/parcelView';
import { useToast } from '../components/Toast';
import { Badge, Button, ButtonLink, Card, CardHeader, Field, Input, Select, Skeleton, Textarea, cn, describedBy, iconProps } from '../ui';

type Category = SupportMessagePayload['category'];

const CATEGORIES: readonly { value: Category; title: string; description: string; icon: ReactNode; hot?: boolean }[] = [
  { value: 'delivery', title: 'Delivery', description: 'Late, lost, damaged or wrong address', icon: <Truck {...iconProps} />, hot: true },
  { value: 'billing', title: 'Billing', description: 'Wrong charge or receipt problem', icon: <Receipt {...iconProps} /> },
  { value: 'account', title: 'Account', description: 'Login, profile or business account', icon: <UserRound {...iconProps} /> },
  { value: 'general', title: 'General', description: 'Feedback or anything else', icon: <MessageSquare {...iconProps} /> },
];
const PROBLEM_TYPES = ['Parcel is late', 'Parcel is damaged', 'Parcel is lost', "Courier didn't arrive", 'Wrong delivery address', 'Other'] as const;
const SUBJECT_MAX = 200;
const MESSAGE_MIN = 10;
const MESSAGE_MAX = 4000;


const isCategory = (value: string | null): value is Category => CATEGORIES.some((category) => category.value === value);

function statusTone(status?: string) {
  if (status === 'Resolved') return 'ok' as const;
  if (status === 'In progress') return 'info' as const;
  return 'warn' as const;
}

function validate(subject: string, message: string) {
  const errors: { subject?: string; message?: string } = {};
  if (!subject.trim()) errors.subject = 'Add a short subject.';
  if (message.trim().length < MESSAGE_MIN) errors.message = 'Please write at least 10 characters.';
  return errors;
}

/**
 * Design "Support · Report an issue": category, tracking number (the customer's own parcels), problem type,
 * subject and message, sent with S5 POST /api/v1/support/tickets. Urgency, contact channel and photos have no
 * backend fields and are hidden. "My reports" lists the tickets sent from this device (see supportTickets.ts).
 */
export function ReportIssuePage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [params] = useSearchParams();
  const prefillRef = params.get('ref')?.trim().toUpperCase() ?? '';
  const prefillCat = params.get('cat');

  const [category, setCategory] = useState<Category>(isCategory(prefillCat) ? prefillCat : 'delivery');
  const [trackingRef, setTrackingRef] = useState(TRACKING_REF_INPUT.test(prefillRef) ? prefillRef : '');
  const [problemType, setProblemType] = useState<string>(PROBLEM_TYPES[0]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<{ subject?: string; message?: string }>({});
  const [sent, setSent] = useState<SupportTicket | null>(null);

  const parcels = useQuery({
    queryKey: ['customer-report-parcels', principalCacheScope(user?.id)],
    queryFn: ({ signal }) => customerApi.listParcels({ page: 1, limit: 50 }, signal),
    staleTime: 60000,
  });
  const refs = useMemo(() => {
    const own = (parcels.data?.parcels ?? []).map((parcel) => parcel.trackingRef).filter(Boolean);
    return trackingRef && !own.includes(trackingRef) ? [trackingRef, ...own] : own;
  }, [parcels.data, trackingRef]);

  // The packed "[type] " prefix counts towards S5's 4000-character limit.
  const messageMax = MESSAGE_MAX - packReportMessage(problemType, '').length;

  const send = useMutation({
    mutationFn: () => customerApi.sendSupportMessage({
      category, subject: subject.trim(), message: packReportMessage(problemType, message),
      ...(trackingRef ? { trackingRef } : {}),
    }),
    onSuccess: (ticket) => {
      if (user?.id && ticket.id) rememberTicket(user.id, ticket.id);
      setSent(ticket);
      setSubject(''); setMessage(''); setErrors({});
      showToast({ title: `Report sent to dispatcher · ${ticket.ticketNumber}`, type: 'success' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found = validate(subject, message);
    setErrors(found);
    if (found.subject) { document.getElementById('report-subject')?.focus(); return; }
    if (found.message) { document.getElementById('report-message')?.focus(); return; }
    send.mutate();
  };

  const sendError = send.error instanceof ApiClientError ? send.error : undefined;
  const serverFieldErrors = sendError?.fieldErrors ?? {};
  const subjectError = errors.subject ?? serverFieldErrors.subject;
  const messageError = errors.message ?? serverFieldErrors.message;

  return (
    <div className="sw-page">
      <div className="sw-head">
        <div>
          <p className="sw-crumb">Support · Report an issue</p>
          <h1 className="sw-h1">Report a <em className="sw-serif">problem</em></h1>
          <p className="sw-sub">Tell us what happened. Your report is sent to the dispatch team right away.</p>
        </div>
        <ButtonLink variant="ghost" to="/customer/support"><ArrowLeft {...iconProps} />Back to support</ButtonLink>
      </div>
      <div className="sw-grid">
        <Card className="sw-c7">
          <form className="sw-card-b" noValidate onSubmit={submit} aria-label="Report an issue">
            {send.isError && (
              <div className="sw-alert" role="alert">
                <div>{sendError?.response?.status === 400 || sendError?.response?.status === 422
                  ? 'Check the highlighted fields and try again.' : "We couldn't send your report. Check your connection and try again."}</div>
              </div>
            )}
            <span className="sw-label" id="report-category-label">What is the issue about?</span>
            <div className="sw-cat sw-field" role="radiogroup" aria-labelledby="report-category-label">
              {CATEGORIES.map((option) => (
                <label key={option.value}>
                  <BaseInput type="radio" name="report-category" value={option.value} className="sw-choice-input"
                    checked={category === option.value} onChange={() => setCategory(option.value)} />
                  <span className={cn('sw-n-ic', option.hot && 'hot')} aria-hidden="true">{option.icon}</span>
                  <div><b>{option.title}</b><span>{option.description}</span></div>
                </label>
              ))}
            </div>
            <div className="sw-row2">
              <Field id="report-ref" label="Tracking number" optional="(optional)">
                <Select id="report-ref" value={trackingRef} onChange={(event) => setTrackingRef(event.target.value)} aria-busy={parcels.isPending || undefined}>
                  <option value="">Not about a parcel</option>
                  {refs.map((ref) => <option key={ref} value={ref}>{ref}</option>)}
                </Select>
              </Field>
              <Field id="report-type" label="Problem type">
                <Select id="report-type" value={problemType} onChange={(event) => setProblemType(event.target.value)}>
                  {PROBLEM_TYPES.map((type) => <option key={type}>{type}</option>)}
                </Select>
              </Field>
            </div>
            <Field id="report-subject" label="Subject" error={subjectError}>
              <Input id="report-subject" value={subject} maxLength={SUBJECT_MAX} aria-required="true" invalid={!!subjectError}
                placeholder="Short summary, e.g. Parcel not delivered on time" aria-describedby={describedBy('report-subject', subjectError)}
                onChange={(event) => { setSubject(event.target.value); setErrors((previous) => ({ ...previous, subject: undefined })); }} />
            </Field>
            <div className="sw-field">
              <label className="sw-label" htmlFor="report-message">Describe what happened</label>
              <Textarea id="report-message" value={message} maxLength={messageMax} aria-required="true" invalid={!!messageError}
                placeholder="What happened, when, and what you'd like us to do…"
                aria-describedby={messageError ? 'report-message-error report-message-count' : 'report-message-count'}
                onChange={(event) => { setMessage(event.target.value); setErrors((previous) => ({ ...previous, message: undefined })); }} />
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                {messageError && <div className="sw-err-t" id="report-message-error" role="alert">{messageError}</div>}
                <span className="sw-hint" id="report-message-count" style={{ marginLeft: 'auto' }}>{message.length} / {messageMax}</span>
              </div>
            </div>
            <div className="sw-sep" />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div className="sw-flow"><Headset {...iconProps} />Sent to <b>Dispatcher on duty</b></div>
              <Button variant="accent" type="submit" disabled={send.isPending} aria-busy={send.isPending || undefined}>
                <Send {...iconProps} />{send.isPending ? 'Sending…' : 'Send to dispatcher'}
              </Button>
            </div>
          </form>
        </Card>
        <aside className="sw-c5 sw-stack" aria-label="Your reports">
          {sent && <SentCard ticket={sent} />}
          <MyReports />
          <Card>
            <div className="sw-card-b">
              <h2 className="sw-card-t" style={{ marginBottom: 10 }}>What happens next</h2>
              <ul className="sw-tl" style={{ padding: 0 }}>
                <li className="done"><span className="sw-n-ic hot" aria-hidden="true"><Send {...iconProps} /></span><div><div className="t">You send the report</div><div className="d">You get a ticket number right away</div></div><span /></li>
                <li><span className="sw-n-ic" aria-hidden="true"><Headset {...iconProps} /></span><div><div className="t">Dispatcher reviews it</div><div className="d">They check the parcel, courier and route</div></div><span /></li>
                <li><span className="sw-n-ic" aria-hidden="true"><CircleCheck {...iconProps} /></span><div><div className="t">Resolved</div><div className="d">You&apos;re notified with the outcome</div></div><span /></li>
              </ul>
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function SentCard({ ticket }: { ticket: SupportTicket }) {
  return (
    <Card>
      <div className="sw-card-b" role="status">
        <div className="sw-person">
          <span className="sw-p-av sw-p-av-ok" aria-hidden="true"><Check {...iconProps} /></span>
          <div>
            <div className="sw-p-n">Report sent to dispatcher</div>
            <div className="sw-p-m">Ticket <span className="sw-mono sw-ink">{ticket.ticketNumber}</span> · {ticket.category} · {ticket.status}</div>
          </div>
        </div>
        <div className="sw-flow sw-flow-pills" style={{ marginTop: 14 }}>
          <span className="on"><Check {...iconProps} />Sent</span><ArrowRight {...iconProps} />
          <span>Dispatcher reviewing</span><ArrowRight {...iconProps} /><span className="later">Resolved</span>
        </div>
        <p className="sw-dim" style={{ fontSize: 12.5, marginTop: 12 }}>We&apos;ll notify you in the app when the dispatcher replies.</p>
      </div>
    </Card>
  );
}

function MyReports() {
  const { ids, results } = useStoredTickets();
  return (
    <Card>
      <CardHeader title="My reports" description="Reports sent from this device" />
      {ids.length === 0 ? (
        <p className="sw-dim" style={{ fontSize: 13, padding: '0 22px 18px' }}>No reports sent from this device yet.</p>
      ) : (
        <ul className="sw-rc-list sw-report-list">
          {ids.map((id, index) => {
            const result = results[index];
            const ticket = result?.data;
            if (!result || result.isPending) return <li key={id} aria-busy="true"><Skeleton width="60%" height={16} /></li>;
            if (result.isError || !ticket) {
              return (
                <li key={id}>
                  <div><div className="sw-report-sub">Couldn&apos;t load this report</div><div className="sw-dim sw-report-meta">Check your connection.</div></div>
                  <Button size="sm" variant="ghost" onClick={() => void result.refetch()}>Retry</Button>
                </li>
              );
            }
            return (
              <li key={id}>
                <div>
                  <div className="sw-report-sub">{ticket.subject}</div>
                  <div className="sw-dim sw-report-meta"><span className="sw-mono">{ticket.ticketNumber}</span> · {ticket.trackingRef || 'General'} · {formatShortDate(ticket.createdAt)}</div>
                </div>
                <Badge tone={statusTone(ticket.status)}>{ticket.status}</Badge>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export default ReportIssuePage;
