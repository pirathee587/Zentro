import { Clock, Copy, Download, Flag, MapPin, Phone } from 'lucide-react';
import type { Parcel } from '../services/types';
import {
  STEPS, destinationLabel, formatDateTime, formatLongDate, formatShortDate, isFailed, personInitials, place, sizeLabel, statusBadge, stepIndex, stepTimes, weightLabel,
} from '../services/parcelView';
import { Badge, Button, ButtonAnchor, ButtonLink, CardFooter, ProgressSteps, iconProps } from '../ui';
import { useToast } from './Toast';

/** Copies a tracking number (design: copy icon next to the reference, toast "Tracking number copied"). */
export function CopyRefButton({ trackingRef }: { trackingRef: string }) {
  const { showToast } = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(trackingRef);
      showToast({ title: 'Tracking number copied', type: 'success' });
    } catch {
      showToast({ title: 'Could not copy. Select the number and copy it.', type: 'error' });
    }
  };
  return (
    <Button variant="ghost" size="sm" iconOnly onClick={() => void copy()} aria-label="Copy tracking number">
      <Copy {...iconProps} />
    </Button>
  );
}

export function StatusBadge({ parcel }: { parcel: Pick<Parcel, 'rawStatus' | 'status'> }) {
  const badge = statusBadge(parcel);
  return <Badge tone={badge.tone} pulse={badge.pulse}>{badge.label}</Badge>;
}

/**
 * Design tracking summary: reference, status, route, chips, the 5-step bar and the facts row.
 * Shared by the dashboard's Live tracking card and the Track page.
 */
export function ParcelSummary({ parcel, headingLevel = 'h2', variant = 'dashboard' }: { parcel: Parcel; headingLevel?: 'h2' | 'h3'; variant?: 'dashboard' | 'track' }) {
  const Heading = headingLevel;
  const times = stepTimes(parcel);
  // Design: the dashboard card also shows the destination type; the Track page shows weight and size only.
  const chips = [weightLabel(parcel.parcel?.weightKg), sizeLabel(parcel.parcel?.size), variant === 'dashboard' ? destinationLabel(parcel.destinationType) : '']
    .filter(Boolean);
  const failed = isFailed(parcel);
  const delivered = statusBadge(parcel).label === 'Delivered';
  return (
    <>
      <div className="sw-ref">
        <Heading className="sw-mono">{parcel.trackingRef}</Heading>
        <CopyRefButton trackingRef={parcel.trackingRef} />
        <StatusBadge parcel={parcel} />
      </div>
      <div className="sw-route"><MapPin {...iconProps} /><b>{place(parcel.sender)}</b><span className="sw-ln" aria-hidden="true" /><span className="sw-sr">to</span><b>{place(parcel.recipient)}</b></div>
      {chips.length > 0 && <div className="sw-chips">{chips.map((chip) => <Badge key={chip} tone="muted">{chip}</Badge>)}</div>}
      <ProgressSteps steps={STEPS.map((label, index) => ({ label, time: times[index] }))} current={stepIndex(parcel)} />
      {failed && <p className="sw-failure" role="note">Delivery failed{parcel.failureReason ? `: ${parcel.failureReason}` : '.'}</p>}
      <div className="sw-facts">
        <div>{delivered ? 'Delivered' : 'Estimated arrival'}<b>{delivered ? (formatLongDate(parcel.deliveredAt) || parcel.formattedDeliveredAt || '—') : (formatLongDate(parcel.estimatedDeliveryDate) || parcel.formattedEstimatedDeliveryDate || '—')}</b></div>
        <div>{variant === 'track' ? 'Fee' : 'Fee paid'}<b>{parcel.formattedFee || '—'}</b></div>
        <div>Booked<b>{(variant === 'track' ? formatShortDate(parcel.createdAt) : formatDateTime(parcel.createdAt)) || parcel.formattedCreatedAt || '—'}</b></div>
      </div>
    </>
  );
}

/**
 * Design `.foot`: the courier (only once they accepted the assignment, the current S4 rule) and the actions.
 * "Call courier" appears only when a phone number is known.
 */
export function ParcelFooter({ parcel, variant = 'dashboard' }: { parcel: Parcel; variant?: 'dashboard' | 'track' }) {
  const receipt = variant === 'track';
  const courier = parcel.courier;
  const ref = encodeURIComponent(parcel.trackingRef);
  return (
    <CardFooter>
      <div className="sw-person">
        <span className="sw-p-av" aria-hidden="true">{courier ? personInitials(courier.name) || 'C' : <Clock {...iconProps} />}</span>
        <div>
          <div className="sw-p-n">{courier ? courier.name : 'Courier not assigned yet'}</div>
          <div className="sw-p-m">{!courier ? 'Assigned before pickup' : variant === 'track' ? 'Your courier' : [courier.vehicle, courier.zone].filter(Boolean).join(' · ') || 'Your courier'}</div>
        </div>
      </div>
      <div className="sw-actions">
        <ButtonLink size="sm" to={`/customer/support/report?ref=${ref}`}><Flag {...iconProps} />Report problem</ButtonLink>
        {receipt && <ButtonLink size="sm" to={`/customer/receipts?ref=${ref}`}><Download {...iconProps} />Receipt</ButtonLink>}
        {variant === 'dashboard' && courier?.phone && <ButtonAnchor variant="dark" size="sm" href={`tel:${courier.phone.replace(/[^\d+]/g, '')}`}><Phone {...iconProps} />Call courier</ButtonAnchor>}
      </div>
    </CardFooter>
  );
}
