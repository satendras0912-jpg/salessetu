export default function robots() {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/dashboard", "/api/", "/auth/"],
      },
    ],
    sitemap: "https://www.salessetu.in/sitemap.xml",
  };
}