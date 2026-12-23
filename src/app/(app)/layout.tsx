import { AppShell } from "@/components/app-shell";
import { getUnreadNotificationCount, requireProfile } from "@/lib/auth";

export default async function AuthenticatedLayout({ children }: { children: React.ReactNode }) {
  const [profile, unread] = await Promise.all([requireProfile(), getUnreadNotificationCount()]);
  return (
    <AppShell profile={profile} initialUnread={unread}>
      {children}
    </AppShell>
  );
}
