// Literal black on white, not design tokens: scanners need maximum contrast
// and a light background, and a dark theme must never invert the code.
// Shared by the menu QR (server) and the queue tracking QR (browser).
export const QR_OPTIONS = {
  errorCorrectionLevel: "M",
  margin: 4, // the quiet zone the QR spec requires
  color: { dark: "#000000", light: "#ffffff" },
} as const;
