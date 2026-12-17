import CatalogView, { ArrangementItem } from "@/components/floreria/catalog-view";
import { getArrangementsAction } from "@/app/actions/arrangements";

export const dynamic = "force-dynamic";

export default async function CatalogPage() {
  const res = await getArrangementsAction();
  const initialItems = res.success && Array.isArray(res.data) ? (res.data as ArrangementItem[]) : undefined;
  return <CatalogView initialItems={initialItems} />;
}
