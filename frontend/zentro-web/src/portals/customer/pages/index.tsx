import { TrackPage } from './TrackPage';
import { CustomerDashboard } from './CustomerDashboard';
import { SendParcelPage } from './SendParcelPage';
import { HistoryPage } from './HistoryPage';
import { ReceiptsPage } from './ReceiptsPage';
import { SupportPage } from './SupportPage';
import { ReportIssuePage } from './ReportIssuePage';
import { NotificationsPage } from './NotificationsPage';
import { ProfilePage } from './ProfilePage';

export {
  CustomerDashboard,
  SendParcelPage,
  HistoryPage,
  ReceiptsPage,
  SupportPage,
  ReportIssuePage,
  NotificationsPage,
  ProfilePage,
};
export const CustomerHomePage = CustomerDashboard;


/** Customer tracking (/customer/track and /customer/track/:trackingRef). The public /track page keeps TrackView. */
export const TrackParcelPage = TrackPage;

// Aliases for backward compatibility
export const CreateDeliveryPage = SendParcelPage;
export const MyParcelsPage = HistoryPage;
export const ParcelDetailPage = TrackParcelPage;
export const ReceiptPage = ReceiptsPage;

