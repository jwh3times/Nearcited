import { type FormEvent, useState } from "react";
import { z } from "zod";
import { ErrorNote } from "../components/ErrorNote";
import { Field } from "../components/Field";
import { LegalLinks } from "../components/LegalLinks";
import { Logo } from "../components/Logo";
import { useFormErrors } from "../lib/form";
import { supabase } from "../lib/supabase";

const EmailSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Enter your email address")
    .pipe(z.email("Enter an email address, like you@company.com")),
});

export function SignIn() {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [sending, setSending] = useState(false);

  const form$ = useFormErrors(EmailSchema, { email });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !form$.check()) return;
    setSending(true);
    setError(null);
    const { error: failure } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin },
    });
    setSending(false);
    if (failure) setError(failure);
    else setSentTo(email);
  }

  return (
    <main className="signin">
      <section className="signin-panel">
        <Logo plain large />
        <h1 className="hero">
          When people ask AI who to call, <em>is it you?</em>
        </h1>
        {/* An illustration of what the product shows, with an invented business. It says so. */}
        <figure className="card sample-card">
          <figcaption className="small muted">
            <strong>Example</strong> · ChatGPT · “best emergency plumber in Asheville”
          </figcaption>
          <blockquote>
            For a burst pipe at night I'd start with <mark>Blue Ridge Plumbing</mark>, which answers
            around the clock and has the most recent reviews.
          </blockquote>
          <div className="sample-tags">
            <span className="tag ok">Named in 5 of the last 7 answers</span>
            <span className="tag">Best #2</span>
          </div>
        </figure>
        <p className="signin-lede">
          Nearcited asks the assistants what your customers ask, on a schedule, and shows whether
          your business is named, who is named instead, and where the answers come from.
        </p>
        <LegalLinks />
      </section>

      <section className="signin-form">
        <div>
          {sentTo ? (
            <div className="signin-sent" role="status">
              <span className="signin-sent-mark" aria-hidden="true">
                <svg
                  aria-hidden="true"
                  width="26"
                  height="26"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 6h16v12H4zM4 7l8 6 8-6" />
                </svg>
              </span>
              <h2 className="h-lg">Check your inbox</h2>
              <p>
                We sent a sign-in link to <strong>{sentTo}</strong>. Open it on this device.
              </p>
              <button type="button" className="secondary" onClick={() => setSentTo(null)}>
                Use another email
              </button>
            </div>
          ) : (
            <>
              <div className="signin-head">
                <h2 className="h-lg">Sign in</h2>
                <p className="muted">We'll email you a link. No password.</p>
              </div>
              <form onSubmit={submit} noValidate>
                <Field
                  label="Work email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@company.com"
                  value={email}
                  error={form$.error("email")}
                  onBlur={() => form$.touch("email")}
                  onChange={(event) => setEmail(event.target.value)}
                />
                <button type="submit" className="wide" disabled={sending}>
                  {sending ? "Sending link" : "Email me a sign-in link"}
                </button>
                <ErrorNote error={error} />
                <p className="small muted">
                  By signing in you agree to the <a href="/terms">terms of service</a> and the{" "}
                  <a href="/privacy">privacy policy</a>.
                </p>
              </form>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
