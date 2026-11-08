import { clean, EMAIL_PATTERN, PHONE_PATTERN } from "./validate.js";

export const TOPICS = [
  { value: "general", label: "A general question" },
  { value: "product", label: "A product or price" },
  { value: "delivery", label: "Delivery" },
  { value: "feedback", label: "Feedback about us" },
  { value: "other", label: "Something else" },
];

/**
 * Checks the contact form before we send anything.
 * Returns { entry } ready for submit_enquiry(), or { errors } keyed by field.
 */
export function checkEnquiry(values) {
  const fullName = clean(values.fullName);
  const email = values.email.trim();
  const phone = values.phone.trim();
  const message = values.message.trim();
  const errors = {};

  if (!fullName) errors.fullName = "Enter your name.";
  else if (fullName.length > 100) errors.fullName = "Keep your name under 100 characters.";

  if (!email) errors.email = "Enter your email address so we can reply.";
  else if (!EMAIL_PATTERN.test(email) || email.length > 255)
    errors.email = "That email address doesn't look right. Check for typos.";

  if (phone && !PHONE_PATTERN.test(phone)) errors.phone = "Enter a valid phone number, or leave it blank.";

  if (message.length < 5) errors.message = "Write a little more so we can help.";
  else if (message.length > 2000) errors.message = "Keep your message under 2,000 characters.";

  if (Object.keys(errors).length) return { errors };

  return {
    entry: {
      full_name: fullName,
      email,
      phone: phone || null,
      topic: values.topic,
      message,
      product_slug: values.productSlug || null,
    },
  };
}

export async function sendEnquiry(entry) {
  const { requireSupabase } = await import("./supabase.js");
  const { error } = await requireSupabase().rpc("submit_enquiry", entry);
  if (error) throw error;
}
