"use client";

import { indianMobile } from "@/lib/engagement/phone";
import { useEffect, useState } from "react";
import type { FormEventHandler } from "react";

export default function DemoForm() {
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");
  const [utm, setUtm] = useState({
    source: "website",
    medium: "organic",
    campaign: "direct",
    term: "",
    content: "",
    landingPageUrl: "",
    referrerUrl: "",
  });

  // Capture UTM parameters
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);

    setUtm({
      source: params.get("utm_source")?.trim().toLowerCase() || "website",
      medium: params.get("utm_medium")?.trim().toLowerCase() || "organic",
      campaign: params.get("utm_campaign")?.trim() || "direct",
      term: params.get("utm_term")?.trim() || "",
      content: params.get("utm_content")?.trim() || "",
      landingPageUrl: window.location.href,
      referrerUrl: document.referrer || "",
    });
  }, []);

  const handleSubmit: FormEventHandler<HTMLFormElement> = async (e) => {
    e.preventDefault();

    const formElement = e.currentTarget;
    const formData = new FormData(formElement);
    const phone = indianMobile(formData.get("phone"));
    if (!phone) {
      setError("Enter a 10-digit Indian mobile number. You can include +91.");
      formElement.querySelector<HTMLInputElement>('[name="phone"]')?.focus();
      return;
    }
    setLoading(true);
    setError("");
    setSuccess(false);

    try {
      const payload = {
        name: formData.get("name"),
        phone,
        project: formData.get("project"),
        location: formData.get("location"),
        source: utm.source,
        medium: utm.medium,
        campaign: utm.campaign,
        utm_source: utm.source,
        utm_medium: utm.medium,
        utm_campaign: utm.campaign,
        utm_term: utm.term || null,
        utm_content: utm.content || null,
        landing_page_url: utm.landingPageUrl,
        referrer_url: utm.referrerUrl || null,
        consent: formData.get("consent") === "on",
      };

      const response = await fetch("/api/lead-capture", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok || (await response.json()).ok !== true) {
        throw new Error("Demo enquiry could not be delivered");
      }

      setSuccess(true);
      formElement.reset();
    } catch {
      setError("We couldn’t confirm your request. Your details are still here. Please retry or contact Sales.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-[#1a1a1a] p-5 sm:p-8 rounded-2xl space-y-5 shadow-xl"
    >
      {([
        ["name", "Full name", "Your name", "name"],
        ["phone", "Mobile number", "+91 or 10 digits", "tel"],
        ["project", "Company or project", "Your business name", "organization"],
        ["location", "City or service area", "e.g. Noida", "address-level2"],
      ] as const).map(([name, label, placeholder, autoComplete]) => (
        <label key={name} className="block text-sm font-medium text-slate-200">{label}
          <input type={name === "phone" ? "tel" : "text"} name={name} autoComplete={autoComplete}
            placeholder={placeholder} required maxLength={name === "phone" ? 20 : 120}
            className="mt-2 w-full rounded-xl border border-slate-600 bg-slate-950 p-3 text-base text-white focus:outline-cyan-300" />
        </label>
      ))}
      <label className="flex items-start gap-3 text-sm leading-6 text-gray-300">
        <input
          type="checkbox"
          name="consent"
          required
          className="mt-1 h-4 w-4 rounded border-gray-600 accent-cyan-500"
        />
        <span>
          I agree to a call from the SalesSetu team about my demo request. See the{" "}
          <a className="text-cyan-400 underline" href="/privacy-policy">
            Privacy Policy
          </a>
          .
        </span>
      </label>

      <button
        type="submit"
        disabled={loading}
        className="w-full bg-cyan-500 hover:bg-cyan-600 transition text-black font-semibold py-4 rounded-xl"
      >
        {loading ? "Submitting..." : "Request demo"}
      </button>

      {success && (
        <p role="status" className="text-green-400 text-center">
          Request received. Our team will confirm a time with you.
        </p>
      )}

      {error && (
        <p role="alert" className="text-red-400 text-center">
          {error}
        </p>
      )}
    </form>
  );
}
