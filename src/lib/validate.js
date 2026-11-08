// The same patterns the database checks, so the form and the database never
// disagree about what's acceptable.
export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const PHONE_PATTERN = /^\+?[0-9 ()-]{7,20}$/;

export const clean = (value) => (value ?? "").trim().replace(/\s+/g, " ");
