import { NavLink } from "react-router-dom";

/** The three Developer pages: connect a website, create its API key, receive webhooks. */
export function DeveloperTabs() {
  const cls = ({ isActive }: { isActive: boolean }) => `dev-tab${isActive ? " is-active" : ""}`;
  return (
    <nav className="dev-tabs" aria-label="Developer tools">
      <NavLink to="/developers/guide" className={cls}>How to integrate</NavLink>
      <NavLink to="/keys" end className={cls}>API key</NavLink>
      <NavLink to="/webhooks" className={cls}>Webhook</NavLink>
    </nav>
  );
}
