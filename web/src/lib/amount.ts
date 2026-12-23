// Turns what a person typed or pasted into a plain decimal string. Pure,
// relative imports only.

const DOTS_ONLY = /^\d*\.?\d*$/;
const GROUPED = (mark: "," | ".") => new RegExp(`^\\d{1,3}(\\${mark}\\d{3})+$`);

/// Many phone keypads offer a comma instead of a dot, so one comma is a decimal
/// mark ("0,50" is a half). With both marks the last one is the decimal ("1,000.5",
/// "1.000,5"). A pasted "1,000" could be one or a thousand: it comes back as it
/// is, and parseUnitsSafe turns it down instead of guessing.
export function cleanAmount(raw: string): string {
  const t = raw.replace(/[^\d.,]/g, "");
  if (DOTS_ONLY.test(t)) return t;
  const commas = t.split(",").length - 1;
  const dots = t.split(".").length - 1;
  if (commas > 0 && dots > 0) {
    const decimal = t.lastIndexOf(",") > t.lastIndexOf(".") ? "," : ".";
    const group = decimal === "," ? "." : ",";
    const [whole, frac, ...more] = t.split(decimal);
    return more.length === 0 && GROUPED(group).test(whole) ? `${whole.split(group).join("")}.${frac}` : t;
  }
  const mark = commas > 0 ? "," : ".";
  if (commas + dots > 1) return GROUPED(mark).test(t) ? t.split(mark).join("") : t;
  return /^[1-9]\d{0,2},\d{3}$/.test(t) ? t : t.replace(",", ".");
}
