import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { ArrowRight, Truck } from 'lucide-react';
import { useAuth } from '@/shared/auth/useAuth';
import { friendlyApiError } from '@/shared/api/apiClient';
import { Button } from '@/shared/ui';
import { assignDelivery, eligibleCouriers, type EligibleCourier, type QueueParcel } from '../api/dispatchApi';
import { principalCacheScope } from '@/shared/api/queryKeys';

function isCourierEligible(courier: EligibleCourier): boolean {
  if (typeof courier.eligible === 'boolean') return courier.eligible;
  return Boolean(courier.active) && courier.accountStatus.toUpperCase() === 'ACTIVE';
}

function getIneligibilityReason(courier: EligibleCourier): string {
  if (courier.ineligibilityReason?.trim()) return courier.ineligibilityReason.trim();
  if (courier.accountStatus.toUpperCase() !== 'ACTIVE') {
    return `Account ${courier.accountStatus.toLowerCase()}`;
  }
  if (!courier.active) return 'Courier profile inactive';
  return 'Ineligible for this delivery';
}

function formatVehicle(vehicleType?: string | null): string | null {
  if (!vehicleType?.trim()) return null;
  return vehicleType
    .trim()
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function buildCourierMeta(couriers: EligibleCourier[]) {
  const nameCounts = new Map<string, number>();
  const duplicateIndex = new Map<string, number>();
  const seenPerName = new Map<string, number>();

  for (const courier of couriers) {
    const norm = (courier.name ?? '').trim().toLowerCase();
    nameCounts.set(norm, (nameCounts.get(norm) ?? 0) + 1);
  }
  for (const courier of couriers) {
    const norm = (courier.name ?? '').trim().toLowerCase();
    const idx = (seenPerName.get(norm) ?? 0) + 1;
    seenPerName.set(norm, idx);
    duplicateIndex.set(courier.id, idx);
  }
  return { nameCounts, duplicateIndex };
}

function formatCourierLabel(
  courier: EligibleCourier,
  nameCounts: Map<string, number>,
  duplicateIndex: Map<string, number>,
): string {
  const trimmedName = courier.name?.trim() || '';
  const norm = trimmedName.toLowerCase();
  const hasDuplicateName = (nameCounts.get(norm) ?? 0) > 1;
  const baseName = trimmedName || courier.email?.trim() || 'Unnamed courier';
  const disambiguator = hasDuplicateName
    ? courier.email?.trim() ||
      courier.phone?.trim() ||
      formatVehicle(courier.vehicleType) ||
      `Profile #${duplicateIndex.get(courier.id) ?? 1}`
    : null;
  const displayName =
    disambiguator && disambiguator !== baseName ? `${baseName} (${disambiguator})` : baseName;
  const zone = courier.assignedZone?.trim() || 'Unassigned zone';
  const eligible = isCourierEligible(courier);
  const availability = eligible
    ? 'Available'
    : `Unavailable — ${getIneligibilityReason(courier)}`;
  const workload =
    typeof courier.assignmentCount === 'number'
      ? courier.maxWorkload
        ? `${courier.assignmentCount}/${courier.maxWorkload} assigned`
        : `${courier.assignmentCount} assigned`
      : null;

  return [displayName, zone, availability, workload].filter(Boolean).join(' · ');
}

export function AssignmentDialog({ parcel, close, completed, stale }: {
  parcel: QueueParcel; close: () => void; completed: () => void; stale: (message: string) => void;
}) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDivElement>(null);
  const locked = useRef(false);
  const eligibleKey = ['dispatcher', 'eligible-couriers', { parcelId: parcel.parcelId, scope: principalCacheScope(user?.id) }] as const;
  const couriers = useQuery({
    queryKey: eligibleKey,
    queryFn: ({ signal }) => eligibleCouriers(parcel.parcelId, user!.accessToken!, signal),
    enabled: Boolean(user?.accessToken),
    staleTime: 0,
  });

  const sortedCouriers = useMemo(() => {
    const items = couriers.data ?? [];
    return [...items].sort((a, b) => {
      const aEligible = isCourierEligible(a);
      const bEligible = isCourierEligible(b);
      if (aEligible !== bEligible) return aEligible ? -1 : 1;
      return (a.name ?? '').localeCompare(b.name ?? '', undefined, { sensitivity: 'base' });
    });
  }, [couriers.data]);

  const eligibleList = useMemo(
    () => sortedCouriers.filter(isCourierEligible),
    [sortedCouriers],
  );
  const ineligibleList = useMemo(
    () => sortedCouriers.filter((c) => !isCourierEligible(c)),
    [sortedCouriers],
  );
  const { nameCounts, duplicateIndex } = useMemo(
    () => buildCourierMeta(sortedCouriers),
    [sortedCouriers],
  );

  const selectedCourier = useMemo(
    () => sortedCouriers.find((courier) => courier.id === selected && isCourierEligible(courier)) ?? null,
    [sortedCouriers, selected],
  );
  const validSelection = Boolean(selectedCourier);

  const mutation = useMutation({
    mutationFn: () => assignDelivery(parcel.parcelId, selected, user!.accessToken!),
    onSuccess: completed,
    onError: async (failure) => {
      const status = axios.isAxiosError(failure) ? failure.response?.status : undefined;
      const code = axios.isAxiosError(failure) ? failure.response?.data?.code : undefined;
      const detail = axios.isAxiosError(failure) ? failure.response?.data?.detail : undefined;
      setSelected('');
      if ((status === 409 || status === 404) && code !== 'COURIER_INELIGIBLE' && code !== 'COURIER_NOT_FOUND') {
        stale(status === 409 ? 'This delivery is already assigned or no longer eligible. The queue has been refreshed.' : 'This delivery is no longer available. The queue has been refreshed.');
      } else {
        setError(
          status === 409
            ? (typeof detail === 'string' && detail.trim() ? detail : 'That courier is no longer eligible. Choose another courier.')
            : friendlyApiError(failure, 'Assignment failed. Refresh the queue before retrying if the result is uncertain.'),
        );
        await queryClient.invalidateQueries({ queryKey: eligibleKey });
      }
    },
    onSettled: () => { locked.current = false; },
  });

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus();
    return () => { document.body.style.overflow = overflow; if (previous?.isConnected) previous.focus(); };
  }, []);

  useEffect(() => {
    if (couriers.isError && axios.isAxiosError(couriers.error)
        && [404, 409].includes(couriers.error.response?.status ?? 0)) {
      stale('This delivery is no longer available for assignment. The queue has been refreshed.');
    }
  }, [couriers.isError, couriers.error, stale]);

  const parcelRef = parcel.trackingReference || parcel.parcelId;

  return <div className="staff-modal-overlay">
    <div className="staff-modal sd-assignment-modal" role="dialog" aria-modal="true" aria-labelledby="assignment-title" aria-describedby="assignment-description" tabIndex={-1} ref={dialog}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); if (!locked.current) close(); }
        if (event.key === 'Tab') {
          const controls = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled), [tabindex="0"]');
          if (!controls?.length) { event.preventDefault(); return; }
          const first = controls[0]; const last = controls[controls.length - 1];
          if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { event.preventDefault(); first.focus(); }
        }
      }}>
      <div className="staff-modal-header">
        <div>
          <span className="dispatch-eyebrow">DISPATCH ASSIGNMENT</span>
          <h2 id="assignment-title">Assign delivery</h2>
        </div>
        <button
          type="button"
          className="staff-modal-close"
          aria-label="Close assignment dialog"
          disabled={mutation.isPending}
          onClick={close}
        >
          ×
        </button>
      </div>
      <div className="sd-assignment-parcel">
        <div className="sd-assignment-parcel-top">
          <span className="sd-assignment-ref">{parcelRef}</span>
          {(parcel.pickupSummary || parcel.dropoffSummary) && (
            <span className="sd-assignment-route">
              {parcel.pickupSummary || 'Pickup unavailable'}
              <ArrowRight size={13} aria-hidden="true" />
              {parcel.dropoffSummary || 'Drop-off unavailable'}
            </span>
          )}
        </div>
        <p id="assignment-description" className="sd-assignment-subtitle">
          Select an eligible courier for {parcelRef}. Eligibility is checked again when you confirm.
        </p>
      </div>
      {error && <p className="staff-error" role="alert">{error}</p>}
      {couriers.isPending ? <p className="sd-assignment-status" role="status">Loading eligible couriers…</p>
        : couriers.isError ? <div className="sd-assignment-error-box" role="alert"><p>{friendlyApiError(couriers.error, 'Could not load eligible couriers.')}</p><Button onClick={() => void couriers.refetch()}>Retry couriers</Button></div>
          : !sortedCouriers.length ? <p className="sd-assignment-status" role="status">No eligible couriers are available. Update courier eligibility or try again later.</p>
            : <div className="staff-modal-field">
                <div className="sd-assignment-field-header">
                  <label htmlFor="assignment-courier">Courier</label>
                  <span className="sd-assignment-counts">
                    {eligibleList.length} eligible{ineligibleList.length > 0 ? ` · ${ineligibleList.length} unavailable` : ''}
                  </span>
                </div>
                <select
                  id="assignment-courier"
                  className="staff-modal-select sd-assignment-select"
                  value={validSelection ? selected : ''}
                  disabled={mutation.isPending || couriers.isFetching}
                  onChange={event => { setSelected(event.target.value); setError(''); }}
                >
                  <option value="">Choose a courier</option>
                  {ineligibleList.length > 0 ? (
                    <>
                      {eligibleList.length > 0 && (
                        <optgroup label={`Eligible couriers (${eligibleList.length})`}>
                          {eligibleList.map(courier => (
                            <option key={courier.id} value={courier.id}>
                              {formatCourierLabel(courier, nameCounts, duplicateIndex)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <optgroup label={`Ineligible couriers (${ineligibleList.length})`}>
                        {ineligibleList.map(courier => (
                          <option key={courier.id} value={courier.id} disabled>
                            {formatCourierLabel(courier, nameCounts, duplicateIndex)}
                          </option>
                        ))}
                      </optgroup>
                    </>
                  ) : (
                    eligibleList.map(courier => (
                      <option key={courier.id} value={courier.id}>
                        {formatCourierLabel(courier, nameCounts, duplicateIndex)}
                      </option>
                    ))
                  )}
                </select>
                {eligibleList.length === 0 && (
                  <p className="sd-assignment-status" role="status">
                    No eligible couriers are available for this delivery. Ineligible couriers are disabled with their reason.
                  </p>
                )}
                {selected && !validSelection && (
                  <p className="staff-error" role="alert">
                    Your selected courier is no longer available. Choose another courier.
                  </p>
                )}
                {selectedCourier && (
                  <div className="sd-assignment-preview">
                    <div className="sd-assignment-preview-head">
                      <span className="sd-assignment-preview-title">
                        <Truck size={15} aria-hidden="true" />
                        <strong>{selectedCourier.name || selectedCourier.email || 'Unnamed courier'}</strong>
                      </span>
                      <span className="staff-badge staff-badge-active">Eligible</span>
                    </div>
                    <div className="sd-assignment-preview-meta">
                      {selectedCourier.email && (
                        <span><small>Email</small><strong>{selectedCourier.email}</strong></span>
                      )}
                      {selectedCourier.phone && (
                        <span><small>Phone</small><strong>{selectedCourier.phone}</strong></span>
                      )}
                      <span><small>Zone</small><strong>{selectedCourier.assignedZone?.trim() || 'Unassigned zone'}</strong></span>
                      {selectedCourier.vehicleType && (
                        <span><small>Vehicle</small><strong>{formatVehicle(selectedCourier.vehicleType)}</strong></span>
                      )}
                      {typeof selectedCourier.assignmentCount === 'number' && (
                        <span>
                          <small>Workload</small>
                          <strong>
                            {selectedCourier.maxWorkload
                              ? `${selectedCourier.assignmentCount} / ${selectedCourier.maxWorkload} assigned`
                              : `${selectedCourier.assignmentCount} assigned`}
                          </strong>
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>}
      {mutation.isPending && <p className="sd-assignment-status" role="status">Assigning delivery…</p>}
      <div className="staff-modal-footer">
        <Button variant="secondary" disabled={mutation.isPending || couriers.isFetching} onClick={() => void couriers.refetch()}>Refresh couriers</Button>
        <Button variant="secondary" disabled={mutation.isPending} onClick={close}>Cancel</Button>
        <Button disabled={!validSelection || mutation.isPending || couriers.isFetching || couriers.isError} onClick={() => {
          if (locked.current || !validSelection) return;
          locked.current = true; setError(''); mutation.mutate();
        }}>{mutation.isPending ? 'Assigning…' : 'Confirm assignment'}</Button>
      </div>
    </div>
  </div>;
}
