import CataloguePage from "@/components/catalogue/CataloguePage";
import { CATALOGUE_CONFIGS } from "@/components/catalogue/catalogue-config";
import Footer from "@/components/Footer";

export default function WomenSubcategoryPage() {
  return (
    <>
      <CataloguePage config={CATALOGUE_CONFIGS.women} />
      <Footer />
    </>
  );
}