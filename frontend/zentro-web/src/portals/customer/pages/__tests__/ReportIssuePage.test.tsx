import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/shared/testing/mocks/server';
import { ReportIssuePage } from '../ReportIssuePage';
import { ownParcel, renderPage } from './fixtures';

const STORAGE_KEY = 'swiftdrop-tickets:synthetic-customer';
const route = '/customer/support/report';

/** Test-only S5 ticket (SupportTicketResponse). */
const ticket = (overrides: Record<string, unknown> = {}) => ({
  id: 't-100', ticketNumber: 'ZT-SUP-1043', subject: 'Parcel not delivered on time', category: 'delivery', trackingRef: 'ZT-7K3QX9M2PA',
  message: '[Parcel is late] It should have arrived yesterday.', status: 'Open', createdAt: '2026-11-30T08:00:00Z', formattedCreatedAt: '', ...overrides,
});

function mockS2AndS5({ sendStatus = 201 } = {}) {
  const sent: Record<string, unknown>[] = [];
  server.use(
    http.get('*/api/v1/parcels/mine', () => HttpResponse.json({ items: [ownParcel(), ownParcel({ id: 'p2', trackingRef: 'ZT-TSS9BHJ6AX' })], total: 2 })),
    http.post('*/api/v1/support/tickets', async ({ request }) => {
      sent.push(await request.json() as Record<string, unknown>);
      return sendStatus === 201 ? HttpResponse.json(ticket(), { status: 201 })
        : HttpResponse.json({ status: sendStatus, fieldErrors: { subject: 'Subject is too long.' } }, { status: sendStatus });
    }),
    http.get('*/api/v1/support/tickets/:id', ({ params }) => HttpResponse.json(ticket({ id: params.id, ticketNumber: `ZT-SUP-${params.id}`, subject: `Stored ${params.id}`, status: params.id === 'old' ? 'Resolved' : 'In progress' }))),
  );
  return sent;
}

const render = (search = '') => renderPage(<ReportIssuePage />, { path: `${route}${search}`, route });

beforeEach(() => { vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined); });
afterEach(() => { window.localStorage.clear(); vi.restoreAllMocks(); });

describe('ReportIssuePage', () => {
  it('lists the customer\'s own tracking numbers and hides fields the backend cannot store', async () => {
    mockS2AndS5();
    render();
    const select = screen.getByLabelText(/Tracking number/);
    await waitFor(() => expect(within(select).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['Not about a parcel', 'ZT-7K3QX9M2PA', 'ZT-TSS9BHJ6AX']));
    expect(screen.getByRole('radio', { name: /Delivery/ })).toBeChecked();
    expect(screen.queryByText('How urgent?')).not.toBeInTheDocument();
    expect(screen.queryByText('Contact me by')).not.toBeInTheDocument();
    expect(screen.queryByText(/Photos/)).not.toBeInTheDocument();
  });

  it('prefills category and tracking number from ?cat= and ?ref=', async () => {
    mockS2AndS5();
    render('?ref=zt-tss9bhj6ax&cat=billing');
    expect(screen.getByRole('radio', { name: /Billing/ })).toBeChecked();
    await waitFor(() => expect(screen.getByLabelText(/Tracking number/)).toHaveValue('ZT-TSS9BHJ6AX'));
  });

  it('validates the subject and a 10-character message before sending', async () => {
    const sent = mockS2AndS5();
    render();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Describe what happened'), 'short');
    await user.click(screen.getByRole('button', { name: /Send to dispatcher/ }));
    expect(screen.getByText('Add a short subject.')).toBeInTheDocument();
    expect(screen.getByText('Please write at least 10 characters.')).toBeInTheDocument();
    expect(screen.getByLabelText('Subject')).toHaveFocus();
    expect(sent).toHaveLength(0);
  });

  it('sends the problem type at the start of the message, shows the real ticket and remembers it on this device', async () => {
    const sent = mockS2AndS5();
    render('?ref=ZT-7K3QX9M2PA');
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText('Problem type'), 'Parcel is late');
    await user.type(screen.getByLabelText('Subject'), 'Parcel not delivered on time');
    await user.type(screen.getByLabelText('Describe what happened'), 'It should have arrived yesterday.');
    expect(screen.getByText(`33 / ${4000 - '[Parcel is late] '.length}`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Send to dispatcher/ }));

    const done = await screen.findByText('Report sent to dispatcher', { selector: '.sw-p-n' });
    const card = done.closest('[role="status"]') as HTMLElement;
    expect(card).toHaveTextContent('Ticket ZT-SUP-1043 · delivery · Open');
    expect(sent).toEqual([{ category: 'delivery', subject: 'Parcel not delivered on time', message: '[Parcel is late] It should have arrived yesterday.', trackingRef: 'ZT-7K3QX9M2PA' }]);
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY)!)).toEqual(['t-100']);
    expect(screen.getByLabelText('Subject')).toHaveValue('');
  });

  it('omits trackingRef when the report is not about a parcel', async () => {
    const sent = mockS2AndS5();
    render('?cat=account');
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Subject'), 'Cannot change phone');
    await user.type(screen.getByLabelText('Describe what happened'), 'The profile page does not save my phone.');
    await user.click(screen.getByRole('button', { name: /Send to dispatcher/ }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).not.toHaveProperty('trackingRef');
    expect(sent[0]).toMatchObject({ category: 'account' });
  });

  it('keeps the form and shows server field errors when sending fails', async () => {
    mockS2AndS5({ sendStatus: 422 });
    render();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Subject'), 'Something');
    await user.type(screen.getByLabelText('Describe what happened'), 'Long enough message here.');
    await user.click(screen.getByRole('button', { name: /Send to dispatcher/ }));
    expect(await screen.findByText('Check the highlighted fields and try again.')).toBeInTheDocument();
    expect(screen.getByText('Subject is too long.')).toBeInTheDocument();
    expect(screen.getByLabelText('Subject')).toHaveValue('Something');
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('shows "My reports" from this device with each ticket\'s real status', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(['new', 'old']));
    mockS2AndS5();
    render();
    const reports = screen.getByText('My reports').closest('article') as HTMLElement;
    expect(within(reports).getByText('Reports sent from this device')).toBeInTheDocument();
    expect(await within(reports).findByText('Stored new')).toBeInTheDocument();
    expect(within(reports).getByText('In progress')).toBeInTheDocument();
    expect(within(reports).getByText('Resolved')).toBeInTheDocument();
    expect(within(reports).getByText('ZT-SUP-old')).toBeInTheDocument();
  });

  it('shows an empty "My reports" state when nothing was sent from this device', () => {
    mockS2AndS5();
    render();
    expect(screen.getByText('No reports sent from this device yet.')).toBeInTheDocument();
  });
});
