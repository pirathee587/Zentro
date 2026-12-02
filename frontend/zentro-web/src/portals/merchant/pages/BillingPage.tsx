import React, { useState } from 'react';
import { Button, Input } from '@/shared/ui';
import { useMerchantBillingQuery } from '../hooks/useMerchantQueries';

function currentMonth() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function BillingPage() {
  const [month, setMonth] = useState(currentMonth);
  const billing = useMerchantBillingQuery(month);
  const currency = billing.data?.currency;
  const format = (amount: number) => currency
    ? new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(amount)
    : 'Unavailable';

  return (
    <main className="sd-page-container" aria-label="Merchant Billing">
      <div className="sd-page-header">
        <div className="sd-page-title-group">
          <h1 className="sd-page-title">Billing</h1>
          <p className="sd-page-subtitle">
            Persisted delivery fees quoted when orders were booked. Invoice and payment records are not available.
          </p>
        </div>
      </div>
      <section className="sd-card" aria-labelledby="billing-statement-heading">
        <div className="sd-card-header sd-billing-header">
          <div>
            <h2 id="billing-statement-heading" className="sd-card-title">Monthly order fees</h2>
            <p className="sd-card-subtitle">Grouped by UTC order creation month.</p>
          </div>
          <div className="sd-billing-period-control">
            <label className="sd-input-label" htmlFor="billing-month">Period</label>
            <Input id="billing-month" className="sd-input" type="month" value={month} onChange={event => setMonth(event.target.value)} />
          </div>
        </div>
        {billing.isLoading && <p role="status" className="sd-cell-mute">Loading billing records…</p>}
        {billing.isError && <div role="alert"><p className="sd-cell-mute">Billing records could not be loaded.</p><Button type="button" variant="secondary" onClick={() => void billing.refetch()}>Retry</Button></div>}
        {billing.isSuccess && billing.data.orderCount === 0 && <p className="sd-cell-mute">No persisted order fee records for this month. Invoice and payment history is unavailable.</p>}
        {billing.isSuccess && billing.data.orders.length > 0 && (
          <>
            <div className="sd-billing-summary-bar">
              <span className="sd-cell-mute">
                {billing.data.orderCount} {billing.data.orderCount === 1 ? 'order' : 'orders'} in {month} (UTC)
              </span>
              <span className="sd-cell-bold" style={{ fontSize: 18 }}>
                Total quoted fees: {format(billing.data.quotedFeeTotal)}
              </span>
            </div>
            <div className="sd-table-wrap" style={{ marginTop: 16 }}>
              <table className="sd-table" aria-label="Monthly order fees">
                <thead><tr><th scope="col">Date</th><th scope="col">Order</th><th scope="col">Tracking</th><th scope="col">Status</th><th scope="col">Quoted fee</th></tr></thead>
                <tbody>{billing.data.orders.map(order => <tr key={order.id}>
                  <td>{new Date(order.createdAt).toLocaleDateString()}</td><td className="sd-cell-bold">{order.externalOrderRef}</td><td className="sd-cell-ref">{order.trackingRef}</td><td><span className="sd-tag-status">{order.status.replaceAll('_', ' ')}</span></td><td className="sd-cell-bold">{format(order.fee)}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
