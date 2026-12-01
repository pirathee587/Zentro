type NavItem = { to: string; label: string; end?: boolean; alsoActive?: RegExp };

/** No Track link: History stays highlighted on /customer/track*. Support covers /customer/support/report. */
export const NAV_ITEMS: NavItem[] = [
  { to: '/customer', label: 'Dashboard', end: true },
  { to: '/customer/send', label: 'Send parcel' },
  { to: '/customer/history', label: 'History', alsoActive: /^\/customer\/track(\/|$)/ },
  { to: '/customer/receipts', label: 'Receipts' },
  { to: '/customer/support', label: 'Support' },
];
