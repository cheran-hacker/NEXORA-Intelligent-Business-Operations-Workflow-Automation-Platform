import { ArrowLeft, CircleHelp } from "lucide-react";
import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <main className="not-found-page">
      <span className="empty-core"><CircleHelp size={23} /></span>
      <p className="eyebrow section-eyebrow">404 · NOT FOUND</p>
      <h1>This page is not part of this workspace.</h1>
      <Link className="button button-primary" to="/"><ArrowLeft size={15} /> Return to NEXORA</Link>
    </main>
  );
}

