export default function robots() {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/dashboard", "/whatsapp-review", "/meta-review", "/api/", "/auth/"],
      },
    ],
    sitemap: "https://www.salessetu.in/sitemap.xml",
  };
}