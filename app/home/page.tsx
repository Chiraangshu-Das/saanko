
import Hero from "@/components/Hero";
import HomeMainCardStack from "@/components/HomeMainCardStack";
import Footer from "@/components/Footer";

export default function Home() {
  return (
    <>
      <main className="home-grid">
        <Hero />
        <HomeMainCardStack />
      </main>
      <Footer />
    </>
  );
}
