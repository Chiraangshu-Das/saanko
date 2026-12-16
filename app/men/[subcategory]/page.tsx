import CataloguePage from "@/components/catalogue/CataloguePage";
import { CATALOGUE_CONFIGS } from "@/components/catalogue/catalogue-config";
import Footer from "@/components/Footer";

export default function MenSubcategoryPage() {
  return (
    <>
      <CataloguePage config={CATALOGUE_CONFIGS.men} />
      <Footer />
    </>
  );
}