"use client";

import { useState } from "react";
import Image from "next/image";
import { signInWithPopup } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import {
  auth,
  db,
  googleProvider,
  firebaseReady
} from "@/lib/firebase";
import { useRouter } from "next/navigation";
import logo from "../../src/images/logo.png";

// Admin Gmail address(es)
const ADMIN_EMAILS = [
  "roosevelt.gazo@sorsu.edu.ph",
];

export default function Login() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function login() {
    setError("");

    if (!firebaseReady || !auth || !db) {
      setError("Firebase is not properly configured.");
      return;
    }

    try {
      setBusy(true);

      const result = await signInWithPopup(auth, googleProvider);
      const user = result.user;

      if (!user.email) {
        throw new Error("Google account email is unavailable.");
      }

      // I-check kung admin Gmail ang nag-sign in -> diretso sa /admin
      const isAdmin = ADMIN_EMAILS.some(
        (email) => email.toLowerCase() === user.email.toLowerCase()
      );

      if (isAdmin) {
        router.replace("/admin");
        return;
      }

      // Kung hindi admin, magpatuloy bilang scholar
      const applicationRef = doc(
        db,
        "scholarApplications",
        user.uid
      );

      const application = await getDoc(applicationRef);

      if (application.exists()) {
        router.replace("/status");
      } else {
        router.replace("/register");
      }

    } catch (error) {
      console.error("Login error:", error);

      if (error.code === "auth/popup-closed-by-user") {
        setError("Google sign-in was cancelled. Please try again.");
      } else if (error.code === "auth/unauthorized-domain") {
        setError("This website domain is not authorized in Firebase.");
      } else if (error.code === "auth/popup-blocked") {
        setError("Your browser blocked the Google sign-in popup.");
      } else if (
        error.code === "permission-denied" ||
        error.code === "firestore/permission-denied"
      ) {
        setError("Database access denied. Please check Firestore Security Rules.");
      } else {
        setError(error.message || "Unable to sign in. Please try again.");
      }

    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="portalPage">
      <header className="topbar">
        <a href="/" className="brand">
          <div className="seal">
            <Image
              src={logo}
              alt="Scholar's League Logo"
              width={40}
              height={40}
              priority
            />
          </div>
          <div className="brandText">
            <strong>SCHOLAR’S LEAGUE</strong>
            <small>Official Registry Portal</small>
          </div>
        </a>

        <span className="pageTag">Portal Sign In</span>
      </header>

      <div className="portalBody">
        <section className="authCard">
          <div className="seal large">
            <Image
              src={logo}
              alt="Scholar's League Logo"
              width={64}
              height={64}
              priority
            />
          </div>

          <span className="stepCounter" style={{ marginTop: "14px" }}>
            Sorsogon State University – Bulan Campus
          </span>

          <h1>Welcome, Scholar</h1>

          <p>
            Sign in using your Google account to complete
            your scholar profiling form or check your application.
          </p>

          <button
            className="btn primary full"
            onClick={login}
            disabled={busy}
          >
            {busy ? "Connecting..." : "Continue with Google"}
          </button>

          {error && (
            <p className="error" role="alert">{error}</p>
          )}

          <a className="backLink" href="/">
            ← Back to landing page
          </a>
        </section>
      </div>
    </main>
  );
}