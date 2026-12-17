import { useEffect, useState } from "react";
import { Check, LoaderCircle, Moon, Sparkles, Sun, UserRound } from "lucide-react";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { authApi } from "../auth/authApi.js";
import { useSessionStore } from "../../state/sessionStore.js";

const THEMES = [
  { value: "dark", label: "Dark", icon: Moon },
  { value: "light", label: "Light", icon: Sun },
  { value: "purple", label: "Purple", icon: Sparkles },
];

export function SettingsPage() {
  const sessionUser = useSessionStore((state) => state.user);
  const setUser = useSessionStore((state) => state.setUser);
  const [values, setValues] = useState({ displayName: sessionUser?.displayName || "", theme: sessionUser?.preferences?.theme || "dark" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    authApi.profile()
      .then((user) => {
        if (!active) return;
        setUser(user);
        setValues({ displayName: user.displayName, theme: user.preferences?.theme || "dark" });
      })
      .catch((requestError) => { if (active) setError(getApiError(requestError)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reloadKey, setUser]);

  function update(event) {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
    setMessage("");
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const user = await authApi.updateProfile({ displayName: values.displayName, theme: values.theme });
      setUser(user);
      setValues({ displayName: user.displayName, theme: user.preferences?.theme || "dark" });
      setMessage("Profile settings saved.");
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell title="Profile & settings">
      <div className="workspace-title-row">
        <div><div className="eyebrow section-eyebrow">PERSONAL PREFERENCES</div><h1>Profile & settings</h1></div>
      </div>
      <p className="module-intro">Manage your account display name and saved workspace theme. Your email address is managed by your account and cannot be changed here.</p>
      {loading ? <div className="table-state" role="status">Loading profile settings…</div>
        : error && !sessionUser ? <div className="workspace-empty"><p className="form-error" role="alert">{error}</p><button className="button button-outline" type="button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button></div>
          : <form className="workspace-card settings-card" onSubmit={save}>
            <div className="assistant-heading"><span className="module-icon"><UserRound size={18} /></span><div><h2>Your account</h2><p>These preferences follow your account across organizations.</p></div></div>
            <label className="field-label" htmlFor="settings-name">Display name</label>
            <input id="settings-name" name="displayName" required minLength={2} maxLength={120} value={values.displayName} onChange={update} />
            <label className="field-label" htmlFor="settings-email">Email address</label>
            <input id="settings-email" value={sessionUser?.email || ""} readOnly disabled />
            <fieldset className="theme-settings">
              <legend className="field-label">Workspace theme</legend>
              <div className="theme-settings-options">
                {THEMES.map(({ value, label, icon: Icon }) => <button
                  type="button"
                  className={`theme-settings-option ${values.theme === value ? "selected" : ""}`}
                  aria-pressed={values.theme === value}
                  key={value}
                  onClick={() => { setValues((current) => ({ ...current, theme: value })); setMessage(""); }}
                ><Icon size={17} /><span>{label}</span></button>)}
              </div>
            </fieldset>
            {error && <p className="form-error" role="alert">{error}</p>}
            {message && <p className="form-success" role="status"><Check size={15} />{message}</p>}
            <button className="button button-primary settings-save" type="submit" disabled={saving}>
              {saving ? <><LoaderCircle className="spin" size={15} /> Saving…</> : "Save settings"}
            </button>
          </form>}
    </AppShell>
  );
}
