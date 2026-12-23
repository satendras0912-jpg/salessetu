import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SalesSetu – Real Estate Lead Automation & AI Call Bot",
  description:
    "SalesSetu is an AI-powered real estate lead automation platform for managing property enquiries, buyer qualification, follow-ups and site visits.",
  keywords: [
    "real estate lead automation",
    "AI call bot for real estate",
    "property lead qualification",
    "real estate CRM automation",
    "real estate AI voice bot",
    "automate real estate leads",
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className="antialiased"
      >
        {children}
      </body>
    </html>
  );
}