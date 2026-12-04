/** Format checks for Indian identifiers (format only: real verification needs the issuing source). */
export const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
export const TAN = /^[A-Z]{4}\d{5}[A-Z]$/;
export const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PF_CODE = /^[A-Z]{5}\d{10}$/;
export const ESI_CODE = /^\d{17}$/;
export const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const UAN = /^\d{12}$/;
export const ACCOUNT = /^\d{9,18}$/;

/** Uppercase and drop spaces. */
export const clean = (v: FormDataEntryValue | null | undefined) => String(v ?? "").toUpperCase().replace(/\s+/g, "");

/** "1012 3456 7890" */
export const formatUan = (u: string | null | undefined) => (u ? u.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ") : "");
