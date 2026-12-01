import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Bell, CircleAlert, CircleCheck, Headset, Package, Truck } from 'lucide-react';
import type { NotificationItem } from '@/shared/domain/notifications/api';
import { Button, ButtonLink, Dropdown, PlainButton, Skeleton, Loading, cn, iconProps } from '../ui';
import { isInboxUnavailable, safeCustomerTarget, useCustomerInbox } from '../services/useCustomerInbox';
import { isSupportNotification, notificationKind, notificationTime, type NotificationKind } from '../services/notificationView';

type Tab = 'all' | 'unread' | 'support';
const TABS: { id: Tab; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'unread', label: 'Unread' }, { id: 'support', label: 'Support' }];
const ICONS: Record<NotificationKind, typeof Truck> = { booked: CircleCheck, transit: Truck, parcel: Package, delivered: CircleCheck, failed: CircleAlert, support: Headset };

/** Design `.n-ic` tone: unread parcel updates are "hot", outcomes keep their colour, read updates are neutral. */
function tone(kind: NotificationKind, unread: boolean) {
  if (kind === 'failed') return 'err';
  if (kind === 'delivered' || kind === 'support') return 'ok';
  if (kind === 'booked') return unread ? 'ok' : '';
  return unread ? 'hot' : '';
}

/** One inbox row (design `.n-list li`): icon, title, message, time and unread dot. */
export function NotificationRow({ item, onOpen, disabled }: { item: NotificationItem; onOpen: (item: NotificationItem) => void; disabled?: boolean }) {
  const kind = notificationKind(item);
  const Icon = ICONS[kind];
  const unread = !item.readAt;
  return (
    <li>
      <PlainButton className={cn('sw-n-item', unread && 'unread')} onClick={() => onOpen(item)} disabled={disabled}>
        <span className={cn('sw-n-ic', tone(kind, unread))} aria-hidden="true"><Icon {...iconProps} /></span>
        <span>
          <span className="sw-n-t" style={{ display: 'block' }}>{item.title}</span>
          <span className="sw-n-d" style={{ display: 'block' }}>{item.message}</span>
        </span>
        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          <time className="sw-n-time" dateTime={item.occurredAt}>{notificationTime(item.occurredAt)}</time>
          {unread && <><span className="sw-n-dot" aria-hidden="true" /><span className="sw-sr">Unread</span></>}
        </span>
      </PlainButton>
    </li>
  );
}

/** Header bell: design `.notif-pop` with All / Unread / Support tabs, backed by the S5 CUSTOMER inbox. */
export function NotificationsMenu() {
  const [tab, setTab] = useState<Tab>('all');
  const navigate = useNavigate();
  const panelId = useId();
  const { query, read, readAll } = useCustomerInbox(0, { live: true });
  // Read every field the panel uses during *this* render: TanStack Query only re-renders for properties that
  // were read, and the panel body is only evaluated while open (otherwise an error that arrives while the
  // panel is closed would leave it stuck on "Loading…").
  const { data, isPending, isError, error, refetch } = query;
  const items = data?.items ?? [];
  const unread = data?.unread ?? 0;
  const shown = items.filter((item) => tab === 'all' || (tab === 'unread' && !item.readAt) || (tab === 'support' && isSupportNotification(item)));

  const open = async (item: NotificationItem, close: () => void) => {
    try {
      if (!item.readAt) await read.mutateAsync(item.id);
      const target = safeCustomerTarget(item.target);
      close();
      if (target) navigate(target);
    } catch { /* read.isError is shown in the panel */ }
  };

  return (
    <Dropdown kind="dialog" label="Notifications" panelClassName="sw-notif-pop"
      renderTrigger={(props) => (
        <PlainButton {...props} className="sw-icon-btn" aria-label={unread ? `Notifications (${unread} unread)` : 'Notifications'}>
          <Bell {...iconProps} />
          {unread > 0 && <span className="sw-count" aria-hidden="true">{unread}</span>}
        </PlainButton>
      )}>
      {(close) => (
        <>
          <div className="sw-pop-h">
            <b>Notifications</b>
            <Button variant="ghost" size="sm" onClick={() => readAll.mutate()} disabled={!unread || readAll.isPending}>Mark all as read</Button>
          </div>
          <div className="sw-pop-tabs" role="tablist" aria-label="Filter notifications">
            {TABS.map((item) => (
              <PlainButton key={item.id} role="tab" className="sw-tab" aria-selected={tab === item.id} aria-controls={panelId}
                onClick={() => setTab(item.id)}>{item.label}</PlainButton>
            ))}
          </div>
          <div id={panelId} role="tabpanel">
            {isPending ? (
              <Loading label="Loading notifications…" className="sw-n-list">
                {[0, 1, 2].map((row) => (
                  <div key={row} style={{ display: 'grid', gridTemplateColumns: '36px 1fr', gap: 10, padding: 10 }}>
                    <Skeleton width={36} height={36} radius="50%" />
                    <div style={{ display: 'grid', gap: 6, alignContent: 'center' }}><Skeleton width="60%" /><Skeleton width="85%" height={12} /></div>
                  </div>
                ))}
              </Loading>
            ) : isError ? (
              <div role="alert" className="sw-pop-msg">
                {isInboxUnavailable(error) ? 'Notifications are not available yet.' : 'Could not load notifications.'}{' '}
                <Button variant="ghost" size="sm" onClick={() => void refetch()}>Try again</Button>
              </div>
            ) : shown.length === 0 ? (
              <div className="sw-empty" style={{ padding: '28px 16px' }}>
                <div className="sw-n-ic" aria-hidden="true"><Bell {...iconProps} /></div>
                You&apos;re all caught up
              </div>
            ) : (
              <ul className="sw-n-list">
                {shown.map((item) => <NotificationRow key={item.id} item={item} disabled={read.isPending} onOpen={(row) => void open(row, close)} />)}
              </ul>
            )}
            {(read.isError || readAll.isError) && (
              <p role="alert" className="sw-pop-msg" style={{ color: 'var(--sd-err)', paddingTop: 0 }}>Could not mark notifications as read. Please try again.</p>
            )}
          </div>
          <div className="sw-pop-f">
            <ButtonLink to="/customer/notifications" variant="ghost" size="sm">View all notifications <ArrowRight {...iconProps} /></ButtonLink>
          </div>
        </>
      )}
    </Dropdown>
  );
}
