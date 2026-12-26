"use client";

import { type AdminRole } from "@/lib/admin/permissions";

export type ShellAdmin = { name: string; email: string; role: AdminRole };

export const COLLAPSED_KEY = "fowlex_admin_nav_collapsed";
