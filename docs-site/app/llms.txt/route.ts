import { llmsIndex } from '@/lib/source';

export const revalidate = false;

// The docs' own index for agents: every page with its address and one line. The site's llms.txt links here.
export function GET() {
  return new Response(llmsIndex(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
