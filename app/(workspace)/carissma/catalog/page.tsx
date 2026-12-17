import CarissmaCatalogView, { DressItem, CarissmaInitialConfig } from "@/components/carissma/catalog-view";
import { getDressesAction, getCarissmaConfigAction } from "@/app/actions/carissma";

export const dynamic = "force-dynamic";

export default async function CarissmaCatalogPage() {
  const [dressesRes, cfgRes] = await Promise.all([getDressesAction(), getCarissmaConfigAction()]);
  const initialDresses =
    dressesRes.success && Array.isArray(dressesRes.data) ? (dressesRes.data as DressItem[]) : undefined;
  const initialConfig =
    cfgRes.success && cfgRes.data ? (cfgRes.data as CarissmaInitialConfig) : undefined;

  return <CarissmaCatalogView initialDresses={initialDresses} initialConfig={initialConfig} />;
}
