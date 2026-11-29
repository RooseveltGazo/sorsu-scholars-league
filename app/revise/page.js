"use client";

import { useEffect, useState } from "react";
import Image from "next/image";

import {
  onAuthStateChanged
} from "firebase/auth";

import {
  doc,
  getDoc,
  updateDoc,
  collection,
  onSnapshot,
  serverTimestamp
} from "firebase/firestore";

import {
  auth,
  db
} from "@/lib/firebase";

import { INITIAL_TYPES } from "@/lib/constants";
import { useRouter } from "next/navigation";
import logo from "../../src/images/logo.png";

const EMPTY_FORM = {
  personal: {
    fullName: "",
    extensionName: "",
    birthday: "",
    sex: "",
    zipCode: "",
    contactNumber: "",
    email: "",
    street: "",
    barangay: "",
    city: "",
    province: "",
    pwd: ""
  },

  family: {
    fatherFullName: "",
    motherFullMaidenName: "",
    familyClassifications: [],
    dswdHouseholdNumber: "",
    yearlyPerCapitaIncome: ""
  },

  student: {
    school: "Sorsogon State University - Bulan Campus",
    course: "",
    yearLevel: "",
    lrn: "",
    studentId: "",
    studentType: "",
    scholarshipRecipient: "",
    scholarshipType: "",
    scholarshipTypeOther: "",
    batch: ""
  }
};

function formatBatchLabel(b) {
  const str = String(b || "").trim();
  if (!str) return "";
  return /^batch\b/i.test(str) ? str : `Batch ${str}`;
}

export default function Revise() {
  const router = useRouter();

  const [user, setUser] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [types, setTypes] = useState(INITIAL_TYPES);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  function typeRequiresBatch(typeName) {
    const upper = (typeName || "").trim().toUpperCase();
    if (!upper || upper === "OTHERS") return false;
    const found = types.find(
      (t) => (t.name || "").trim().toUpperCase() === upper
    );
    if (!found) return false;
    if (typeof found.requiresBatch === "boolean") {
      return found.requiresBatch && (found.batches || []).length > 0;
    }
    return (found.batches || []).length > 0;
  }

  useEffect(() => {
    if (!auth) {
      setError("Firebase authentication is unavailable.");
      setLoading(false);
      return;
    }

    let unsubTypes = null;

    const unsubAuth = onAuthStateChanged(auth, async (u) => {
      if (!u) {
        router.replace("/login");
        return;
      }

      setUser(u);

      try {
        const ref = doc(
          db,
          "scholarApplications",
          u.uid
        );

        const snap = await getDoc(ref);

        if (!snap.exists()) {
          router.replace("/register");
          return;
        }

        const data = snap.data();

        const personal = data.personal || {};
        const family = data.family || {};
        const student = data.student || {};

        // Supports old name fields and new full-name fields.
        const oldFullName = [
          personal.firstName,
          personal.middleName,
          personal.lastName
        ]
          .filter(Boolean)
          .join(" ");

        const oldFatherName = [
          family.fatherFirstName,
          family.fatherMiddleName,
          family.fatherLastName
        ]
          .filter(Boolean)
          .join(" ");

        const oldMotherName = [
          family.motherFirstName,
          family.motherMiddleName,
          family.motherLastName
        ]
          .filter(Boolean)
          .join(" ");

        const storedTypeUpper = (student.scholarshipType || "").trim().toUpperCase();

        setForm({
          personal: {
            ...EMPTY_FORM.personal,
            ...personal,
            fullName:
              personal.fullName || oldFullName,
            email:
              personal.email || data.email || u.email || ""
          },

          family: {
            ...EMPTY_FORM.family,
            ...family,
            fatherFullName:
              family.fatherFullName || oldFatherName,
            motherFullMaidenName:
              family.motherFullMaidenName || oldMotherName,
            familyClassifications:
              family.familyClassifications || []
          },

          student: {
            ...EMPTY_FORM.student,
            ...student,
            scholarshipType: storedTypeUpper || student.scholarshipType || "",
            batch:
              storedTypeUpper === "OTHERS"
                ? ""
                : student.batch
                ? formatBatchLabel(student.batch)
                : ""
          }
        });

        // Real-time sync with Admin Scholarship Types & Batches
        unsubTypes = onSnapshot(
          collection(db, "scholarshipTypes"),
          (typeSnap) => {
            if (!typeSnap.empty) {
              const list = typeSnap.docs
                .map((d) => ({
                  id: d.id,
                  ...d.data()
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
          (typeError) => {
            console.error(
              "Unable to load scholarship types:",
              typeError
            );
          }
        );

      } catch (err) {
        console.error("Loading application failed:", err);
        setError(
          "Unable to load your application information."
        );
      } finally {
        setLoading(false);
      }
    });

    return () => {
      unsubAuth();
      if (unsubTypes) unsubTypes();
    };
  }, [router]);

  function updateField(section, field, value) {
    setForm((prev) => ({
      ...prev,
      [section]: {
        ...prev[section],
        [field]: value
      }
    }));
  }

  function handleClassification(value, checked) {
    setForm((prev) => {
      let current = [
        ...(prev.family.familyClassifications || [])
      ];

      if (value === "None") {
        current = checked ? ["None"] : [];
      } else {
        current = current.filter(
          (item) => item !== "None"
        );

        if (checked) {
          if (!current.includes(value)) {
            current.push(value);
          }
        } else {
          current = current.filter(
            (item) => item !== value
          );
        }
      }

      return {
        ...prev,
        family: {
          ...prev.family,
          familyClassifications: current
        }
      };
    });
  }

  const selectedTypeObj = types.find(
    (t) =>
      (t.name || "").trim().toUpperCase() ===
      (form.student.scholarshipType || "").trim().toUpperCase()
  );
  const showBatchDropdown =
    form.student.scholarshipRecipient === "Yes" &&
    (form.student.scholarshipType || "").trim().toUpperCase() !== "OTHERS" &&
    typeRequiresBatch(form.student.scholarshipType);

  async function handleSubmit(e) {
    e.preventDefault();

    setError("");
    setSuccess("");

    if (!user) {
      setError("Please sign in again.");
      return;
    }

    const p = form.personal;
    const f = form.family;
    const s = form.student;

    if (!p.fullName?.trim()) {
      setError("Please enter your full name.");
      return;
    }
    if (!p.birthday?.trim()) {
      setError("Please enter your birthday.");
      return;
    }
    if (!p.sex?.trim()) {
      setError("Please select your sex.");
      return;
    }
    if (!p.zipCode?.trim() || p.zipCode.trim().length !== 4) {
      setError("Please enter a valid 4-digit ZIP code.");
      return;
    }
    if (!p.contactNumber || p.contactNumber.length !== 11) {
      setError("Contact number must be exactly 11 digits (e.g., 09123456789).");
      return;
    }
    if (!p.street?.trim()) {
      setError("Please enter your street / house number.");
      return;
    }
    if (!p.barangay?.trim()) {
      setError("Please enter your barangay.");
      return;
    }
    if (!p.city?.trim()) {
      setError("Please enter your city / municipality.");
      return;
    }
    if (!p.province?.trim()) {
      setError("Please enter your province.");
      return;
    }
    if (!p.pwd?.trim()) {
      setError("Please select your PWD status.");
      return;
    }

    if (!f.fatherFullName?.trim()) {
      setError("Please enter your father's full name.");
      return;
    }
    if (!f.motherFullMaidenName?.trim()) {
      setError("Please enter your mother's full maiden name.");
      return;
    }
    if (!f.familyClassifications || f.familyClassifications.length === 0) {
      setError("Please select at least one family classification (select 'None' if not applicable).");
      return;
    }

    if (!s.school?.trim()) {
      setError("Please enter your school.");
      return;
    }
    if (!s.course?.trim()) {
      setError("Please enter your course.");
      return;
    }
    if (!s.yearLevel?.trim()) {
      setError("Please select your year level.");
      return;
    }
    if (!s.studentId?.trim()) {
      setError("Please enter your Student ID.");
      return;
    }
    if (!s.studentType?.trim()) {
      setError("Please select your type of student.");
      return;
    }
    if (!s.scholarshipRecipient?.trim()) {
      setError("Please indicate whether you are a scholarship recipient.");
      return;
    }

    const isRecipient = s.scholarshipRecipient === "Yes";
    const typeUpper = isRecipient
      ? (s.scholarshipType || "").trim().toUpperCase()
      : "";
    const isOthers = typeUpper === "OTHERS";

    if (isRecipient) {
      if (!typeUpper) {
        setError("Please select your scholarship type.");
        return;
      }
      if (isOthers && !s.scholarshipTypeOther?.trim()) {
        setError("Please specify your other scholarship type.");
        return;
      }
      if (showBatchDropdown && !s.batch?.trim()) {
        setError("Please select your scholarship batch.");
        return;
      }
    }

    try {
      setSaving(true);

      await updateDoc(
        doc(db, "scholarApplications", user.uid),
        {
          personal: {
            ...p,
            fullName: p.fullName.trim(),
            extensionName: (p.extensionName || "").trim(),
            birthday: p.birthday.trim(),
            sex: p.sex.trim(),
            zipCode: p.zipCode.trim(),
            contactNumber: p.contactNumber.trim(),
            email: user.email || p.email,
            street: p.street.trim(),
            barangay: p.barangay.trim(),
            city: p.city.trim(),
            province: p.province.trim(),
            pwd: p.pwd.trim()
          },

          family: {
            ...f,
            fatherFullName: f.fatherFullName.trim(),
            motherFullMaidenName: f.motherFullMaidenName.trim(),
            familyClassifications: f.familyClassifications || [],
            dswdHouseholdNumber: (f.dswdHouseholdNumber || "").trim(),
            yearlyPerCapitaIncome: String(f.yearlyPerCapitaIncome || "").trim()
          },

          student: {
            ...s,
            school: s.school.trim(),
            course: s.course.trim(),
            yearLevel: s.yearLevel.trim(),
            lrn: (s.lrn || "").trim(),
            studentId: s.studentId.trim(),
            studentType: s.studentType.trim(),
            scholarshipRecipient: s.scholarshipRecipient.trim(),
            scholarshipType: isRecipient ? typeUpper : "",
            scholarshipTypeOther:
              isRecipient && isOthers
                ? (s.scholarshipTypeOther || "").trim()
                : "",
            batch:
              isRecipient && !isOthers && showBatchDropdown
                ? formatBatchLabel(s.batch)
                : ""
          },

          email: user.email || p.email,

          status: "PENDING",
          revisionNote: "",
          updatedAt: serverTimestamp()
        }
      );

      setSuccess(
        "Your revised information has been submitted successfully."
      );

      router.replace("/status");

    } catch (err) {
      console.error("Update failed:", err);

      setError(
        "Unable to save your information. Please check your internet connection or contact the administrator."
      );
    } finally {
      setSaving(false);
    }
  }

  // Include current stored type if it was later deleted by admin so user sees what they had
  const availableTypes = [...types];
  const currentTypeUpper = (form.student.scholarshipType || "").trim().toUpperCase();
  if (
    currentTypeUpper &&
    !availableTypes.some(
      (t) => (t.name || "").trim().toUpperCase() === currentTypeUpper
    )
  ) {
    availableTypes.unshift({
      id: `legacy_${currentTypeUpper}`,
      name: currentTypeUpper,
      batches: form.student.batch ? [form.student.batch] : []
    });
  }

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

      <span className="pageTag">Application Revision</span>
    </header>
  );

  if (loading) {
    return (
      <main className="portalPage">
        {headerJSX}
        <div className="portalBody">
          <div className="loadingCard">
            <div className="spinnerRing" />
            <p>Loading your information…</p>
          </div>
        </div>
      </main>
    );
  }

  if (error && !user) {
    return (
      <main className="portalPage">
        {headerJSX}
        <div className="portalBody">
          <section className="statusCard">
            <h2>Unable to load application</h2>
            <p className="error">{error}</p>

            <button
              className="btn outline"
              onClick={() => router.push("/status")}
            >
              Back
            </button>
          </section>
        </div>
      </main>
    );
  }

  return (
    <main className="formPage">
      {headerJSX}

      <div className="reviseWrap">
        <form className="formCard" onSubmit={handleSubmit}>
          <div className="formHeader">
            <span className="stepCounter">Revision Request</span>
            <h1>Revise Your Information</h1>
            <p className="formSubtext">
              Update the information requested by the administrator.
              Please review all details before submitting.
            </p>
          </div>

          {error && (
            <p className="error" role="alert" style={{ marginBottom: "22px" }}>
              {error}
            </p>
          )}

          {success && (
            <p className="successBanner" role="status">
              {success}
            </p>
          )}

          {/* 1. PERSONAL INFORMATION */}
          <section className="reviseSection">
            <div className="reviseSectionHead">
              <span className="reviseBadge">01</span>
              <h2>Personal Information</h2>
            </div>

            <div className="formGrid">
              <label className="field">
                <span>
                  Full Name <em className="req">*</em>
                </span>
                <input
                  type="text"
                  value={form.personal.fullName}
                  onChange={(e) =>
                    updateField(
                      "personal",
                      "fullName",
                      e.target.value
                    )
                  }
                  placeholder="Last Name, First Name, Middle Name"
                  required
                />
              </label>

              <label className="field">
                <span>Extension Name (Optional)</span>
                <input
                  type="text"
                  value={form.personal.extensionName}
                  onChange={(e) =>
                    updateField(
                      "personal",
                      "extensionName",
                      e.target.value
                    )
                  }
                  placeholder="Jr., Sr., III, etc."
                />
              </label>

              <label className="field">
                <span>
                  Birthday <em className="req">*</em>
                </span>
                <input
                  type="date"
                  value={form.personal.birthday}
                  onChange={(e) =>
                    updateField(
                      "personal",
                      "birthday",
                      e.target.value
                    )
                  }
                  required
                />
              </label>

              <label className="field">
                <span>
                  Sex <em className="req">*</em>
                </span>
                <select
                  value={form.personal.sex}
                  onChange={(e) =>
                    updateField(
                      "personal",
                      "sex",
                      e.target.value
                    )
                  }
                  required
                >
                  <option value="">Select sex</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </select>
              </label>

              <label className="field">
                <span>
                  ZIP Code <em className="req">*</em>
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="e.g. 4708"
                  value={form.personal.zipCode}
                  onChange={(e) =>
                    updateField(
                      "personal",
                      "zipCode",
                      e.target.value.replace(/\D/g, "").slice(0, 4)
                    )
                  }
                  required
                />
              </label>

              <label className="field">
                <span>
                  Contact Number (11 Digits) <em className="req">*</em>
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={11}
                  placeholder="09XXXXXXXXX"
                  value={form.personal.contactNumber}
                  onChange={(e) =>
                    updateField(
                      "personal",
                      "contactNumber",
                      e.target.value.replace(/\D/g, "").slice(0, 11)
                    )
                  }
                  required
                />
              </label>

              <label className="field">
                <span>Email Address</span>
                <input
                  type="email"
                  value={form.personal.email}
                  readOnly
                  className="readonlyInput"
                />
                <small className="fieldHint">
                  Your registered account email cannot be changed here.
                </small>
              </label>

              <label className="field">
                <span>
                  Street / House Number <em className="req">*</em>
                </span>
                <input
                  type="text"
                  value={form.personal.street}
                  placeholder="House No. / Street / Purok"
                  onChange={(e) =>
                    updateField(
                      "personal",
                      "street",
                      e.target.value
                    )
                  }
                  required
                />
              </label>

              <label className="field">
                <span>
                  Barangay <em className="req">*</em>
                </span>
                <input
                  type="text"
                  value={form.personal.barangay}
                  onChange={(e) =>
                    updateField(
                      "personal",
                      "barangay",
                      e.target.value
                    )
                  }
                  required
                />
              </label>

              <label className="field">
                <span>
                  City / Municipality <em className="req">*</em>
                </span>
                <input
                  type="text"
                  value={form.personal.city}
                  onChange={(e) =>
                    updateField(
                      "personal",
                      "city",
                      e.target.value
                    )
                  }
                  required
                />
              </label>

              <label className="field">
                <span>
                  Province <em className="req">*</em>
                </span>
                <input
                  type="text"
                  value={form.personal.province}
                  onChange={(e) =>
                    updateField(
                      "personal",
                      "province",
                      e.target.value
                    )
                  }
                  required
                />
              </label>

              <label className="field">
                <span>
                  Person with Disability (PWD) <em className="req">*</em>
                </span>
                <select
                  value={form.personal.pwd}
                  onChange={(e) =>
                    updateField(
                      "personal",
                      "pwd",
                      e.target.value
                    )
                  }
                  required
                >
                  <option value="">Select</option>
                  <option value="Yes">Yes</option>
                  <option value="No">No</option>
                </select>
              </label>
            </div>
          </section>

          {/* 2. FAMILY INFORMATION */}
          <section className="reviseSection">
            <div className="reviseSectionHead">
              <span className="reviseBadge">02</span>
              <h2>Family Information</h2>
            </div>

            <div className="formGrid">
              <label className="field">
                <span>
                  Father&apos;s Full Name <em className="req">*</em>
                </span>
                <input
                  type="text"
                  value={form.family.fatherFullName}
                  onChange={(e) =>
                    updateField(
                      "family",
                      "fatherFullName",
                      e.target.value
                    )
                  }
                  placeholder="Last Name, First Name, Middle Name"
                  required
                />
              </label>

              <label className="field">
                <span>
                  Mother&apos;s Full Maiden Name <em className="req">*</em>
                </span>
                <input
                  type="text"
                  value={form.family.motherFullMaidenName}
                  onChange={(e) =>
                    updateField(
                      "family",
                      "motherFullMaidenName",
                      e.target.value
                    )
                  }
                  placeholder="Last Name, First Name, Middle Name"
                  required
                />
              </label>

              <div className="field wide">
                <span>
                  Family Classification (select all that apply){" "}
                  <em className="req">*</em>
                </span>

                <div className="checkRow">
                  {[
                    "4P’s Beneficiary",
                    "Listahanan 2.0",
                    "IP",
                    "None"
                  ].map((item) => {
                    const checked = (
                      form.family.familyClassifications || []
                    ).includes(item);

                    return (
                      <label
                        key={item}
                        className={`checkPill ${checked ? "selected" : ""}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            handleClassification(
                              item,
                              e.target.checked
                            )
                          }
                        />
                        <span>{item}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <label className="field">
                <span>DSWD Household Number (4P’s)</span>
                <input
                  type="text"
                  value={form.family.dswdHouseholdNumber}
                  onChange={(e) =>
                    updateField(
                      "family",
                      "dswdHouseholdNumber",
                      e.target.value
                    )
                  }
                  placeholder="Optional if not applicable"
                />
              </label>

              <label className="field">
                <span>Yearly Per Capita Income</span>
                <input
                  type="text"
                  value={form.family.yearlyPerCapitaIncome}
                  onChange={(e) =>
                    updateField(
                      "family",
                      "yearlyPerCapitaIncome",
                      e.target.value
                    )
                  }
                  placeholder="e.g. 50,000"
                />
              </label>
            </div>
          </section>

          {/* 3. STUDENT INFORMATION */}
          <section className="reviseSection">
            <div className="reviseSectionHead">
              <span className="reviseBadge">03</span>
              <h2>Student Information</h2>
            </div>

            <div className="formGrid">
              <label className="field">
                <span>
                  School <em className="req">*</em>
                </span>
                <input
                  type="text"
                  value={form.student.school}
                  onChange={(e) =>
                    updateField(
                      "student",
                      "school",
                      e.target.value
                    )
                  }
                  required
                />
              </label>

              <label className="field">
                <span>
                  Course <em className="req">*</em>
                </span>
                <input
                  type="text"
                  value={form.student.course}
                  onChange={(e) =>
                    updateField(
                      "student",
                      "course",
                      e.target.value
                    )
                  }
                  required
                />
              </label>

              <label className="field">
                <span>
                  Year Level <em className="req">*</em>
                </span>
                <select
                  value={form.student.yearLevel}
                  onChange={(e) =>
                    updateField(
                      "student",
                      "yearLevel",
                      e.target.value
                    )
                  }
                  required
                >
                  <option value="">Select year</option>
                  {["1st", "2nd", "3rd", "4th", "5th"].map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Learner Reference Number (LRN)</span>
                <input
                  type="text"
                  value={form.student.lrn}
                  onChange={(e) =>
                    updateField(
                      "student",
                      "lrn",
                      e.target.value
                    )
                  }
                  placeholder="12-digit LRN (if applicable)"
                />
              </label>

              <label className="field">
                <span>
                  Student ID <em className="req">*</em>
                </span>
                <input
                  type="text"
                  value={form.student.studentId}
                  onChange={(e) =>
                    updateField(
                      "student",
                      "studentId",
                      e.target.value
                    )
                  }
                  required
                />
              </label>

              <label className="field">
                <span>
                  Type of Student <em className="req">*</em>
                </span>
                <select
                  value={form.student.studentType}
                  onChange={(e) =>
                    updateField(
                      "student",
                      "studentType",
                      e.target.value
                    )
                  }
                  required
                >
                  <option value="">Select</option>
                  {["New", "Old/Continuing", "Returnee/Transferee"].map(
                    (st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    )
                  )}
                </select>
              </label>

              <label className="field">
                <span>
                  Scholarship Recipient? <em className="req">*</em>
                </span>
                <select
                  value={form.student.scholarshipRecipient}
                  onChange={(e) => {
                    const val = e.target.value;
                    updateField(
                      "student",
                      "scholarshipRecipient",
                      val
                    );
                    if (val !== "Yes") {
                      updateField("student", "scholarshipType", "");
                      updateField("student", "scholarshipTypeOther", "");
                      updateField("student", "batch", "");
                    }
                  }}
                  required
                >
                  <option value="">Select</option>
                  <option value="Yes">Yes</option>
                  <option value="No">No</option>
                </select>
              </label>

              {form.student.scholarshipRecipient === "Yes" && (
                <>
                  <label className="field">
                    <span>
                      Scholarship Type <em className="req">*</em>
                    </span>
                    <select
                      value={form.student.scholarshipType}
                      onChange={(e) => {
                        const chosen = e.target.value;
                        updateField(
                          "student",
                          "scholarshipType",
                          chosen
                        );

                        if (chosen.toUpperCase() !== "OTHERS") {
                          updateField(
                            "student",
                            "scholarshipTypeOther",
                            ""
                          );
                        }

                        updateField("student", "batch", "");
                      }}
                      required
                    >
                      <option value="">
                        Select scholarship type
                      </option>

                      {availableTypes.map((t) => (
                        <option
                          key={t.id}
                          value={t.name}
                        >
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  {(form.student.scholarshipType || "").toUpperCase() === "OTHERS" && (
                    <label className="field">
                      <span>
                        Specify Other Scholarship <em className="req">*</em>
                      </span>
                      <input
                        type="text"
                        placeholder="Enter your scholarship program"
                        value={form.student.scholarshipTypeOther}
                        onChange={(e) =>
                          updateField(
                            "student",
                            "scholarshipTypeOther",
                            e.target.value
                          )
                        }
                        required
                      />
                    </label>
                  )}

                  {showBatchDropdown && (
                    <label className="field">
                      <span>
                        Batch <em className="req">*</em>
                      </span>
                      <select
                        value={form.student.batch}
                        onChange={(e) =>
                          updateField(
                            "student",
                            "batch",
                            e.target.value
                          )
                        }
                        required
                      >
                        <option value="">Select batch</option>

                        {(selectedTypeObj?.batches || []).map((batch) => {
                          const formatted = formatBatchLabel(batch);
                          return (
                            <option
                              key={batch}
                              value={formatted}
                            >
                              {formatted}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                  )}
                </>
              )}
            </div>
          </section>

          <div className="formActions">
            <button
              type="button"
              className="btn outline"
              onClick={() => router.push("/status")}
              disabled={saving}
            >
              Cancel
            </button>

            <button
              type="submit"
              className="btn primary"
              disabled={saving}
            >
              {saving
                ? "Submitting..."
                : "Submit Revised Information"}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}