import { Hero } from "@/components/hero";
import { HoursSection } from "@/components/sections";
import { fetchShopSettings } from "@/lib/actions";

export const dynamic = "force-dynamic";

export default async function Home() {
  const settings = await fetchShopSettings();
  return (
    <>
      <Hero />
      <HoursSection settings={settings} />
    </>
  );
}
