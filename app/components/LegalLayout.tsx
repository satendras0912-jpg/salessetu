import Link from "next/link";
export default function LegalLayout({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-screen bg-[#09121f] text-slate-100 px-5 py-10 sm:py-16">
      <div className="max-w-3xl mx-auto">
        <header className="flex items-center justify-between gap-3 border-b border-slate-700 pb-6">
          <Link href="/" className="text-xl font-semibold">
            Sales<span className="text-cyan-300">Setu</span>
          </Link>
          <Link
            href="/contact"
            className="text-sm text-cyan-300 hover:underline"
          >
            Contact support
          </Link>
        </header>
        <div className="py-9">
          <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight text-white">
            {title}
          </h1>
          {title !== "Contact Us" && (
            <p className="mt-4 text-sm text-slate-400">
              Digital Avalokan Company · India · Updated 23 December 2026
            </p>
          )}
        </div>
        <article className="space-y-7 break-words text-base text-slate-200 leading-7 [&_section]:space-y-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-white [&_a]:text-cyan-300 [&_a]:underline [&_a]:underline-offset-4 [&_li]:pl-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:mb-2">
          {children}
        </article>
        <nav
          aria-label="Policies"
          className="mt-10 border-t border-slate-700 pt-6 flex flex-wrap gap-x-6 gap-y-4 text-sm text-cyan-300"
        >
          <Link href="/privacy-policy">Privacy Policy</Link>
          <Link href="/data-deletion">Data Deletion</Link>
          <Link href="/terms">Terms &amp; Conditions</Link>
          <Link href="/">Home</Link>
        </nav>
      </div>
    </main>
  );
}
