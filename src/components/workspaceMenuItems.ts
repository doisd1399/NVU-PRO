import { BookOpen, LayoutDashboard } from "lucide-react";
import type { GlobalMenuGroup, GlobalMenuItem } from "./GlobalMenu";

// Routes also present in WorkspaceDock remain available through the dock.
export const COMPANY_MENU_GROUPS: GlobalMenuGroup[] = [{ title: "", items: [
  { label: "Central de gestão", icon: LayoutDashboard, path: "/admin/fleet", state: { activeTab: "operations" } },
  { label: "Manual", icon: BookOpen, path: "/admin/manual" },
] }];

export const DRIVER_MENU_ITEMS: GlobalMenuItem[] = [
  { label: "Painel Operacional", icon: LayoutDashboard, path: "/driver", exact: true },
  { label: "Manual", icon: BookOpen, path: "/driver/manual" },
];
