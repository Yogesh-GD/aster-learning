"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { BookOpen, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";

const links = [
  { label: "Home", href: "/" },
  { label: "Courses", href: "/courses" },
  { label: "About", href: "/about" },
  { label: "Contact", href: "/contact" },
];

export function Navbar() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const reducedMotion = useReducedMotion();
  const triggerRef = useRef<HTMLButtonElement>(null);

  function closeMenu() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <header className="site-header">
      <Link className="brand" href="/" aria-label="Aster Learning home" onClick={() => setOpen(false)}>
        <span className="brand-mark"><BookOpen size={19} strokeWidth={1.8} /></span>
        <span>Aster<span className="brand-light">Learning</span></span>
      </Link>
      <nav className="main-nav" aria-label="Main navigation">
        {links.map((link) => <Link href={link.href} key={link.href} aria-current={pathname === link.href ? "page" : undefined}>{link.label}</Link>)}
      </nav>
      <Link className="header-cta" href="/contact">Talk to an advisor <span aria-hidden="true">↗</span></Link>
      <button
        ref={triggerRef}
        type="button"
        className="mobile-menu-trigger"
        aria-label={open ? "Close navigation menu" : "Open navigation menu"}
        aria-expanded={open}
        aria-controls="mobile-navigation"
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => { if (event.key === "Escape" && open) closeMenu(); }}
      >
        {open ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
      </button>
      <AnimatePresence>
        {open && <motion.nav
          id="mobile-navigation"
          className="mobile-navigation"
          aria-label="Mobile navigation"
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
          transition={{ duration: reducedMotion ? 0 : .18 }}
          onKeyDown={(event) => { if (event.key === "Escape") closeMenu(); }}
        >
          {links.map((link) => <Link href={link.href} key={link.href} aria-current={pathname === link.href ? "page" : undefined} onClick={() => setOpen(false)}>{link.label}</Link>)}
          <Link className="mobile-contact-link" href="/contact" onClick={() => setOpen(false)}>Talk to an advisor <span aria-hidden="true">↗</span></Link>
        </motion.nav>}
      </AnimatePresence>
    </header>
  );
}
