import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { useAuth } from '@/shared/auth/useAuth';
import { principalCacheScope } from '@/shared/api/queryKeys';
import { estimateDashboardFee } from '../services/customerApi';
import { formatMoney } from '../services/formatters';
import type { DestinationType, ParcelSize } from '../services/types';
import { useDebounced } from '../services/useDebounced';
import { Button, Card, CardBody, CardHeader, Input, Segmented, Select, Skeleton, iconProps } from '../ui';

const SIZES: { value: ParcelSize; label: string; sub: string }[] = [
  { value: 'SMALL', label: 'Small', sub: '≤ 1 kg' }, { value: 'MEDIUM', label: 'Medium', sub: '1–5 kg' }, { value: 'LARGE', label: 'Large', sub: '5–20 kg' },
];
const MIN_WEIGHT = 0.1;
const MAX_WEIGHT = 20;

/**
 * Design "Quick fee estimate": S4 dashboardFeeEstimate (S2 pricing), debounced. Size does not change the
 * price (S2 prices by weight and district); it is carried to the booking with the other values.
 */
export function QuickEstimate() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [size, setSize] = useState<ParcelSize>('MEDIUM');
  const [weight, setWeight] = useState('2');
  const [destination, setDestination] = useState<DestinationType>('OTHER_DISTRICT');
  const debouncedWeight = useDebounced(weight, 400);
  const kg = Number(debouncedWeight);
  const valid = debouncedWeight.trim() !== '' && Number.isFinite(kg) && kg >= MIN_WEIGHT && kg <= MAX_WEIGHT;
  const typedValid = (() => { const value = Number(weight); return weight.trim() !== '' && value >= MIN_WEIGHT && value <= MAX_WEIGHT; })();

  const estimate = useQuery({
    queryKey: ['customer-fee-estimate', principalCacheScope(user?.id), destination, kg],
    queryFn: ({ signal }) => estimateDashboardFee({ weightKg: kg, destinationType: destination }, signal),
    enabled: valid,
    placeholderData: keepPreviousData,
    staleTime: 60000,
  });
  const data = estimate.data;
  const row = (value?: number) => (value ? formatMoney(value, data?.currency) : '—');
  const pending = valid && estimate.isPending;

  return (
    <Card className="sw-c4">
      <CardHeader title="Quick fee estimate" description="Know the price before you book" />
      <CardBody>
        <span className="sw-label" aria-hidden="true">Parcel size</span>
        <Segmented label="Parcel size" value={size} onChange={setSize} options={SIZES} />
        <div className="sw-row2" style={{ marginTop: 14 }}>
          <div>
            <label className="sw-label" htmlFor="quick-weight">Weight (kg)</label>
            <Input id="quick-weight" type="number" inputMode="decimal" min={MIN_WEIGHT} max={MAX_WEIGHT} step={0.5} value={weight}
              invalid={!typedValid} aria-describedby={!typedValid ? 'quick-weight-error' : undefined}
              onChange={(event) => setWeight(event.target.value)} />
          </div>
          <div>
            <label className="sw-label" htmlFor="quick-destination">Destination</label>
            <Select id="quick-destination" value={destination} onChange={(event) => setDestination(event.target.value as DestinationType)}>
              <option value="OTHER_DISTRICT">Another district</option>
              <option value="SAME_CITY">Same city</option>
            </Select>
          </div>
        </div>
        {!typedValid && <div className="sw-err-t" id="quick-weight-error" role="alert">Weight must be between 0.1 and 20 kg.</div>}
        <hr className="sw-sep" />
        {estimate.isError && !data ? (
          <div role="alert" className="sw-fee-row" style={{ alignItems: 'center' }}>
            <span>Could not calculate the fee.</span>
            <Button variant="ghost" size="sm" onClick={() => void estimate.refetch()}><RefreshCw {...iconProps} />Retry</Button>
          </div>
        ) : (
          <div aria-busy={pending || estimate.isFetching} aria-live="polite">
            <div className="sw-fee-row"><span>Base fee</span><span>{pending ? <Skeleton width={64} /> : row(data?.breakdown.baseFee)}</span></div>
            <div className="sw-fee-row"><span>Weight charge</span><span>{pending ? <Skeleton width={56} /> : row(data?.breakdown.weightFee)}</span></div>
            <div className="sw-fee-row"><span>Distance surcharge</span><span>{pending ? <Skeleton width={56} /> : row(data?.breakdown.distanceSurcharge)}</span></div>
            <div className="sw-fee-row total"><span>Estimated fee</span>
              <span className="sw-fee-big">{pending ? <Skeleton width={120} height={28} /> : data ? formatMoney(data.fee, data.currency) : '—'}</span></div>
          </div>
        )}
        <Button variant="accent" size="block" style={{ marginTop: 16 }} disabled={!typedValid}
          onClick={() => navigate(`/customer/send?size=${size}&weight=${encodeURIComponent(weight.trim())}&destination=${destination}`)}>
          Continue to send <ArrowRight {...iconProps} />
        </Button>
      </CardBody>
    </Card>
  );
}
