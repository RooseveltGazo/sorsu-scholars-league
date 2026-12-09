"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { signInWithPopup, signOut } from "firebase/auth";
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
  "scholarship_bc@sorsu.edu.ph"
];

export default function Login() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function login() {
    if (busy) return;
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
        await signOut(auth);
        throw new Error("Google account email is unavailable.");
      }

      if (!user.emailVerified) {
        await signOut(auth);
        throw new Error("Your Google account email is not verified.");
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

    } catch (err) {
      console.error("Login error:", err);

      if (err.code === "auth/popup-closed-by-user") {
        setError("Google sign-in was cancelled. Please try again.");
      } else if (err.code === "auth/cancelled-popup-request") {
        setError("Sign-in request was interrupted. Please try again.");
      } else if (err.code === "auth/unauthorized-domain") {
        setError("This website domain is not authorized in Firebase.");
      } else if (err.code === "auth/popup-blocked") {
        setError("Your browser blocked the Google sign-in popup.");
      } else if (
        err.code === "permission-denied" ||
        err.code === "firestore/permission-denied"
      ) {
        setError("Database access denied. Please check Firestore Security Rules.");
      } else {
        setError(err.message || "Unable to sign in. Please try again.");
      }

    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="portalPage">
      <header
        className="topbar"
        style={{
          padding: "10px 12px",
          gap: "8px",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "nowrap"
        }}
      >
        <Link
          href="/"
          className="brand"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            minWidth: 0,
            flex: "1 1 auto"
          }}
        >
          <div
            className="seal"
            style={{
              width: "34px",
              height: "34px",
              flexShrink: 0
            }}
          >
            <Image
              src={logo}
              alt="Scholar's League Logo"
              width={34}
              height={34}
              priority
            />
          </div>
          <div
            className="brandText"
            style={{
              minWidth: 0,
              lineHeight: 1.15
            }}
          >
            <strong
              style={{
                display: "block",
                fontSize: "clamp(11.5px, 3.3vw, 16px)",
                letterSpacing: "0.02em",
                whiteSpace: "nowrap"
              }}
            >
              SCHOLARS' LEAGUE
            </strong>
            <small
              style={{
                display: "block",
                fontSize: "clamp(9.5px, 2.5vw, 12px)",
                marginTop: "2px",
                whiteSpace: "nowrap"
              }}
            >
              Official Registry Portal
            </small>
          </div>
        </Link>

        <span
          className="pageTag"
          style={{
            fontSize: "clamp(8.5px, 2.3vw, 11px)",
            padding: "5px 9px",
            letterSpacing: "0.03em",
            whiteSpace: "nowrap",
            flexShrink: 0
          }}
        >
          Portal Sign In
        </span>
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
            type="button"
            className="btn primary full"
            onClick={login}
            disabled={busy}
          >
            {busy ? "Connecting..." : "Continue with Google"}
          </button>

          {error && (
            <p className="error" role="alert">{error}</p>
          )}

          <Link className="backLink" href="/">
            Back
          </Link>
        </section>
      </div>
    </main>
  );
}