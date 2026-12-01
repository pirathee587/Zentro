import { CourierEarningsPanel } from '@/shared/domain/earnings/CourierEarningsPanel';
import { CourierPage } from './CourierPageParts';

export function CourierEarningsPage() {
  return (
    <CourierPage title="Earnings" description="Review delivery earnings and confirmed payouts.">
      <CourierEarningsPanel />
    </CourierPage>
  );
}
