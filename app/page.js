import Image from "next/image";
import Link from "next/link";
import logo from "../src/images/logo.png"; // I-adjust ang relative path depende sa folder level ng file na ito

export default function Home() {
  return (
    <main className="landing">
      <header className="brand">
        <div className="seal">
          <Image
            src={logo}
            alt="Scholar's League Logo"
            width={40}
            height={40}
            priority
          />
        </div>

        <div>
          <strong>SCHOLAR’S LEAGUE</strong>
          <small>Sorsogon State University – Bulan Campus</small>
        </div>
      </header>

      <section className="hero">
        <span className="eyebrow">SCHOLAR PROFILING SYSTEM</span>

        <h1>
          Scholar information,
          <br />
          <em>organized simply.</em>
        </h1>

        <p>
          Submit your profiling information online and monitor your application
          status through one convenient portal.
        </p>

        <div className="heroActions">
          <Link className="btn primary" href="/login">
            Continue with Google
          </Link>
        </div>

        <small className="muted">
          Use your Google account to access your scholar application.
        </small>
      </section>

      <footer>
        Scholars’ League · SorSU Bulan Campus
      </footer>
    </main>
  );
}