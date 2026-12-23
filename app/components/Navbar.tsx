"use client";

import Link from "next/link";

export default function Navbar() {
  return (
    <header className="fixed top-0 left-0 w-full z-50 bg-[#0A0A0A]/80 backdrop-blur-md border-b border-gray-800">
      <div className="max-w-6xl mx-auto px-3 py-4 sm:px-6 flex justify-between items-center">

        {/* Logo */}
        <Link href="/" className="text-white text-xl font-semibold">
          Sales<span className="text-cyan-400">Setu</span>
        </Link>

        {/* Nav Links */}
        <nav className="hidden md:flex gap-8 text-sm text-gray-400">
          <Link href="/#how-it-works" className="hover:text-white transition">
            How It Works
          </Link>

          <Link href="/#plans" className="hover:text-white transition">
            Pricing
          </Link>

          <Link href="/contact" className="hover:text-white transition">
            Contact
          </Link>
        </nav>

        <div className="flex items-center gap-4">
        <Link href="/login" className="text-sm font-medium text-white hover:text-cyan-300">Sign in</Link>
        <Link
          href="/#demo"
          className="bg-cyan-500 hover:bg-cyan-600 text-black font-medium px-3 py-2 rounded-lg transition shadow-lg shadow-cyan-500/20 text-sm"
        >
          Request demo
        </Link>
        </div>
      </div>
    </header>
  );
}