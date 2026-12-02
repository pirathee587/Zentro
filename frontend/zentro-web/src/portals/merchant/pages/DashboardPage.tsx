import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, Package } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { useAuth } from '@/shared/auth/useAuth';
import { friendlyApiError } from '@/shared/api/apiClient';
import { Button, ErrorState, Spinner } from '@/shared/ui';
import {
  useMerchantApiKeyQuery,
  useMerchantApplicationQuery,
  useMerchantOrdersQuery,
  useMerchantOrderSummaryQuery,
  useMerchantBillingQuery,
  useMerchantWebhookQuery,
  useMerchantWebhookDeliveriesQuery,
} from '../hooks/useMerchantQueries';
import type { MerchantOrderStatus } from '../api/merchantApi';

const orderStatusLabels: Record<MerchantOrderStatus, string> = {
  CREATED: 'Created',
  PICKED_UP: 'Picked up',
  IN_TRANSIT: 'In transit',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  FAILED: 'Failed',
};

function currentBillingMonth() {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function SummaryCard({ label, value, detail, icon: Icon, unavailable }: {
  label: string; value: string; detail: string; icon: LucideIcon; unavailable: boolean;
}) {
  return (
    <article className="merchant-dash-metric" aria-label={label}>
      <div>
        <span>{label}</span>
        <span className="merchant-dash-metric-icon"><Icon size={22} aria-hidden="true" /></span>
      </div>
      <strong className={unavailable ? 'merchant-dash-unavailable' : ''}>{value}</strong>
      <p>
        <span className={`merchant-dash-dot ${unavailable ? 'is-muted' : ''}`} aria-hidden="true" />
        {detail}
      </p>
    </article>
  );
}

function PanelHeading({ id, title, description, link }: {
  id: string; title: string; description: string; link?: { to: string; label: string };
}) {
  return (
    <div className="merchant-dash-panel-heading">
      <div>
        <h2 id={id}>{title}</h2>
        <p>{description}</p>
      </div>
      {link && (
        <Link className="sd-text-link" to={link.to}>
          {link.label} <ArrowRight size={14} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigationMerchantStatus =
    (location.state as { merchantStatus?: string } | null)?.merchantStatus;
  const pendingReview =
    user?.roles.includes('CUSTOMER') === true &&
    (user.merchantStatus === 'PENDING' || navigationMerchantStatus === 'PENDING');

  const application = useMerchantApplicationQuery(!pendingReview);
  const key = useMerchantApiKeyQuery(!pendingReview);
  const orders = useMerchantOrdersQuery(!pendingReview);
  const summary = useMerchantOrderSummaryQuery(!pendingReview);
  const billing = useMerchantBillingQuery(currentBillingMonth(), !pendingReview);
  const webhook = useMerchantWebhookQuery(!pendingReview);
  const webhookDeliveries = useMerchantWebhookDeliveriesQuery(!pendingReview);

  if (pendingReview) {
    return (
      <main className="sd-page-container">
        <section className="sd-card">
          <div className="sd-page-title-group">
            <span className="sd-badge-approved">Pending review</span>
            <h1 className="sd-page-title" style={{ marginTop: 12 }}>
              We&apos;re reviewing your details.
            </h1>
            <p className="sd-page-subtitle">
              Your merchant application is in the review queue. You can keep this
              dashboard open and check again later.
            </p>
          </div>
          <div style={{ marginTop: 20 }}>
            <Button
              variant="secondary"
              className="sd-btn-pill-light"
              type="button"
              onClick={() => window.location.reload()}
            >
              Refresh status
            </Button>
          </div>
        </section>
      </main>
    );
  }

  if (application.isLoading) {
    return (
      <main className="sd-page-container">
        <h1 className="sr-only">Merchant dashboard</h1>
        <div style={{ padding: 40, textAlign: 'center' }}>
          <Spinner label="Loading your business dashboard" />
        </div>
      </main>
    );
  }

  if (application.isError) {
    return (
      <main className="sd-page-container">
        <h1 className="sr-only">Merchant dashboard</h1>
        <ErrorState
          message={friendlyApiError(
            application.error,
            'We could not load your business details.',
          )}
        />
      </main>
    );
  }

  const businessName = application.data?.businessName || 'Merchant';
  const orderList = orders.data ?? [];
  const totalOrders = summary.data?.totalOrders ?? 0;
  const deliveredOrders = summary.data?.deliveredOrders ?? 0;
  const failedOrders = summary.data?.failedOrders ?? 0;
  const createdOrders = summary.data?.statusCounts?.CREATED ?? 0;
  const inProgressOrders = ['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].reduce((n, status) => n + (summary.data?.statusCounts?.[status] ?? 0), 0);
  const deliveredPercentage = totalOrders > 0
    ? Math.round((deliveredOrders / totalOrders) * 100)
    : 0;
  const statusSegments = [
    { label: 'Delivered', count: deliveredOrders, className: 'sd-segment-delivered' },
    { label: 'In progress', count: inProgressOrders, className: 'sd-segment-progress' },
    { label: 'Created', count: createdOrders, className: 'sd-segment-created' },
    { label: 'Failed', count: failedOrders, className: 'sd-segment-failed' },
  ];
  const summaryUnavailable = !summary.isSuccess;
  const summaryDetail = (text: string) => summary.isLoading ? 'Loading order summary…' : summary.isError ? 'Summary unavailable' : text;

  const apiKeyLabel = key.isLoading
    ? 'Loading…'
    : key.isError
      ? 'Unavailable'
      : !key.data
        ? 'Not configured'
        : key.data.active
          ? 'Active'
          : 'Revoked';

  const formattedMonthlyFee = billing.isLoading
    ? 'Loading…'
    : billing.isError
      ? 'Unavailable'
      : billing.isSuccess
        ? billing.data.currency
          ? new Intl.NumberFormat(undefined, { style: 'currency', currency: billing.data.currency }).format(billing.data.quotedFeeTotal)
          : `${new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(billing.data.quotedFeeTotal)} (currency unavailable)`
        : 'Unavailable';

  return (
    <main className="sd-page-container merchant-dash" aria-label="Merchant Dashboard">
      <header className="merchant-dash-heading">
        <div>
          <span className="merchant-dash-eyebrow">SWIFTDROP MERCHANT</span>
          <h1>Welcome back, {businessName}</h1>
          <p>Your monthly overview of orders, delivery performance and integration health.</p>
        </div>
        <span className="sd-badge-approved">Approved merchant</span>
      </header>

      <section className="merchant-dash-metrics" aria-label="Monthly summary">
        <SummaryCard
          label="Orders this month"
          icon={Package}
          value={summary.isSuccess ? totalOrders.toLocaleString() : summary.isLoading ? 'Loading…' : 'Unavailable'}
          unavailable={summaryUnavailable}
          detail={summaryDetail(`${inProgressOrders} in progress · ${createdOrders} awaiting pickup`)}
        />
        <SummaryCard
          label="Delivered this month"
          icon={CheckCircle2}
          value={summary.isSuccess ? `${deliveredPercentage}%` : summary.isLoading ? 'Loading…' : 'Unavailable'}
          unavailable={summaryUnavailable}
          detail={summaryDetail(`${deliveredOrders} of ${totalOrders} orders delivered`)}
        />
        <SummaryCard
          label="Failed this month"
          icon={AlertTriangle}
          value={summary.isSuccess ? failedOrders.toLocaleString() : summary.isLoading ? 'Loading…' : 'Unavailable'}
          unavailable={summaryUnavailable}
          detail={summaryDetail(failedOrders > 0 ? 'Requires review or retry' : 'No failed deliveries')}
        />
      </section>

      <div className="merchant-dash-grid">
        <section className="sd-card merchant-dash-panel merchant-dash-wide" aria-labelledby="recent-orders-heading">
          <PanelHeading id="recent-orders-heading" title="Recent orders"
            description="The latest delivery orders created by your integration."
            link={{ to: '/merchant/dashboard/orders', label: 'View all' }} />

          {orders.isLoading && (
            <div className="merchant-dash-state">
              <Spinner label="Loading your orders" />
              <p>Loading your orders…</p>
            </div>
          )}
          {orders.isError && (
            <div role="alert" className="merchant-dash-state">
              <p>We could not load your orders. Please try again.</p>
              <Button variant="secondary" className="sd-btn-pill-light" type="button" onClick={() => void orders.refetch()}>
                Retry
              </Button>
            </div>
          )}
          {orders.isSuccess && orderList.length === 0 && (
            <div className="merchant-dash-state">
              <strong>No orders yet.</strong>
              <p>Orders created through your merchant integration will appear here.</p>
            </div>
          )}
          {orders.isSuccess && orderList.length > 0 && (
            <div className="merchant-dash-table-scroll">
              <table className="merchant-dash-table" aria-label="Recent orders table">
                <thead>
                  <tr>
                    <th scope="col">Order</th>
                    <th scope="col">Tracking reference</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {orderList.slice(0, 5).map((order) => (
                    <tr key={order.id}>
                      <td><strong className="merchant-dash-reference">{order.externalOrderRef || order.id}</strong></td>
                      <td>{order.trackingRef || '—'}</td>
                      <td>
                        <span
                          className={order.status === 'DELIVERED'
                            ? 'sd-badge-dark'
                            : order.status === 'FAILED'
                              ? 'sd-badge-coral'
                              : order.status === 'CREATED'
                                ? 'sd-badge-light'
                                : 'sd-badge-yellow'}
                        >
                          {orderStatusLabels[order.status] || order.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="sd-card merchant-dash-panel" aria-labelledby="integration-health-heading">
          <PanelHeading id="integration-health-heading" title="Integration health"
            description="API key and webhook endpoint status for your store." />
          <ul className="merchant-dash-list">
            <li>
              <span>API key</span>
              <span className={key.data?.active === true ? 'sd-badge-dark' : 'sd-badge-coral'}>{apiKeyLabel}</span>
            </li>
            <li>
              <span>Webhook endpoint</span>
              <span className="merchant-dash-code">{webhook.isLoading ? 'Loading…' : webhook.isError ? 'Unavailable' : webhook.data ? webhook.data.url : 'Not configured'}</span>
            </li>
            {webhook.data && (
              <li>
                <span>Webhook status</span>
                <span className={!webhook.data.active ? 'sd-badge-light'
                  : webhook.data.verificationStatus === 'VERIFIED' ? 'sd-badge-approved'
                  : webhook.data.verificationStatus === 'FAILED' ? 'sd-badge-coral' : 'sd-badge-yellow'}>
                  {!webhook.data.active ? 'Disabled'
                    : webhook.data.verificationStatus === 'VERIFIED' ? 'Enabled · Verified'
                    : webhook.data.verificationStatus === 'FAILED' ? 'Enabled · Verification failed' : 'Enabled · Not tested'}
                </span>
              </li>
            )}
            <li>
              <span>Deliveries succeeded</span>
              <strong>{webhookDeliveries.isSuccess && Array.isArray(webhookDeliveries.data?.items) ? webhookDeliveries.data.items.filter(item => item.status === 'SUCCEEDED').length : 'Unavailable'}</strong>
            </li>
            <li>
              <span>Retries exhausted</span>
              <strong>{webhookDeliveries.isSuccess && Array.isArray(webhookDeliveries.data?.items) ? webhookDeliveries.data.items.filter(item => item.status === 'FAILED').length : 'Unavailable'}</strong>
            </li>
          </ul>
          <p className="merchant-dash-footnote">
            Delivery counts reflect the latest {webhookDeliveries.data?.items.length ?? 0} attempts returned by the API.
          </p>
          <div className="merchant-dash-actions">
            <Link to="/merchant/dashboard/api-keys" className="sd-btn-pill-light">Manage API key</Link>
            <Link to="/merchant/dashboard/webhooks" className="sd-btn-pill-light">Manage webhooks</Link>
          </div>
        </section>

        <section className="sd-card merchant-dash-panel merchant-dash-wide" aria-labelledby="status-breakdown-heading">
          <PanelHeading id="status-breakdown-heading" title="Orders by status"
            description="How this month's orders are distributed across delivery stages."
            link={{ to: '/merchant/dashboard/billing', label: 'Open billing statement' }} />
          <div className="sd-segment-labels-row">
            <span>Delivered</span>
            <span>In progress</span>
            <span>Created</span>
            <span>Failed</span>
          </div>
          {summary.isLoading && <Spinner label="Loading order statuses" />}
          {summary.isError && (
            <div role="alert" className="merchant-dash-state">
              <p>Could not load order statuses.</p>
              <Button type="button" variant="secondary" className="sd-btn-pill-light" onClick={() => void summary.refetch()}>Retry order summary</Button>
            </div>
          )}
          {summary.isSuccess && totalOrders === 0 && (
            <p className="merchant-dash-muted">No order status data yet.</p>
          )}
          {summary.isSuccess && totalOrders > 0 && (
            <>
              <div className="sd-status-segments-bar" aria-label="Status distribution for this month">
                {statusSegments.filter((segment) => segment.count > 0).map((segment) => {
                  const percent = (segment.count / totalOrders) * 100;
                  return (
                    <div
                      key={segment.label}
                      className={segment.className}
                      style={{ width: `${percent}%` }}
                      title={`${segment.label}: ${segment.count} of ${totalOrders} (${percent.toFixed(1)}%)`}
                    >
                      {percent >= 12 ? `${Math.round(percent)}%` : ''}
                    </div>
                  );
                })}
              </div>
              <p className="merchant-dash-muted">
                Distribution for {totalOrders} order{totalOrders === 1 ? '' : 's'} this month.
              </p>
            </>
          )}
          <div className="merchant-dash-fees">
            <div>
              <span>Quoted delivery fees this month</span>
              <p>
                {billing.isError
                  ? 'Could not load the monthly billing summary.'
                  : billing.isSuccess && billing.data.orderCount === 0
                    ? 'No quoted delivery fees recorded this month.'
                    : billing.isSuccess
                      ? `Quoted delivery fees from ${billing.data.orderCount} persisted ${billing.data.orderCount === 1 ? 'order' : 'orders'} this month.`
                      : 'Quoted delivery fees from persisted orders this month.'}
              </p>
            </div>
            <strong>{formattedMonthlyFee}</strong>
          </div>
          {billing.isError && <Button type="button" variant="secondary" className="sd-btn-pill-light" onClick={() => void billing.refetch()}>Retry billing summary</Button>}
        </section>

        <section className="sd-card merchant-dash-panel" aria-labelledby="webhook-deliveries-heading">
          <PanelHeading id="webhook-deliveries-heading" title="Latest webhook deliveries"
            description="Signed status updates sent to your endpoint."
            link={{ to: '/merchant/dashboard/webhooks', label: 'All deliveries' }} />
          {webhookDeliveries.isLoading && <p className="merchant-dash-muted">Loading delivery history…</p>}
          {webhookDeliveries.isError && <p className="merchant-dash-muted" role="alert">Delivery history is unavailable.</p>}
          {webhookDeliveries.isSuccess && webhookDeliveries.data.items.length === 0 && <p className="merchant-dash-muted">No webhook delivery attempts yet.</p>}
          {(webhookDeliveries.data?.items.length ?? 0) > 0 && (
            <ul className="merchant-dash-list">
              {webhookDeliveries.data?.items.slice(0, 5).map(item => (
                <li key={item.id}>
                  <div>
                    <strong>{item.eventType}</strong>
                    <small>{item.attempts} {item.attempts === 1 ? 'attempt' : 'attempts'}</small>
                  </div>
                  <span className={item.status === 'SUCCEEDED' ? 'sd-badge-approved' : item.status === 'FAILED' ? 'sd-badge-coral' : 'sd-badge-yellow'}>
                    {item.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
