import { Link } from "react-router";

interface LogoProps {
  /** A plain link, for the pages that sit outside the signed-in router's routes. */
  plain?: boolean;
  large?: boolean;
  /** Where it leads inside the router. Home unless the operator is reading an account. */
  to?: string;
  /** The link's name where it says more than the wordmark: where the link goes. */
  label?: string;
}

/** The wordmark, linking home. */
export function Logo({ plain = false, large = false, to = "/", label }: LogoProps) {
  const className = large ? "logo logo-lg" : "logo";
  const inner = (
    <>
      <span className="logo-mark" aria-hidden="true" />
      Nearcited
    </>
  );
  return plain ? (
    <a href="/" className={className} aria-label={label}>
      {inner}
    </a>
  ) : (
    <Link to={to} className={className} aria-label={label}>
      {inner}
    </Link>
  );
}
