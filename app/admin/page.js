"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from "firebase/auth";

import {
  collection,
  getDocs,
  doc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  writeBatch,
  serverTimestamp
} from "firebase/firestore";

import {
  auth,
  db,
  googleProvider,
  firebaseReady
} from "@/lib/firebase";

import { INITIAL_TYPES } from "@/lib/constants";
import { jsPDF } from "jspdf";
import logo from "../../src/images/logo.png";

export default function Admin() {
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [rows, setRows] = useState([]);
  const [types, setTypes] = useState(INITIAL_TYPES);

  // Navigation & Filtering states
  // section can be: "PENDING", "FOR REVISION", "ACCEPTED", or "FOLDER"
  const [section, setSection] = useState("PENDING");
  const [selectedFolder, setSelectedFolder] = useState(null); // e.g. "TES"
  const [selectedBatch, setSelectedBatch] = useState(null); // e.g. "Batch 1.1"
  const [expandedFolders, setExpandedFolders] = useState({
    OTHERS: true,
    TDP: true,
    TES: true
  });

  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState([]);
  const [note, setNote] = useState({});
  const [err, setErr] = useState("");
  const [loadingData, setLoadingData] = useState(false);

  // Mobile sidebar drawer toggle
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // State para sa View Record Modal
  const [viewingScholar, setViewingScholar] = useState(null);

  // Custom UI Modals para sa Revision at Delete (Single & Bulk)
  const [revisionModal, setRevisionModal] = useState({
    open: false,
    scholar: null,
    text: "",
    error: "",
    submitting: false
  });

  const [deleteModal, setDeleteModal] = useState({
    open: false,
    mode: "single", // "single" | "bulk"
    scholar: null,
    submitting: false
  });

  // CRUD Modal para sa Scholarship Types & Batches
  const [manageModalOpen, setManageModalOpen] = useState(false);
  const [newTypeName, setNewTypeName] = useState("");
  const [newTypeRequiresBatch, setNewTypeRequiresBatch] = useState(true);
  const [editingTypeId, setEditingTypeId] = useState(null);
  const [editingTypeName, setEditingTypeName] = useState("");
  const [newBatchInputs, setNewBatchInputs] = useState({});
  const [editingBatch, setEditingBatch] = useState({
    typeId: null,
    oldBatch: "",
    value: ""
  });
  const [crudBusy, setCrudBusy] = useState(false);
  const [crudFeedback, setCrudFeedback] = useState({ type: "", text: "" });

  const adminEmail = (
    process.env.NEXT_PUBLIC_ADMIN_EMAIL || "roosevelt.gazo@sorsu.edu.ph"
  ).toLowerCase();

  // Helper: Normalize Batch label so "1.1" or "Batch 1.1" always becomes "Batch 1.1"
  function formatBatchLabel(rawBatch) {
    if (rawBatch === null || rawBatch === undefined) return "";
    const cleaned = String(rawBatch)
      .trim()
      .replace(/^batch\s*/i, "")
      .trim();
    return cleaned ? `Batch ${cleaned}` : "";
  }

  // Helper: Check if a scholarship type uses batches (OTHERS never requires batch)
  function typeUsesBatches(typeObj) {
    if (!typeObj) return false;
    const upper = (typeObj.name || "").toUpperCase();
    if (upper === "OTHERS") return false;
    if (typeof typeObj.requiresBatch === "boolean") return typeObj.requiresBatch;
    return true;
  }

  // Helper: Enforce 11-digit contact number formatting
  function formatContactNumber(rawNumber) {
    if (!rawNumber) return "—";
    const digitsOnly = String(rawNumber).replace(/\D/g, "").slice(0, 11);
    return digitsOnly || "—";
  }

  // Helper: Pick first non-empty value across possible field names
  function pickVal(obj = {}, keys = [], fallback = "—") {
    if (!obj) return fallback;
    for (const k of keys) {
      const v = obj[k];
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        return Array.isArray(v) ? v.join(", ") : String(v).trim();
      }
    }
    return fallback;
  }

  // Helper: Format Full Name in (Last Name, First Name Ext. Name, Middle Name)
  function formatOfficialName(obj = {}, prefix = "") {
    if (!obj) return "—";
    const last = pickVal(
      obj,
      prefix ? [`${prefix}LastName`, `${prefix}Surname`] : ["lastName", "surname"],
      ""
    );
    const first = pickVal(
      obj,
      prefix ? [`${prefix}FirstName`, `${prefix}GivenName`] : ["firstName", "givenName"],
      ""
    );
    const ext = pickVal(
      obj,
      prefix ? [`${prefix}ExtensionName`, `${prefix}ExtName`] : ["extensionName", "extName", "suffix"],
      ""
    );
    const middle = pickVal(
      obj,
      prefix ? [`${prefix}MiddleName`] : ["middleName"],
      ""
    );

    if (last || first) {
      const rightSide = [first, ext, middle].filter(Boolean).join(" ");
      return [last, rightSide].filter(Boolean).join(", ");
    }

    return pickVal(
      obj,
      prefix
        ? [
            `${prefix}FullMaidenName`,
            `${prefix}MaidenName`,
            `${prefix}FullName`,
            `${prefix}Name`
          ]
        : ["fullName", "name"],
      "—"
    );
  }

  // Helper: Format Birthday to dd/mm/yyyy
  function formatBirthday(rawBday) {
    if (!rawBday || rawBday === "—") return "—";
    const str = String(rawBday).trim();
    const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
    }
    return str;
  }

  // Helper: Check if a checkbox option matches stored value
  function isOptionChecked(rawValue, targets = []) {
    if (rawValue === undefined || rawValue === null) return false;
    if (typeof rawValue === "boolean") {
      return rawValue && targets.some((t) => t.toLowerCase() === "yes");
    }
    const normalize = (s) =>
      String(s)
        .toLowerCase()
        .replace(/[’']/g, "'")
        .trim();

    const list = Array.isArray(rawValue)
      ? rawValue.map(normalize)
      : [normalize(rawValue)];

    return targets.some((target) => {
      const t = normalize(target);
      return list.some((item) => item === t || item.includes(t));
    });
  }

  // Helper: Build exact ordered structure of SCHOLAR'S PERSONAL DATA
  function getStructuredFormData(r = {}) {
    const p = r.personal || {};
    const f = r.family || {};
    const s = r.student || {};

    // I. PERSONAL INFORMATION
    let pName = formatOfficialName(p);
    if (
      pName !== "—" &&
      p.extensionName &&
      !pName.toLowerCase().includes(p.extensionName.toLowerCase())
    ) {
      pName = `${pName} ${p.extensionName.trim()}`;
    }

    const pSex = pickVal(p, ["sex", "gender"], "");
    const pBirthday = formatBirthday(
      pickVal(p, ["birthday", "birthDate", "dateOfBirth"], "—")
    );
    const pContact = formatContactNumber(
      pickVal(p, ["contactNumber", "contactNo", "phone", "mobile"], "")
    );
    const pEmail = pickVal(p, ["email", "emailAddress"], r.email || "—");

    const streetBrgy = [
      pickVal(p, ["streetBrgy", "street", "address"], ""),
      pickVal(p, ["barangay"], "")
    ]
      .filter(Boolean)
      .join(", ");
    const townCity = pickVal(p, ["townCity", "town", "city", "municipality"], "");
    const province = pickVal(p, ["province"], "");
    const pAddress =
      [streetBrgy, townCity, province].filter(Boolean).join(", ") ||
      pickVal(p, ["permanentAddress", "fullAddress"], "—");

    const pZipcode = pickVal(p, ["zipcode", "zipCode", "postalCode"], "—");
    const pPwd = pickVal(p, ["isPwd", "pwd", "pwdStatus", "personWithDisability"], "");

    // II. FAMILY INFORMATION
    const fatherName = formatOfficialName(f, "father");
    const motherMaidenName = formatOfficialName(f, "mother");
    const familyBelongs =
      f.familyClassifications ||
      f.familyBelongsTo ||
      f.familyClassification ||
      f.beneficiaryType ||
      f.belongsTo ||
      "";
    const dswdHouseholdNo = pickVal(
      f,
      [
        "dswdHouseholdNumber",
        "dswdHouseholdNo",
        "householdNo",
        "fourPsHouseholdNo",
        "dswdNo"
      ],
      "—"
    );
    const perCapitaIncome = pickVal(
      f,
      [
        "yearlyPerCapitaIncome",
        "householdPerCapitaIncome",
        "perCapitaIncome",
        "annualIncome",
        "yearlyIncome",
        "income"
      ],
      "—"
    );

    // III. STUDENT INFORMATION
    const school = pickVal(
      s,
      ["school", "schoolName", "campus"],
      "Sorsogon State University - Bulan Campus"
    );
    const course = pickVal(s, ["course", "program", "degree"], "—");
    const yearLevel = pickVal(s, ["yearLevel", "year"], "");
    const lrn = pickVal(s, ["lrn", "learnersReferenceNo", "learnerReferenceNo"], "—");
    const studentId = pickVal(s, ["studentId", "studentIdNo", "idNumber"], "—");
    const studentType = pickVal(s, ["studentType", "typeOfStudent", "enrollmentType"], "");

    const grantType = pickVal(
      s,
      ["scholarshipType", "grantType", "scholarshipGrant"],
      ""
    );
    const grantTypeOther = pickVal(
      s,
      ["scholarshipTypeOther", "otherScholarship"],
      ""
    );
    const resolvedGrantType =
      grantType.toUpperCase() === "OTHERS" && grantTypeOther
        ? `OTHERS - ${grantTypeOther}`
        : grantType;

    const hasScholarshipRaw = pickVal(
      s,
      ["scholarshipRecipient", "isRecipient", "hasScholarship", "recipientOfScholarship"],
      ""
    );
    const isRecipientYes =
      isOptionChecked(hasScholarshipRaw, ["yes", "true"]) ||
      (grantType !== "" && grantType.toLowerCase() !== "none" && grantType !== "—");
    const isRecipientNo =
      isOptionChecked(hasScholarshipRaw, ["no", "false"]) ||
      (!isRecipientYes && hasScholarshipRaw !== "");

    const batchFormatted =
      grantType.toUpperCase() === "OTHERS" ? "" : formatBatchLabel(s.batch);
    const fullGrantDisplay = resolvedGrantType
      ? batchFormatted
        ? `${resolvedGrantType} (${batchFormatted})`
        : resolvedGrantType
      : "—";

    // Date submitted / reviewed
    let submittedDate = "—";
    const rawDate = r.createdAt || r.submittedAt || r.updatedAt;
    if (rawDate?.toDate) {
      submittedDate = rawDate.toDate().toLocaleDateString("en-GB");
    } else if (rawDate) {
      submittedDate = String(rawDate);
    }

    return {
      personal: [
        {
          num: "1.",
          label: "Name (Last Name, First Name, Ext. Name, Middle Name)",
          value: pName
        },
        {
          num: "2.",
          label: "Sex",
          options: [
            { label: "Female", checked: isOptionChecked(pSex, ["female"]) },
            { label: "Male", checked: isOptionChecked(pSex, ["male"]) }
          ]
        },
        { num: "3.", label: "Birthday (dd/mm/yyyy)", value: pBirthday },
        { num: "4.", label: "Contact No", value: pContact },
        { num: "5.", label: "Email-Address", value: pEmail },
        {
          num: "6.",
          label: "Permanent Address (Street & Brgy, Town/City, Province)",
          value: pAddress
        },
        { num: "7.", label: "Zipcode", value: pZipcode },
        {
          num: "8.",
          label: "Are you a PWD (Person with Disability)?",
          options: [
            { label: "Yes", checked: isOptionChecked(pPwd, ["yes", "true", "pwd"]) },
            { label: "No", checked: isOptionChecked(pPwd, ["no", "false", "none"]) }
          ]
        }
      ],
      family: [
        {
          num: "1.",
          label: "Father's Name (Last Name, First Name, Middle Name)",
          value: fatherName
        },
        {
          num: "2.",
          label: "Mother's Maiden Name (Last Name, First Name, Middle Name)",
          value: motherMaidenName
        },
        {
          num: "3.",
          label: "Does your family belong to any of the following?",
          options: [
            {
              label: "4P's Beneficiaries",
              checked: isOptionChecked(familyBelongs, ["4p", "4ps", "4p's"])
            },
            {
              label: "Listahanan 2.0",
              checked: isOptionChecked(familyBelongs, ["listahanan"])
            },
            {
              label: "IP",
              checked: isOptionChecked(familyBelongs, ["ip", "indigenous"])
            }
          ]
        },
        { num: "4.", label: "DSWD Household No. (4P's)", value: dswdHouseholdNo },
        {
          num: "5.",
          label: "Household Per Capita Income (yearly)",
          value: perCapitaIncome
        }
      ],
      student: [
        { num: "1.", label: "School", value: school },
        { num: "2.", label: "Course", value: course },
        {
          num: "3.",
          label: "Year Level",
          options: [
            { label: "1st", checked: isOptionChecked(yearLevel, ["1", "1st", "first"]) },
            { label: "2nd", checked: isOptionChecked(yearLevel, ["2", "2nd", "second"]) },
            { label: "3rd", checked: isOptionChecked(yearLevel, ["3", "3rd", "third"]) },
            { label: "4th", checked: isOptionChecked(yearLevel, ["4", "4th", "fourth"]) },
            { label: "5th", checked: isOptionChecked(yearLevel, ["5", "5th", "fifth"]) }
          ]
        },
        { num: "4.", label: "Learner's Reference No.", value: lrn },
        { num: "5.", label: "Student ID No", value: studentId },
        {
          num: "6.",
          label: "Type of Student",
          options: [
            { label: "New", checked: isOptionChecked(studentType, ["new"]) },
            {
              label: "Old/Continuing",
              checked: isOptionChecked(studentType, ["old", "continuing"])
            },
            {
              label: "Returnee/Transferee",
              checked: isOptionChecked(studentType, ["returnee", "transferee"])
            }
          ]
        },
        {
          num: "7.",
          label: "Are you a recipient of any scholarship?",
          options: [
            { label: "Yes", checked: isRecipientYes },
            { label: "No", checked: isRecipientNo }
          ]
        },
        {
          num: "8.",
          label: "Please indicate type of scholarship grant",
          value: fullGrantDisplay
        }
      ],
      printedName:
        [p.firstName, p.middleName, p.lastName, p.extensionName]
          .filter(Boolean)
          .join(" ")
          .toUpperCase() || pName.toUpperCase(),
      submittedDate
    };
  }

  function getFullName(personal = {}) {
    return (
      personal.fullName?.trim() ||
      [personal.firstName, personal.middleName, personal.lastName]
        .filter(Boolean)
        .join(" ")
        .trim() ||
      "Unnamed Scholar"
    );
  }

  // Ensure initial scholarshipTypes exist in Firestore so CRUD works immediately
  async function seedInitialTypesIfNeeded() {
    try {
      const snap = await getDocs(collection(db, "scholarshipTypes"));
      if (snap.empty) {
        const batch = writeBatch(db);
        INITIAL_TYPES.forEach((t, idx) => {
          const upper = (t.name || "").toUpperCase();
          const docId = t.id || upper.replace(/\s+/g, "_");
          batch.set(doc(db, "scholarshipTypes", docId), {
            name: upper,
            requiresBatch: upper !== "OTHERS",
            batches: upper === "OTHERS" ? [] : (t.batches || []).map(formatBatchLabel),
            order: idx,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        });
        await batch.commit();
      }
    } catch (e) {
      console.error("Seed scholarshipTypes failed:", e);
    }
  }

  useEffect(() => {
    if (!auth) return;

    let unsubTypes = null;
    let unsubApps = null;

    const unsubAuth = onAuthStateChanged(auth, async (u) => {
      if (u && u.email?.toLowerCase() === adminEmail) {
        setUser(u);
        setLoadingData(true);

        await seedInitialTypesIfNeeded();

        // Real-time listener for scholarshipTypes
        unsubTypes = onSnapshot(
          collection(db, "scholarshipTypes"),
          (snap) => {
            if (!snap.empty) {
              const list = snap.docs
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
          (error) => {
            console.error("Failed to listen to scholarshipTypes:", error);
          }
        );

        // Real-time listener for scholarApplications
        unsubApps = onSnapshot(
          collection(db, "scholarApplications"),
          (snap) => {
            setRows(
              snap.docs.map((d) => ({
                id: d.id,
                ...d.data()
              }))
            );
            setLoadingData(false);
          },
          (error) => {
            console.error("Failed to load records:", error);
            setErr("Unable to load scholar records. Please try again.");
            setLoadingData(false);
          }
        );
      } else {
        setUser(null);
      }
    });

    return () => {
      unsubAuth();
      if (unsubTypes) unsubTypes();
      if (unsubApps) unsubApps();
    };
  }, [adminEmail]);

  async function load() {
    try {
      setLoadingData(true);
      const snap = await getDocs(collection(db, "scholarApplications"));
      setRows(
        snap.docs.map((d) => ({
          id: d.id,
          ...d.data()
        }))
      );

      const t = await getDocs(collection(db, "scholarshipTypes"));
      if (!t.empty) {
        const list = t.docs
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
      }
    } catch (error) {
      console.error("Failed to load records:", error);
      setErr("Unable to load scholar records. Please try again.");
    } finally {
      setLoadingData(false);
    }
  }

  // =========================================================================
  // CRUD OPERATIONS FOR SCHOLARSHIP TYPES & BATCHES
  // =========================================================================

  function showCrudMessage(type, text) {
    setCrudFeedback({ type, text });
    setTimeout(() => {
      setCrudFeedback((prev) => (prev.text === text ? { type: "", text: "" } : prev));
    }, 4000);
  }

  // CREATE: New Scholarship Type
  async function handleCreateType(e) {
    e.preventDefault();
    const cleaned = newTypeName.trim().toUpperCase();
    if (!cleaned) {
      showCrudMessage("error", "Please enter a scholarship type name.");
      return;
    }

    const exists = types.some(
      (t) => (t.name || "").trim().toUpperCase() === cleaned
    );
    if (exists) {
      showCrudMessage("error", `"${cleaned}" already exists.`);
      return;
    }

    try {
      setCrudBusy(true);
      const isOthers = cleaned === "OTHERS";
      const docRef = doc(collection(db, "scholarshipTypes"));
      await setDoc(docRef, {
        name: cleaned,
        requiresBatch: isOthers ? false : newTypeRequiresBatch,
        batches: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      setExpandedFolders((prev) => ({ ...prev, [cleaned]: true }));
      setNewTypeName("");
      setNewTypeRequiresBatch(true);
      showCrudMessage("success", `Scholarship type "${cleaned}" created.`);
    } catch (error) {
      console.error("Create type error:", error);
      showCrudMessage("error", "Failed to create scholarship type.");
    } finally {
      setCrudBusy(false);
    }
  }

  // UPDATE: Rename Scholarship Type (and update matching scholarApplications)
  async function handleSaveEditType(typeObj) {
    const cleaned = editingTypeName.trim().toUpperCase();
    const oldUpper = (typeObj.name || "").trim().toUpperCase();

    if (!cleaned) {
      showCrudMessage("error", "Scholarship type name cannot be empty.");
      return;
    }
    if (oldUpper === "OTHERS") {
      showCrudMessage("error", `"OTHERS" is a system folder and cannot be renamed.`);
      setEditingTypeId(null);
      return;
    }
    if (cleaned === oldUpper) {
      setEditingTypeId(null);
      return;
    }

    const duplicate = types.some(
      (t) => t.id !== typeObj.id && (t.name || "").trim().toUpperCase() === cleaned
    );
    if (duplicate) {
      showCrudMessage("error", `"${cleaned}" already exists.`);
      return;
    }

    try {
      setCrudBusy(true);
      await updateDoc(doc(db, "scholarshipTypes", typeObj.id), {
        name: cleaned,
        updatedAt: serverTimestamp()
      });

      // Sync existing scholar records that had the old scholarshipType
      const affected = rows.filter(
        (r) => (r.student?.scholarshipType || "").trim().toUpperCase() === oldUpper
      );
      if (affected.length > 0) {
        const batch = writeBatch(db);
        affected.forEach((r) => {
          batch.update(doc(db, "scholarApplications", r.id), {
            "student.scholarshipType": cleaned,
            updatedAt: serverTimestamp()
          });
        });
        await batch.commit();
      }

      if (selectedFolder?.toUpperCase() === oldUpper) {
        setSelectedFolder(cleaned);
      }

      setEditingTypeId(null);
      setEditingTypeName("");
      showCrudMessage("success", `Renamed "${oldUpper}" to "${cleaned}".`);
    } catch (error) {
      console.error("Rename type error:", error);
      showCrudMessage("error", "Failed to update scholarship type.");
    } finally {
      setCrudBusy(false);
    }
  }

  // UPDATE: Toggle whether a type uses batch folders
  async function handleToggleRequiresBatch(typeObj) {
    const upper = (typeObj.name || "").toUpperCase();
    if (upper === "OTHERS") return;
    const nextVal = !typeUsesBatches(typeObj);

    try {
      setCrudBusy(true);
      await updateDoc(doc(db, "scholarshipTypes", typeObj.id), {
        requiresBatch: nextVal,
        updatedAt: serverTimestamp()
      });
      showCrudMessage(
        "success",
        nextVal
          ? `"${upper}" now uses batch folders.`
          : `"${upper}" now saves files directly without batch selection.`
      );
    } catch (error) {
      console.error("Toggle batch setting error:", error);
      showCrudMessage("error", "Failed to update batch setting.");
    } finally {
      setCrudBusy(false);
    }
  }

  // DELETE: Scholarship Type
  async function handleDeleteType(typeObj) {
    const upper = (typeObj.name || "").trim().toUpperCase();
    if (upper === "OTHERS") {
      showCrudMessage("error", `"OTHERS" is a default folder and cannot be deleted.`);
      return;
    }

    const assignedCount = rows.filter(
      (r) => (r.student?.scholarshipType || "").trim().toUpperCase() === upper
    ).length;

    const ok = window.confirm(
      assignedCount > 0
        ? `Delete scholarship type "${upper}"? There are ${assignedCount} scholar record(s) under this type (their records will remain in the database, only the folder category is removed).`
        : `Delete scholarship type "${upper}" and all its batches?`
    );
    if (!ok) return;

    try {
      setCrudBusy(true);
      await deleteDoc(doc(db, "scholarshipTypes", typeObj.id));

      if (selectedFolder?.toUpperCase() === upper) {
        setSection("ACCEPTED");
        setSelectedFolder(null);
        setSelectedBatch(null);
      }
      showCrudMessage("success", `Deleted scholarship type "${upper}".`);
    } catch (error) {
      console.error("Delete type error:", error);
      showCrudMessage("error", "Failed to delete scholarship type.");
    } finally {
      setCrudBusy(false);
    }
  }

  // CREATE: Add Batch inside a Scholarship Type
  async function handleAddBatch(typeObj) {
    const raw = newBatchInputs[typeObj.id] || "";
    const formatted = formatBatchLabel(raw);
    if (!formatted) {
      showCrudMessage("error", "Please enter a batch name or number (e.g., 1.1 or Batch 3).");
      return;
    }

    const currentBatches = (typeObj.batches || []).map(formatBatchLabel);
    if (currentBatches.includes(formatted)) {
      showCrudMessage("error", `"${formatted}" already exists in ${typeObj.name}.`);
      return;
    }

    try {
      setCrudBusy(true);
      const updatedBatches = [...currentBatches, formatted];
      await updateDoc(doc(db, "scholarshipTypes", typeObj.id), {
        batches: updatedBatches,
        requiresBatch: true,
        updatedAt: serverTimestamp()
      });

      setNewBatchInputs((prev) => ({ ...prev, [typeObj.id]: "" }));
      showCrudMessage("success", `Added "${formatted}" to ${typeObj.name}.`);
    } catch (error) {
      console.error("Add batch error:", error);
      showCrudMessage("error", "Failed to add batch.");
    } finally {
      setCrudBusy(false);
    }
  }

  // UPDATE: Rename Batch inside a Scholarship Type (and sync existing scholar records)
  async function handleSaveEditBatch(typeObj) {
    const oldFormatted = formatBatchLabel(editingBatch.oldBatch);
    const newFormatted = formatBatchLabel(editingBatch.value);
    const typeUpper = (typeObj.name || "").trim().toUpperCase();

    if (!newFormatted) {
      showCrudMessage("error", "Batch name cannot be empty.");
      return;
    }
    if (oldFormatted === newFormatted) {
      setEditingBatch({ typeId: null, oldBatch: "", value: "" });
      return;
    }

    const currentBatches = (typeObj.batches || []).map(formatBatchLabel);
    if (currentBatches.includes(newFormatted)) {
      showCrudMessage("error", `"${newFormatted}" already exists in ${typeUpper}.`);
      return;
    }

    try {
      setCrudBusy(true);
      const updatedBatches = currentBatches.map((b) =>
        b === oldFormatted ? newFormatted : b
      );

      await updateDoc(doc(db, "scholarshipTypes", typeObj.id), {
        batches: updatedBatches,
        updatedAt: serverTimestamp()
      });

      // Sync existing scholar records in this type & batch
      const affected = rows.filter(
        (r) =>
          (r.student?.scholarshipType || "").trim().toUpperCase() === typeUpper &&
          formatBatchLabel(r.student?.batch) === oldFormatted
      );
      if (affected.length > 0) {
        const batch = writeBatch(db);
        affected.forEach((r) => {
          batch.update(doc(db, "scholarApplications", r.id), {
            "student.batch": newFormatted,
            updatedAt: serverTimestamp()
          });
        });
        await batch.commit();
      }

      if (
        selectedFolder?.toUpperCase() === typeUpper &&
        formatBatchLabel(selectedBatch) === oldFormatted
      ) {
        setSelectedBatch(newFormatted);
      }

      setEditingBatch({ typeId: null, oldBatch: "", value: "" });
      showCrudMessage("success", `Updated "${oldFormatted}" to "${newFormatted}".`);
    } catch (error) {
      console.error("Edit batch error:", error);
      showCrudMessage("error", "Failed to rename batch.");
    } finally {
      setCrudBusy(false);
    }
  }

  // DELETE: Remove Batch from a Scholarship Type
  async function handleDeleteBatch(typeObj, batchLabel) {
    const formatted = formatBatchLabel(batchLabel);
    const typeUpper = (typeObj.name || "").trim().toUpperCase();

    const ok = window.confirm(
      `Remove "${formatted}" from ${typeUpper}?`
    );
    if (!ok) return;

    try {
      setCrudBusy(true);
      const updatedBatches = (typeObj.batches || [])
        .map(formatBatchLabel)
        .filter((b) => b !== formatted);

      await updateDoc(doc(db, "scholarshipTypes", typeObj.id), {
        batches: updatedBatches,
        updatedAt: serverTimestamp()
      });

      if (
        selectedFolder?.toUpperCase() === typeUpper &&
        formatBatchLabel(selectedBatch) === formatted
      ) {
        setSelectedBatch(null);
      }

      showCrudMessage("success", `Removed "${formatted}" from ${typeUpper}.`);
    } catch (error) {
      console.error("Delete batch error:", error);
      showCrudMessage("error", "Failed to remove batch.");
    } finally {
      setCrudBusy(false);
    }
  }

  // =========================================================================
  // AUTH & APPLICATION REVIEW ACTIONS
  // =========================================================================

  async function login() {
    try {
      if (!firebaseReady) {
        setErr("Configure Firebase first.");
        return;
      }

      const result = await signInWithPopup(auth, googleProvider);

      if (result.user.email?.toLowerCase() !== adminEmail) {
        await signOut(auth);
        setErr("This Google account is not authorized as administrator.");
      }
    } catch (error) {
      console.error("Admin login error:", error);
      setErr("Unable to sign in. Please try again.");
    }
  }

  async function handleSignOut() {
    try {
      await signOut(auth);
      router.replace("/");
    } catch (error) {
      console.error("Sign out error:", error);
    }
  }

  async function review(r, status) {
    const revisionNote = note[r.id] || "";

    if (status === "FOR REVISION" && !revisionNote.trim()) {
      openRevisionDialog(r);
      return;
    }

    try {
      await updateDoc(doc(db, "scholarApplications", r.id), {
        status,
        revisionNote,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      if (viewingScholar?.id === r.id) {
        setViewingScholar((prev) => ({
          ...prev,
          status,
          revisionNote
        }));
      }
    } catch (error) {
      console.error("Review error:", error);
      setErr("Unable to update scholar status.");
    }
  }

  // Open custom Revision Modal
  function openRevisionDialog(r) {
    setRevisionModal({
      open: true,
      scholar: r,
      text: note[r.id] || r.revisionNote || "",
      error: "",
      submitting: false
    });
  }

  // Submit custom Revision Modal
  async function handleConfirmRevision(e) {
    e.preventDefault();
    const target = revisionModal.scholar;
    const cleanedNote = revisionModal.text.trim();

    if (!cleanedNote) {
      setRevisionModal((prev) => ({
        ...prev,
        error: "Please enter the correction note before submitting."
      }));
      return;
    }

    try {
      setRevisionModal((prev) => ({
        ...prev,
        submitting: true,
        error: ""
      }));

      setNote((v) => ({
        ...v,
        [target.id]: cleanedNote
      }));

      await updateDoc(doc(db, "scholarApplications", target.id), {
        status: "FOR REVISION",
        revisionNote: cleanedNote,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      if (viewingScholar?.id === target.id) {
        setViewingScholar((prev) => ({
          ...prev,
          status: "FOR REVISION",
          revisionNote: cleanedNote
        }));
      }

      setRevisionModal({
        open: false,
        scholar: null,
        text: "",
        error: "",
        submitting: false
      });
    } catch (error) {
      console.error("Revision request error:", error);
      setRevisionModal((prev) => ({
        ...prev,
        submitting: false,
        error: "Unable to send revision request. Please try again."
      }));
    }
  }

  // Open custom Single Delete Modal
  function openDeleteDialog(r) {
    setDeleteModal({
      open: true,
      mode: "single",
      scholar: r,
      submitting: false
    });
  }

  // Open custom Bulk Delete Modal
  function openBulkDeleteDialog() {
    if (selected.length === 0) return;
    setDeleteModal({
      open: true,
      mode: "bulk",
      scholar: null,
      submitting: false
    });
  }

  // Execute Single or Bulk Delete
  async function handleConfirmDelete() {
    try {
      setDeleteModal((prev) => ({ ...prev, submitting: true }));

      if (deleteModal.mode === "single" && deleteModal.scholar) {
        const targetId = deleteModal.scholar.id;
        await deleteDoc(doc(db, "scholarApplications", targetId));

        setSelected((v) => v.filter((id) => id !== targetId));

        if (viewingScholar?.id === targetId) {
          setViewingScholar(null);
        }
      } else if (deleteModal.mode === "bulk" && selected.length > 0) {
        const batch = writeBatch(db);
        selected.forEach((id) => {
          batch.delete(doc(db, "scholarApplications", id));
        });
        await batch.commit();

        if (viewingScholar && selected.includes(viewingScholar.id)) {
          setViewingScholar(null);
        }

        setSelected([]);
      }

      setDeleteModal({
        open: false,
        mode: "single",
        scholar: null,
        submitting: false
      });
    } catch (error) {
      console.error("Delete error:", error);
      setDeleteModal((prev) => ({ ...prev, submitting: false }));
      setErr("Unable to delete the selected scholar record(s).");
    }
  }

  function pdf(r) {
    const d = new jsPDF();
    let y = 15;

    const fullName = getFullName(r.personal);
    const formData = getStructuredFormData(r);

    // Official Sorsogon State University Header
    d.setFont("helvetica", "normal");
    d.setFontSize(8.5);
    d.text("Republic of the Philippines", 105, y, { align: "center" });
    y += 4.5;
    d.setFont("helvetica", "bold");
    d.setFontSize(11);
    d.text("SORSOGON STATE UNIVERSITY", 105, y, { align: "center" });
    y += 4.2;
    d.setFont("helvetica", "normal");
    d.setFontSize(8.5);
    d.text("Office of the Student Development and Services", 105, y, { align: "center" });
    y += 4;
    d.text("SCHOLARSHIP AND FINANCIAL ASSISTANCE SERVICES UNIT — Bulan Campus", 105, y, { align: "center" });
    y += 4;
    d.text("Zone-8, Bulan, Sorsogon | Tel. No.: (056) 311-98-00 | Email Address: scholarship_bc@sorsu.edu.ph", 105, y, { align: "center" });

    y += 6;
    d.setDrawColor(90, 10, 20);
    d.setLineWidth(0.7);
    d.line(15, y, 195, y);
    y += 6.5;

    d.setFont("helvetica", "bold");
    d.setFontSize(13);
    d.text("SCHOLAR'S PERSONAL DATA", 105, y, { align: "center" });
    y += 4.5;
    d.setFont("helvetica", "normal");
    d.setFontSize(8);
    d.text(
      "Directions: Fill-up by putting a check mark ( / ) on the appropriate box by writing the needed information. Please write legibly.",
      105,
      y,
      { align: "center" }
    );
    y += 7;

    const sections = [
      ["I. PERSONAL INFORMATION", formData.personal],
      ["II. FAMILY INFORMATION", formData.family],
      ["III. STUDENT INFORMATION", formData.student]
    ];

    for (const [title, items] of sections) {
      if (y > 265) {
        d.addPage();
        y = 18;
      }

      d.setFillColor(90, 10, 20);
      d.rect(15, y - 4.5, 180, 6.5, "F");
      d.setTextColor(255, 255, 255);
      d.setFont("helvetica", "bold");
      d.setFontSize(9.5);
      d.text(title, 18, y);
      d.setTextColor(20, 20, 20);

      y += 6.5;
      d.setFont("helvetica", "normal");
      d.setFontSize(9);

      items.forEach((item) => {
        const formattedVal = item.options
          ? item.options.map((opt) => `[${opt.checked ? "✓" : "  "}] ${opt.label}`).join("    ")
          : item.value || "—";

        const line = `${item.num} ${item.label}: ${formattedVal}`;
        const lines = d.splitTextToSize(line, 175);

        if (y + lines.length * 4.8 > 275) {
          d.addPage();
          y = 18;
        }

        d.text(lines, 18, y);
        y += lines.length * 4.8;
      });

      y += 3.5;
    }

    if (y > 250) {
      d.addPage();
      y = 22;
    } else {
      y += 4;
    }

    d.setFont("helvetica", "italic");
    d.setFontSize(8.5);
    d.text("I hereby certify as to the correctness of the information provided.", 18, y);
    y += 12;

    d.setFont("helvetica", "bold");
    d.setFontSize(9);
    d.text(formData.printedName, 61, y - 1.5, { align: "center" });
    d.text(formData.submittedDate, 160, y - 1.5, { align: "center" });

    d.setFont("helvetica", "normal");
    d.line(18, y, 105, y);
    d.line(130, y, 190, y);
    y += 4;
    d.setFontSize(8);
    d.text("Signature Over Printed Name of Scholar", 32, y);
    d.text("Date", 156, y);

    const safeName = fullName
      .replace(/[<>:"/\\|?*]/g, "")
      .replace(/\s+/g, "_");

    d.save(`${safeName}_Profile.pdf`);
  }

  // Bilang ng mga scholars
  const stats = useMemo(() => {
    const accepted = rows.filter((r) => r.status === "ACCEPTED");
    const byType = {};
    const byTypeAndBatch = {};

    types.forEach((t) => {
      const typeKey = (t.name || "").toUpperCase();
      byType[typeKey] = 0;
      byTypeAndBatch[typeKey] = {};
      if (typeUsesBatches(t)) {
        (t.batches || []).forEach((b) => {
          const normalizedBatch = formatBatchLabel(b);
          byTypeAndBatch[typeKey][normalizedBatch] = 0;
        });
      }
    });

    accepted.forEach((r) => {
      const typeKey = (r.student?.scholarshipType || "").toUpperCase();
      const batchKey = formatBatchLabel(r.student?.batch);

      if (byType[typeKey] !== undefined) {
        byType[typeKey] += 1;
      } else if (typeKey) {
        byType[typeKey] = 1;
      }

      if (typeKey !== "OTHERS" && byTypeAndBatch[typeKey] && batchKey) {
        byTypeAndBatch[typeKey][batchKey] =
          (byTypeAndBatch[typeKey][batchKey] || 0) + 1;
      }
    });

    return {
      totalAllRecords: rows.length,
      totalAccepted: accepted.length,
      pendingCount: rows.filter((r) => r.status === "PENDING").length,
      revisionCount: rows.filter((r) => r.status === "FOR REVISION").length,
      byType,
      byTypeAndBatch
    };
  }, [rows, types]);

  // Active folder object in types list
  const activeTypeObj = useMemo(() => {
    if (!selectedFolder) return null;
    return (
      types.find(
        (t) => (t.name || "").toUpperCase() === selectedFolder.toUpperCase()
      ) || null
    );
  }, [types, selectedFolder]);

  // Filter logic para sa table
  const visible = rows.filter((r) => {
    const fullName = getFullName(r.personal);
    const batchLabel = formatBatchLabel(r.student?.batch);

    const searchableText = `
      ${fullName}
      ${r.personal?.extensionName || ""}
      ${r.email || ""}
      ${r.personal?.email || ""}
      ${r.personal?.contactNumber || ""}
      ${r.student?.scholarshipType || ""}
      ${r.student?.scholarshipTypeOther || ""}
      ${r.student?.batch || ""}
      ${batchLabel}
    `.toLowerCase();

    const matchesSearch = searchableText.includes(search.toLowerCase());
    if (!matchesSearch) return false;

    if (section === "FOLDER") {
      const isAccepted = r.status === "ACCEPTED";
      const folderUpper = (selectedFolder || "").toUpperCase();
      const matchesType =
        (r.student?.scholarshipType || "").toUpperCase() === folderUpper;

      // OTHERS saves directly without batch filtering
      if (folderUpper === "OTHERS" || !typeUsesBatches(activeTypeObj)) {
        return isAccepted && matchesType;
      }

      const matchesBatch = selectedBatch
        ? formatBatchLabel(r.student?.batch) === formatBatchLabel(selectedBatch)
        : true;

      return isAccepted && matchesType && matchesBatch;
    }

    return r.status === section;
  });

  function openFolder(typeName, batch = null) {
    const upper = (typeName || "").toUpperCase();
    setSection("FOLDER");
    setSelectedFolder(typeName);
    setSelectedBatch(
      upper === "OTHERS" ? null : batch ? formatBatchLabel(batch) : null
    );
    setSelected([]);
    setMobileMenuOpen(false);
  }

  function toggleFolderExpand(typeName) {
    setExpandedFolders((prev) => ({
      ...prev,
      [typeName]: !prev[typeName]
    }));
  }

  if (!user)
    return (
      <main className="sl-auth-wrapper">
        <section className="sl-auth-card">
          <div className="sl-seal-lg">
            <Image
              src={logo}
              alt="Scholar's League Logo"
              width={64}
              height={64}
              priority
            />
          </div>
          <span className="sl-badge-gold">SCHOLAR PROFILING SYSTEM</span>
          <h1 className="sl-serif-title">Administrator Portal</h1>
          <p className="sl-auth-sub">
            Sign in using the authorized Scholars’ League administrator Google account to manage scholar records.
          </p>

          <button
            className="sl-btn sl-btn-maroon sl-btn-full"
            onClick={login}
          >
            Continue with Google
          </button>

          {err && <p className="sl-error-box">{err}</p>}

          <a href="/" className="sl-back-link">
            ← Back to landing page
          </a>
        </section>
      </main>
    );

  const activeFormData = viewingScholar
    ? getStructuredFormData(viewingScholar)
    : null;

  return (
    <main className="sl-admin-root">
      {/* TOP NAVIGATION BAR */}
      <header className="sl-topbar">
        <div className="sl-topbar-left">
          <button
            type="button"
            className="sl-mobile-menu-btn"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle Menu"
          >
            {mobileMenuOpen ? "✕" : "☰"}
          </button>

          <div className="sl-brand-wrap">
            <div className="sl-seal-sm">
              <Image
                src={logo}
                alt="Scholar's League Logo"
                width={36}
                height={36}
                priority
              />
            </div>
            <div>
              <div className="sl-brand-title">SCHOLAR’S LEAGUE</div>
              <div className="sl-brand-sub">Scholar Profiling Admin</div>
            </div>
          </div>
        </div>

        <div className="sl-topbar-right">
          <button
            type="button"
            className="sl-btn sl-btn-gold-solid"
            onClick={() => setManageModalOpen(true)}
          >
            + Types & Batches
          </button>

          <span className="sl-user-chip" title={user.email}>
            <span className="sl-dot-gold" />
            <span className="sl-user-email">{user.email}</span>
          </span>

          <button
            className="sl-btn sl-btn-gold-outline"
            onClick={handleSignOut}
          >
            Sign out
          </button>
        </div>
      </header>

      {/* MOBILE DRAWER OVERLAY */}
      {mobileMenuOpen && (
        <div
          className="sl-drawer-backdrop"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      <div className="sl-layout-grid">
        {/* SIDEBAR NAVIGATION */}
        <aside className={`sl-sidebar ${mobileMenuOpen ? "open" : ""}`}>
          <div className="sl-sidebar-header-mobile">
            <span className="sl-serif-subtitle">Navigation</span>
            <button
              type="button"
              className="sl-icon-close"
              onClick={() => setMobileMenuOpen(false)}
            >
              ✕
            </button>
          </div>

          <div className="sl-nav-label">MANAGEMENT</div>

          <button
            type="button"
            onClick={() => {
              setSection("PENDING");
              setSelectedFolder(null);
              setSelectedBatch(null);
              setMobileMenuOpen(false);
            }}
            className={`sl-nav-item ${section === "PENDING" ? "active" : ""}`}
          >
            <span>Pending Applications</span>
            <span className="sl-count-pill">{stats.pendingCount}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSection("FOR REVISION");
              setSelectedFolder(null);
              setSelectedBatch(null);
              setMobileMenuOpen(false);
            }}
            className={`sl-nav-item ${section === "FOR REVISION" ? "active" : ""}`}
          >
            <span>For Revision</span>
            <span className="sl-count-pill">{stats.revisionCount}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSection("ACCEPTED");
              setSelectedFolder(null);
              setSelectedBatch(null);
              setMobileMenuOpen(false);
            }}
            className={`sl-nav-item ${section === "ACCEPTED" ? "active" : ""}`}
          >
            <span>Accepted Scholars</span>
            <span className="sl-count-pill">{stats.totalAccepted}</span>
          </button>

          <div className="sl-nav-label-row" style={{ marginTop: "1.4rem" }}>
            <span className="sl-nav-label" style={{ margin: 0 }}>
              SCHOLARSHIP FOLDERS
            </span>
            <button
              type="button"
              className="sl-sidebar-manage-btn"
              onClick={() => {
                setMobileMenuOpen(false);
                setManageModalOpen(true);
              }}
              title="Create, edit, or delete Scholarship Types & Batches"
            >
              Manage
            </button>
          </div>

          {types.map((t) => {
            const typeKey = (t.name || "").toUpperCase();
            const hasBatches = typeUsesBatches(t) && (t.batches || []).length > 0;
            const isExpanded = expandedFolders[typeKey] !== false;
            const isFolderActive =
              section === "FOLDER" &&
              selectedFolder?.toUpperCase() === typeKey;

            return (
              <div className="sl-folder-group" key={t.id}>
                <div
                  className={`sl-folder-row ${
                    isFolderActive && !selectedBatch ? "active" : ""
                  }`}
                >
                  <span
                    className="sl-folder-main"
                    onClick={() => openFolder(t.name, null)}
                  >
                    {hasBatches ? (
                      <span
                        className="sl-caret"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFolderExpand(typeKey);
                        }}
                      >
                        {isExpanded ? "▾" : "▸"}
                      </span>
                    ) : (
                      <span className="sl-folder-direct-icon">📁</span>
                    )}
                    {t.name}
                  </span>

                  <span
                    className="sl-folder-badge"
                    onClick={() => openFolder(t.name, null)}
                  >
                    {stats.byType[typeKey] || 0}
                  </span>
                </div>

                {hasBatches && isExpanded && (
                  <div className="sl-batch-grid">
                    {(t.batches || []).map((b) => {
                      const batchFormatted = formatBatchLabel(b);
                      const batchCount =
                        stats.byTypeAndBatch[typeKey]?.[batchFormatted] || 0;
                      const isBatchSelected =
                        isFolderActive &&
                        formatBatchLabel(selectedBatch) === batchFormatted;

                      return (
                        <button
                          key={batchFormatted}
                          type="button"
                          onClick={() => openFolder(t.name, batchFormatted)}
                          className={`sl-batch-chip ${
                            isBatchSelected ? "active" : ""
                          }`}
                          title={`${batchFormatted}: ${batchCount} scholar(s)`}
                        >
                          {batchFormatted} ({batchCount})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </aside>

        {/* MAIN WORKSPACE CONTENT */}
        <section className="sl-main-content">
          {/* SUMMARY METRIC CARDS */}
          <div className="sl-stats-grid">
            <div
              onClick={() => {
                setSection("ACCEPTED");
                setSelectedFolder(null);
                setSelectedBatch(null);
              }}
              className="sl-stat-card primary"
            >
              <div className="sl-stat-top">
                <span className="sl-stat-label">TOTAL SCHOLARS (ACCEPTED)</span>
                <span className="sl-stat-icon">★</span>
              </div>
              <div className="sl-stat-value">{stats.totalAccepted}</div>
              <div className="sl-stat-foot">
                Total Records: {stats.totalAllRecords}
              </div>
            </div>

            {types.map((t) => {
              const typeKey = (t.name || "").toUpperCase();
              return (
                <div
                  key={t.id}
                  onClick={() => openFolder(t.name, null)}
                  className="sl-stat-card"
                >
                  <div className="sl-stat-top">
                    <span className="sl-stat-label">{typeKey} SCHOLARS</span>
                  </div>
                  <div className="sl-stat-value dark">
                    {stats.byType[typeKey] || 0}
                  </div>
                  <div className="sl-stat-foot">
                    {typeKey === "OTHERS" || !typeUsesBatches(t)
                      ? "Direct folder (no batch)"
                      : "Tap to open folder"}
                  </div>
                </div>
              );
            })}
          </div>

          {/* SECTION HEADER */}
          <div className="sl-section-header">
            <div>
              <span className="sl-eyebrow">
                {section === "FOLDER"
                  ? `SCHOLARSHIP FOLDER · ${selectedFolder?.toUpperCase()}`
                  : "SCHOLAR PROFILING · RECORD MANAGEMENT"}
              </span>

              <h1 className="sl-page-heading">
                {section === "PENDING"
                  ? "Pending Applications"
                  : section === "ACCEPTED"
                  ? "Accepted Scholars"
                  : section === "FOR REVISION"
                  ? "Applications for Revision"
                  : selectedFolder?.toUpperCase() === "OTHERS" ||
                    !typeUsesBatches(activeTypeObj)
                  ? `${selectedFolder} — Direct Scholar Files`
                  : selectedBatch
                  ? `${selectedFolder} — ${formatBatchLabel(selectedBatch)}`
                  : `${selectedFolder} — All Batches`}
              </h1>
            </div>

            <div className="sl-header-btn-group">
              <button
                type="button"
                className="sl-btn sl-btn-maroon"
                onClick={() => setManageModalOpen(true)}
              >
                ⚙ Manage Types & Batches
              </button>

              <button
                type="button"
                className="sl-btn sl-btn-maroon-outline"
                onClick={load}
                disabled={loadingData}
              >
                {loadingData ? "Refreshing..." : "↻ Refresh"}
              </button>
            </div>
          </div>

          {/* BATCH QUICK FILTER PILLS (ONLY FOR BATCH-ENABLED FOLDERS) */}
          {section === "FOLDER" &&
            selectedFolder?.toUpperCase() !== "OTHERS" &&
            typeUsesBatches(activeTypeObj) && (
              <div className="sl-pill-bar">
                <button
                  type="button"
                  onClick={() => openFolder(selectedFolder, null)}
                  className={`sl-filter-pill ${!selectedBatch ? "active" : ""}`}
                >
                  All ({stats.byType[selectedFolder?.toUpperCase()] || 0})
                </button>

                {(activeTypeObj?.batches || []).map((b) => {
                  const batchFormatted = formatBatchLabel(b);
                  const count =
                    stats.byTypeAndBatch[selectedFolder?.toUpperCase()]?.[
                      batchFormatted
                    ] || 0;
                  const active =
                    formatBatchLabel(selectedBatch) === batchFormatted;

                  return (
                    <button
                      key={batchFormatted}
                      type="button"
                      onClick={() => openFolder(selectedFolder, batchFormatted)}
                      className={`sl-filter-pill ${active ? "active" : ""}`}
                    >
                      {batchFormatted} ({count})
                    </button>
                  );
                })}
              </div>
            )}

          {/* SEARCH, SELECT ALL & BULK DELETE TOOLBAR */}
          <div className="sl-toolbar">
            <div className="sl-search-box">
              <span className="sl-search-icon">⌕</span>
              <input
                placeholder="Search scholar name, email, contact (11-digit), or Batch..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  className="sl-clear-search"
                  onClick={() => setSearch("")}
                >
                  ✕
                </button>
              )}
            </div>

            <div className="sl-toolbar-actions">
              <label className="sl-select-all">
                <input
                  type="checkbox"
                  checked={
                    visible.length > 0 &&
                    visible.every((r) => selected.includes(r.id))
                  }
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [
                            ...new Set([
                              ...selected,
                              ...visible.map((r) => r.id)
                            ])
                          ]
                        : selected.filter(
                            (id) => !visible.some((r) => r.id === id)
                          )
                    )
                  }
                />
                <span>Select all shown</span>
              </label>

              {selected.length > 0 && (
                <button
                  type="button"
                  className="sl-btn-bulk-delete"
                  onClick={openBulkDeleteDialog}
                >
                  Delete ({selected.length})
                </button>
              )}
            </div>
          </div>

          {/* RESPONSIVE TABLE / MOBILE CARDS */}
          <div className="sl-table-card">
            <div className="sl-table-scroll">
              <table className="sl-table">
                <thead>
                  <tr>
                    <th style={{ width: "44px" }}>Select</th>
                    <th>Scholar</th>
                    <th>Contact & Email</th>
                    <th>Scholarship</th>
                    <th>Batch</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {visible.map((r) => {
                    const isOthers =
                      (r.student?.scholarshipType || "").toUpperCase() ===
                      "OTHERS";
                    const batchFormatted = isOthers
                      ? "Direct (No Batch)"
                      : formatBatchLabel(r.student?.batch) || "—";
                    const contactFormatted = formatContactNumber(
                      r.personal?.contactNumber
                    );

                    return (
                      <tr key={r.id}>
                        <td data-label="Select">
                          <input
                            type="checkbox"
                            checked={selected.includes(r.id)}
                            onChange={(e) =>
                              setSelected((v) =>
                                e.target.checked
                                  ? [...v, r.id]
                                  : v.filter((x) => x !== r.id)
                              )
                            }
                          />
                        </td>

                        <td data-label="Scholar">
                          <button
                            type="button"
                            onClick={() => setViewingScholar(r)}
                            className="sl-scholar-link"
                            title="Tap to view full scholar profile"
                          >
                            {getFullName(r.personal)}
                            {r.personal?.extensionName
                              ? ` ${r.personal.extensionName}`
                              : ""}
                          </button>
                        </td>

                        <td data-label="Contact & Email">
                          <div className="sl-contact-cell">
                            <span className="sl-contact-num">
                              {contactFormatted}
                            </span>
                            <span className="sl-contact-mail">
                              {r.email || r.personal?.email || "—"}
                            </span>
                          </div>
                        </td>

                        <td data-label="Scholarship">
                          <span className="sl-type-tag">
                            {r.student?.scholarshipType || "—"}
                            {isOthers && r.student?.scholarshipTypeOther
                              ? ` (${r.student.scholarshipTypeOther})`
                              : ""}
                          </span>
                        </td>

                        <td data-label="Batch">
                          <span className="sl-batch-tag">{batchFormatted}</span>
                        </td>

                        <td data-label="Status">
                          <span
                            className={`sl-status-pill ${
                              r.status === "ACCEPTED"
                                ? "accepted"
                                : r.status === "FOR REVISION"
                                ? "revision"
                                : "pending"
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>

                        <td data-label="Actions">
                          <div className="sl-action-group">
                            <button
                              type="button"
                              onClick={() => setViewingScholar(r)}
                              className="sl-act-btn view"
                            >
                              View
                            </button>

                            {r.status !== "ACCEPTED" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => review(r, "ACCEPTED")}
                                  className="sl-act-btn accept"
                                >
                                  Accept
                                </button>

                                <button
                                  type="button"
                                  onClick={() => openRevisionDialog(r)}
                                  className="sl-act-btn revise"
                                >
                                  Revision
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              className="sl-act-btn delete"
                              onClick={() => openDeleteDialog(r)}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {visible.length === 0 && (
              <div className="sl-empty-state">
                <div className="sl-empty-icon">📂</div>
                <p>No scholar applications found in this section.</p>
              </div>
            )}
          </div>

          <p className="sl-footer-count">
            Showing <strong>{visible.length}</strong> record(s) ·{" "}
            <strong>{selected.length}</strong> selected
          </p>
        </section>
      </div>

      {/* =====================================================================
          CRUD MODAL: MANAGE SCHOLARSHIP TYPES & BATCHES
         ===================================================================== */}
      {manageModalOpen && (
        <div
          className="sl-modal-backdrop"
          onClick={() => setManageModalOpen(false)}
        >
          <div
            className="sl-crud-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sl-dialog-header">
              <div>
                <span className="sl-dialog-eyebrow">ADMIN AUTHORITY</span>
                <h2 className="sl-dialog-title">
                  Manage Scholarship Types & Batches
                </h2>
              </div>
              <button
                type="button"
                className="sl-dialog-close"
                onClick={() => setManageModalOpen(false)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="sl-crud-body">
              <p className="sl-crud-hint">
                Any scholarship type or batch created, edited, or deleted here will automatically sync with the scholar <strong>Register</strong> and <strong>Revise</strong> forms. Scholars selecting <strong>OTHERS</strong> save directly into the OTHERS folder without selecting a batch.
              </p>

              {crudFeedback.text && (
                <div
                  className={`sl-crud-alert ${
                    crudFeedback.type === "error" ? "error" : "success"
                  }`}
                >
                  {crudFeedback.text}
                </div>
              )}

              {/* CREATE NEW SCHOLARSHIP TYPE FORM */}
              <form onSubmit={handleCreateType} className="sl-crud-create-box">
                <div className="sl-crud-create-title">
                  Create New Scholarship Type
                </div>

                <div className="sl-crud-create-row">
                  <input
                    type="text"
                    className="sl-crud-input"
                    placeholder="e.g. CHED MERIT, TULONG DUNONG, DOST..."
                    value={newTypeName}
                    disabled={crudBusy}
                    onChange={(e) => setNewTypeName(e.target.value)}
                  />

                  <label className="sl-crud-check">
                    <input
                      type="checkbox"
                      checked={newTypeRequiresBatch}
                      disabled={crudBusy}
                      onChange={(e) =>
                        setNewTypeRequiresBatch(e.target.checked)
                      }
                    />
                    <span>Requires Batch Folder</span>
                  </label>

                  <button
                    type="submit"
                    className="sl-btn sl-btn-maroon"
                    disabled={crudBusy}
                  >
                    + Add Type
                  </button>
                </div>
              </form>

              {/* LIST OF EXISTING SCHOLARSHIP TYPES & THEIR BATCHES */}
              <div className="sl-crud-list">
                {types.map((t) => {
                  const typeUpper = (t.name || "").toUpperCase();
                  const isOthers = typeUpper === "OTHERS";
                  const usesBatch = typeUsesBatches(t);
                  const isEditingThisType = editingTypeId === t.id;

                  return (
                    <div key={t.id} className="sl-crud-type-card">
                      <div className="sl-crud-type-head">
                        {isEditingThisType ? (
                          <div className="sl-crud-inline-edit">
                            <input
                              type="text"
                              className="sl-crud-input sm"
                              value={editingTypeName}
                              disabled={crudBusy}
                              onChange={(e) =>
                                setEditingTypeName(e.target.value)
                              }
                            />
                            <button
                              type="button"
                              className="sl-act-btn accept"
                              disabled={crudBusy}
                              onClick={() => handleSaveEditType(t)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="sl-act-btn view"
                              disabled={crudBusy}
                              onClick={() => {
                                setEditingTypeId(null);
                                setEditingTypeName("");
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="sl-crud-type-title-wrap">
                            <span className="sl-crud-type-name">
                              {typeUpper}
                            </span>
                            {isOthers ? (
                              <span className="sl-crud-tag fixed">
                                Direct Save (No Batch Required)
                              </span>
                            ) : usesBatch ? (
                              <span className="sl-crud-tag batch">
                                Batch Folders Enabled ({(t.batches || []).length})
                              </span>
                            ) : (
                              <span className="sl-crud-tag direct">
                                Direct Save (No Batch)
                              </span>
                            )}
                          </div>
                        )}

                        {!isOthers && !isEditingThisType && (
                          <div className="sl-crud-type-actions">
                            <button
                              type="button"
                              className="sl-act-btn view"
                              disabled={crudBusy}
                              onClick={() => handleToggleRequiresBatch(t)}
                              title="Toggle whether scholars must select a batch"
                            >
                              {usesBatch ? "Disable Batch" : "Enable Batch"}
                            </button>
                            <button
                              type="button"
                              className="sl-act-btn revise"
                              disabled={crudBusy}
                              onClick={() => {
                                setEditingTypeId(t.id);
                                setEditingTypeName(typeUpper);
                              }}
                            >
                              Rename
                            </button>
                            <button
                              type="button"
                              className="sl-act-btn delete"
                              disabled={crudBusy}
                              onClick={() => handleDeleteType(t)}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </div>

                      {/* BATCH MANAGEMENT SECTION */}
                      {isOthers ? (
                        <div className="sl-crud-direct-note">
                          All accepted scholars under <strong>OTHERS</strong> are saved directly inside the <strong>OTHERS</strong> folder without needing a batch folder.
                        </div>
                      ) : !usesBatch ? (
                        <div className="sl-crud-direct-note">
                          Batch selection is disabled for <strong>{typeUpper}</strong>. Records are saved directly inside this folder.
                        </div>
                      ) : (
                        <div className="sl-crud-batches-area">
                          <div className="sl-crud-batch-chips">
                            {(t.batches || []).length === 0 && (
                              <span className="sl-crud-no-batch">
                                No batches yet. Add a batch below.
                              </span>
                            )}

                            {(t.batches || []).map((b) => {
                              const formatted = formatBatchLabel(b);
                              const isEditingThisBatch =
                                editingBatch.typeId === t.id &&
                                formatBatchLabel(editingBatch.oldBatch) ===
                                  formatted;

                              return (
                                <div
                                  key={formatted}
                                  className="sl-crud-batch-item"
                                >
                                  {isEditingThisBatch ? (
                                    <>
                                      <input
                                        type="text"
                                        className="sl-crud-batch-edit-input"
                                        value={editingBatch.value}
                                        disabled={crudBusy}
                                        onChange={(e) =>
                                          setEditingBatch((prev) => ({
                                            ...prev,
                                            value: e.target.value
                                          }))
                                        }
                                      />
                                      <button
                                        type="button"
                                        className="sl-mini-btn save"
                                        disabled={crudBusy}
                                        onClick={() => handleSaveEditBatch(t)}
                                        title="Save batch name"
                                      >
                                        ✓
                                      </button>
                                      <button
                                        type="button"
                                        className="sl-mini-btn cancel"
                                        disabled={crudBusy}
                                        onClick={() =>
                                          setEditingBatch({
                                            typeId: null,
                                            oldBatch: "",
                                            value: ""
                                          })
                                        }
                                        title="Cancel"
                                      >
                                        ✕
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <span className="sl-crud-batch-label">
                                        {formatted}
                                      </span>
                                      <button
                                        type="button"
                                        className="sl-mini-btn edit"
                                        disabled={crudBusy}
                                        onClick={() =>
                                          setEditingBatch({
                                            typeId: t.id,
                                            oldBatch: formatted,
                                            value: formatted
                                          })
                                        }
                                        title="Rename batch"
                                      >
                                        ✎
                                      </button>
                                      <button
                                        type="button"
                                        className="sl-mini-btn del"
                                        disabled={crudBusy}
                                        onClick={() =>
                                          handleDeleteBatch(t, formatted)
                                        }
                                        title="Delete batch"
                                      >
                                        ✕
                                      </button>
                                    </>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          <div className="sl-crud-add-batch-row">
                            <input
                              type="text"
                              className="sl-crud-input sm"
                              placeholder={`Add batch to ${typeUpper} (e.g. 1.1 or Batch 3)...`}
                              value={newBatchInputs[t.id] || ""}
                              disabled={crudBusy}
                              onChange={(e) =>
                                setNewBatchInputs((prev) => ({
                                  ...prev,
                                  [t.id]: e.target.value
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleAddBatch(t);
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="sl-btn sl-btn-maroon-outline sm"
                              disabled={crudBusy}
                              onClick={() => handleAddBatch(t)}
                            >
                              + Add Batch
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="sl-dialog-footer">
                <button
                  type="button"
                  className="sl-btn sl-btn-maroon"
                  onClick={() => setManageModalOpen(false)}
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOM REVISION DIALOG MODAL */}
      {revisionModal.open && revisionModal.scholar && (
        <div
          className="sl-modal-backdrop"
          onClick={() =>
            !revisionModal.submitting &&
            setRevisionModal({
              open: false,
              scholar: null,
              text: "",
              error: "",
              submitting: false
            })
          }
        >
          <div
            className="sl-dialog-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sl-dialog-header">
              <div>
                <span className="sl-dialog-eyebrow">APPLICATION REVIEW</span>
                <h2 className="sl-dialog-title">Request Application Revision</h2>
              </div>
              <button
                type="button"
                className="sl-dialog-close"
                disabled={revisionModal.submitting}
                onClick={() =>
                  setRevisionModal({
                    open: false,
                    scholar: null,
                    text: "",
                    error: "",
                    submitting: false
                  })
                }
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleConfirmRevision} className="sl-dialog-body">
              <div className="sl-dialog-scholar-pill">
                <span className="sl-dialog-scholar-label">Scholar:</span>
                <strong>
                  {getFullName(revisionModal.scholar.personal)}
                  {revisionModal.scholar.personal?.extensionName
                    ? ` ${revisionModal.scholar.personal.extensionName}`
                    : ""}
                </strong>
              </div>

              <label className="sl-dialog-label" htmlFor="revisionNoteInput">
                Enter the correction note for this scholar:
              </label>

              <textarea
                id="revisionNoteInput"
                className="sl-dialog-textarea"
                rows={4}
                placeholder="Specify the details or fields that the scholar needs to correct..."
                value={revisionModal.text}
                autoFocus
                disabled={revisionModal.submitting}
                onChange={(e) =>
                  setRevisionModal((prev) => ({
                    ...prev,
                    text: e.target.value,
                    error: ""
                  }))
                }
              />

              {revisionModal.error && (
                <div className="sl-dialog-error">{revisionModal.error}</div>
              )}

              <div className="sl-dialog-footer">
                <button
                  type="button"
                  className="sl-btn sl-btn-neutral"
                  disabled={revisionModal.submitting}
                  onClick={() =>
                    setRevisionModal({
                      open: false,
                      scholar: null,
                      text: "",
                      error: "",
                      submitting: false
                    })
                  }
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="sl-btn sl-btn-maroon"
                  disabled={revisionModal.submitting}
                >
                  {revisionModal.submitting ? "Sending..." : "Send Revision Note"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CUSTOM DELETE CONFIRMATION MODAL (SINGLE & BULK) */}
      {deleteModal.open && (
        <div
          className="sl-modal-backdrop"
          onClick={() =>
            !deleteModal.submitting &&
            setDeleteModal({
              open: false,
              mode: "single",
              scholar: null,
              submitting: false
            })
          }
        >
          <div
            className="sl-dialog-card sl-dialog-danger"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sl-dialog-header danger">
              <div>
                <span className="sl-dialog-eyebrow">PERMANENT ACTION</span>
                <h2 className="sl-dialog-title">
                  {deleteModal.mode === "bulk"
                    ? `Delete ${selected.length} Scholar Record(s)?`
                    : "Delete Scholar Record?"}
                </h2>
              </div>
              <button
                type="button"
                className="sl-dialog-close"
                disabled={deleteModal.submitting}
                onClick={() =>
                  setDeleteModal({
                    open: false,
                    mode: "single",
                    scholar: null,
                    submitting: false
                  })
                }
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="sl-dialog-body">
              <div className="sl-danger-notice">
                <span className="sl-danger-icon">!</span>
                <div>
                  {deleteModal.mode === "bulk" ? (
                    <p className="sl-danger-text">
                      You are about to permanently delete{" "}
                      <strong>{selected.length} selected scholar record(s)</strong>.
                      This action cannot be undone.
                    </p>
                  ) : (
                    <p className="sl-danger-text">
                      Permanently delete the scholar record of{" "}
                      <strong>
                        {getFullName(deleteModal.scholar?.personal)}
                        {deleteModal.scholar?.personal?.extensionName
                          ? ` ${deleteModal.scholar.personal.extensionName}`
                          : ""}
                      </strong>
                      ? This action cannot be undone.
                    </p>
                  )}
                </div>
              </div>

              <div className="sl-dialog-footer">
                <button
                  type="button"
                  className="sl-btn sl-btn-neutral"
                  disabled={deleteModal.submitting}
                  onClick={() =>
                    setDeleteModal({
                      open: false,
                      mode: "single",
                      scholar: null,
                      submitting: false
                    })
                  }
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="sl-btn sl-btn-danger"
                  disabled={deleteModal.submitting}
                  onClick={handleConfirmDelete}
                >
                  {deleteModal.submitting
                    ? "Deleting..."
                    : deleteModal.mode === "bulk"
                    ? `Yes, Delete (${selected.length})`
                    : "Yes, Delete Record"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SCHOLAR'S PERSONAL DATA MODAL (OFFICIAL SORSU FORM ORDER) */}
      {viewingScholar && activeFormData && (
        <div
          className="sl-modal-backdrop"
          onClick={() => setViewingScholar(null)}
        >
          <div
            className="sl-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            {/* MODAL TOP BAR */}
            <div className="sl-modal-header">
              <div>
                <div className="sl-modal-meta">
                  <span className="sl-gold-pill">
                    {viewingScholar.student?.scholarshipType || "SCHOLAR"}
                  </span>
                  {(viewingScholar.student?.scholarshipType || "").toUpperCase() !==
                    "OTHERS" && (
                    <>
                      <span>·</span>
                      <span>
                        {formatBatchLabel(viewingScholar.student?.batch) || "N/A"}
                      </span>
                    </>
                  )}
                  <span>·</span>
                  <span className="sl-status-text">
                    {viewingScholar.status}
                  </span>
                </div>

                <h2 className="sl-modal-name">
                  {getFullName(viewingScholar.personal)}{" "}
                  {viewingScholar.personal?.extensionName || ""}
                </h2>

                <div className="sl-modal-email">
                  {viewingScholar.email ||
                    viewingScholar.personal?.email ||
                    "No email provided"}
                </div>
              </div>

              <div className="sl-modal-actions">
                <button
                  type="button"
                  className="sl-btn sl-btn-maroon-outline"
                  onClick={() => pdf(viewingScholar)}
                >
                  Download PDF
                </button>
                <button
                  type="button"
                  className="sl-btn sl-btn-maroon"
                  onClick={() => setViewingScholar(null)}
                >
                  Close
                </button>
              </div>
            </div>

            {/* MODAL BODY: OFFICIAL FORM SEQUENCE */}
            <div className="sl-modal-body">
              {viewingScholar.revisionNote && (
                <div className="sl-revision-banner">
                  <strong>Revision Note:</strong>{" "}
                  {viewingScholar.revisionNote}
                </div>
              )}

              {/* OFFICIAL SORSU FORM HEADER */}
              <div className="sl-form-sheet-header">
                <div className="sl-form-rep">Republic of the Philippines</div>
                <div className="sl-form-univ">SORSOGON STATE UNIVERSITY</div>
                <div className="sl-form-office">
                  Office of the Student Development and Services
                </div>
                <div className="sl-form-unit">
                  SCHOLARSHIP AND FINANCIAL ASSISTANCE SERVICES UNIT — Bulan Campus
                </div>
                <div className="sl-form-contact">
                  Zone-8, Bulan, Sorsogon | Tel. No.: (056) 311-98-00 | Email Address: scholarship_bc@sorsu.edu.ph
                </div>
                <div className="sl-form-doc-title">
                  SCHOLAR&apos;S PERSONAL DATA <span className="sl-bp-tag">BAGONG PILIPINAS</span>
                </div>
              </div>

              {/* SECTION I, II, III IN EXACT ORDER */}
              {[
                {
                  title: "I. PERSONAL INFORMATION",
                  items: activeFormData.personal
                },
                {
                  title: "II. FAMILY INFORMATION",
                  items: activeFormData.family
                },
                {
                  title: "III. STUDENT INFORMATION",
                  items: activeFormData.student
                }
              ].map((sec) => (
                <div key={sec.title} className="sl-info-section">
                  <h3 className="sl-info-title">{sec.title}</h3>

                  <div className="sl-form-rows">
                    {sec.items.map((item) => (
                      <div key={item.num + item.label} className="sl-field-box">
                        <div className="sl-field-label">
                          <span className="sl-field-num">{item.num}</span>{" "}
                          {item.label}
                        </div>

                        {item.options ? (
                          <div className="sl-checkbox-line">
                            {item.options.map((opt) => (
                              <span
                                key={opt.label}
                                className={`sl-check-item ${
                                  opt.checked ? "checked" : ""
                                }`}
                              >
                                <span className="sl-check-box">
                                  {opt.checked ? "✓" : ""}
                                </span>
                                <span>{opt.label}</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div className="sl-field-value">
                            {item.value || "—"}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {/* CERTIFICATION & SIGNATURE FOOTER */}
              <div className="sl-cert-box">
                <p className="sl-cert-text">
                  I hereby certify as to the correctness of the information provided.
                </p>

                <div className="sl-sig-grid">
                  <div className="sl-sig-col">
                    <div className="sl-sig-val">{activeFormData.printedName}</div>
                    <div className="sl-sig-line">
                      Signature Over Printed Name of Scholar
                    </div>
                  </div>

                  <div className="sl-sig-col">
                    <div className="sl-sig-val">
                      {activeFormData.submittedDate}
                    </div>
                    <div className="sl-sig-line">Date</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}