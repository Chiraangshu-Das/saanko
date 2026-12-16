
import "./policy.css";
import Footer from "@/components/Footer";

const policySections = [
  {
    id: "returns-refunds",
    number: "01",
    title: "Returns & Refunds",
    points: [
      "Returns are accepted only for products that arrive physically damaged or entirely different from what was ordered.",
      "A complete, unedited unboxing video, starting before the sealed package is opened, is mandatory for all damage or wrong-product claims.",
      "Approved refunds will be initiated after the returned product is collected and verified by our team.",
    ],
  },
  {
    id: "order-cancellation",
    number: "02",
    title: "Order Cancellation",
    points: [
      "Confirmed orders cannot be cancelled. Please review your order carefully before placing it.",
    ],
  },
  {
    id: "exchange-policy",
    number: "03",
    title: "Exchange Policy",
    points: [
      "Exchange requests must be raised via our official WhatsApp or email within 2 business days of delivery.",
      "Exchanges are subject to approval and product availability.",
      "Products must be unused, unworn, unwashed and returned with original tags and packaging.",
    ],
  },
  {
    id: "product-variations",
    number: "04",
    title: "Product Variations",
    points: [
      "SAANKO offers both hand-painted creations and self-curated collections.",
      "Minor variations in brushwork, detailing or finish may occur in hand-painted pieces. These are natural artistic variations and not product defects.",
      "Please refer to individual product descriptions for details before ordering.",
    ],
  },
  {
    id: "customised-orders",
    number: "05",
    title: "Customised Orders",
    points: [
      "Customised, personalised and made-to-order products are non-returnable and non-refundable.",
    ],
  },
  {
    id: "size-measurements",
    number: "06",
    title: "Size & Measurements",
    points: [
      "Please check the size chart and product measurements before placing your order.",
      "Any specific fitting or measurement requirements must be communicated before ordering.",
      "Returns due to incorrect size selection or uncommunicated measurement preferences will not be accepted.",
    ],
  },
];

export default function PolicyPage() {
  return (
    <>
      <main className="policy-page">
        <div className="policy-container">

          {/* HERO HEADER */}
          <header className="policy-header">
            <div className="policy-eyebrow">
              <span className="policy-eyebrow-line" />
              SAANKO CUSTOMER CARE
              <span className="policy-eyebrow-line" />
            </div>

            <h1>
              Return, Refund
              <span>& Exchange Policy</span>
            </h1>

            <p className="policy-subtitle">
              A little clarity for a thoughtful shopping experience.
            </p>

            <div className="policy-introduction">
              <p>
                At SAANKO, we bring together thoughtfully curated
                pieces and artistic creations. We take care to ensure
                every order reaches you in the best condition.
              </p>

              <p>
                Please review our policy before placing an order.
              </p>
            </div>

            <div className="policy-header-ornament">
              <span />
              <span className="policy-ornament-symbol">✦</span>
              <span />
            </div>
          </header>

          {/* POLICY SECTIONS */}
          <div className="policy-sections">
            {policySections.map((section) => (
              <section
                className="policy-section"
                id={section.id}
                key={section.id}
              >
                <div className="policy-section-heading">
                  <span className="policy-section-number">
                    {section.number}
                  </span>

                  <div>
                    <span className="policy-section-label">
                      SAANKO POLICY
                    </span>

                    <h2>{section.title}</h2>
                  </div>
                </div>

                <ul>
                  {section.points.map((point, index) => (
                    <li key={index}>{point}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {/* CLOSING MESSAGE */}
          <div className="policy-closing">
            <span className="policy-closing-ornament">✦</span>

            <p>
              For any queries regarding returns or exchanges,
              please contact us through our official WhatsApp or email.
            </p>

            <h2>Thank you for choosing SAANKO.</h2>

            <span className="policy-closing-subtitle">
              We truly appreciate your love and support.
            </span>
          </div>

        </div>
      </main>

      {/* FOOTER */}
      <div className="footer policy-layout-footer">
        <Footer />
      </div>
    </>
  );
}
