import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Box, Building2, Calculator, Package, Send, Truck } from 'lucide-react';
import { askAssistant, getParcel } from '../services/customerApi';
import type { AssistantHistoryMessage } from '../services/types';
import { formatLongDate, statusBadge } from '../services/parcelView';
import { Input as BaseInput } from '@/shared/ui';
import { Badge, PlainButton, iconProps } from '../ui';

/** The real backend tracking number: "ZT-" and 10 letters or digits, e.g. ZT-7K3QX9M2PA. */
export const TRACKING_REF_IN_TEXT = /\bZT-[A-Z0-9]{10}\b/i;

type Action = { label: string; path: string };
type Message = { id: number; who: 'user' | 'assistant'; text: string; action?: Action; failed?: boolean; question?: string };

const WELCOME: Message = { id: 0, who: 'assistant', text: "Hi! I'm SwiftDrop Assistant. How can I help with your parcel delivery today?" };
const QUICK = [
  { icon: Package, label: 'Track my parcel' },
  { icon: Calculator, label: 'Estimate delivery fee' },
  { icon: Truck, label: 'How do I send a parcel?' },
  { icon: Building2, label: 'How can I register as a merchant?' },
] as const;

/** Keeps assistant links inside the app: only same-origin paths are followed. */
function internalPath(url?: string): string | undefined {
  if (!url) return undefined;
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.origin === window.location.origin ? parsed.pathname + parsed.search : undefined;
  } catch { return undefined; }
}

/** A tracking number in the question is answered from the customer's own data (getParcel), not the model. */
async function trackingReply(ref: string): Promise<Omit<Message, 'id' | 'who'>> {
  const upper = ref.toUpperCase();
  const parcel = await getParcel(upper);
  const path = `/customer/track/${encodeURIComponent(upper)}`;
  if (!parcel) {
    return { text: `I recognised the format ${upper}, but it isn't one of your parcels. Open tracking to check it.`, action: { label: `Track ${upper}`, path } };
  }
  const eta = parcel.estimatedDeliveryDate ? ` Estimated arrival ${formatLongDate(parcel.estimatedDeliveryDate)}.` : '';
  return {
    text: `Tracking reference ${parcel.trackingRef || upper} was found (Current status: ${statusBadge(parcel).label}).${eta} You can view the full live milestone timeline on the tracking page.`,
    action: { label: `View ${parcel.trackingRef || upper} timeline`, path },
  };
}

/**
 * Design `.zcb-panel.zcb-inline` on the Support page: the SwiftDrop Assistant (S5 POST /api/v1/assistant/chat with
 * conversationId and recent history). Tracking numbers are looked up directly with getParcel().
 */
export function AssistantInline() {
  const navigate = useNavigate();
  const [messages, setMessages] = useState<Message[]>([WELCOME]);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const conversationId = useRef<string | undefined>(undefined);
  const nextId = useRef(1);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = log.current;
    if (element) element.scrollTop = element.scrollHeight; // never scrollIntoView (brief §4)
  }, [messages, typing]);

  const push = (message: Omit<Message, 'id'>) => setMessages((previous) => [...previous, { ...message, id: nextId.current++ }]);

  const ask = async (raw: string, retry = false) => {
    const question = raw.trim();
    if (!question || typing) return;
    const history: AssistantHistoryMessage[] = messages
      .filter((message) => message.id !== 0 && !message.failed)
      .map((message) => ({ role: message.who, text: message.text }));
    if (retry) setMessages((previous) => previous.filter((message) => !(message.failed && message.question === question)));
    else push({ who: 'user', text: question });
    setTyping(true);
    try {
      const ref = question.match(TRACKING_REF_IN_TEXT)?.[0];
      if (ref) {
        push({ who: 'assistant', ...(await trackingReply(ref)) });
      } else {
        const response = await askAssistant(question, history, conversationId.current);
        if (response.conversationId) conversationId.current = response.conversationId;
        const suggested = response.suggestedActions?.map((action) => ({ label: action.label, path: internalPath(action.url) }))
          .find((action): action is Action => !!action.path);
        push({ who: 'assistant', text: response.reply, ...(suggested ? { action: suggested } : {}) });
      }
    } catch {
      push({ who: 'assistant', text: "Sorry, I couldn't reach the assistant. Please try again.", failed: true, question });
    } finally {
      setTyping(false);
      document.getElementById('support-assistant-input')?.focus();
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const question = input;
    setInput('');
    void ask(question);
  };

  return (
    <section className="sw-zcb-panel" aria-label="SwiftDrop Assistant">
      <header className="sw-zcb-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div className="sw-zcb-avatar" aria-hidden="true"><Box {...iconProps} /></div>
          <div><h2>SwiftDrop Assistant</h2><p>Your parcel delivery assistant</p></div>
        </div>
        <Badge tone="ok" pulse>Online</Badge>
      </header>
      <div className="sw-zcb-messages" ref={log} aria-live="polite" aria-busy={typing || undefined}>
        {messages.map((message, index) => (
          <div key={message.id}>
            <div className={message.who === 'user' ? 'sw-zcb-bubble-user' : 'sw-zcb-bubble-assistant'}>
              <p>{message.text}</p>
              {message.action && (
                <PlainButton className="sw-zcb-action-btn" onClick={() => navigate(message.action!.path)}>
                  {message.action.label}<ArrowRight {...iconProps} />
                </PlainButton>
              )}
              {message.failed && message.question && (
                <PlainButton className="sw-zcb-action-btn" disabled={typing} onClick={() => void ask(message.question!, true)}>Try again</PlainButton>
              )}
            </div>
            {index === 0 && (
              <div className="sw-zcb-chips" role="group" aria-label="Suggested delivery questions">
                {QUICK.map(({ icon: Icon, label }) => (
                  <PlainButton key={label} className="sw-zcb-chip" disabled={typing} onClick={() => void ask(label)}>
                    <Icon {...iconProps} />{label}
                  </PlainButton>
                ))}
              </div>
            )}
          </div>
        ))}
        {typing && <div className="sw-zcb-bubble-assistant sw-zcb-dots" role="status" aria-label="Assistant is typing"><i /><i /><i /></div>}
      </div>
      <footer className="sw-zcb-footer">
        <form className="sw-zcb-input-row" onSubmit={submit}>
          <label htmlFor="support-assistant-input" className="sr-only">Ask SwiftDrop Assistant</label>
          <BaseInput id="support-assistant-input" className="sw-zcb-input" placeholder="Ask me anything about your delivery..."
            autoComplete="off" value={input} disabled={typing} maxLength={1000} onChange={(event) => setInput(event.target.value)} />
          <PlainButton type="submit" className="sw-zcb-send" aria-label="Send message" disabled={typing || !input.trim()}>
            <Send {...iconProps} style={{ width: 14, height: 14 }} />
          </PlainButton>
        </form>
      </footer>
    </section>
  );
}
