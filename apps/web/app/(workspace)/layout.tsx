import { AssistantNavigationProvider } from './assistant-navigation';

export default function WorkspaceNavigationLayout({ children }: { children: React.ReactNode }) {
  return <AssistantNavigationProvider>{children}</AssistantNavigationProvider>;
}
