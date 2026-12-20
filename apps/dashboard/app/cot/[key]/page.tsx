import { CotAssetPage } from "@/components/pages/cot/cot-asset";
import { COT_INSTRUMENTS } from "@/lib/cot/instruments";

export function generateStaticParams() {
  return COT_INSTRUMENTS.map((i) => ({ key: i.key }));
}

export const dynamicParams = false;

export default async function Page({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;
  return <CotAssetPage marketKey={key} />;
}
