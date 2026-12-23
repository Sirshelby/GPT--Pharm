import { clean, EMAIL_PATTERN, PHONE_PATTERN } from "./validate.js";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

// File types the storage bucket accepts, and the extension we save each as.
// HEIC is what iPhones take photos in.
const FILE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "application/pdf": "pdf",
};

// Some browsers don't report a type for HEIC photos, so fall back to the name.
function fileType(file) {
  if (FILE_TYPES[file.type]) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext === "heic" || ext === "heif") return `image/${ext}`;
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  return null;
}

export function checkFile(file) {
  if (!file) return "Add a photo or PDF of your prescription.";
  if (!fileType(file)) return "Use a photo (JPG, PNG, HEIC) or a PDF.";
  if (file.size > MAX_FILE_BYTES) return "That file is over 10 MB. Try a smaller photo.";
  return null;
}

/**
 * Checks the whole form before anything is uploaded, so we don't leave a
 * stray photo in storage because of a typo in the phone number.
 * Returns { request } or { errors } keyed by field.
 */
export function checkRequest(values) {
  const errors = {};
  const fullName = clean(values.fullName);
  const phone = values.phone.trim();
  const email = values.email.trim();
  const medicines = values.medicines.trim();
  const address = values.address.trim();
  const notes = values.notes.trim();

  if (values.kind === "new") {
    const fileProblem = checkFile(values.file);
    if (fileProblem) errors.file = fileProblem;
  } else if (!medicines) {
    errors.medicines = "List the medicines you'd like refilled.";
  }
  if (medicines.length > 1000) errors.medicines = "Keep this under 1,000 characters.";

  if (!fullName) errors.fullName = "Enter your name.";
  else if (fullName.length > 100) errors.fullName = "Keep your name under 100 characters.";

  if (!phone) errors.phone = "Enter a phone number. A pharmacist will call you on it.";
  else if (!PHONE_PATTERN.test(phone)) errors.phone = "That phone number doesn't look right.";

  if (email && (!EMAIL_PATTERN.test(email) || email.length > 255))
    errors.email = "That email address doesn't look right, or leave it blank.";

  if (values.fulfilment === "delivery") {
    if (!address) errors.address = "Enter the address we should deliver to.";
    else if (address.length > 300) errors.address = "Keep the address under 300 characters.";
  }

  if (notes.length > 1000) errors.notes = "Keep your notes under 1,000 characters.";

  if (!values.consent) errors.consent = "Tick this box so we can use your details to prepare your medicines.";

  if (Object.keys(errors).length) return { errors };

  return {
    request: {
      kind: values.kind,
      full_name: fullName,
      phone,
      email: email || null,
      medicines: medicines || null,
      fulfilment: values.fulfilment,
      delivery_address: values.fulfilment === "delivery" ? address : null,
      notes: notes || null,
      consent: true,
    },
  };
}

// Uploads the prescription into the private bucket under a random name and
// returns that name. Visitors can add files there but can't read anything
// back, not even their own.
export async function uploadPrescription(file) {
  const { requireCustomerClient } = await import("./supabase.js");
  const type = fileType(file);
  const path = `incoming/${crypto.randomUUID()}.${FILE_TYPES[type]}`;

  // Re-wrap the file with the type we worked out. iPhones often hand over
  // HEIC photos with no type at all, and the bucket refuses untyped files.
  const typed = file.type === type ? file : new File([file], file.name, { type });

  const { error } = await requireCustomerClient()
    .storage.from("prescriptions")
    .upload(path, typed, { contentType: type, upsert: false });

  if (error) throw error;
  return path;
}

// Returns the reference code, e.g. "RX-7KQ3MD". Sent as the customer when
// they're logged in, so the request shows up in their account.
export async function submitRequest(request) {
  const { requireCustomerClient } = await import("./supabase.js");
  const { data, error } = await requireCustomerClient().rpc("submit_prescription_request", request);
  if (error) throw error;
  return data;
}
