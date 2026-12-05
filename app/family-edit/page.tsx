import CataloguePage from "@/components/catalogue/CataloguePage";
import { CATALOGUE_CONFIGS } from "@/components/catalogue/catalogue-config";

export default function FamilyEditPage() {
  return <CataloguePage config={CATALOGUE_CONFIGS["family-edit"]} />;
}
