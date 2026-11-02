import { LandingHeader } from "@/components/landing/LandingHeader";
import { HeroSection } from "@/components/landing/HeroSection";
import { ProductPreviewCard } from "@/components/landing/ProductPreviewCard";
import { FeaturesGrid } from "@/components/landing/FeaturesGrid";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { LandingFooter } from "@/components/landing/LandingFooter";

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
      <LandingHeader />
      <main className="flex-1 w-full">
        <HeroSection />
        <ProductPreviewCard />
        <FeaturesGrid />
        <HowItWorks />
      </main>
      <LandingFooter />
    </div>
  );
}
