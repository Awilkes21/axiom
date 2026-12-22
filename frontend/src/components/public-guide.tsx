import type { ReactNode } from "react";
import Link from "next/link";
import "./public-guide.css";

// Read these only on the server so deployments can share a build.
export function publicContact() {
  const email = process.env.AXIOM_SUPPORT_EMAIL?.trim();
  return {
    operator: process.env.AXIOM_OPERATOR_NAME?.trim(),
    email: email && /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(email) ? email : null,
  };
}

export function Guide({
  title,
  intro,
  topics,
  policy = false,
}: {
  title: string;
  intro: ReactNode;
  topics: { id: string; title: string; body: ReactNode }[];
  policy?: boolean;
}) {
  const { operator, email } = publicContact();
  return (
    <article className="shell guide">
      <header>
        <p className="overline">
          {policy ? "Last updated · December 22, 2026" : "Axiom / Player guide"}
        </p>
        <h1>{title}</h1>
        <p>{intro}</p>
      </header>
      <div className="guide-columns">
        <aside>
          <div className="guide-index">
            <p className="overline">On this page</p>
            <ol>
              {topics.map((topic) => (
                <li key={topic.id}>
                  <a href={"#" + topic.id}>{topic.title}</a>
                </li>
              ))}
            </ol>
            {policy && (
              <Link className="link" href="/support">
                Get support
              </Link>
            )}
          </div>
        </aside>
        <div>
          {topics.map((topic) => (
            <section key={topic.id} id={topic.id}>
              <h2>{topic.title}</h2>
              {topic.body}
            </section>
          ))}
          {(operator || email) && (
            <section>
              <h2>Contact</h2>
              {operator && <p>Axiom is operated by {operator}.</p>}
              {email && (
                <p>
                  For help with your account or a privacy request, email{" "}
                  <a href={"mailto:" + email}>{email}</a>. Never include passwords, sign-in codes
                  or Discord webhook URLs.
                </p>
              )}
            </section>
          )}
          <a className="link" href="#content">
            Back to top ↑
          </a>
        </div>
      </div>
    </article>
  );
}
