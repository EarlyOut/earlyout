/// The soft colour field behind a section (sale receipt, 404, error, wallet
/// welcome): the same three blurred pools as the marketing pages, made from
/// the brand tokens so it follows the theme. `wash` is kept for callers and
/// moves the field's centre.
export function GlassBackdrop({ wash = "left" }: { wash?: "left" | "center" }) {
  return <div aria-hidden className={`a-field ${wash === "center" ? "a-field--center" : ""}`} />;
}
