import { requireArea } from "@/lib/auth";
import PackStation from "./station";

export default async function PackPage() {
  const s = await requireArea("pack");
  return <PackStation packer={s.name} station={s.station ?? "—"} />;
}
