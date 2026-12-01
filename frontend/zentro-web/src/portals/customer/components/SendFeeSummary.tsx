import { Banknote, Clock, RefreshCw, ShieldCheck } from 'lucide-react';
import type { FeeEstimateResponse } from '../services/types';
import { formatMoney } from '../services/formatters';
import { deliveryDays } from '../services/parcelView';
import { Button, Card, CardBody, CardHeader, Skeleton, iconProps } from '../ui';

/** The S2 price rows. `labels` adds the design's review detail, e.g. "Base fee (Medium)". */
export function FeeRows({ quote, loading, totalLabel = 'Total', labels }: {
  quote?: FeeEstimateResponse; loading: boolean; totalLabel?: string; labels?: { base?: string; weight?: string };
}) {
  const money = (value?: number) => (value ? formatMoney(value, quote?.currency) : '—');
  const cell = (value: string, width: number) => (loading ? <Skeleton width={width} /> : value);
  return (
    <div aria-busy={loading}>
      <div className="sw-fee-row"><span>Base fee{labels?.base ? ` (${labels.base})` : ''}</span><span>{cell(money(quote?.breakdown.baseFee), 64)}</span></div>
      <div className="sw-fee-row"><span>Weight charge{labels?.weight ? ` (${labels.weight})` : ''}</span><span>{cell(money(quote?.breakdown.weightFee), 56)}</span></div>
      <div className="sw-fee-row"><span>Distance surcharge</span><span>{cell(money(quote?.breakdown.distanceSurcharge), 56)}</span></div>
      <div className="sw-fee-row total"><span>{totalLabel}</span>
        <span className="sw-fee-big">{loading ? <Skeleton width={120} height={28} /> : quote ? formatMoney(quote.fee, quote.currency) : '—'}</span></div>
    </div>
  );
}

/** Design "Fee summary" (Send page sidebar): S2 `POST /parcels/estimate`, updated as the customer types. */
export function SendFeeSummary({ quote, loading, failed, onRetry, retrying }: {
  quote?: FeeEstimateResponse; loading: boolean; failed: boolean; onRetry: () => void; retrying: boolean;
}) {
  return (
    <Card style={{ position: 'sticky', top: 80 }} aria-labelledby="fee-summary-title">
      <CardHeader title="Fee summary" titleId="fee-summary-title" description="Updates as you type" />
      <CardBody>
        <div aria-live="polite">
          {failed ? (
            <div role="alert" className="sw-fee-row" style={{ alignItems: 'center' }}>
              <span>Could not calculate the fee.</span>
              <Button variant="ghost" size="sm" onClick={onRetry} disabled={retrying}><RefreshCw {...iconProps} />Retry</Button>
            </div>
          ) : <FeeRows quote={quote} loading={loading} />}
        </div>
        <hr className="sw-sep" />
        <div className="sw-flow"><Clock {...iconProps} />Usually delivered in <b>{deliveryDays(quote?.estimatedDays)}</b></div>
        <div className="sw-flow" style={{ marginTop: 8 }}><ShieldCheck {...iconProps} />Declared value is noted on your booking</div>
        <div className="sw-flow" style={{ marginTop: 8 }}><Banknote {...iconProps} />Pay by cash or card on pickup</div>
      </CardBody>
    </Card>
  );
}
