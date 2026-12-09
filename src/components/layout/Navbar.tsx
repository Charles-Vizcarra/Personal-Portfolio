"use client";

import { AnimatePresence, motion } from "motion/react";
import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { personal } from "@/data/personal";
import { SocialLinks } from "@/components/layout/SocialLinks";

const navigation = [
  { label: "Projects", href: "/#projects", id: "projects" },
  { label: "About", href: "/#about", id: "about" },
  { label: "Skills", href: "/#skills", id: "skills" },
  { label: "Journey", href: "/#journey", id: "journey" },
  { label: "Contact", href: "/#contact", id: "contact" },
];

export function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("");
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    function updateHeader() {
      setIsScrolled(window.scrollY > 24);
    }

    updateHeader();
    window.addEventListener("scroll", updateHeader, { passive: true });

    const sections = navigation
      .map(({ id }) => document.getElementById(id))
      .filter((section): section is HTMLElement => section !== null);

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];

        if (visible) {
          setActiveSection(visible.target.id);
        }
      },
      { rootMargin: "-25% 0px -60% 0px", threshold: [0, 0.2, 0.5] },
    );

    sections.forEach((section) => observer.observe(section));
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", updateHeader);
    };
  }, []);

  function closeMenu() {
    setMenuOpen(false);
  }

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 border-b transition-all duration-300 ${
        isScrolled
          ? "border-white/10 bg-[#080b1b]/65 shadow-[0_8px_32px_rgba(0,0,0,0.2)] backdrop-blur-2xl"
            : "border-white/[0.06] bg-[#050816]/65 backdrop-blur-md"
      }`}
    >
      <nav
        className={`page-shell flex items-center justify-between transition-[height] duration-300 ${
          isScrolled ? "h-14" : "h-[4.5rem]"
        }`}
        aria-label="Main navigation"
      >
        <Link
          href="/"
          className="group flex items-center gap-3"
          aria-label={`${personal.name} home`}
          onClick={closeMenu}
        >
          <span
            className={`grid place-items-center rounded-xl border border-violet-300/30 bg-violet-400/10 font-mono text-xs font-bold tracking-widest text-violet-100 shadow-[0_0_24px_rgba(139,92,246,0.12)] transition-[width,height] duration-300 ${
              isScrolled ? "size-8" : "size-9"
            }`}
          >
            {personal.initials}
          </span>
          <span className="hidden text-sm font-semibold tracking-wide text-white sm:inline">
            {personal.name}
          </span>
        </Link>

        <div
          className={`hidden items-center gap-1 rounded-full border border-white/10 bg-white/[0.035] md:flex ${
            isScrolled ? "p-0.5" : "p-1"
          }`}
        >
          {navigation.map((item) => (
            <Link
              key={item.id}
              href={item.href}
              aria-current={activeSection === item.id ? "location" : undefined}
              className={`rounded-full text-xs font-medium transition ${
                isScrolled ? "px-3 py-1.5" : "px-3.5 py-2"
              } ${
                activeSection === item.id
                  ? "bg-violet-400/15 text-violet-100"
                  : "text-slate-300 hover:bg-white/[0.06] hover:text-white"
              }`}
            >
              {item.label}
            </Link>
          ))}
        </div>

        <div className="hidden md:block">
          <SocialLinks compact />
        </div>

        <button
          type="button"
          className={`grid place-items-center rounded-full border border-white/10 text-slate-100 transition-[width,height] duration-300 md:hidden ${
            isScrolled ? "size-9" : "size-10"
          }`}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          aria-controls="mobile-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={19} /> : <Menu size={19} />}
        </button>
      </nav>

      <AnimatePresence>
        {menuOpen && (
          <motion.div
            id="mobile-navigation"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden border-t border-white/[0.06] bg-[#080b1b]/80 backdrop-blur-2xl md:hidden"
          >
            <div className="page-shell flex flex-col gap-1 py-3">
              {navigation.map((item) => (
                <Link
                  key={item.id}
                  href={item.href}
                  onClick={closeMenu}
                  className={`rounded-xl px-4 py-3 text-sm transition ${
                    activeSection === item.id
                      ? "bg-violet-400/10 text-violet-100"
                      : "text-slate-300 hover:bg-white/[0.05]"
                  }`}
                >
                  {item.label}
                </Link>
              ))}
              <div className="px-4 py-2">
                <SocialLinks compact />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
