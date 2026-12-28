import { MembersBoundary } from './members-boundary';

export default async function MembersPage({
  params,
}: {
  params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  return <MembersBoundary workspaceId={workspaceId} />;
}
export const metadata = { title: 'Members' };
