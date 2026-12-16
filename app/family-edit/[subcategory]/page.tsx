import CataloguePage from "@/components/catalogue/CataloguePage";
import { CATALOGUE_CONFIGS } from "@/components/catalogue/catalogue-config";
import Footer from "@/components/Footer";

export default function FamilyEditSubcategoryPage() {
  return (
    <>
      <CataloguePage config={CATALOGUE_CONFIGS["family-edit"]} />
      <Footer />
    </>
  );
}