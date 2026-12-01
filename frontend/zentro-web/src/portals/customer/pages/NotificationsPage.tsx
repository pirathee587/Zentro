import { useNavigate, useSearchParams } from 'react-router-dom';
import { Bell, BellOff } from 'lucide-react';
import type { NotificationItem } from '@/shared/domain/notifications/api';
import { NotificationRow } from '../layout/NotificationsMenu';
import { isInboxUnavailable, safeCustomerTarget, useCustomerInbox } from '../services/useCustomerInbox';
import { Button, Card, EmptyState, ErrorState, Skeleton, iconProps } from '../ui';

/** S5 returns 20 notifications per page (0-based). */
const PAGE_SIZE = 20;

/** Design "Notifications · All updates": the customer's S5 inbox, newest first, with Mark all as read. */
export function NotificationsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const page = Math.max(0, Number(params.get('page') ?? 1) - 1) || 0;
  const { query, read, readAll } = useCustomerInbox(page);
  const { data, isPending, isError, error, refetch, isFetching } = query;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const unread = data?.unread ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const open = async (item: NotificationItem) => {
    try {
      if (!item.readAt) await read.mutateAsync(item.id);
      const target = safeCustomerTarget(item.target);
      if (target) navigate(target);
    } catch { /* read.isError is shown below */ }
  };
  const goPage = (next: number) => setParams((previous) => {
    const copy = new URLSearchParams(previous);
    if (next <= 0) copy.delete('page'); else copy.set('page', String(next + 1));
    return copy;
  });

  return (
    <div className="sw-page">
      <div className="sw-head">
        <div>
          <p className="sw-crumb">Notifications</p>
          <h1 className="sw-h1">All <em className="sw-serif">updates</em></h1>
        </div>
        <Button onClick={() => readAll.mutate()} disabled={!unread || readAll.isPending}>Mark all as read</Button>
      </div>
      <Card style={{ maxWidth: 820 }} aria-label="All notifications">
        {isPending ? (
          <div className="sw-n-list sw-n-all" aria-busy="true">{[0, 1, 2, 3].map((key) => <div key={key} style={{ padding: 10 }}><Skeleton height={44} width="100%" /></div>)}</div>
        ) : isInboxUnavailable(error) ? (
          <EmptyState icon={<BellOff {...iconProps} />} title="Notifications are unavailable right now" description="Your parcel updates are safe. Try again later." />
        ) : isError ? (
          <ErrorState title="We couldn't load your notifications" onRetry={() => void refetch()} retrying={isFetching} />
        ) : items.length === 0 ? (
          <EmptyState icon={<Bell {...iconProps} />} title="You're all caught up" description="Updates about your parcels and reports appear here." />
        ) : (
          <>
            <ul className="sw-n-list sw-n-all" aria-label={`Notifications, ${unread} unread`}>
              {items.map((item) => <NotificationRow key={item.id} item={item} onOpen={(entry) => void open(entry)} disabled={read.isPending} />)}
            </ul>
            {total > PAGE_SIZE && (
              <div className="sw-tbl-foot">
                <span>Showing {page * PAGE_SIZE + 1}–{page * PAGE_SIZE + items.length} of {total}</span>
                <div className="sw-actions">
                  <Button size="sm" onClick={() => goPage(page - 1)} disabled={page === 0}>Newer</Button>
                  <Button size="sm" onClick={() => goPage(page + 1)} disabled={page + 1 >= pages}>Older</Button>
                </div>
              </div>
            )}
          </>
        )}
        {(read.isError || readAll.isError) && <p className="sw-err-t" role="alert" style={{ padding: '0 22px 16px' }}>We couldn&apos;t update your notifications. Try again.</p>}
      </Card>
    </div>
  );
}
