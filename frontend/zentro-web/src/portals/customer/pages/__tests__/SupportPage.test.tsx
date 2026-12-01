import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/shared/testing/mocks/server';
import { SupportPage } from '../SupportPage';
import { TRACKING_REF_IN_TEXT } from '../../components/AssistantInline';
import { delivery, renderPage } from './fixtures';

type ChatBody = { message: string; conversationId?: string; history?: { role: string; text: string }[] };

function mockAssistant(replies: ({ reply: string; conversationId?: string; suggestedActions?: { label: string; url: string }[] } | 'error')[]) {
  const seen: ChatBody[] = [];
  server.use(http.post('*/api/v1/assistant/chat', async ({ request }) => {
    seen.push(await request.json() as ChatBody);
    const answer = replies[Math.min(seen.length - 1, replies.length - 1)]!;
    return answer === 'error' ? new HttpResponse(null, { status: 503 }) : HttpResponse.json(answer);
  }));
  return seen;
}

const render = () => renderPage(<SupportPage />, { path: '/customer/support', route: '/customer/support' });
const log = () => screen.getByRole('region', { name: 'SwiftDrop Assistant' });
const send = async (text: string) => {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Ask SwiftDrop Assistant'), text);
  await user.click(screen.getByRole('button', { name: 'Send message' }));
};

describe('SupportPage', () => {
  it('shows the design layout: assistant, report card and FAQ, with Report links', () => {
    render();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('How can we help?');
    expect(within(log()).getByText(/I'm SwiftDrop Assistant/)).toBeInTheDocument();
    expect(within(log()).getByRole('group', { name: 'Suggested delivery questions' })).toBeInTheDocument();
    expect(screen.getByText('Something went wrong?')).toBeInTheDocument();
    for (const link of screen.getAllByRole('link', { name: /Report an issue/ })) expect(link).toHaveAttribute('href', '/customer/support/report');
    expect(screen.getByText('How is the fee calculated?')).toBeInTheDocument();
    // The old support chat and contact form are gone.
    expect(screen.queryByLabelText('Message to delivery assistant')).not.toBeInTheDocument();
  });

  it('sends the conversation id and recent history with follow-up questions', async () => {
    const seen = mockAssistant([{ reply: 'Fees depend on size and weight.', conversationId: 'conv-1' }, { reply: 'Yes, islandwide.' }]);
    render();
    await send('How much does it cost?');
    expect(await within(log()).findByText('Fees depend on size and weight.')).toBeInTheDocument();
    await send('Do you deliver to Jaffna?');
    expect(await within(log()).findByText('Yes, islandwide.')).toBeInTheDocument();
    expect(seen[0]).toEqual({ message: 'How much does it cost?' });
    expect(seen[1]).toEqual({
      message: 'Do you deliver to Jaffna?', conversationId: 'conv-1',
      history: [{ role: 'user', text: 'How much does it cost?' }, { role: 'assistant', text: 'Fees depend on size and weight.' }],
    });
  });

  it('answers a real ZT- tracking number from the customer\'s own parcel, without calling the model', async () => {
    const seen = mockAssistant([{ reply: 'unused' }]);
    server.use(http.post('*/graphql', () => HttpResponse.json({ data: { customerDelivery: delivery() } })));
    render();
    await send('where is zt-7k3qx9m2pa?');
    expect(await within(log()).findByText(/Tracking reference ZT-7K3QX9M2PA was found \(Current status: Out for delivery\)/)).toBeInTheDocument();
    expect(within(log()).getByRole('button', { name: /View ZT-7K3QX9M2PA timeline/ })).toBeInTheDocument();
    expect(seen).toHaveLength(0);
  });

  it('says when a tracking number is not one of the customer\'s parcels', async () => {
    server.use(
      http.post('*/graphql', () => HttpResponse.json({ errors: [{ message: 'Not found', extensions: { classification: 'NOT_FOUND' } }] })),
      http.get('*/api/v1/tracking/:ref', () => new HttpResponse(null, { status: 404 })),
    );
    render();
    await send('ZT-0000000000');
    expect(await within(log()).findByText(/I recognised the format ZT-0000000000, but it isn't one of your parcels/)).toBeInTheDocument();
  });

  it('accepts only the backend tracking format ZT- plus 10 characters', () => {
    expect('Is ZT-7K3QX9M2PA late?').toMatch(TRACKING_REF_IN_TEXT);
    expect('ZTR-SD8941K2M7').not.toMatch(TRACKING_REF_IN_TEXT);
    expect('ZT-12345').not.toMatch(TRACKING_REF_IN_TEXT);
    expect('ZT-7K3QX9M2PAX').not.toMatch(TRACKING_REF_IN_TEXT);
  });

  it('shows an error bubble with Try again when the assistant is unavailable', async () => {
    const seen = mockAssistant(['error', { reply: 'Back online.' }]);
    render();
    await send('Hello there');
    const retry = await within(log()).findByRole('button', { name: 'Try again' });
    await userEvent.setup().click(retry);
    expect(await within(log()).findByText('Back online.')).toBeInTheDocument();
    expect(seen.map((body) => body.message)).toEqual(['Hello there', 'Hello there']);
    expect(within(log()).getAllByText('Hello there')).toHaveLength(1);
  });

  it('follows only in-app suggested actions', async () => {
    mockAssistant([{ reply: 'See receipts.', suggestedActions: [{ label: 'Evil', url: 'https://evil.example/x' }, { label: 'Open receipts', url: '/customer/receipts' }] }]);
    render();
    await send('receipt please');
    const open = await within(log()).findByRole('button', { name: /Open receipts/ });
    expect(within(log()).queryByRole('button', { name: /Evil/ })).not.toBeInTheDocument();
    await userEvent.setup().click(open);
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/customer/receipts'));
  });
});
