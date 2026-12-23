export default function sitemap() {
  return ["", "/real-estate-sales-acceleration", "/real-estate-lead-automation", "/contact", "/privacy-policy", "/data-deletion", "/terms"]
    .map(path => ({ url: "https://www.salessetu.in" + path }));
}
