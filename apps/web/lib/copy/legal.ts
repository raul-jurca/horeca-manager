import type { LegalConfig, ProcessorRole } from "@/lib/legal/config";

/**
 * The texts of `/privacy` and `/terms` and the line under the booking and queue buttons (spec 007 AC 22-25). One
 * place, so phase 14 can translate them. The operator, the contact and the named processors come from
 * `lib/legal/config.ts`; without them the pages say "the platform operator" and describe providers by role.
 *
 * The one promise about retention is `ERASE_PROMISE`: every guest-facing text uses it (the email, the form line and
 * `/privacy`). A booking or entry is erased 23 to 24 hours after its end (AC 2), so "within 24 hours" is true.
 */
export const LEGAL_LAST_UPDATED = "26 December 2026";
export const ERASE_PROMISE = "within 24 hours after your visit";
/** The same promise for a sentence that already says "this visit". */
export const ERASE_PROMISE_SHORT = "within 24 hours after it";

export type LegalSection = {
  id: string;
  heading: string;
  /** Plain paragraphs. */
  paragraphs?: readonly string[];
  /** A list after the paragraphs. */
  items?: readonly string[];
};
export type LegalDocument = {
  title: string;
  intro: string;
  sections: readonly LegalSection[];
};

export const legalCopy = {
  lastUpdated: (date: string) => `Last updated: ${date}`,
  back: "Back to the platform",
  navLabel: "Legal",
  onThisPage: "On this page",
  privacyLink: "Privacy",
  termsLink: "Terms",
  /** The line under the submit button of the booking and the queue join forms (AC 24). */
  formLine: `We use your details only for this visit and erase them ${ERASE_PROMISE_SHORT}.`,
  operatorFallback: "the platform operator",
  metadata: {
    privacyTitle: "Privacy",
    privacyDescription:
      "What the platform and the restaurants do with your details, how long they keep them, and your rights.",
    termsTitle: "Terms",
    termsDescription: "The terms of using the restaurant platform, as a guest or as a restaurant.",
  },
} as const;

const ROLE_FALLBACK: Record<ProcessorRole, string> = {
  hosting: "our hosting provider",
  database: "our database provider",
  email: "our email provider",
};

function operatorOf(cfg: LegalConfig): string {
  return cfg.operator ?? legalCopy.operatorFallback;
}

function contactLine(cfg: LegalConfig): string[] {
  return cfg.contactEmail ? [`Privacy contact: ${cfg.contactEmail}`] : [];
}

export function privacyDocument(cfg: LegalConfig): LegalDocument {
  const operator = operatorOf(cfg);
  const named = (role: ProcessorRole) => cfg.processors[role] ?? ROLE_FALLBACK[role];
  return {
    title: "Privacy",
    intro: `This page says what happens to your details when you book a table, join a queue or work in a restaurant on this platform. It is written to be read, not to hide anything.`,
    sections: [
      {
        id: "who",
        heading: "Who is responsible",
        paragraphs: [
          "The restaurant you book with or queue at decides what is done with its guests' details: it is the controller. The platform runs the software for the restaurant and handles the details on its behalf: it is the processor.",
          `For the accounts of restaurant staff, the platform is the controller. The platform is run by ${operator}.`,
        ],
      },
      {
        id: "collected",
        heading: "What is collected",
        items: [
          "When you book: your name, your phone number, an optional email address, an optional note, the party size and the time.",
          "When you join the queue: your name, an optional phone number and the party size. If you turn on notifications, your browser's push subscription.",
          "Requests from the table code store only the table, the time and what was asked.",
          "For restaurant staff: email address, display name, and the activity on orders and tables.",
        ],
      },
      {
        id: "why",
        heading: "Why",
        paragraphs: [
          "To confirm your visit, to contact you about it, and to run the restaurant. The basis is the visit itself. We do not ask for your consent with a checkbox, and we do not use your details for marketing.",
        ],
      },
      {
        id: "processors",
        heading: "Who processes it",
        paragraphs: [
          "The platform uses these providers to run the service. They handle your details only to provide their service.",
        ],
        items: [
          `Hosting: ${named("hosting")}.`,
          `Database: ${named("database")}.`,
          `Email: ${named("email")}, only for the booking messages you ask for.`,
        ],
      },
      {
        id: "retention",
        heading: "How long it is kept",
        items: [
          `Guest contact details are erased automatically ${ERASE_PROMISE}, or after the booking is cancelled, declined or a no-show. Only your initials remain, with the time and the party size, for the restaurant's statistics.`,
          "Requests from a table code (a call, a bill or small items) carry no personal data and are deleted 30 days after they are closed.",
          "Staff activity on orders and tables is kept for 12 months.",
          "To limit abuse, the platform keeps a one-way hash of the IP address or email address used on a form. It is pseudonymous personal data. It is deleted at most 24 hours after the window it counts in.",
          "Staff accounts are kept until they are deleted.",
          "Backups keep data until they expire.",
        ],
      },
      {
        id: "earlier",
        heading: "Earlier deletion",
        paragraphs: [
          "To have your details erased at once, ask the restaurant, by the phone number on its page. The restaurant can erase them straight away. Staff who want their data deleted ask the platform contact below.",
        ],
      },
      {
        id: "rights",
        heading: "Your rights",
        paragraphs: [
          "You can ask for access to your data, for it to be corrected, and for it to be deleted. A request about a booking or a queue place goes to the restaurant, because the restaurant is the controller.",
          "You can also complain to the data protection authority. In Romania this is the National Supervisory Authority for Personal Data Processing (ANSPDCP), www.dataprotection.ro.",
        ],
      },
      {
        id: "cookies",
        heading: "Cookies and similar storage",
        paragraphs: [
          "Only strictly necessary cookies are used: the sign-in session, and the token that unlocks the restaurant's admin area. For that reason there is no cookie banner. Your theme choice is stored on your device, not in a cookie.",
          "A queue notification subscription is erased together with your queue place.",
        ],
      },
      {
        id: "contact",
        heading: "Who to contact",
        paragraphs: [`The platform is run by ${operator}.`, ...contactLine(cfg)],
      },
    ],
  };
}

export function termsDocument(cfg: LegalConfig): LegalDocument {
  const operator = operatorOf(cfg);
  return {
    title: "Terms",
    intro: "These terms apply when you use this platform as a guest or as a restaurant.",
    sections: [
      {
        id: "service",
        heading: "What the platform does",
        paragraphs: [
          "For a restaurant, the platform provides a public page, a QR menu, a point of sale, a kitchen display, online reservations and a queue. For a guest, it lets you see the menu, book a table and follow your place in the queue.",
        ],
      },
      {
        id: "agreement",
        heading: "Bookings and queue places",
        paragraphs: [
          "A booking or a place in the queue is an agreement between you and the restaurant, not with the platform. The restaurant decides whether to confirm a request, and may cancel or decline it. Please cancel from your link if your plans change.",
        ],
      },
      {
        id: "use",
        heading: "Acceptable use",
        paragraphs: [
          "Do not book or join the queue by script or bot, do not scrape the platform, and do not enter details that are not yours. Limits on how often a form can be used apply, and a form may ask you to wait.",
        ],
      },
      {
        id: "demo",
        heading: "The demo restaurant",
        paragraphs: [
          "The demo restaurant is fictional. Anything entered in it is reset every night, and no message is sent to anyone.",
        ],
      },
      {
        id: "asis",
        heading: "As is, and no payments",
        paragraphs: [
          "The service is provided as is, without a promise that it is always available. The platform does not take payments or issue fiscal receipts.",
        ],
      },
      {
        id: "privacy",
        heading: "Your details",
        paragraphs: ["How your details are handled is in the privacy page."],
      },
      {
        id: "contact",
        heading: "Who to contact",
        paragraphs: [`The platform is run by ${operator}.`, ...contactLine(cfg)],
      },
    ],
  };
}
