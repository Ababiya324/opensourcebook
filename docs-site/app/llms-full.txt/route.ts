import { llmsFull } from '@/lib/source';

export const revalidate = false;

// Every page of the docs in one plain-text file, in sidebar order, for an agent to read at once.
export async function GET() {
  return new Response(await llmsFull(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
