import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { RegisterExperience } from "./RegisterExperience.jsx";
import { SignInExperience } from "./SignInExperience.jsx";

export function AuthPage({ mode }) {
  const isRegister = mode === "register";
  const navigate = useNavigate();
  const location = useLocation();
  const status = useSessionStore((state) => state.status);
  const login = useSessionStore((state) => state.login);
  const register = useSessionStore((state) => state.register);
  const [values, setValues] = useState({
    displayName: "",
    email: "",
    password: "",
    organizationName: "",
    organizationType: "company",
  });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (status === "authenticated") return <Navigate to="/workspace" replace />;

  function update(event) {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  function updateField(name, value) {
    setValues((current) => ({ ...current, [name]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      if (isRegister) {
        await register(values);
        navigate("/onboarding", { replace: true });
      } else {
        await login({ email: values.email, password: values.password });
        navigate(location.state?.from || "/workspace", { replace: true });
      }
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  if (!isRegister) {
    return (
      <SignInExperience
        values={values}
        error={error}
        submitting={submitting}
        onChange={update}
        onSubmit={submit}
      />
    );
  }

  return (
    <RegisterExperience
      values={values}
      error={error}
      submitting={submitting}
      onChange={update}
      onFieldChange={updateField}
      onSubmit={submit}
    />
  );
}

