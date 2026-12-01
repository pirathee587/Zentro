import { ArrowRight, Flag } from 'lucide-react';
import { AssistantInline } from '../components/AssistantInline';
import { ButtonLink, Card, iconProps } from '../ui';

const FAQ = [
  { question: 'How is the fee calculated?', answer: 'Base fee by size, plus a per-kg charge, plus a surcharge when the parcel goes to another district.' },
  { question: 'Can I change the drop-off address?', answer: 'Yes, until the parcel is picked up. After that, report an issue and the dispatcher will help.' },
  { question: 'What if nobody is home?', answer: 'The courier calls the recipient and tries again the next working day.' },
] as const;

/**
 * Design "Support": the SwiftDrop Assistant inline (the floating bubble is hidden on this page by CustomerLayout),
 * the "Something went wrong?" card that leads to Report an issue, and the common questions.
 */
export function SupportPage() {
  return (
    <div className="sw-page">
      <div className="sw-head">
        <div>
          <p className="sw-crumb">Support</p>
          <h1 className="sw-h1">How can we <em className="sw-serif">help?</em></h1>
          <p className="sw-sub">Ask the SwiftDrop Assistant — the same one on our home page — or report a problem to the dispatch team.</p>
        </div>
        <ButtonLink variant="accent" to="/customer/support/report"><Flag {...iconProps} />Report an issue</ButtonLink>
      </div>
      <div className="sw-grid">
        <div className="sw-c7"><AssistantInline /></div>
        <div className="sw-c5 sw-stack">
          <Card className="sw-report-cta">
            <div className="sw-card-b">
              <div className="sw-person">
                <span className="sw-p-av" aria-hidden="true"><Flag {...iconProps} /></span>
                <div><div className="sw-p-n">Something went wrong?</div><div className="sw-p-m">Damaged, late, lost or wrong charge</div></div>
              </div>
              <p className="sw-dim" style={{ fontSize: 13, margin: '12px 0' }}>
                Your report goes straight to the dispatcher on duty. You&apos;ll get a ticket number and updates by notification.
              </p>
              <div className="sw-flow sw-flow-pills" style={{ marginBottom: 14 }}>
                <span>You</span><ArrowRight {...iconProps} /><span>Dispatcher</span><ArrowRight {...iconProps} /><span>Resolved</span>
              </div>
              <ButtonLink variant="dark" className="sw-btn-block" to="/customer/support/report">Report an issue <ArrowRight {...iconProps} /></ButtonLink>
            </div>
          </Card>
          <Card className="sw-faq">
            <div className="sw-card-b">
              <h2 className="sw-card-t" style={{ marginBottom: 4 }}>Common questions</h2>
              {FAQ.map((item) => (
                <details key={item.question}><summary>{item.question}</summary><p>{item.answer}</p></details>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default SupportPage;
