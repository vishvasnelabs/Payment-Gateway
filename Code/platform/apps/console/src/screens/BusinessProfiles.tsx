import { type Meta } from "../api.js";
import { BusinessProfilesPanel } from "../components/BusinessProfilesPanel.js";
import { PageHead } from "../components.js";

export function BusinessProfiles({ meta }: { meta: Meta | null }) {
  return (
    <div className="stack" style={{ marginTop: 0 }}>
      <PageHead />
      <BusinessProfilesPanel live={meta?.source === "live"} />
    </div>
  );
}
