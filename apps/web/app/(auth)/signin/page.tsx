import { workspaceSignInDestination } from '@lib/workspace-landing';
import { Icons } from '@notopia-uit/ui/components/icons';
import { SignInForm } from '@notopia-uit/ui/components/signin-form';

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;

  return (
    <div className="bg-muted flex min-h-svh flex-col items-center justify-center gap-6 p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <a href="#" className="flex items-center gap-2 self-center font-medium">
          <div className="bg-primary text-primary-foreground flex size-6 items-center justify-center rounded-md">
            <Icons.Logo className="size-4" />
          </div>
          Notopia
        </a>
        <SignInForm callbackURL={workspaceSignInDestination(next)} />
      </div>
    </div>
  );
}
export const metadata = {
  title: 'Sign in',
  description: 'Sign in to Notopia.',
  robots: { index: false, follow: false },
};
