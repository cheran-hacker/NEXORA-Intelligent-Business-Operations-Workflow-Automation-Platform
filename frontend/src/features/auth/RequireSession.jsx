import { useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";

export function RequireSession({ children }) {
  const location = useLocation();
  const status = useSessionStore((state) => state.status);
  const error = useSessionStore((state) => state.error);
  const hydrate = useSessionStore((state) => state.hydrate);

  useEffect(() => {
    if (status === "unknown") void hydrate();
  }, [status, hydrate]);

  if (status === "unknown" || status === "loading") {
    return <main className="auth-page"><div className="auth-card" role="status">Checking your secure session…</div></main>;
  }
  if (status === "error") {
    return (
      <main className="auth-page">
        <div className="auth-card">
          <p className="form-error" role="alert">{getApiError(error)}</p>
          <button className="button button-primary" type="button" onClick={() => void hydrate()}>Try again</button>
        </div>
      </main>
    );
  }
  if (status === "unauthenticated") {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return children;
}

