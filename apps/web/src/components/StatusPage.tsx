import type { ReactNode } from "react";
import { Link } from "react-router";
import { ErrorNote } from "./ErrorNote";
import { Logo } from "./Logo";

interface StatusPageProps {
  title: string;
  /** The wordmark above the title, on a page with no app bar. */
  logo?: boolean;
  children?: ReactNode;
}

/**
 * A small page that says one thing: one centred card, the wordmark above its title where there
 * is no app bar. Opting out, a closed account, the way back from WordPress or Google, and a page
 * that could not be loaded.
 */
export function StatusPage({ title, logo = false, children }: StatusPageProps) {
  return (
    <main className="status-page">
      <div className="card status-card">
        {logo && <Logo plain />}
        <h1>{title}</h1>
        {children}
      </div>
    </main>
  );
}

/** What is under way, with a turning ring beside it. */
export function Working({ children }: { children: ReactNode }) {
  return (
    <p className="status-working" role="status">
      <span className="spinner" aria-hidden="true" />
      {children}
    </p>
  );
}

/** The buttons and links at the foot of a status card. */
export function StatusActions({ children }: { children: ReactNode }) {
  return <div className="status-actions">{children}</div>;
}

/** A link back, with an arrow that is only decoration. */
export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to}>
      <span aria-hidden="true">← </span>
      {children}
    </Link>
  );
}

/**
 * A page whose data could not be loaded: the error's own message, and the way back when there
 * is one.
 */
export function CouldNotLoad({
  error,
  logo = false,
  children,
}: {
  error: unknown;
  logo?: boolean;
  children?: ReactNode;
}) {
  return (
    <StatusPage title="This could not be loaded" logo={logo}>
      <ErrorNote error={error} />
      {children && <StatusActions>{children}</StatusActions>}
    </StatusPage>
  );
}
