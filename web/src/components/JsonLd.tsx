import { LINKEDIN, REPO, SITE_DESCRIPTION, SITE_NAME, SITE_URL, X_PROFILE } from "@/lib/site";

const org = `${SITE_URL}/#organization`;
const DATA = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": org, name: SITE_NAME, url: SITE_URL, logo: `${SITE_URL}/icon-512.png`, sameAs: [X_PROFILE, LINKEDIN, REPO] },
    { "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: SITE_NAME, url: SITE_URL, description: SITE_DESCRIPTION, inLanguage: "en", publisher: { "@id": org } },
  ],
};

/// Tells search engines who runs the site and which profiles are ours.
export function JsonLd() {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(DATA) }} />;
}
