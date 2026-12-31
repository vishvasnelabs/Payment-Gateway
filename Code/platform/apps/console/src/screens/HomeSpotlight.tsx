import { Link } from "react-router-dom";

/**
 * Home spotlight cards, styled after the operator control-centre home: two large action
 * cards with an illustration, title, description and single primary action.
 *
 * The Checkout Studio status is passed in from the Home data layer; it is never invented on
 * the card. The Main Checkout Studio page handles loading/empty/live-unavailable honestly.
 */

export interface SpotlightStatus {
  text: string;
  tone: "ok" | "muted" | "loading";
}

function ProcessorIllustration() {
  return (
    <svg viewBox="0 0 380 180" className="spot-svg" role="img" aria-label="Payment sources connected through Nelabs to payment providers">
      <defs>
        <linearGradient id="spot-node" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFFFF" /><stop offset="1" stopColor="#F2F4F7" />
        </linearGradient>
      </defs>
      <rect x="26" y="24" width="82" height="132" rx="14" fill="url(#spot-node)" stroke="#E4E7EC" />
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(38 ${42 + i * 36})`}>
          <rect width="58" height="24" rx="7" fill={["#EEF4FF", "#ECFDF3", "#FFF7E6"][i]} />
          <rect x="8" y="7" width="10" height="10" rx="3" fill={["#1570EF", "#12B76A", "#F79009"][i]} />
          <rect x="24" y="8" width="24" height="3" rx="1.5" fill="#98A2B3" />
          <rect x="24" y="14" width="16" height="3" rx="1.5" fill="#D0D5DD" />
        </g>
      ))}
      <path d="M108 52h34a20 20 0 0 1 20 20v8M108 90h54M108 128h34a20 20 0 0 0 20-20v-8" fill="none" stroke="#98A2B3" strokeWidth="1.6" />
      <circle cx="182" cy="90" r="32" fill="#fff" stroke="#E4E7EC" />
      <circle cx="182" cy="90" r="21" fill="#1570EF" />
      <path d="M171 90a11 11 0 0 1 18.6-7.9M195 90a11 11 0 0 1-18.6 7.9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M190 78.5v4.2h-4.2M174 101.5v-4.2h4.2" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M214 68h34a20 20 0 0 1 20 20v2M214 90h54M214 112h34a20 20 0 0 0 20-20v-2" fill="none" stroke="#98A2B3" strokeWidth="1.6" />
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(288 ${38 + i * 38})`}>
          <rect width="60" height="30" rx="9" fill="#fff" stroke="#E4E7EC" />
          <circle cx="17" cy="15" r="7" fill={["#EEF4FF", "#F4F3FF", "#ECFDF3"][i]} />
          <rect x="30" y="10" width="22" height="4" rx="2" fill="#344054" />
          <rect x="30" y="17" width="14" height="3" rx="1.5" fill="#98A2B3" />
        </g>
      ))}
    </svg>
  );
}

function CheckoutIllustration() {
  return (
    <svg viewBox="0 0 380 180" className="spot-svg" role="img" aria-label="Unified checkout preview with payment methods and an order summary">
      <rect x="34" y="14" width="312" height="152" rx="14" fill="#fff" stroke="#E4E7EC" />
      <rect x="34" y="14" width="312" height="30" rx="14" fill="#F9FAFB" />
      <circle cx="50" cy="29" r="4" fill="#FDA29B" /><circle cx="62" cy="29" r="4" fill="#FEC84B" /><circle cx="74" cy="29" r="4" fill="#6CE9A6" />
      <rect x="52" y="58" width="120" height="84" rx="10" fill="#FCFCFD" stroke="#EAECF0" />
      <rect x="64" y="70" width="54" height="5" rx="2.5" fill="#344054" />
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(64 ${84 + i * 18})`}>
          <rect width="96" height="13" rx="4" fill={i === 0 ? "#EEF4FF" : "#fff"} stroke={i === 0 ? "#B2DDFF" : "#EAECF0"} />
          <circle cx="8" cy="6.5" r="2.8" fill={i === 0 ? "#1570EF" : "#D0D5DD"} />
          <rect x="16" y="4.5" width="34" height="4" rx="2" fill={i === 0 ? "#175CD3" : "#667085"} />
        </g>
      ))}
      <rect x="188" y="58" width="142" height="84" rx="10" fill="#F9FAFB" stroke="#EAECF0" />
      <rect x="200" y="70" width="70" height="6" rx="3" fill="#344054" />
      <rect x="200" y="82" width="108" height="4" rx="2" fill="#D0D5DD" />
      <rect x="200" y="92" width="88" height="4" rx="2" fill="#D0D5DD" />
      <path d="M200 106h118" stroke="#EAECF0" />
      <rect x="200" y="115" width="38" height="6" rx="3" fill="#344054" />
      <rect x="276" y="113" width="42" height="10" rx="5" fill="#1570EF" />
      <circle cx="188" cy="100" r="12" fill="#fff" stroke="#EAECF0" />
      <path d="m183 100 3.4 3.4 6.4-6.4" fill="none" stroke="#12B76A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function HomeSpotlight({ studioStatus }: { studioStatus: SpotlightStatus }) {
  return (
    <section className="spot-grid" aria-label="Set up and test payments" data-testid="home-spotlight">
      <article className="spot-card" data-testid="home-processor-card">
        <div className="spot-visual spot-visual-processor">
          <ProcessorIllustration />
        </div>
        <div className="spot-copy">
          <span className="spot-kicker">Accept payments</span>
          <h2>Integrate a Processor</h2>
          <p>Connect a payment processor, verify its keys and permissions, and make its supported methods available.</p>
          <div className="spot-actions">
            <Link to="/connectors/payment-processors" className="spot-btn">Connect Processors</Link>
          </div>
        </div>
      </article>

      <article className="spot-card" data-testid="home-checkout-studio-card">
        <div className="spot-visual spot-visual-checkout">
          <CheckoutIllustration />
        </div>
        <div className="spot-copy">
          <span className="spot-kicker">Try your unified checkout</span>
          <h2>Checkout Studio</h2>
          <p>Preview your checkout, compare connected providers and apply changes to what customers see.</p>
          <div className="spot-actions">
            <Link to="/checkout-studio" className="spot-btn">Open Checkout Studio</Link>
            <span className={`spot-status is-${studioStatus.tone}`} data-testid="checkout-studio-status">{studioStatus.text}</span>
          </div>
        </div>
      </article>
    </section>
  );
}
