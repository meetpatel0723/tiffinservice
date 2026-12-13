import { handleLogout } from "@/lib/auth/http";

export async function POST() {
  return handleLogout();
}
