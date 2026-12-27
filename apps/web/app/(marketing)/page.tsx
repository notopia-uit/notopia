import { workspaceResumePath } from '@lib/workspace-landing';
import HeroSection from '@notopia-uit/ui/components/landing-hero';

export default function MarketingPage() {
  return <HeroSection getStartedHref={workspaceResumePath} />;
}
