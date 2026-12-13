import type { Metadata } from "next";
import SaankoAdminPanel from "@/components/admin/SaankoAdminPanel";

export const metadata: Metadata = {
  title: "Private Catalogue Management | Saanko",
  robots: { index: false, follow: false, noarchive: true },
};

export default function AdminPage() {
  return <SaankoAdminPanel />;
}
