import { AssistantNavigationProvider } from './assistant-navigation';

export default function WorkspaceNavigationLayout({ children }: { children: React.ReactNode }) {
  return <AssistantNavigationProvider>{children}</AssistantNavigationProvider>;
}
export const metadata = {
  description: 'Manage your Notopia workspace.',
  robots: { index: false, follow: false },
};
