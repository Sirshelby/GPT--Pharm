import { clean, EMAIL_PATTERN, PHONE_PATTERN } from "./validate.js";

export const MIN_PASSWORD = 10;

// What each step means to the customer, in their words rather than ours
export const STATUS_LABELS = {
  received: "Received",
  reviewing: "A pharmacist is checking it",
  ready: "Ready",
  out_for_delivery: "Out for delivery",
  completed: "Done",
  cancelled: "Cancelled",
};

export function statusLabel(request) {
  if (request.review === "rejected") return "Not approved";
  if (request.status === "ready") return request.fulfilment === "delivery" ? "Packed for delivery" : "Ready to collect";
  return STATUS_LABELS[request.status] ?? request.status;
}

// Refills left on an approved prescription, or null when it doesn't apply
export function refillsLeft(request) {
  if (request.review !== "approved" || !request.refills_allowed) return null;
  return Math.max(0, request.refills_allowed + 1 - request.fills_used);
}

export function checkCredentials({ email, password }, { newAccount = false } = {}) {
  const errors = {};
  const address = email.trim();
  if (!address) errors.email = "Enter your email address.";
  else if (!EMAIL_PATTERN.test(address)) errors.email = "That email address doesn't look right. Check for typos.";
  if (!password) errors.password = "Enter your password.";
  else if (newAccount && password.length < MIN_PASSWORD)
    errors.password = `Use at least ${MIN_PASSWORD} characters. A few words strung together works well.`;
  return Object.keys(errors).length ? { errors } : { email: address, password };
}

export function checkProfile(values) {
  const fullName = clean(values.fullName);
  const phone = values.phone.trim();
  const errors = {};
  if (!fullName) errors.fullName = "Enter your name.";
  else if (fullName.length > 100) errors.fullName = "Keep your name under 100 characters.";
  if (!phone) errors.phone = "Enter a phone number so we can reach you about your medicines.";
  else if (!PHONE_PATTERN.test(phone)) errors.phone = "Enter a valid phone number.";
  if (values.dateOfBirth && (values.dateOfBirth < "1900-01-01" || values.dateOfBirth > today()))
    errors.dateOfBirth = "Check the date of birth.";
  if (Object.keys(errors).length) return { errors };
  return {
    profile: {
      full_name: fullName,
      phone,
      date_of_birth: values.dateOfBirth || null,
      marketing_consent: Boolean(values.marketingConsent),
    },
  };
}

export function checkAddress(values) {
  const label = clean(values.label) || "Home";
  const address = clean(values.address);
  const landmark = clean(values.landmark);
  const phone = values.phone.trim();
  const errors = {};
  if (label.length > 40) errors.label = "Keep the name under 40 characters.";
  if (address.length < 5) errors.address = "Enter the full address, with the street and area.";
  else if (address.length > 300) errors.address = "Keep the address under 300 characters.";
  if (landmark.length > 200) errors.landmark = "Keep this under 200 characters.";
  if (phone && !PHONE_PATTERN.test(phone)) errors.phone = "Enter a valid phone number, or leave it blank.";
  if (Object.keys(errors).length) return { errors };
  return {
    address: { label, address, landmark: landmark || null, phone: phone || null, is_default: Boolean(values.isDefault) },
  };
}

function today() {
  return new Date().toISOString().slice(0, 10);
}
