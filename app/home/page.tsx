import Hero from "@/components/Hero";
import HomeMainCardStack from "@/components/HomeMainCardStack";

export default function Home() {
  return (
    <div className="home-grid">
      <Hero />
      <HomeMainCardStack />
    </div>
  );
}