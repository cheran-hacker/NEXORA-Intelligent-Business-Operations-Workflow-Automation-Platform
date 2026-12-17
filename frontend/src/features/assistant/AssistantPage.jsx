import { useState } from "react";
import { ArrowRight, LoaderCircle, Sparkles } from "lucide-react";
import { Link } from "react-router-dom";
import { AppShell } from "../../components/layout/AppShell.jsx";
import { getApiError } from "../../api/client.js";
import { useSessionStore } from "../../state/sessionStore.js";
import { intelligenceApi } from "../intelligence/intelligenceApi.js";

const PROMPTS = [
  "How many tasks are overdue?",
  "Are any approvals pending?",
  "What should I review?",
  "Show failed workflow and automation runs",
];

export function AssistantPage() {
  const organizationId = useSessionStore((state) => state.activeOrganizationId);
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState(null);
  const [asked, setAsked] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function ask(event, selectedQuestion = question) {
    event?.preventDefault();
    const trimmed = selectedQuestion.trim();
    if (!organizationId || trimmed.length < 2) return;
    setQuestion(trimmed);
    setAsked(trimmed);
    setLoading(true);
    setError("");
    setResult(null);
    try {
      setResult(await intelligenceApi.askAssistant(organizationId, trimmed));
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell title="Business assistant">
      <div className="workspace-title-row">
        <div><div className="eyebrow section-eyebrow">GROUNDED OPERATIONAL Q&A</div><h1>Business assistant</h1></div>
      </div>
      <p className="module-intro">Ask about operational records you are allowed to see. Answers are generated from live, scoped data and are not model-generated predictions.</p>
      <section className="workspace-card assistant-card">
        <div className="assistant-heading"><span className="module-icon"><Sparkles size={18} /></span><div><h2>Ask about your operation</h2><p>Supported topics: open and overdue tasks, approvals, workload access, failed runs, and review suggestions.</p></div></div>
        <div className="assistant-prompts" aria-label="Suggested questions">
          {PROMPTS.map((prompt) => <button className="button button-outline" type="button" key={prompt} disabled={loading} onClick={(event) => { setQuestion(prompt); void ask(event, prompt); }}>{prompt}</button>)}
        </div>
        <form className="assistant-form" onSubmit={(event) => void ask(event)}>
          <label className="field-label" htmlFor="assistant-question">Your question</label>
          <div className="assistant-input-row">
            <input id="assistant-question" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={500} minLength={2} placeholder="For example, how many tasks are overdue?" required />
            <button className="button button-primary" type="submit" disabled={loading || question.trim().length < 2}>
              {loading ? <LoaderCircle className="spin" size={15} /> : <ArrowRight size={15} />}
              {loading ? "Checking records…" : "Ask"}
            </button>
          </div>
        </form>
        {error && <div className="assistant-answer assistant-error"><p className="form-error" role="alert">{error}</p><button className="button button-outline" type="button" disabled={loading} onClick={(event) => void ask(event, asked)}>Retry</button></div>}
        {result && <section className="assistant-answer" aria-live="polite">
          <div className="assistant-answer-meta"><span>ANSWER</span><small>Based on records at {new Date(result.generatedAt).toLocaleString()}</small></div>
          <p>{result.answer}</p>
          {result.evidence.length > 0 && <div className="assistant-evidence">
            <strong>Supporting signals</strong>
            {result.evidence.map((finding) => <article key={finding.findingId}>
              <div><span>{finding.title}</span><strong>{finding.count}</strong></div>
              {finding.records.map((record) => <small key={`${record.resourceType}-${record.id}`}>{record.title}</small>)}
              <Link className="text-link" to={finding.href}>Review records <ArrowRight size={13} /></Link>
            </article>)}
          </div>}
        </section>}
      </section>
    </AppShell>
  );
}
