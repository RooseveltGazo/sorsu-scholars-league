"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { onAuthStateChanged } from "firebase/auth";

import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
  collection,
  onSnapshot
} from "firebase/firestore";

import {
  auth,
  db,
  firebaseReady
} from "@/lib/firebase";

import {
  EMPTY_PROFILE,
  INITIAL_TYPES
} from "@/lib/constants";

import { useRouter } from "next/navigation";
import logo from "../../src/images/logo.png";

const labels = {
  personal: "Personal Information",
  family: "Family Information",
  student: "Student Information"
};

function Field({
  label,
  value,
  onChange,
  type = "text",
  required = false,
  placeholder = "",
  minLength,
  maxLength,
  pattern,
  title,
  inputMode,
  readOnly = false,
  max,
  onKeyDown,
  onBeforeInput
}) {
  return (
    <label className="field">
      <span>
        {label}
        {required ? <em className="req"> *</em> : ""}
      </span>

      <input
        type={type}
        value={value || ""}
        required={required}
        placeholder={placeholder}
        minLength={minLength}
        maxLength={maxLength}
        pattern={pattern}
        title={title}
        inputMode={inputMode}
        readOnly={readOnly}
        max={max}
        onKeyDown={onKeyDown}
        onBeforeInput={onBeforeInput}
        onChange={(e) => {
          if (!readOnly && onChange) {
            onChange(e.target.value);
          }
        }}
      />
    </label>
  );
}

export default function Register() {
  const [user, setUser] = useState(null);
  const [step, setStep] = useState(0);
  const [data, setData] = useState(EMPTY_PROFILE);
  const [types, setTypes] = useState(INITIAL_TYPES);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const router = useRouter();

  const today = new Date();
  const maxBirthdayDate = `${today.getFullYear() - 17}-${String(
    today.getMonth() + 1
  ).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  // Helper: Check if selected scholarship type requires batch selection
  function typeRequiresBatch(typeName) {
    const upper = (typeName || "").trim().toUpperCase();
    if (!upper || upper === "OTHERS") return false;
    const found = types.find(
      (t) => (t.name || "").trim().toUpperCase() === upper
    );
    if (!found) return true;
    if (typeof found.requiresBatch === "boolean") {
      return found.requiresBatch;
    }
    return true;
  }

  useEffect(() => {
    if (!auth) return;

    let unsubTypes = null;

    const unsubAuth = onAuthStateChanged(auth, async (u) => {
      if (!u) {
        router.replace("/login");
        return;
      }

      setUser(u);

      try {
        const existing = await getDoc(
          doc(db, "scholarApplications", u.uid)
        );

        if (existing.exists()) {
          router.replace("/status");
          return;
        }

        setData((d) => ({
          ...d,
          personal: {
            ...d.personal,
            email: u.email || ""
          }
        }));

        // Real-time sync with Admin Scholarship Types & Batches
        unsubTypes = onSnapshot(
          collection(db, "scholarshipTypes"),
          (snap) => {
            if (!snap.empty) {
              const list = snap.docs
                .map((x) => ({
                  id: x.id,
                  ...x.data()
                }))
                .sort((a, b) => {
                  const aUpper = (a.name || "").toUpperCase();
                  const bUpper = (b.name || "").toUpperCase();
                  if (aUpper === "OTHERS") return 1;
                  if (bUpper === "OTHERS") return -1;
                  return aUpper.localeCompare(bUpper);
                });
              setTypes(list);
            } else {
              setTypes(INITIAL_TYPES);
            }
          },
          (err) => {
            console.error("Unable to load scholarship types:", err);
          }
        );
      } catch (err) {
        console.error(
          "Unable to check existing application:",
          err
        );

        setError(
          "Unable to verify your application. Please refresh and try again."
        );
      }
    });

    return () => {
      unsubAuth();
      if (unsubTypes) unsubTypes();
    };
  }, [router]);

  function update(section, key, value) {
    setData((d) => ({
      ...d,
      [section]: {
        ...d[section],
        [key]: value
      }
    }));
  }

  function handleContactChange(val) {
    const digitsOnly = val.replace(/\D/g, "").slice(0, 11);
    update("personal", "contactNumber", digitsOnly);
  }

  function handleNumericKeyDown(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const allowedKeys = [
      "Backspace",
      "Delete",
      "Tab",
      "Escape",
      "Enter",
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "Home",
      "End",
      "Unidentified",
      "Process"
    ];
    if (allowedKeys.includes(e.key)) return;
    if (!/^[0-9]$/.test(e.key)) {
      e.preventDefault();
    }
  }

  function handleNumericBeforeInput(e) {
    if (e.data && /[^0-9]/.test(e.data)) {
      e.preventDefault();
    }
  }

  function formatBatchLabel(b) {
    const str = String(b || "").trim();
    if (!str) return "";
    return /^batch\b/i.test(str) ? str : `Batch ${str}`;
  }

  const p = data.personal;
  const f = data.family;
  const s = data.student;

  const selectedTypeObj = types.find(
    (t) =>
      (t.name || "").trim().toUpperCase() ===
      (s.scholarshipType || "").trim().toUpperCase()
  );
  const showBatchDropdown =
    (s.scholarshipType || "").trim().toUpperCase() !== "OTHERS" &&
    typeRequiresBatch(s.scholarshipType);

  function validateStep0() {
    if (!p.fullName?.trim()) return "Please enter your full name.";
    if (!p.birthday?.trim()) return "Please enter your birthday.";
    if (p.birthday.trim() > maxBirthdayDate) {
      return "Applicants must be at least 17 years old.";
    }
    if (!p.sex?.trim()) return "Please select your sex.";
    if (!p.zipCode?.trim() || p.zipCode.trim().length !== 4) {
      return "Please enter a valid 4-digit ZIP code.";
    }
    if (!p.contactNumber || p.contactNumber.length !== 11) {
      return "Contact number must be exactly 11 digits (e.g., 09123456789).";
    }
    if (!(user?.email || p.email)?.trim()) return "Please enter your email address.";
    if (!p.street?.trim()) return "Please enter your street / house number.";
    if (!p.barangay?.trim()) return "Please enter your barangay.";
    if (!p.city?.trim()) return "Please enter your municipality / city.";
    if (!p.province?.trim()) return "Please enter your province.";
    if (!p.pwd?.trim()) return "Please select your PWD status.";
    return "";
  }

  function validateStep1() {
    if (!f.fatherFullName?.trim()) {
      return "Please enter your father's full name.";
    }
    if (!f.motherFullMaidenName?.trim()) {
      return "Please enter your mother's full maiden name.";
    }
    if (!f.familyClassifications || f.familyClassifications.length === 0) {
      return "Please select at least one family classification (select 'None' if not applicable).";
    }
    const yearlyIncome = String(f.yearlyPerCapitaIncome || "").trim();
    if (!yearlyIncome) {
      return "Please enter your household per capita income (yearly).";
    }
    if (!/^\d+$/.test(yearlyIncome)) {
      return "Household per capita income (yearly) must contain numbers only.";
    }
    if (Number(yearlyIncome) > 500000) {
      return "Household per capita income (yearly) must not exceed 500,000 pesos.";
    }
    return "";
  }

  function validateStep2() {
    if (!s.school?.trim()) return "Please enter your school.";
    if (!s.course?.trim()) return "Please enter your course.";
    if (!s.yearLevel?.trim()) return "Please select your year level.";
    if (!/^\d{6,9}$/.test(String(s.studentId || "").trim())) {
      return "Student ID number must be 6 to 9 digits (numbers only).";
    }
    if (!s.studentType?.trim()) return "Please select your type of student.";

    const typeUpper = (s.scholarshipType || "").trim().toUpperCase();
    if (!typeUpper) {
      return "Please select your scholarship type.";
    }
    if (typeUpper === "OTHERS" && !s.scholarshipTypeOther?.trim()) {
      return "Please specify your scholarship type.";
    }
    if (showBatchDropdown && !s.batch?.trim()) {
      return "Please select your scholarship batch.";
    }

    return "";
  }

  async function submit(e) {
    e.preventDefault();
    setError("");

    const err0 = validateStep0();
    if (err0) {
      setStep(0);
      setError(err0);
      return;
    }

    const err1 = validateStep1();
    if (err1) {
      setStep(1);
      setError(err1);
      return;
    }

    const err2 = validateStep2();
    if (err2) {
      setStep(2);
      setError(err2);
      return;
    }

    if (!agree) {
      setError(
        "Please accept the Data Privacy Agreement."
      );
      return;
    }

    if (!firebaseReady || !user) {
      setError(
        "Firebase is not ready. Please try again."
      );
      return;
    }

    try {
      setBusy(true);

      const accountEmail = (user.email || p.email || "").trim();
      const typeUpper = (s.scholarshipType || "").trim().toUpperCase();
      const isOthers = typeUpper === "OTHERS";

      const profile = {
        uid: user.uid,
        email: accountEmail,

        personal: {
          ...data.personal,
          fullName: p.fullName.trim(),
          extensionName: (p.extensionName || "").trim(),
          birthday: p.birthday.trim(),
          sex: p.sex.trim(),
          zipCode: p.zipCode.trim(),
          contactNumber: p.contactNumber.trim(),
          email: accountEmail,
          street: p.street.trim(),
          barangay: p.barangay.trim(),
          city: p.city.trim(),
          province: p.province.trim(),
          pwd: p.pwd.trim()
        },

        family: {
          ...data.family,
          fatherFullName: f.fatherFullName.trim(),
          motherFullMaidenName: f.motherFullMaidenName.trim(),
          familyClassifications: f.familyClassifications || [],
          dswdHouseholdNumber: (f.dswdHouseholdNumber || "").trim(),
          yearlyPerCapitaIncome: String(f.yearlyPerCapitaIncome || "").trim()
        },

        student: {
          ...data.student,
          school: s.school.trim(),
          course: s.course.trim(),
          yearLevel: s.yearLevel.trim(),
          lrn: (s.lrn || "").trim(),
          studentId: s.studentId.trim(),
          studentType: s.studentType.trim(),
          scholarshipRecipient: "Yes",
          scholarshipType: typeUpper,
          scholarshipTypeOther: isOthers
            ? (s.scholarshipTypeOther || "").trim()
            : "",
          batch:
            !isOthers && showBatchDropdown
              ? formatBatchLabel(s.batch)
              : ""
        },

        status: "PENDING",
        revisionNote: "",

        privacyAgreement: true,
        privacyAcceptedAt: serverTimestamp(),

        submittedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      await setDoc(
        doc(db, "scholarApplications", user.uid),
        profile
      );

      router.replace("/status");
    } catch (err) {
      console.error("Submission error:", err);

      setError(
        err.message ||
        "Unable to submit your application. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="formPage">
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
        <a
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
              SCHOLAR’S LEAGUE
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
        </a>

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
          Scholar Profiling
        </span>
      </header>

      <div className="steps" role="navigation" aria-label="Registration Steps">
        {labels &&
          Object.keys(labels).map((k, i) => (
            <div
              className={
                "step " +
                (i === step
                  ? "active"
                  : i < step
                  ? "done"
                  : "")
              }
              key={k}
            >
              <b>{i < step ? "✓" : `0${i + 1}`}</b>
              <span>{labels[k]}</span>
            </div>
          ))}
      </div>

      <form
        className="formCard"
        key={step}
        onSubmit={
          step === 2
            ? submit
            : (e) => {
                e.preventDefault();

                setError("");

                if (step === 0) {
                  const err0 = validateStep0();
                  if (err0) {
                    setError(err0);
                    return;
                  }
                }

                if (step === 1) {
                  const err1 = validateStep1();
                  if (err1) {
                    setError(err1);
                    return;
                  }
                }

                setStep((x) => Math.min(2, x + 1));

                window.scrollTo({ top: 0, behavior: "smooth" });
              }
        }
      >
        <div className="formHeader">
          <span className="stepCounter">Step {step + 1} of 3</span>
          <h1>{labels[Object.keys(labels)[step]]}</h1>
        </div>

        {/* STEP 1: PERSONAL INFORMATION */}

        {step === 0 && (
          <div className="formGrid">

            <Field
              label="Full Name"
              value={p.fullName}
              onChange={(v) =>
                update("personal", "fullName", v)
              }
              placeholder="Last Name, First Name, Middle Name"
              required
            />

            <Field
              label="Extension Name (Optional)"
              value={p.extensionName}
              onChange={(v) =>
                update("personal", "extensionName", v)
              }
              placeholder="Jr., Sr., III"
            />

            <Field
              label="Birthday"
              type="date"
              value={p.birthday}
              max={maxBirthdayDate}
              onChange={(v) =>
                update("personal", "birthday", v)
              }
              required
            />

            <label className="field">
              <span>
                Sex <em className="req">*</em>
              </span>

              <select
                required
                value={p.sex}
                onChange={(e) =>
                  update(
                    "personal",
                    "sex",
                    e.target.value
                  )
                }
              >
                <option value="">Select sex</option>
                <option>Female</option>
                <option>Male</option>
              </select>
            </label>

            <Field
              label="ZIP Code"
              value={p.zipCode}
              inputMode="numeric"
              maxLength={4}
              placeholder="e.g. 4708"
              onChange={(v) =>
                update("personal", "zipCode", v.replace(/\D/g, "").slice(0, 4))
              }
              required
            />

            <Field
              label="Contact Number (11 Digits)"
              type="tel"
              inputMode="numeric"
              maxLength={11}
              placeholder="09XXXXXXXXX"
              value={p.contactNumber}
              onChange={handleContactChange}
              required
            />

            <Field
              label="Email Address"
              type="email"
              value={user?.email || p.email}
              readOnly
              required
            />

            <Field
              label="Street"
              value={p.street}
              placeholder="House No. / Street / Purok"
              onChange={(v) =>
                update("personal", "street", v)
              }
              required
            />

            <Field
              label="Barangay"
              value={p.barangay}
              onChange={(v) =>
                update("personal", "barangay", v)
              }
              required
            />

            <Field
              label="Municipality / City"
              value={p.city}
              onChange={(v) =>
                update("personal", "city", v)
              }
              required
            />

            <Field
              label="Province"
              value={p.province}
              onChange={(v) =>
                update("personal", "province", v)
              }
              required
            />

            <label className="field">
              <span>
                Person with Disability (PWD) <em className="req">*</em>
              </span>

              <select
                required
                value={p.pwd}
                onChange={(e) =>
                  update(
                    "personal",
                    "pwd",
                    e.target.value
                  )
                }
              >
                <option value="">Select</option>
                <option>Yes</option>
                <option>No</option>
              </select>
            </label>

          </div>
        )}

        {/* STEP 2: FAMILY INFORMATION */}

        {step === 1 && (
          <div className="formGrid">

            <Field
              label="Father's Full Name"
              value={f.fatherFullName}
              onChange={(v) =>
                update("family", "fatherFullName", v)
              }
              placeholder="Last Name, First Name, Middle Name"
              required
            />

            <Field
              label="Mother's Full Maiden Name"
              value={f.motherFullMaidenName}
              onChange={(v) =>
                update(
                  "family",
                  "motherFullMaidenName",
                  v
                )
              }
              placeholder="Last Name, First Name, Middle Name"
              required
            />

            <div className="field wide">
              <span>
                Family classification (select all that apply) <em className="req">*</em>
              </span>

              <div className="checkRow">
                {[
                  "4P’s Beneficiary",
                  "Listahanan 2.0",
                  "IP",
                  "None"
                ].map((x) => {
                  const checked = (f.familyClassifications || []).includes(x);
                  return (
                    <label
                      key={x}
                      className={`checkPill ${checked ? "selected" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          update(
                            "family",
                            "familyClassifications",
                            e.target.checked
                              ? x === "None"
                                ? ["None"]
                                : [
                                    ...(f.familyClassifications || []).filter(
                                      (v) => v !== "None"
                                    ),
                                    x
                                  ]
                              : (f.familyClassifications || []).filter(
                                  (v) => v !== x
                                )
                          )
                        }
                      />

                      <span>{x}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <Field
              label="DSWD Household Number (4P’s)"
              value={f.dswdHouseholdNumber}
              placeholder="Optional if not applicable"
              onChange={(v) =>
                update(
                  "family",
                  "dswdHouseholdNumber",
                  v
                )
              }
            />

            <Field
              label="Household Per Capita Income (Yearly)"
              value={f.yearlyPerCapitaIncome}
              inputMode="numeric"
              pattern="[0-9]+"
              title="Household per capita income (yearly) must contain numbers only."
              maxLength={6}
              placeholder="e.g. 50000"
              onKeyDown={handleNumericKeyDown}
              onBeforeInput={handleNumericBeforeInput}
              onChange={(v) => {
                const digitsOnly = v.replace(/[^0-9]/g, "").slice(0, 6);
                if (digitsOnly !== "" && Number(digitsOnly) > 500000) {
                  return;
                }
                update("family", "yearlyPerCapitaIncome", digitsOnly);
              }}
              required
            />

          </div>
        )}

        {/* STEP 3: STUDENT INFORMATION */}

        {step === 2 && (
          <>
            <div className="formGrid">

              <Field
                label="School"
                value={s.school}
                placeholder="Complete Name of University / College"
                onChange={(v) =>
                  update("student", "school", v)
                }
                required
              />

              <Field
                label="Course"
                value={s.course}
                placeholder="e.g. BS Information Technology"
                onChange={(v) =>
                  update("student", "course", v)
                }
                required
              />

              <label className="field">
                <span>
                  Year Level <em className="req">*</em>
                </span>

                <select
                  required
                  value={s.yearLevel}
                  onChange={(e) =>
                    update(
                      "student",
                      "yearLevel",
                      e.target.value
                    )
                  }
                >
                  <option value="">Select year</option>

                  {[
                    "1st",
                    "2nd",
                    "3rd",
                    "4th",
                    "5th"
                  ].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>

              <Field
                label="Learner’s Reference Number"
                value={s.lrn}
                inputMode="numeric"
                maxLength={30}
                placeholder="12-digit LRN (if applicable)"
                onChange={(v) =>
                  update("student", "lrn", v.replace(/\D/g, "").slice(0, 30))
                }
              />

              <Field
                label="Student ID Number"
                value={s.studentId}
                inputMode="numeric"
                minLength={6}
                maxLength={9}
                pattern="[0-9]{6,9}"
                title="Student ID number must be 6 to 9 digits (numbers only)."
                placeholder="School ID Number"
                onKeyDown={handleNumericKeyDown}
                onBeforeInput={handleNumericBeforeInput}
                onChange={(v) =>
                  update("student", "studentId", v.replace(/[^0-9]/g, "").slice(0, 9))
                }
                required
              />

              <label className="field">
                <span>
                  Type of Student <em className="req">*</em>
                </span>

                <select
                  required
                  value={s.studentType}
                  onChange={(e) =>
                    update(
                      "student",
                      "studentType",
                      e.target.value
                    )
                  }
                >
                  <option value="">Select</option>

                  {[
                    "New",
                    "Old/Continuing",
                    "Returnee/Transferee"
                  ].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>
                  Scholarship Type <em className="req">*</em>
                </span>

                <select
                  required
                  value={s.scholarshipType}
                  onChange={(e) => {
                    const chosen = e.target.value;
                    update(
                      "student",
                      "scholarshipType",
                      chosen
                    );

                    if (chosen.toUpperCase() !== "OTHERS") {
                      update("student", "scholarshipTypeOther", "");
                    }

                    update(
                      "student",
                      "batch",
                      ""
                    );
                  }}
                >
                  <option value="">Select type</option>

                  {types.map((t) => (
                    <option
                      key={t.id}
                      value={t.name}
                    >
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>

              {(s.scholarshipType || "").toUpperCase() === "OTHERS" && (
                <Field
                  label="Specify scholarship type"
                  value={s.scholarshipTypeOther}
                  placeholder="Enter your scholarship program"
                  onChange={(v) =>
                    update(
                      "student",
                      "scholarshipTypeOther",
                      v
                    )
                  }
                  required
                />
              )}

              {showBatchDropdown && (
                <label className="field">
                  <span>
                    Batch <em className="req">*</em>
                  </span>

                  <select
                    required
                    value={s.batch}
                    onChange={(e) =>
                      update(
                        "student",
                        "batch",
                        e.target.value
                      )
                    }
                  >
                    <option value="">Select batch</option>

                    {(selectedTypeObj?.batches || []).map((b) => {
                      const formatted = formatBatchLabel(b);
                      return (
                        <option key={b} value={formatted}>
                          {formatted}
                        </option>
                      );
                    })}
                  </select>
                </label>
              )}

            </div>

            <div className="privacy">
              <h3>Data Privacy Agreement</h3>

              <p>
                Your personal information will be collected and
                processed for legitimate scholarship profiling
                and administrative purposes by the Scholars’
                League, in accordance with the applicable
                requirements of the Data Privacy Act of 2012
                (Republic Act No. 10173). Access will be limited
                to authorized personnel.
              </p>

              <label className="privacyCheck">
                <input
                  type="checkbox"
                  checked={agree}
                  onChange={(e) =>
                    setAgree(e.target.checked)
                  }
                />

                <span>
                  I have read, understood, and agree to the Data
                  Privacy Agreement. I certify that the information
                  I provided is true and correct.
                </span>
              </label>
            </div>
          </>
        )}

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <div className="formActions">

          {step > 0 && (
            <button
              type="button"
              className="btn outline"
              onClick={() => {
                setError("");
                setStep((x) => x - 1);
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            >
              Back
            </button>
          )}

          {step < 2 ? (
            <button
              className="btn primary"
              type="submit"
            >
              Next Step
            </button>
          ) : (
            <button
              className="btn primary"
              type="submit"
              disabled={busy || !agree}
            >
              {busy
                ? "Submitting…"
                : "Submit Application"}
            </button>
          )}

        </div>
      </form>
    </main>
  );
}
