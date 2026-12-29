import { LandingExperience } from "@/app/components/landing-experience";
import { isDemoMode } from "@/lib/demo-mode";

export default function Home() {
  const demoMode = isDemoMode();
  return <LandingExperience demoMode={demoMode} />;
}
