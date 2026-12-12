import type { Metadata } from "next";
import { ProfileSettings } from "../../../_components/profile-settings";

export const metadata: Metadata = { title: "Profile settings | Airveek" };

export default function ProfileSettingsPage() {
  return <ProfileSettings />;
}
