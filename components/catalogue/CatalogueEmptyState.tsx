import { Flower2, Search } from "lucide-react";

type Props = { filtered: boolean };

export default function CatalogueEmptyState({ filtered }: Props) {
  return (
    <div className="catalogue-empty-state">
      <div className="catalogue-empty-icon" aria-hidden="true">
        {filtered ? <Flower2 size={34} strokeWidth={1.35} /> : <Search size={32} strokeWidth={1.35} />}
      </div>
      <h2>No relevant results!</h2>
      <p>{filtered ? "Try turning off filters for more results." : "Try something different."}</p>
    </div>
  );
}
