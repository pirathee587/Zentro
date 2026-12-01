import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/shared/testing/mocks/server';
import { setAccessToken } from '@/shared/api/apiClient';
import { SendParcelPage } from '../SendParcelPage';
import * as customerApi from '../../services/customerApi';
import { BookingError, type FeeEstimateResponse, type ParcelBookingResponse } from '../../services/customerApi';
import { TOKEN, renderPage } from './fixtures';

/** Test-only S2 responses. */
const quote: FeeEstimateResponse = { fee: 800, formattedFee: 'LKR 800', currency: 'LKR', estimatedDays: 2, breakdown: { baseFee: 550, weightFee: 250, distanceSurcharge: 0 } };
const booked: ParcelBookingResponse = {
  trackingRef: 'ZT-7K3QX9M2PA', status: 'CREATED', fee: 800, currency: 'LKR', estimatedDays: 2, createdAt: '2026-12-01T04:00:00.000Z',
  sender: { name: 'Amara Fernando', phone: '0771234567', address: '123 Galle Road, Colombo 03' },
  recipient: { name: 'Kasun Perera', phone: '0719876543', address: '45 Peradeniya Road, Kandy' },
  parcel: { weightKg: 2, category: 'Documents', size: 'MEDIUM' },
};

// Tue 1 Dec 2026, 09:00 in Sri Lanka: pickup defaults to tomorrow (Wed 2 Dec), morning.
const NOW = new Date('2026-12-01T03:30:00Z');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true }); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); setAccessToken(undefined); });

const render = (path = '/customer/send') => renderPage(<SendParcelPage />, { path, route: '/customer/send' });
const next = () => screen.getByRole('button', { name: /Continue to parcel details|Review booking|Confirm & book pickup|Booking…/ });

function fillAddresses() {
  fireEvent.change(screen.getByLabelText('Pickup address'), { target: { value: '123 Galle Road, Colombo 03' } });
  fireEvent.change(screen.getByLabelText('Contact phone'), { target: { value: '0771234567' } });
  fireEvent.change(screen.getByLabelText('Drop-off address'), { target: { value: '45 Peradeniya Road, Kandy' } });
  fireEvent.change(screen.getByLabelText('Recipient name'), { target: { value: 'Kasun Perera' } });
  fireEvent.change(screen.getByLabelText('Recipient phone'), { target: { value: '0719876543' } });
}
/** Fills steps 1 and 2 and opens the review once the S2 quote is in. */
async function toReview(total = 'LKR 800') {
  fillAddresses();
  fireEvent.click(next());
  fireEvent.change(await screen.findByLabelText('Weight (kg)'), { target: { value: '2' } });
  const summary = screen.getByRole('complementary', { name: 'Fee summary' });
  await within(summary).findByText(total);
  fireEvent.click(next());
  await screen.findByRole('heading', { name: 'Review & confirm' });
}
function confirmBooking() {
  const agree = screen.getByLabelText(/no prohibited items/);
  if (!(agree as HTMLInputElement).checked) fireEvent.click(agree);
  fireEvent.click(next());
}
const stepChip = (name: RegExp) => screen.getByRole('button', { name });

describe('Send parcel', () => {
  it('books through Addresses → Parcel details → Review with the exact S2 requests and shows the booked parcel', async () => {
    const seen: { booking?: { url: string; auth: string | null; key: string | null; body: Record<string, unknown> } } = {};
    let estimateBody: unknown; let estimateAuth: string | null = null;
    server.use(
      http.post('*/api/v1/parcels/estimate', async ({ request }) => { estimateAuth = request.headers.get('authorization'); estimateBody = await request.json(); return HttpResponse.json(quote); }),
      http.post('*/api/v1/parcels', async ({ request }) => {
        seen.booking = { url: request.url, auth: request.headers.get('authorization'), key: request.headers.get('idempotency-key'), body: await request.json() as Record<string, unknown> };
        return HttpResponse.json(booked, { status: 201 });
      }),
    );
    const { client } = render();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Book a doorstep pickup');
    expect(stepChip(/Step 1: Addresses/)).toHaveAttribute('aria-current', 'step');
    // The pickup contact defaults to the signed-in customer.
    expect(screen.getByLabelText('Contact name')).toHaveValue('Amara Fernando');

    await toReview();
    expect(estimateBody).toEqual({ weightKg: 2, destinationType: 'OTHER_DISTRICT', parcelSize: 'MEDIUM' });
    expect(estimateAuth).toBe(`Bearer ${TOKEN}`);
    expect(stepChip(/Step 1: Addresses \(complete\)/)).toHaveTextContent('✓');
    const route = screen.getByRole('region', { name: 'Route' });
    expect(route).toHaveTextContent('123 Galle Road, Colombo 03');
    expect(route).toHaveTextContent('Kasun Perera · 0719876543');
    expect(screen.getByRole('region', { name: 'Pickup schedule' })).toHaveTextContent('Tomorrow, 2 Dec');
    expect(within(screen.getByRole('region', { name: 'Price' })).getByText('LKR 800')).toBeInTheDocument();

    confirmBooking();
    expect(await screen.findByRole('heading', { name: 'Pickup booked!' })).toHaveFocus();
    expect(screen.getByLabelText('Tracking number')).toHaveTextContent('ZT-7K3QX9M2PA');
    expect(screen.getByText(/A courier will collect it tomorrow · Morning \(9–12\)\. Pay LKR 800 by cash on pickup\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View receipt' })).toHaveAttribute('href', '/customer/receipts?ref=ZT-7K3QX9M2PA');
    expect(screen.getByRole('link', { name: 'Track this parcel' })).toHaveAttribute('href', '/customer/track/ZT-7K3QX9M2PA');

    expect(seen.booking!.url).toBe('http://localhost:8080/api/v1/parcels');
    expect(seen.booking!.auth).toBe(`Bearer ${TOKEN}`);
    expect(seen.booking!.key!.length).toBeGreaterThanOrEqual(8);
    // Contents → parcel.category; schedule and payment are packed into notes (no S2 fields for them).
    expect(seen.booking!.body).toEqual({
      sender: { name: 'Amara Fernando', phone: '0771234567', address: '123 Galle Road, Colombo 03' },
      recipient: { name: 'Kasun Perera', phone: '0719876543', address: '45 Peradeniya Road, Kandy' },
      parcel: { category: 'Documents', weightKg: 2, size: 'MEDIUM' },
      destinationType: 'OTHER_DISTRICT',
      notes: 'Pickup: Wed 2 Dec, Morning (9–12) · Pay: Cash on pickup',
    });
    for (const key of ['fee', 'status', 'trackingRef', 'customer']) expect(seen.booking!.body).not.toHaveProperty(key);
    // Dashboard, History and Receipts refresh without a manual reload.
    for (const key of [['customer-dashboard'], ['customer-parcels'], ['customer-receipts']]) expect(invalidate).toHaveBeenCalledWith({ queryKey: key });
  });

  it('opens Track with the booked parcel so it shows before S4 has indexed it', async () => {
    vi.spyOn(customerApi, 'estimateFee').mockResolvedValue(quote);
    vi.spyOn(customerApi, 'createDelivery').mockResolvedValue(booked);
    render();
    await toReview();
    confirmBooking();
    await userEvent.click(await screen.findByRole('link', { name: 'Track this parcel' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/customer/track/ZT-7K3QX9M2PA');
  });

  it('packs the extras into notes, shows the characters left and keeps notes within 500', async () => {
    const create = vi.spyOn(customerApi, 'createDelivery').mockResolvedValue(booked);
    vi.spyOn(customerApi, 'estimateFee').mockResolvedValue(quote);
    render();
    fillAddresses();
    fireEvent.click(next());
    fireEvent.change(await screen.findByLabelText('Weight (kg)'), { target: { value: '2' } });
    await userEvent.click(screen.getByRole('radio', { name: 'Electronics' }));
    fireEvent.change(screen.getByLabelText(/Declared value/), { target: { value: '25000' } });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Fragile' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Keep dry' }));
    fireEvent.change(screen.getByLabelText('Pickup date'), { target: { value: '2026-12-03' } });
    await userEvent.click(screen.getByRole('radio', { name: /Evening/ }));
    const header = 'Pickup: Thu 3 Dec, Evening (4–7) · Pay: Cash on pickup · Value: LKR 25,000 · Handling: Fragile, Keep dry';
    const room = 500 - header.length - 1;
    expect(screen.getByText(`${room} characters left`)).toBeInTheDocument();
    const note = screen.getByLabelText(/Note for the courier/);
    fireEvent.change(note, { target: { value: 'x'.repeat(room + 1) } });
    fireEvent.click(next());
    expect(await screen.findByText(`Keep the note within ${room} characters.`)).toBeInTheDocument();
    await waitFor(() => expect(note).toHaveFocus());
    fireEvent.change(note, { target: { value: 'Gate code 4512' } });
    await within(screen.getByRole('complementary', { name: 'Fee summary' })).findByText('LKR 800');
    fireEvent.click(next());
    await screen.findByRole('heading', { name: 'Review & confirm' });
    const parcel = screen.getByRole('region', { name: 'Parcel' });
    expect(parcel).toHaveTextContent('Electronics');
    expect(parcel).toHaveTextContent('LKR 25,000');
    expect(parcel).toHaveTextContent('Fragile, Keep dry');
    await userEvent.click(screen.getByRole('radio', { name: /Card on pickup/ }));
    confirmBooking();
    await screen.findByRole('heading', { name: 'Pickup booked!' });
    const request = create.mock.calls[0]![0];
    expect(request.parcel.category).toBe('Electronics');
    expect(request.notes).toBe(`${header.replace('Cash on pickup', 'Card on pickup')}\nGate code 4512`);
    expect([...request.notes!].length).toBeLessThanOrEqual(500);
  });

  it('carries the quick-estimate values (?size=&weight=&destination=) into the form', async () => {
    vi.spyOn(customerApi, 'estimateFee').mockResolvedValue(quote);
    render('/customer/send?size=LARGE&weight=7.5&destination=SAME_CITY');
    await userEvent.click(stepChip(/Step 2: Parcel details/));
    expect(screen.getByRole('radio', { name: /Large/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Weight (kg)')).toHaveValue(7.5);
    expect(screen.getByLabelText('Destination')).toHaveValue('SAME_CITY');
    await waitFor(() => expect(customerApi.estimateFee).toHaveBeenCalledWith({ weightKg: 7.5, destinationType: 'SAME_CITY', parcelSize: 'LARGE' }, expect.any(AbortSignal)));
  });

  it('validates each address field (including max lengths) on blur and on Continue, and sends no booking', async () => {
    const create = vi.spyOn(customerApi, 'createDelivery');
    render();
    const blurWith = (label: string, value: string) => { const input = screen.getByLabelText(label); fireEvent.change(input, { target: { value } }); fireEvent.blur(input); };
    blurWith('Pickup address', 'Short');
    expect(await screen.findByText('Enter at least 8 characters.')).toBeInTheDocument();
    blurWith('Pickup address', 'A'.repeat(256));
    expect(await screen.findByText('Address must be between 8 and 255 characters.')).toBeInTheDocument();
    blurWith('Contact name', ' ');
    expect(await screen.findByText('Contact name is required.')).toBeInTheDocument();
    blurWith('Contact name', 'N'.repeat(101));
    expect(await screen.findByText('Contact name must be at most 100 characters.')).toBeInTheDocument();
    blurWith('Contact phone', '12345');
    expect(await screen.findByText(/Enter a Sri Lankan number/)).toBeInTheDocument();
    blurWith('Drop-off address', 'Near');
    expect(await screen.findByText('Enter at least 8 characters.')).toBeInTheDocument();
    blurWith('Recipient name', 'N'.repeat(101));
    expect(await screen.findByText('Recipient name must be at most 100 characters.')).toBeInTheDocument();
    blurWith('Recipient phone', 'bad-phone');
    expect(screen.getAllByText(/Enter a Sri Lankan number/)).toHaveLength(2);

    // Continue checks only this step, stays on it and focuses the first invalid field.
    fireEvent.click(next());
    await waitFor(() => expect(screen.getByLabelText('Pickup address')).toHaveFocus());
    expect(screen.getByLabelText('Pickup address')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Pickup address')).toHaveAccessibleDescription('Address must be between 8 and 255 characters.');
    expect(stepChip(/Step 1: Addresses/)).toHaveAttribute('aria-current', 'step');

    // Weight is checked on step 2.
    fillAddresses();
    fireEvent.change(screen.getByLabelText('Contact name'), { target: { value: 'Amara Fernando' } });
    fireEvent.click(next());
    fireEvent.change(await screen.findByLabelText('Weight (kg)'), { target: { value: '25' } });
    fireEvent.click(next());
    expect(await screen.findByText('Weight must be between 0.1 and 20 kg.')).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it('lets the step chips switch freely, marks missing details and makes Confirm jump to the first incomplete step', async () => {
    vi.spyOn(customerApi, 'estimateFee').mockResolvedValue(quote);
    const create = vi.spyOn(customerApi, 'createDelivery');
    render();
    await userEvent.click(stepChip(/Step 3: Review/));
    expect(screen.getByRole('heading', { name: 'Review & confirm' })).toBeInTheDocument();
    expect(stepChip(/Step 1: Addresses \(missing details\)/)).toHaveTextContent('!');
    expect(within(screen.getByRole('region', { name: 'Route' })).getAllByText('Not filled')).toHaveLength(5);
    expect(within(screen.getByRole('region', { name: 'Parcel' })).getByText('Not filled')).toBeInTheDocument();

    fireEvent.click(next());
    expect(await screen.findByText('Some address details are missing')).toBeInTheDocument();
    expect(stepChip(/Step 1: Addresses/)).toHaveAttribute('aria-current', 'step');
    await waitFor(() => expect(screen.getByLabelText('Pickup address')).toHaveFocus());

    fillAddresses();
    await userEvent.click(stepChip(/Step 3: Review/));
    fireEvent.click(next());
    expect(await screen.findByText('Some parcel details are missing')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Weight (kg)')).toHaveFocus());

    fireEvent.change(screen.getByLabelText('Weight (kg)'), { target: { value: '2' } });
    await within(screen.getByRole('complementary', { name: 'Fee summary' })).findByText('LKR 800');
    await userEvent.click(stepChip(/Step 3: Review/));
    fireEvent.click(next());
    // The prohibited-items confirmation is required too.
    expect(await screen.findByText('Confirm there are no prohibited items to book.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/no prohibited items/)).toHaveFocus());
    expect(create).not.toHaveBeenCalled();
  });

  it('treats a 200 idempotent replay like 201 and notes when the confirmed fee differs from the quote', async () => {
    vi.spyOn(customerApi, 'estimateFee').mockResolvedValue(quote);
    vi.spyOn(customerApi, 'createDelivery').mockResolvedValue({ ...booked, trackingRef: 'ZT-9R4MP2W8XK', fee: 950 });
    render();
    await toReview();
    confirmBooking();
    expect(await screen.findByRole('heading', { name: 'Pickup booked!' })).toBeInTheDocument();
    expect(screen.getByLabelText('Tracking number')).toHaveTextContent('ZT-9R4MP2W8XK');
    expect(screen.getByText('The confirmed fee (LKR 950) differs from the earlier quote (LKR 800).')).toBeInTheDocument();
  });

  it('only books with a fresh quote, and a changed booking gets a new idempotency key', async () => {
    let resolveSecond: (value: FeeEstimateResponse) => void = () => undefined;
    vi.spyOn(customerApi, 'estimateFee').mockResolvedValueOnce(quote)
      .mockImplementationOnce(() => new Promise<FeeEstimateResponse>((resolve) => { resolveSecond = resolve; }));
    const create = vi.spyOn(customerApi, 'createDelivery')
      .mockRejectedValueOnce(new BookingError('unavailable', 'Booking service is temporarily unavailable.', {}, 503))
      .mockResolvedValueOnce(booked);
    render();
    await toReview();
    confirmBooking();
    expect(await screen.findByText('Booking service is temporarily unavailable.')).toBeInTheDocument();
    const firstKey = create.mock.calls[0]![1]!.idempotencyKey;

    // Change the weight: the old quote no longer applies, so booking waits for the new one.
    await userEvent.click(stepChip(/Step 2: Parcel details/));
    fireEvent.change(screen.getByLabelText('Weight (kg)'), { target: { value: '3' } });
    await waitFor(() => expect(customerApi.estimateFee).toHaveBeenCalledTimes(2));
    await userEvent.click(stepChip(/Step 3: Review/));
    fireEvent.click(next());
    expect(await screen.findByText('Getting your price. Try again in a moment.')).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(1);

    resolveSecond({ ...quote, fee: 900, formattedFee: 'LKR 900' });
    await within(screen.getByRole('region', { name: 'Price' })).findByText('LKR 900');
    fireEvent.click(next());
    expect(await screen.findByRole('heading', { name: 'Pickup booked!' })).toBeInTheDocument();
    expect(create.mock.calls[1]![1]!.idempotencyKey).not.toBe(firstKey);
    expect(create.mock.calls[1]![0].parcel.weightKg).toBe(3);
  });

  it('sends one booking when Confirm is double-clicked while in flight', async () => {
    vi.spyOn(customerApi, 'estimateFee').mockResolvedValue(quote);
    let resolveBooking: (value: ParcelBookingResponse) => void = () => undefined;
    const create = vi.spyOn(customerApi, 'createDelivery').mockImplementation(() => new Promise((resolve) => { resolveBooking = resolve; }));
    render();
    await toReview();
    confirmBooking();
    fireEvent.click(next());
    expect(create).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Booking…' })).toBeDisabled();
    resolveBooking(booked);
    expect(await screen.findByRole('heading', { name: 'Pickup booked!' })).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('maps S2 422 field errors back to their step and fields, and shows a generic banner for unknown keys', async () => {
    vi.spyOn(customerApi, 'estimateFee').mockResolvedValue(quote);
    const create = vi.spyOn(customerApi, 'createDelivery')
      .mockRejectedValueOnce(new BookingError('validation', 'One or more booking fields are invalid.', {
        'recipient.phone': 'Provided number is not reachable by SMS dispatch.', 'sender.address': 'Pickup address must be at least 8 characters.',
      }, 422))
      .mockRejectedValueOnce(new BookingError('validation', 'Internal validator detail', { 'internal.unmappedPath': 'Raw server stack field error' }, 422));
    render();
    await toReview();
    confirmBooking();
    expect(await screen.findByText('Provided number is not reachable by SMS dispatch.')).toBeInTheDocument();
    expect(screen.getByText('Pickup address must be at least 8 characters.')).toBeInTheDocument();
    expect(stepChip(/Step 1: Addresses/)).toHaveAttribute('aria-current', 'step');
    await waitFor(() => expect(screen.getByLabelText('Pickup address')).toHaveFocus());

    fireEvent.change(screen.getByLabelText('Pickup address'), { target: { value: '125 Galle Road, Colombo 03' } });
    fireEvent.change(screen.getByLabelText('Recipient phone'), { target: { value: '0719876544' } });
    await userEvent.click(stepChip(/Step 3: Review/));
    fireEvent.click(next());
    expect(await screen.findByText('Some booking details are missing or invalid. Please check your details.')).toBeInTheDocument();
    expect(screen.queryByText(/Raw server stack field error/)).not.toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('handles 400, 409 (new key next time) and 403 (no retry) on the review step', async () => {
    vi.spyOn(customerApi, 'estimateFee').mockResolvedValue(quote);
    const create = vi.spyOn(customerApi, 'createDelivery')
      .mockRejectedValueOnce(new BookingError('bad_request', "We couldn't process this request, please check your details", {}, 400))
      .mockRejectedValueOnce(new BookingError('conflict', 'This booking conflicts with an earlier attempt. Review your details and try again', {}, 409))
      .mockRejectedValueOnce(new BookingError('forbidden', "Your account can't create deliveries", {}, 403));
    render();
    await toReview();
    confirmBooking();
    expect(await screen.findByText("We couldn't process this request, please check your details")).toBeInTheDocument();
    fireEvent.click(next());
    expect(await screen.findByText('This booking conflicts with an earlier attempt. Review your details and try again')).toBeInTheDocument();
    expect(create.mock.calls[1]![1]!.idempotencyKey).toBe(create.mock.calls[0]![1]!.idempotencyKey);
    fireEvent.click(next());
    expect(await screen.findByText("Your account can't create deliveries")).toBeInTheDocument();
    expect(create.mock.calls[2]![1]!.idempotencyKey).not.toBe(create.mock.calls[1]![1]!.idempotencyKey);
    expect(next()).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Retry booking/ })).not.toBeInTheDocument();
  });

  it('shows an estimate error with Retry in the fee summary', async () => {
    const estimate = vi.spyOn(customerApi, 'estimateFee').mockRejectedValueOnce(new Error('Pricing engine timeout')).mockResolvedValueOnce(quote);
    render();
    await userEvent.click(stepChip(/Step 2: Parcel details/));
    fireEvent.change(screen.getByLabelText('Weight (kg)'), { target: { value: '2' } });
    const summary = screen.getByRole('complementary', { name: 'Fee summary' });
    expect(await within(summary).findByText('Could not calculate the fee.')).toBeInTheDocument();
    await userEvent.click(within(summary).getByRole('button', { name: 'Retry' }));
    expect(await within(summary).findByText('LKR 800')).toBeInTheDocument();
    expect(estimate).toHaveBeenCalledTimes(2);
  });

  it('keeps the details on 503 / network errors and retries with the same idempotency key', async () => {
    vi.spyOn(customerApi, 'estimateFee').mockResolvedValue(quote);
    const create = vi.spyOn(customerApi, 'createDelivery')
      .mockRejectedValueOnce(new BookingError('unavailable', 'Booking service is temporarily unavailable. Please try again.', {}, 503))
      .mockRejectedValueOnce(new BookingError('unavailable', 'Booking service is temporarily unavailable. Please try again.'))
      .mockResolvedValueOnce(booked);
    render();
    await toReview();
    confirmBooking();
    expect(await screen.findByText('Booking service is temporarily unavailable. Please try again.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Route' })).toHaveTextContent('123 Galle Road');
    fireEvent.click(screen.getByRole('button', { name: /Retry booking/ }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    fireEvent.click(await screen.findByRole('button', { name: /Retry booking/ }));
    expect(await screen.findByRole('heading', { name: 'Pickup booked!' })).toBeInTheDocument();
    const keys = create.mock.calls.map((call) => call[1]!.idempotencyKey);
    expect(new Set(keys).size).toBe(1);
  });

  it('on 401 asks to sign in again and disables booking', async () => {
    vi.spyOn(customerApi, 'estimateFee').mockResolvedValue(quote);
    vi.spyOn(customerApi, 'createDelivery').mockRejectedValue(new BookingError('unauthorized', 'Your session has expired. Please sign in again.', {}, 401));
    render();
    await toReview();
    confirmBooking();
    expect(await screen.findByText('Session expired')).toBeInTheDocument();
    expect(screen.getByText('Your session has expired. Please sign in again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeInTheDocument();
    expect(next()).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Retry booking/ })).not.toBeInTheDocument();
  });

  it('Send another starts a new booking on step 1 and keeps the pickup details', async () => {
    vi.spyOn(customerApi, 'estimateFee').mockResolvedValue(quote);
    vi.spyOn(customerApi, 'createDelivery').mockResolvedValue(booked);
    render();
    await toReview();
    confirmBooking();
    await userEvent.click(await screen.findByRole('button', { name: 'Send another' }));
    expect(stepChip(/Step 1: Addresses/)).toHaveAttribute('aria-current', 'step');
    expect(screen.getByLabelText('Pickup address')).toHaveValue('123 Galle Road, Colombo 03');
    expect(screen.getByLabelText('Drop-off address')).toHaveValue('');
    expect(screen.getByLabelText('Recipient name')).toHaveValue('');
  });

  it('guard: the page never computes fees itself', () => {
    for (const file of ['../SendParcelPage.tsx', '../sendParcelForm.ts', '../sendBooking.ts', '../../components/SendFeeSummary.tsx']) {
      const source = fs.readFileSync(path.resolve(__dirname, file), 'utf8');
      expect(source).not.toMatch(/baseFee\s*\+\s*weightFee/);
      expect(source).not.toMatch(/breakdown\.\w+\s*[+*]/);
      expect(source).not.toMatch(/\b(550|402|670|724)\b/);
    }
  });
});
