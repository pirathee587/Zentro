import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { Download, Flag, Printer, Receipt as ReceiptIcon, Search, Truck } from 'lucide-react';
import logo from '@/assets/zentro-logo.png';
import { useAuth } from '@/shared/auth/useAuth';
import { principalCacheScope } from '@/shared/api/queryKeys';
import * as customerApi from '../services/customerApi';
import type { Parcel, Receipt } from '../services/types';
import { formatMoney } from '../services/formatters';
import { formatLongDate, formatShortDate, isFailed, place, sizeLabel, statusBadge, weightLabel } from '../services/parcelView';
import { useToast } from '../components/Toast';
import {
  Badge, Button, ButtonLink, Card, CardHeader, EmptyState, ErrorState, PlainButton, Select, Skeleton, cn, iconProps,
} from '../ui';

const ZONE = 'Asia/Colombo';
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: ZONE });
const monthKey = (iso: string) => { const date = new Date(iso); return Number.isNaN(date.getTime()) ? 'unknown' : MONTH.format(date); };

/** Sums receipt totals per currency, e.g. "LKR 8,700" (or "LKR 8,700 + USD 12"). Display only: no pricing. */
function totals(receipts: Receipt[]): string {
  const byCurrency = new Map<string, number>();
  for (const receipt of receipts) byCurrency.set(receipt.currency || 'LKR', (byCurrency.get(receipt.currency || 'LKR') ?? 0) + receipt.amount);
  return [...byCurrency].map(([currency, amount]) => formatMoney(amount, currency)).join(' + ');
}

/**
 * Payment badge from the status S2 records. Only a recorded payment gets a badge: "Paid" (green) or
 * "Payment pending". Unknown / not recorded shows no badge, and the amount is labelled "Total", never "Total paid".
 */
function paymentBadge(status?: string) {
  if (status === 'Paid') return { tone: 'ok' as const, label: 'Paid' };
  if (status === 'Pending') return { tone: 'warn' as const, label: 'Payment pending' };
  return null;
}

/**
 * Design "Receipts & payments": receipts list (by month) and the receipt paper with Download PDF, Print and
 * Report a billing issue. Receipts come from S2 (`/parcels/mine/receipts`, delivered parcels only); route, size
 * and phone come from the customer's delivered parcels (`/parcels/mine`).
 */
export function ReceiptsPage() {
  const [params, setParams] = useSearchParams();
  const { user, login } = useAuth();
  const scope = principalCacheScope(user?.id);
  const wanted = (params.get('ref') ?? params.get('trackingRef') ?? '').trim().toUpperCase();
  const [month, setMonth] = useState<string | null>(null);

  const receipts = useQuery({
    queryKey: ['customer-receipts', scope],
    queryFn: ({ signal }) => customerApi.listReceipts(signal),
    staleTime: 30000,
  });
  const parcels = useQuery({
    queryKey: ['customer-parcels', scope, { page: 1, size: 50, status: 'DELIVERED', q: '' }],
    queryFn: ({ signal }) => customerApi.listParcels({ page: 1, limit: 50, status: 'DELIVERED' }, signal),
    staleTime: 30000,
  });
  const list = useMemo(() => [...(receipts.data ?? [])].sort((a, b) => b.date.localeCompare(a.date)), [receipts.data]);
  const byRef = useMemo(() => new Map((parcels.data?.parcels ?? []).map((parcel) => [parcel.trackingRef, parcel])), [parcels.data]);

  const requested = wanted ? list.find((receipt) => receipt.trackingRef.toUpperCase() === wanted) : undefined;
  const selected = wanted ? requested : list[0];
  const months = useMemo(() => [...new Set(list.map((receipt) => monthKey(receipt.date)))], [list]);
  const shownMonth = month && months.includes(month) ? month : selected ? monthKey(selected.date) : months[0];
  const inMonth = list.filter((receipt) => monthKey(receipt.date) === shownMonth);

  const select = (receipt: Receipt) => setParams((previous) => { const next = new URLSearchParams(previous); next.delete('trackingRef'); next.set('ref', receipt.trackingRef); return next; }, { replace: true });
  const status = isAxiosError(receipts.error) ? receipts.error.response?.status : undefined;

  return (
    <div className="sw-page">
      <div className="sw-head">
        <div>
          <p className="sw-crumb">Receipts</p>
          <h1 className="sw-h1">Receipts &amp; <em className="sw-serif">payments</em></h1>
          <p className="sw-sub">Download a receipt for any booking.</p>
        </div>
      </div>
      {receipts.isPending ? (
        <div className="sw-grid" aria-busy="true">
          <Card className="sw-c4"><div className="sw-card-h"><Skeleton width={160} height={20} /></div><div style={{ padding: '6px 22px 18px' }}>{[0, 1, 2].map((key) => <div key={key} style={{ marginBottom: 8 }}><Skeleton height={48} width="100%" /></div>)}</div></Card>
          <Card className="sw-c8 sw-receipt"><Skeleton height={260} width="100%" /></Card>
        </div>
      ) : status === 401 || status === 403 ? (
        <Card><div role="alert"><EmptyState tone="err" icon={<ReceiptIcon {...iconProps} />} title="Your session has expired"
          description="Sign in again to see your receipts." actions={<Button variant="dark" size="sm" onClick={() => void login('/customer/receipts')}>Sign in again</Button>} /></div></Card>
      ) : receipts.isError ? (
        <Card><ErrorState title="We couldn't load your receipts" onRetry={() => void receipts.refetch()} retrying={receipts.isFetching} /></Card>
      ) : list.length === 0 && !wanted ? (
        <Card><EmptyState icon={<ReceiptIcon {...iconProps} />} title="No receipts yet" description="A receipt is ready once a parcel is delivered."
          actions={<ButtonLink variant="accent" size="sm" to="/customer/send">Send a parcel</ButtonLink>} /></Card>
      ) : (
        <div className="sw-grid">
          <Card className="sw-c4" aria-labelledby="rc-month">
            <CardHeader titleId="rc-month" title={shownMonth ?? 'Receipts'}
              description={inMonth.length ? `Total ${totals(inMonth)} · ${inMonth.length} ${inMonth.length === 1 ? 'receipt' : 'receipts'}` : 'No receipts'}
              actions={months.length > 1 ? (
                <Select aria-label="Month" value={shownMonth} onChange={(event) => setMonth(event.target.value)} style={{ height: 34, width: 'auto', fontSize: 12.5, padding: '0 30px 0 10px' }}>
                  {months.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
                </Select>
              ) : undefined} />
            <ul className="sw-rc-list" aria-label={`Receipts, ${shownMonth}`}>
              {inMonth.map((receipt) => {
                const parcel = byRef.get(receipt.trackingRef);
                const on = receipt === selected;
                return (
                  <li key={receipt.id}>
                    <PlainButton className={cn('sw-rc-item', on && 'on')} aria-current={on || undefined} onClick={() => select(receipt)}>
                      <span>
                        <span className="sw-mono" style={{ display: 'block', fontSize: 13 }}>{receipt.trackingRef}</span>
                        <span className="sw-dim" style={{ display: 'block', fontSize: 12 }}>
                          {formatShortDate(receipt.date) || receipt.formattedDate} · {parcel ? `${place(parcel.sender)} → ${place(parcel.recipient)}` : `${receipt.senderName} → ${receipt.recipientName}`}
                        </span>
                      </span>
                      <b>{formatMoney(receipt.amount, receipt.currency)}</b>
                    </PlainButton>
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card className="sw-c8 sw-receipt" aria-label={selected ? `Receipt ${selected.receiptNumber}` : 'Receipt'}>
            {selected ? <ReceiptPaper receipt={selected} parcel={byRef.get(selected.trackingRef)} parcelsLoading={parcels.isPending} />
              : <MissingReceipt trackingRef={wanted} />}
          </Card>
        </div>
      )}
    </div>
  );
}

/** A ?ref= without a receipt: not delivered yet (with a Track link) or not one of the customer's parcels. */
function MissingReceipt({ trackingRef }: { trackingRef: string }) {
  const { user } = useAuth();
  const lookup = useQuery({
    queryKey: ['customer-track', principalCacheScope(user?.id), trackingRef],
    queryFn: ({ signal }) => customerApi.getParcel(trackingRef, false, signal),
    enabled: !!trackingRef,
    staleTime: 10000,
  });
  if (lookup.isPending) return <div aria-busy="true"><Skeleton height={120} width="100%" /></div>;
  const parcel = lookup.data;
  if (parcel && !isFailed(parcel)) {
    return (
      <div role="status"><EmptyState icon={<Truck {...iconProps} />} title={`The receipt for ${parcel.trackingRef} isn't ready yet`}
        description={`It's ready once the parcel is delivered. Current status: ${statusBadge(parcel).label}.`}
        actions={<ButtonLink variant="dark" size="sm" to={`/customer/track/${encodeURIComponent(parcel.trackingRef)}`}>Track parcel</ButtonLink>} /></div>
    );
  }
  return (
    <div role="status"><EmptyState icon={<Search {...iconProps} />} title={`No receipt for "${trackingRef}"`}
      description={parcel ? 'This delivery did not complete, so there is no receipt.' : 'Check the tracking number, or pick a receipt from the list.'} /></div>
  );
}

function ReceiptPaper({ receipt, parcel, parcelsLoading }: { receipt: Receipt; parcel?: Parcel; parcelsLoading: boolean }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [downloading, setDownloading] = useState(false);
  const payment = paymentBadge(receipt.paymentStatus);
  const ref = encodeURIComponent(receipt.trackingRef);

  // The stored fee is the receipt total. The S2 breakdown is shown only when today's estimate for the same
  // parcel adds up to exactly that fee; otherwise the receipt shows the total alone (S2 keeps no breakdown).
  const weightKg = parcel?.parcel?.weightKg;
  const breakdown = useQuery({
    queryKey: ['customer-receipt-breakdown', principalCacheScope(user?.id), receipt.trackingRef],
    queryFn: ({ signal }) => customerApi.estimateFee({
      weightKg: weightKg!, destinationType: parcel!.destinationType as 'SAME_CITY' | 'OTHER_DISTRICT', parcelSize: parcel!.parcel.size as 'SMALL' | 'MEDIUM' | 'LARGE',
      ...(parcel!.isExpress ? { isExpress: true } : {}),
    }, signal),
    enabled: !!parcel && typeof weightKg === 'number' && (parcel.destinationType === 'SAME_CITY' || parcel.destinationType === 'OTHER_DISTRICT'),
    staleTime: Infinity,
    retry: false,
  });
  const quote = breakdown.data;
  const matches = quote && quote.fee === receipt.amount && (quote.currency || 'LKR') === (receipt.currency || 'LKR');
  const money = (value: number) => formatMoney(value, receipt.currency);

  const download = async () => {
    setDownloading(true);
    try {
      const blob = await customerApi.downloadReceiptPdf(receipt);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = `swiftdrop-receipt-${receipt.trackingRef}.pdf`;
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast({ title: 'Receipt PDF downloaded', type: 'success' });
    } catch {
      showToast({ title: "We couldn't download the PDF. Try again.", type: 'error' });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <div className="sw-rc-head">
        <div>
          <img src={logo} alt="SwiftDrop" />
          <div className="sw-dim" style={{ fontSize: 12, marginTop: 6 }}>SwiftDrop Parcel Delivery · Colombo, Sri Lanka</div>
        </div>
        <div className="sw-r">
          {payment && <Badge tone={payment.tone}>{payment.label}</Badge>}
          <div className="sw-mono" style={{ marginTop: payment ? 8 : 0 }}>{receipt.receiptNumber}</div>
          <div className="sw-dim" style={{ fontSize: 12 }}>{formatLongDate(receipt.date) || receipt.formattedDate}</div>
        </div>
      </div>
      <dl className="sw-rc-grid">
        <div><dt>Billed to</dt><dd>{receipt.senderName || parcel?.sender.name || '—'}{parcel?.sender.phone && <><br />{parcel.sender.phone}</>}</dd></div>
        <div><dt>Parcel</dt><dd><b className="sw-mono">{receipt.trackingRef}</b>
          {parcel && <><br />{[sizeLabel(parcel.parcel.size), weightLabel(parcel.parcel.weightKg)].filter(Boolean).join(' · ')}</>}</dd></div>
        <div><dt>From</dt><dd>{parcel ? place(parcel.sender) : parcelsLoading ? <Skeleton width={90} /> : '—'}</dd></div>
        <div><dt>To</dt><dd>{parcel ? place(parcel.recipient) : parcelsLoading ? <Skeleton width={90} /> : receipt.recipientName || '—'}</dd></div>
        {parcel?.deliveredAt && (
          <div><dt>Delivered</dt><dd>{formatLongDate(parcel.deliveredAt)}{parcel.proofOfDelivery?.signedBy && <><br />Signed by {parcel.proofOfDelivery.signedBy}</>}</dd></div>
        )}
      </dl>
      <div style={{ padding: '16px 0' }} aria-busy={breakdown.isFetching}>
        {matches ? (
          <>
            <div className="sw-fee-row"><span>Base fee{parcel ? ` (${sizeLabel(parcel.parcel.size)})` : ''}</span><span>{money(quote.breakdown.baseFee)}</span></div>
            <div className="sw-fee-row"><span>Weight charge</span><span>{money(quote.breakdown.weightFee)}</span></div>
            <div className="sw-fee-row"><span>Distance surcharge</span><span>{quote.breakdown.distanceSurcharge ? money(quote.breakdown.distanceSurcharge) : '—'}</span></div>
            {!!quote.breakdown.expressFee && <div className="sw-fee-row"><span>Express</span><span>{money(quote.breakdown.expressFee)}</span></div>}
          </>
        ) : (
          <div className="sw-fee-row"><span>Delivery fee{parcel ? ` (${[sizeLabel(parcel.parcel.size), weightLabel(parcel.parcel.weightKg)].filter(Boolean).join(' · ')})` : ''}</span><span>{money(receipt.amount)}</span></div>
        )}
        <div className="sw-fee-row total"><span>{receipt.paymentStatus === 'Paid' ? 'Total paid' : 'Total'}</span><span className="sw-fee-big">{money(receipt.amount)}</span></div>
      </div>
      <div className="sw-actions sw-no-print">
        <Button variant="dark" onClick={() => void download()} disabled={downloading} aria-busy={downloading || undefined}><Download {...iconProps} />{downloading ? 'Downloading…' : 'Download PDF'}</Button>
        <Button onClick={() => window.print()}><Printer {...iconProps} />Print</Button>
        <ButtonLink variant="ghost" to={`/customer/support/report?ref=${ref}&cat=billing`}><Flag {...iconProps} />Report a billing issue</ButtonLink>
      </div>
    </>
  );
}
