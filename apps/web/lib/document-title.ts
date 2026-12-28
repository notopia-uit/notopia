export function documentTitle(title: string | undefined, fallback: string, workspace?: string) {
  return `${title || fallback}${workspace ? ` — ${workspace}` : ''} | Notopia`;
}
