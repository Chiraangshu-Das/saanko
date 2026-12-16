import Footer from "@/components/Footer";
import "./brand-story.css";

type Founder = {
  id: string;
  name: string;
  image: string;
  imageAlt: string;
  biography: string[];
};

const founders: Founder[] = [
  {
    id: "sritama",
    name: "SRITAMA BHATTACHARJEE",
    image: "/Sritama.webp",
    imageAlt: "Sritama Bhattacharjee",
    biography: [
      "A History Honours student at the University of Calcutta, Sritama blends her academic insight with a deep passion for fashion and styling.",
      "Trained in Bharatanatyam and the Uday Shankar style, her love for dance and culture inspires every design. Driven, artistic, and ambitious, she started this brand to bring together tradition and modern style with a unique flair.",
      "For her, this is a journey of creativity, confidence, and timeless fashion.",
    ],
  },
  {
    id: "sreyashi",
    name: "SREYASHI BHATTACHARJEE",
    image: "/Sreyashi.webp",
    imageAlt: "Sreyashi Bhattacharjee",
    biography: [
      "A passionate educator and dreamer at heart, Sreyashi Bhattacharjee is the creative mind behind our brand.",
      "While shaping young minds at a renowned Kolkata school, she brings the same thoughtfulness to her love for fashion.",
      "Rooted in art and tradition, she finds joy in writing, painting, and expressing herself through style. Her keen eye for aesthetics and cultural pride led her to blend timeless traditions with modern elegance — giving birth to our brand.",
      "For Sreyashi, fashion is storytelling, identity, and celebration — stitched together with creativity, culture, and heart.",
    ],
  },
];

function FounderSection({ founder }: { founder: Founder }) {
  return (
    <section className={`founder-section founder-${founder.id}`}>
      <header className="founder-heading">
        <span className="story-eyebrow">THE CREATIVE MINDS</span>

        <h2>{founder.name}</h2>

        <img
          className="founder-heading-ornament"
          src="/brand-story/03.webp"
          alt=""
          aria-hidden="true"
        />
      </header>

      <div className="founder-content">
        <div className="founder-biography">
          <span className="founder-intro-mark" aria-hidden="true">
            {founder.id === "sritama" ? "01" : "02"}
          </span>

          {founder.biography.map((paragraph, index) => (
            <p key={`${founder.id}-paragraph-${index}`}>
              {paragraph}
            </p>
          ))}
        </div>

        <div className="founder-visual">
          <div className="founder-photo-decoration" aria-hidden="true" />

          <div className="founder-photo-frame">
            <div className="founder-photo-window">
              <img src={founder.image} alt={founder.imageAlt} />
            </div>
          </div>

          <span className="founder-photo-caption">
            THE STORY OF SAANKO
          </span>
        </div>
      </div>
    </section>
  );
}

export default function BrandStoryPage() {
  return (
    <>
      <main className="story-page">
        {/* Opening and introduction */}
        <section className="story-overview">
          <section className="story-opening">
            <img
              className="opening-corner-ornament"
              src="/brand-story/19.webp"
              alt=""
              aria-hidden="true"
            />

            <div className="opening-content">
              <span className="opening-script">Meet</span>

              <h1>The Founders</h1>

              <span className="opening-of">of</span>

              <div className="opening-brand">
                <h2>সাঁকো</h2>
                <p>The bridge between Tradition and Modernity</p>
              </div>

              <img
                className="opening-floral-ornament"
                src="/brand-story/06.webp"
                alt=""
                aria-hidden="true"
              />
            </div>
          </section>

          <section className="story-introduction">
            <div className="introduction-content">
              <span className="story-eyebrow">OUR STORY</span>

              <h2>
                A story woven
                <br />
                with heritage and heart.
              </h2>

              <img
                className="introduction-divider"
                src="/brand-story/03.webp"
                alt=""
                aria-hidden="true"
              />

              <div className="introduction-copy">
                <p>
                  We’re the founders of Saanko, a clothing brand born out of
                  passion, purpose, and a deep love for design. What started
                  as a small idea between us has grown into a label that
                  reflects who we are — rooted in culture, inspired by everyday
                  stories, and driven by the desire to create something meaningful.
                </p>

                <p>
                  At Saanko, we believe clothing is more than just fashion —
                  it's an expression of identity. Each piece we create is
                  thoughtfully designed, blending tradition with a modern edge.
                  We care deeply about quality, sustainability, and making our
                  customers feel confident and connected.
                </p>

                <p>
                  This journey has been incredibly personal to us, and we’re so
                  proud to share it with you. Welcome to Saanko — where every
                  thread tells a story.
                </p>
              </div>
            </div>
          </section>
        </section>

        {/* Founders */}
        {founders.map((founder) => (
          <FounderSection key={founder.id} founder={founder} />
        ))}

        {/* Closing */}
        <section className="story-closing">
          <div className="closing-visual">
            <div className="closing-photo-frame">
              <div className="closing-photo-window">
                <img
                  src="/Both.webp"
                  alt="Saanko co-founders Sreyashi and Sritama Bhattacharjee"
                />
              </div>
            </div>

            <span className="closing-photo-caption">
              SISTERS IN LIFE. PARTNERS IN CREATION.
            </span>
          </div>

          <div className="closing-message">
            <header className="closing-heading">
              <span className="story-eyebrow">THE PEOPLE BEHIND SAANKO</span>

              <h2>Say hello to the creative forces.</h2>

              <img
                className="closing-divider"
                src="/brand-story/03.webp"
                alt=""
                aria-hidden="true"
              />
            </header>

            <div className="closing-copy-panel">
              <p>
                Together, they are more than co-founders — they are sisters by
                blood and vision. With shared roots, dreams, and a love for
                culture and creativity, Sreyashi and Sritama Bhattacharjee weave
                tradition and modernity into every thread of the brand.
              </p>
            </div>

            <img
              className="closing-bird-ornament"
              src="/brand-story/21.webp"
              alt=""
              aria-hidden="true"
            />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
