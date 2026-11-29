
export const INITIAL_TYPES = [
  {
    id: "TES",
    name: "TES",
    batches: ["1", "1.1", "1.2", "2.1", "2.2"],
  },
  {
    id: "TDP",
    name: "TDP",
    batches: ["1", "1.1", "1.2", "2.1", "2.2"],
  },
  {
    id: "OTHERS",
    name: "OTHERS",
    batches: ["1", "1.1", "1.2", "2.1", "2.2"],
  },
];

export const EMPTY_PROFILE = {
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
    pwd: "",
  },

  family: {
    fatherFullName: "",
    motherFullMaidenName: "",
    familyClassifications: [],
    dswdHouseholdNumber: "",
    yearlyPerCapitaIncome: "",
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
    batch: "",
  },
};

// Supports both new and existing Firebase records.
export function getPersonalFullName(personal = {}) {
  return (
    personal.fullName?.trim() ||
    [
      personal.firstName,
      personal.middleName,
      personal.lastName,
    ]
      .filter(Boolean)
      .join(" ")
  );
}

export function getFatherFullName(family = {}) {
  return (
    family.fatherFullName?.trim() ||
    [
      family.fatherFirstName,
      family.fatherMiddleName,
      family.fatherLastName,
    ]
      .filter(Boolean)
      .join(" ")
  );
}

export function getMotherFullMaidenName(family = {}) {
  return (
    family.motherFullMaidenName?.trim() ||
    [
      family.motherFirstName,
      family.motherMiddleName,
      family.motherLastName,
    ]
      .filter(Boolean)
      .join(" ")
  );
}
