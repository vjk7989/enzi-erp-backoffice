import { SampleDetail } from "@/src/modules/buying/samples/detail";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SampleDetail id={id} />;
}
