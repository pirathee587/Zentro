import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, friendlyApiError, withBearerToken } from '@/shared/api/apiClient';
import { principalCacheScope } from '@/shared/api/queryKeys';
import { useAuth } from '@/shared/auth/useAuth';
import { Button, Checkbox, Input, Select } from '@/shared/ui';
import './earnings.css';

type Entry = {
  parcelId: string; courierProfileId: string; trackingReference: string; completedAt: string;
  amountLkr: number | null; payoutId: string | null; paymentReference: string | null;
  paidOn: string | null; recordedBy: string | null;
};
type Payout = {
  id: string; courierProfileId: string; paymentReference: string; paidOn: string;
  amountLkr: number; deliveryCount: number; recordedBy: string | null;
};
type Totals = { today: number; month: number; total: number; unpaid: number; paid: number; awaitingRate: number };
type Summary = { totals: Totals; trend: { date: string; amountLkr: number }[] };
type Rate = { amountLkr: number; configuredBy: string; effectiveAt: string };

const currency = new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR' });
const amounts = [['Today', 'today'], ['This month', 'month'], ['Total earned', 'total'],
  ['Outstanding', 'unpaid'], ['Paid', 'paid']] as const;

export function CourierEarningsPanel({ dispatcher = false }: { dispatcher?: boolean }) {
  const { user } = useAuth();
  return user && <Earnings key={principalCacheScope(user.id)} dispatcher={dispatcher}
    scope={principalCacheScope(user.id)} token={user.accessToken} />;
}

function Earnings({ dispatcher, scope, token }: { dispatcher: boolean; scope: string; token: string }) {
  const client = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [payoutOffset, setPayoutOffset] = useState(0);
  const [status, setStatus] = useState('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [courier, setCourier] = useState('');
  const [selection, setSelection] = useState<Entry[]>([]);
  const [rate, setRate] = useState('');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saved, setSaved] = useState('');
  const path = dispatcher ? '/api/v1/dispatch/earnings' : '/api/v1/courier/earnings';
  const prefix = ['courier-finance', dispatcher, scope] as const;
  const courierFilter = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(courier) ? courier : undefined;
  const validFilters = (!from || !to || from <= to) && (!courier || Boolean(courierFilter));
  const entries = useQuery({
    queryKey: [...prefix, 'entries', offset, status, from, to, courierFilter],
    enabled: validFilters,
    queryFn: async ({signal}) => (await apiClient.get<Entry[]>(path, {
      ...withBearerToken(token, { signal }), params: { offset, status, from: from || undefined, to: to || undefined, courier: courierFilter },
    })).data,
  });
  const summary = useQuery({
    queryKey: [...prefix, 'summary', courierFilter],
    queryFn: async ({signal}) => {
      const {data} = await apiClient.get<Summary | Totals>(path + '/summary', {
        ...withBearerToken(token, { signal }), params: { courier: courierFilter },
      });
      return 'totals' in data ? data : { totals: data, trend: [] };
    },
  });
  const payouts = useQuery({
    queryKey: [...prefix, 'payouts', payoutOffset, courierFilter],
    enabled: validFilters,
    queryFn: async ({signal}) => (await apiClient.get<Payout[]>(path + '/payouts', {
      ...withBearerToken(token, { signal }), params: { offset: payoutOffset, courier: courierFilter },
    })).data,
  });
  const currentRate = useQuery({
    queryKey: [...prefix, 'rate'], enabled: dispatcher,
    queryFn: async ({signal}) => (await apiClient.get<{rate: Rate | null}>(path + '/rate', withBearerToken(token, {signal}))).data,
  });
  const configure = useMutation({
    mutationFn: () => apiClient.post(path + '/rate', {amountLkr: rate}, withBearerToken(token)),
    onSuccess: () => { setRate(''); setSaved('Earning rate saved.'); void client.invalidateQueries({queryKey: prefix}); },
  });
  const payout = useMutation({
    mutationFn: () => apiClient.post(path + '/payouts', {
      courierProfileId: selection[0].courierProfileId, parcelIds: selection.map(x => x.parcelId),
      paymentReference: reference, paidOn, confirmed,
    }, withBearerToken(token)),
    onSuccess: () => {
      setSelection([]); setReference(''); setPaidOn(''); setConfirmed(false);
      setSaved('Manual payout recorded.'); void client.invalidateQueries({queryKey: prefix});
    },
  });
  function resetFilters() { setOffset(0); setPayoutOffset(0); setSelection([]); setConfirmed(false); }
  function submit(event: FormEvent<HTMLFormElement>, action: () => void) {
    event.preventDefault(); setSaved(''); action();
  }
  function toggle(entry: Entry, include: boolean) {
    setSelection(previous => include ? [...previous, entry] : previous.filter(x => x.parcelId !== entry.parcelId));
    setConfirmed(false);
  }
  const trends = summary.data?.trend ?? [];
  const maximum = Math.max(0, ...trends.map(point => point.amountLkr));
  return <div className="courier-finance">
    {summary.isError && <p role="alert">{friendlyApiError(summary.error, 'Could not load earnings totals.')}</p>}
    {summary.isPending && <p role="status">Loading earnings totals...</p>}
    {summary.data && <section className="sd-card cs-card" aria-label="Earnings totals">
      <dl className="courier-finance-totals">{amounts.map(([label, key]) => <div key={key}><dt>{label}</dt><dd>{currency.format(summary.data.totals[key])}</dd></div>)}</dl>
      {summary.data.totals.awaitingRate > 0 && <p>{summary.data.totals.awaitingRate} deliveries are awaiting the first configured rate.</p>}
    </section>}
    {trends.length > 0 && <section className="sd-card cs-card" aria-label="Last 30 days">
      <h2>Earnings trend</h2>
      <ul className="courier-finance-trend">{trends.map(point => <li key={point.date}>
        <span><time dateTime={point.date}>{point.date}</time>{' · '}{currency.format(point.amountLkr)}</span>
        <meter min={0} max={maximum} value={point.amountLkr} aria-label={point.date} />
      </li>)}</ul>
    </section>}
    {dispatcher && <section className="sd-card">
      <h2>Delivery rate</h2>
      {currentRate.isPending ? <p>Loading rate...</p> : currentRate.isError ? <p role="alert">Could not load the current rate.</p>
        : <p>{currentRate.data?.rate ? currency.format(currentRate.data.rate.amountLkr) : 'No rate configured.'}</p>}
      <form className="courier-finance-fields" onSubmit={event => submit(event, configure.mutate)}>
        <label>Rate in LKR <Input type="number" min="0.01" step="0.01" value={rate} onChange={event => setRate(event.target.value)} required /></label>
        <Button type="submit" disabled={configure.isPending}>Save rate</Button>
      </form>
    </section>}
    <section className="sd-card cs-card">
      <h2>Delivery earnings</h2>
      <div className="courier-finance-fields">
        {dispatcher && <label>Courier profile ID <Input value={courier} onChange={event => { setCourier(event.target.value.trim()); resetFilters(); }} /></label>}
        <label> From <Input type="date" value={from} onChange={event => { setFrom(event.target.value); resetFilters(); }} /></label>
        <label> To <Input type="date" value={to} onChange={event => { setTo(event.target.value); resetFilters(); }} /></label>
        <label> Status <Select value={status} onChange={event => { setStatus(event.target.value); resetFilters(); }}>
          <option value="ALL">All</option><option value="UNPAID">Unpaid</option><option value="PAID">Paid</option>
          <option value="RATE_PENDING">Awaiting rate</option>
        </Select></label>
      </div>
      {!validFilters && <p role="status">Check the date range and courier ID.</p>}
      {validFilters && entries.isPending && <p role="status">Loading delivery earnings...</p>}
      {entries.isError && <p role="alert">{friendlyApiError(entries.error, 'Could not load delivery earnings.')}</p>}
      {entries.data?.length === 0 && <p>No delivery earnings match this view.</p>}
      {entries.data && entries.data.length > 0 && <div className="sd-table-wrap">
        <table className="sd-table">
          <thead><tr>{dispatcher && <th>Select / Courier</th>}<th>Tracking reference</th><th>Completed</th>
            <th>Applied rate</th><th>Payment</th></tr></thead>
          <tbody>{entries.data.map(x => <tr key={x.parcelId}>
            {dispatcher && <td>{x.amountLkr !== null && !x.payoutId && <Checkbox
              aria-label={'Select ' + (x.trackingReference || x.parcelId)}
              disabled={payout.isPending || Boolean(selection[0] && selection[0].courierProfileId !== x.courierProfileId)}
              checked={selection.some(item => item.parcelId === x.parcelId)}
              onChange={event => toggle(x, event.target.checked)} />} {x.courierProfileId}</td>}
            <td>{x.trackingReference || 'Unavailable'}</td><td>{new Date(x.completedAt).toLocaleString()}</td>
            <td>{x.amountLkr === null ? 'Awaiting rate' : currency.format(x.amountLkr)}</td>
            <td>{x.payoutId ? <>Paid {x.paidOn} ? {x.paymentReference}{x.recordedBy && <> ? Recorded by {x.recordedBy}</>}</>
              : x.amountLkr === null ? 'Awaiting rate' : 'Unpaid'}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      {offset > 0 && <Button type="button" onClick={() => { setOffset(offset - 100); setSelection([]); }}>Previous</Button>}
      {entries.data?.length === 100 && <Button type="button" onClick={() => { setOffset(offset + 100); setSelection([]); }}>Next</Button>}
    </section>
    <section className="sd-card cs-card">
      <h2>Payout history</h2>
      {validFilters && payouts.isPending && <p role="status">Loading payouts...</p>}
      {payouts.isError && <p role="alert">{friendlyApiError(payouts.error, 'Could not load payout history.')}</p>}
      {payouts.data?.length === 0 && <p>No manual payouts recorded.</p>}
      {payouts.data && payouts.data.length > 0 && <div className="sd-table-wrap">
        <table className="sd-table">
          <thead><tr>{dispatcher && <th>Courier profile</th>}<th>Reference</th><th>Payment date</th>
            <th>Deliveries</th><th>Amount</th>{dispatcher && <th>Recorded by</th>}</tr></thead>
          <tbody>{payouts.data.map(item => <tr key={item.id}>
            {dispatcher && <td>{item.courierProfileId}</td>}
            <td>{item.paymentReference}</td><td>{item.paidOn}</td>
            <td>{item.deliveryCount}</td><td>{currency.format(item.amountLkr)}</td>
            {dispatcher && <td>{item.recordedBy}</td>}
          </tr>)}</tbody>
        </table>
      </div>}
      {payoutOffset > 0 && <Button type="button" onClick={() => setPayoutOffset(payoutOffset - 100)}>Previous payouts</Button>}
      {payouts.data?.length === 100 && <Button type="button" onClick={() => setPayoutOffset(payoutOffset + 100)}>Next payouts</Button>}
    </section>
    {dispatcher && selection.length > 0 && <form className="sd-card courier-finance-fields" onSubmit={event => submit(event, payout.mutate)}>
      <h2>Record a manual payout</h2>
      <p>{selection.length} selected deliveries.</p>
      <label>Payment reference <Input value={reference} onChange={event => setReference(event.target.value)} maxLength={160} required /></label>
      <label> Payment date <Input type="date" value={paidOn} onChange={event => setPaidOn(event.target.value)} required /></label>
      <label className="courier-finance-confirm"> <Checkbox checked={confirmed} onChange={event => setConfirmed(event.target.checked)} required />
        I confirm this payment has already been made.</label>
      <Button type="submit" disabled={!confirmed || payout.isPending}>Record payout</Button>
    </form>}
    {(configure.isError || payout.isError) && <p role="alert">{friendlyApiError(configure.error || payout.error, 'Could not save this change.')}</p>}
    {saved && <p role="status">{saved}</p>}
  </div>;
}
