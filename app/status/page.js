"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

import {
  onAuthStateChanged,
  signOut
} from "firebase/auth";

import {
  doc,
  getDoc
} from "firebase/firestore";

import {
  auth,
  db
} from "@/lib/firebase";

import { useRouter } from "next/navigation";
import logo from "../../src/images/logo.png";

export default function Status() {
  const [user, setUser] = useState(null);
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const router = useRouter();

  // Supports both new and old Firebase name structures.
  function getFullName(personal = {}) {
    return (
      personal.fullName?.trim() ||
      [
        personal.firstName,
        personal.middleName,
        personal.lastName
      ]
        .filter(Boolean)
        .join(" ")
        .trim() ||
      "Scholar"
    );
  }

  useEffect(() => {
    if (!auth) {
      setError("Firebase authentication is unavailable.");
      setLoading(false);
      return;
    }

    return onAuthStateChanged(auth, async (u) => {
      if (!u) {
        router.replace("/login");
        return;
      }

      setUser(u);

      try {
        const s = await getDoc(
          doc(db, "scholarApplications", u.uid)
        );

        if (!s.exists()) {
          router.replace("/register");
          return;
        }

        setRecord(s.data());
      } catch (error) {
        console.error("Unable to load application:", error);
        setError(
          "Unable to load your application. Please try again."
        );
      } finally {
        setLoading(false);
      }
    });
  }, [router]);

  const headerJSX = (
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

      <span className="pageTag">Application Status</span>
    </header>
  );

  if (loading) {
    return (
      <main className="portalPage">
        {headerJSX}
        <div className="portalBody">
          <div className="loadingCard">
            <div className="spinnerRing" />
            <p>Loading application…</p>
          </div>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="portalPage">
        {headerJSX}
        <div className="portalBody">
          <section className="statusCard">
            <div className="seal large">
              <Image
                src={logo}
                alt="Scholar's League Logo"
                width={64}
                height={64}
                priority
              />
            </div>

            <h1>Unable to load application</h1>

            <p className="error">{error}</p>

            <div className="statusActions">
              <button
                className="btn outline"
                onClick={() => window.location.reload()}
              >
                Try again
              </button>

              <button
                className="btn outline"
                onClick={() => signOut(auth)}
              >
                Sign out
              </button>
            </div>
          </section>
        </div>
      </main>
    );
  }

  if (!record) {
    return (
      <main className="portalPage">
        {headerJSX}
        <div className="portalBody">
          <div className="loadingCard">
            <div className="spinnerRing" />
            <p>Loading application…</p>
          </div>
        </div>
      </main>
    );
  }

  const fullName = getFullName(record.personal);

  const extensionName =
    record.personal?.extensionName || "";

  const isOthers =
    (record.student?.scholarshipType || "").toUpperCase() === "OTHERS";

  return (
    <main className="portalPage">
      {headerJSX}

      <div className="portalBody">
        <section className="statusCard">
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
            Scholar Profiling Record
          </span>

          <h1>Your application</h1>

          <span
            className={
              "statusPill " +
              (record.status || "PENDING")
                .toLowerCase()
                .replace(" ", "-")
            }
          >
            {record.status || "PENDING"}
          </span>

          <p className="statusMessage">
            {record.status === "PENDING"
              ? "Your profiling form has been submitted and is waiting for administrator review."
              : record.status === "FOR REVISION"
              ? "The administrator requested changes to your application. Please review the note below and update your information."
              : "Your application has been accepted."}
          </p>

          {record.revisionNote && (
            <div className="revision">
              <b>Administrator’s note</b>

              <p>{record.revisionNote}</p>

              <button
                className="btn primary full"
                onClick={() => router.push("/revise")}
              >
                Review and edit information
              </button>
            </div>
          )}

          <div className="summary">
            <div className="summaryRow">
              <span className="summaryLabel">Scholar Name</span>
              <b>
                {fullName}
                {extensionName ? ` ${extensionName}` : ""}
              </b>
            </div>

            <div className="summaryRow">
              <span className="summaryLabel">Scholarship Grant</span>
              <span>
                {record.student?.scholarshipType ||
                  "No scholarship selected"}
                {isOthers && record.student?.scholarshipTypeOther
                  ? ` (${record.student.scholarshipTypeOther})`
                  : !isOthers && record.student?.batch
                  ? ` · ${record.student.batch}`
                  : ""}
              </span>
            </div>

            <small>
              Submitted profiling details are saved to your account.
            </small>
          </div>

          <button
            className="btn outline full"
            onClick={() => signOut(auth)}
          >
            Sign out
          </button>
        </section>
      </div>
    </main>
  );
}