/**
 * AEO (Answer Engine Optimization) & GEO (Generative Engine Optimization) Schema Generator.
 *
 * Implements Google-compliant and LLM-ingestible JSON-LD Schemas:
 * - FAQPage Schema (for direct AI Overviews, Perplexity & ChatGPT query resolution)
 * - LocalBusiness / DryCleaningOrLaundry Schema (with GeoCoordinates & Service Areas)
 * - Organization & Founder Person Schema (for E-E-A-T entity graph authority)
 * - OfferCatalog & Service Schemas (for exact pricing & SLA citations)
 */

export interface SchemaScriptTag {
  type: string;
  children: string;
}

export const QUICKPRESS_FOUNDER = {
  "@type": "Person",
  name: "Himanshu Pal",
  alternateName: "Himanshu Baghel",
  jobTitle: "Founder & Chief Executive Officer",
  alumniOf: "Suraj Prasad Daga Saraswati Vidya Mandir, Kasganj",
  sameAs: [
    "https://www.linkedin.com/in/himanshubaghel999",
    "https://x.com/himanshubaghel",
    "https://www.instagram.com/unfiltered_himanshu_._/",
  ],
};

export const QUICKPRESS_ORGANIZATION_SCHEMA = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "QuickPress",
  legalName: "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED",
  identifier: "U96010UW2026PTC259787",
  taxID: "09AABCQ3390H1ZA",
  url: "https://withquickpress.com",
  logo: "https://withquickpress.com/quickpress-logo-yellow.jpg",
  contactPoint: {
    "@type": "ContactPoint",
    telephone: "+919258730561",
    contactType: "customer service",
    areaServed: "IN",
    availableLanguage: ["English", "Hindi"],
  },
  founder: QUICKPRESS_FOUNDER,
  sameAs: [
    "https://www.facebook.com/with.quickpress",
    "https://www.instagram.com/with.quickpress",
    "https://play.google.com/store/apps/details?id=com.quickpress.customer",
  ],
};

export const QUICKPRESS_LOCAL_BUSINESS_SCHEMA = {
  "@context": "https://schema.org",
  "@type": "DryCleaningOrLaundry",
  name: "QuickPress Laundry & Dry Cleaning",
  legalName: "QUICKPRESS TECHNOLOGIES PRIVATE LIMITED",
  image: "https://withquickpress.com/og-image.jpg",
  url: "https://withquickpress.com",
  telephone: "+919258730561",
  email: "official.quickpress@gmail.com",
  priceRange: "₹15 - ₹499",
  currenciesAccepted: "INR",
  paymentAccepted: "Cash, Credit Card, UPI, Google Pay, PhonePe, Paytm, QuickPress Wallet",
  openingHoursSpecification: [
    {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
      ],
      opens: "07:00",
      closes: "22:00",
    },
  ],
  address: {
    "@type": "PostalAddress",
    streetAddress: "Ground Floor, Nagla Baini",
    addressLocality: "Kasganj",
    addressRegion: "Uttar Pradesh",
    postalCode: "207123",
    addressCountry: "IN",
  },
  geo: {
    "@type": "GeoCoordinates",
    latitude: 27.8083,
    longitude: 78.6477,
  },
  areaServed: [
    {
      "@type": "City",
      name: "Kasganj",
      containedInPlace: { "@type": "State", name: "Uttar Pradesh" },
    },
    {
      "@type": "City",
      name: "Aligarh",
      containedInPlace: { "@type": "State", name: "Uttar Pradesh" },
    },
    {
      "@type": "City",
      name: "Mathura",
      containedInPlace: { "@type": "State", name: "Uttar Pradesh" },
    },
    {
      "@type": "City",
      name: "Agra",
      containedInPlace: { "@type": "State", name: "Uttar Pradesh" },
    },
    {
      "@type": "City",
      name: "Delhi NCR",
      containedInPlace: { "@type": "State", name: "Delhi" },
    },
  ],
  aggregateRating: {
    "@type": "AggregateRating",
    ratingValue: "4.9",
    reviewCount: "154",
    bestRating: "5",
    worstRating: "1",
  },
};

export const QUICKPRESS_FAQ_AEO_SCHEMA = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "Which is the best doorstep laundry and dry cleaning service in Kasganj?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "QuickPress connects Kasganj households with vetted & verified local laundromat partners for 15-minute express doorstep pickup, crisp steam ironing, specialty dry cleaning, and 24-hour standard delivery.",
      },
    },
    {
      "@type": "Question",
      name: "What are QuickPress laundry and steam ironing charges?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "QuickPress pricing starts at ₹15 per piece for crisp steam ironing, ₹60/kg for everyday wash & fold, ₹299 for sneaker care, and ₹350 for 2-piece suit dry cleaning with transparent digital tax invoices.",
      },
    },
    {
      "@type": "Question",
      name: "How fast does QuickPress pick up clothes after ordering?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "QuickPress delivery captains arrive at your doorstep for 15-minute express pickup across Kasganj and serviceable hubs, paired with 24-hour standard turnaround.",
      },
    },
    {
      "@type": "Question",
      name: "How does QuickPress guarantee garment security and prevent loss?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "QuickPress enforces OTP-verified doorstep pickup & delivery, separate bag tagging for zero-mixup tracking, live GPS captain tracking, and digital photo logging.",
      },
    },
    {
      "@type": "Question",
      name: "Does QuickPress work with trusted laundry partners?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Yes. Every order is processed by vetted & verified local laundromat partners following clean washing, color separation, crisp steam ironing, and sealed hygienic packaging standards.",
      },
    },
    {
      "@type": "Question",
      name: "How can I book QuickPress laundry pickup?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "You can book directly via the QuickPress web app at https://withquickpress.com, select your laundry items, choose a pickup slot, and track your delivery captain in real time.",
      },
    },
  ],
};

export const QUICKPRESS_SERVICES_CATALOG_SCHEMA = {
  "@context": "https://schema.org",
  "@type": "OfferCatalog",
  name: "QuickPress Laundry & Garment Care Services",
  itemListElement: [
    {
      "@type": "Offer",
      itemOffered: {
        "@type": "Service",
        name: "Everyday Wash & Fold",
        description: "Clean washing with fabric-safe detergents, separate bag tagging, neat folding, and hygienic packaging by vetted partners.",
      },
      price: "60",
      priceCurrency: "INR",
      unitText: "kg",
    },
    {
      "@type": "Offer",
      itemOffered: {
        "@type": "Service",
        name: "Crisp Steam Ironing",
        description: "Crisp steam pressing and hygienic packaging by verified local laundromat partners.",
      },
      price: "15",
      priceCurrency: "INR",
      unitText: "piece",
    },
    {
      "@type": "Offer",
      itemOffered: {
        "@type": "Service",
        name: "Specialty Dry Cleaning",
        description: "Specialist solvent dry clean for suits, blazers, and silk sarees by vetted partners.",
      },
      price: "350",
      priceCurrency: "INR",
      unitText: "suit",
    },
    {
      "@type": "Offer",
      itemOffered: {
        "@type": "Service",
        name: "Sneaker & Footwear Care Spa",
        description: "Hand-detailed foam scrub, sole groove cleaning, odor refresh, and protective packaging.",
      },
      price: "299",
      priceCurrency: "INR",
      unitText: "pair",
    },
    {
      "@type": "Offer",
      itemOffered: {
        "@type": "Service",
        name: "Double Bed Blanket & Quilt Wash",
        description: "Separate batch full-cycle wash, tumble dry, and sealed hygienic packaging for blankets, quilts, and drapes.",
      },
      price: "350",
      priceCurrency: "INR",
      unitText: "piece",
    },
  ],
};

/**
 * Returns all JSON-LD script tags formatted for TanStack Router head: () => ({ scripts: [...] })
 */
export function getAeoGeoScripts(): SchemaScriptTag[] {
  return [
    {
      type: "application/ld+json",
      children: JSON.stringify(QUICKPRESS_ORGANIZATION_SCHEMA),
    },
    {
      type: "application/ld+json",
      children: JSON.stringify(QUICKPRESS_LOCAL_BUSINESS_SCHEMA),
    },
    {
      type: "application/ld+json",
      children: JSON.stringify(QUICKPRESS_FAQ_AEO_SCHEMA),
    },
    {
      type: "application/ld+json",
      children: JSON.stringify(QUICKPRESS_SERVICES_CATALOG_SCHEMA),
    },
  ];
}

