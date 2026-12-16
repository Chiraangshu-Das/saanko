"use client";

import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useCart } from "@/components/CartProvider";
import "./Navbar.css";

const navbarLinks = [
  { label: "MEN", href: "/men" },
  { label: "WOMEN", href: "/women" },
  { label: "KIDS", href: "/kids" },
  { label: "THE FAMILY EDIT", href: "/family-edit" },
  { label: "CONTACT", href: "/contact" },
];

// Links displayed in the mobile menu
const menuLinks = [
  { label: "HOME", href: "/home" },
  ...navbarLinks,
  { label: "CART", href: "/cart" },
  { label: "BRAND STORY", href: "/brand-story" },
  { label: "POLICY", href: "/policy" },
];

function ShoppingBag() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      width="26"
      height="26"
      aria-hidden="true"
    >
      <path d="M5 5h14l1 17H4L5 5Z" />
      <path d="M9 8V4a3 4 0 0 1 6 0v4" />
    </svg>
  );
}

function MenuIcon({ open }: { open: boolean }) {
  return (
    <span className={`menu-icon ${open ? "is-open" : ""}`}>
      <span />
      <span />
      <span />
    </span>
  );
}

function CartIcon({ count }: { count: number }) {
  return (
    <span className="navbar-cart-icon-wrap">
      <ShoppingBag />

      {count > 0 && (
        <span className="cart-count-badge">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </span>
  );
}

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {if (!menuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      const target = event.target as Element;
      if (!target.closest(".mobile-menu-panel") && !target.closest(".mobile-menu-button")) { setMenuOpen(false);}
    }
    document.addEventListener("click", handleOutsideClick);
    return () => {document.removeEventListener("click", handleOutsideClick);};}, [menuOpen]
  );

  const pathname = usePathname();

  const { unseenAdditions, isHydrated } = useCart();
  const cartCount = isHydrated ? unseenAdditions : 0;

  const cartLabel = `Shopping cart, ${cartCount} ${
    cartCount === 1 ? "item" : "items"
  }`;

  // Keep category links active on their main and subcategory routes.
  function isActiveLink(href: string) {
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <header className="saanko-navbar">
      {/* Desktop navbar */}
      <div className="navbar-desktop-grid">
        <div className="navbar-column navbar-decoration">
          <img src="/navbar-left.webp" alt="svg" />
        </div>

        <nav className="navbar-column navbar-left-links">
          {navbarLinks.slice(0, 3).map((link) => (
            <a
              key={link.label}
              href={link.href}
              className={isActiveLink(link.href) ? "active" : ""}
            >
              {link.label}
            </a>
          ))}
        </nav>

        <a
          href="/home"
          className={`navbar-column navbar-brand ${
            pathname === "/home" ? "active" : ""
          }`}
        >
          <img
            src="/Saanko_logo.webp"
            alt="Saanko - The Bridge between Tradition and modernity"
          />
        </a>

        <nav className="navbar-column navbar-right-links">
          {navbarLinks.slice(3).map((link) => (
            <a
              key={link.label}
              href={link.href}
              className={isActiveLink(link.href) ? "active" : ""}
            >
              {link.label}
            </a>
          ))}

          <a
            href="/cart"
            className={`navbar-cart ${
              pathname === "/cart" ? "active" : ""
            }`}
            aria-label={cartLabel}
          >
            <span className="navbar-cart-label">CART |</span>
            <CartIcon count={cartCount} />
          </a>
        </nav>

        <div className="navbar-column navbar-decoration">
          <img src="/navbar-right-1.webp" alt="svg" />
        </div>
      </div>

      {/* Mobile navbar */}
      <div className="navbar-mobile">
        <div className="mobile-decoration mobile-decoration-left">
          <img src="/navbar-left-1.webp" alt="svg" />
        </div>

        <button
          className="mobile-menu-button"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
        >
          <MenuIcon open={menuOpen} />
        </button>

        <a href="/home" className="mobile-brand">
          <img src="/Saanko_logo.webp" alt="Saanko" />
        </a>

        <a
          href="/cart"
          className={`mobile-cart ${
            pathname === "/cart" ? "active" : ""
          }`}
          aria-label={cartLabel}
        >
          <span className="mobile-cart-label">CART |</span>
          <CartIcon count={cartCount} />
        </a>

        <div className="mobile-decoration mobile-decoration-right">
          <img src="/navbar-right.webp" alt="" />
        </div>
      </div>

      {/* Mobile menu panel */}
      <div className={`mobile-menu-panel ${menuOpen ? "open" : ""}`}>
        {menuLinks.map((link) => (
          <a
            key={link.label}
            href={link.href}
            className={isActiveLink(link.href) ? "active" : ""}
            onClick={() => setMenuOpen(false)}
          >
            <span>{link.label}</span>
            <ArrowRight
              className="menu-link-arrow"
              size={25}
              strokeWidth={1.5}
            />
          </a>
        ))}
      </div>
    </header>
  );
}